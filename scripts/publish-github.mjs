import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { lstatSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { manifest, reserveTag, verifyTarget } from './release-flow.mjs'
import { githubApi } from './release-guards.mjs'
import { inspectArchive, releasePlan } from './release.mjs'
import { releaseChannel } from './versioning.mjs'

const project = 'dsh-foundry/dsh-nextcue'
const url = 'https://github.com/' + project
const stableFile = 'dsh-nextcue.tgz'
const sha = bytes => createHash('sha256').update(bytes).digest('hex')

function downloads(tag, name) {
  const base = url + '/releases/' + (tag === 'latest' ? 'latest/download' : 'download/' + tag) + '/' + name
  return '[' + name + '](' + base + ') and [' + name + '.sha256](' + base + '.sha256)'
}

export function notes(env, meta, changes, prs) {
  const version = env.RELEASE_TAG.slice(1)
  const section = changes.split(/^## /mu).find(s => s.startsWith(version.split('-')[0] + '\n'))
  const items = prs.filter(pr => pr.merged_at && pr.base.ref === 'develop').map(pr =>
    '- ' + pr.title.replace(/[\r\n]/gu, ' ') + ' ([#' + pr.number + '](' + url + '/pull/' + pr.number + ') by @' + pr.user.login + ')')
  return [
    'dsh-nextcue ' + version + ' for DeepSeek Harness `' + meta.engines.dsh + '`',
    section?.slice(section.indexOf('\n')).trim(),
    items.length ? '### Merged changes\n\n' + items.join('\n') : '',
    '### Installation\n\nDownload ' + downloads(env.RELEASE_TAG, env.FILE) +
      '. Verify the checksum and install the archive in the DeepSeek Harness plugin manager.',
    releaseChannel(version) === 'latest' ? 'To follow the latest stable release, use ' +
      downloads('latest', stableFile) + '. Verify that download against its matching checksum.' : '',
    'The same archive passed offline installation and plugin tests on Windows, macOS and Linux. [Verification run](' +
      url + '/actions/runs/' + env.GITHUB_RUN_ID + ') · [Source](' + url + '/commit/' + env.SOURCE_SHA + ')',
    'SHA-256: ' + env.BUILD_SHA256,
    '<!-- dsh-nextcue:run=' + env.GITHUB_RUN_ID + ' -->',
  ].filter(Boolean).join('\n\n') + '\n'
}

// The npm job receives only the versioned pair. Derive every expected byte
// from that same verified archive, even when no aliases exist on this runner.
function assetFiles(plan, dir, digest) {
  const bytes = inspectArchive(plan, dir, digest)
  const files = new Map()
  for (const filename of plan.channel === 'latest' ? [plan.filename, stableFile] : [plan.filename]) {
    files.set(filename, bytes)
    files.set(filename + '.sha256', Buffer.from(digest + '  ' + filename + '\n'))
  }
  return files
}

function verifyAssets(release, plan, files) {
  assert.equal(release.tag_name, plan.tag)
  assert.equal(release.draft, false)
  assert.equal(release.prerelease, plan.channel === 'next')
  assert.equal(release.immutable, true, 'enable immutable releases')
  assert.deepEqual(release.assets.map(asset => asset.name).sort(), [...files.keys()].sort(), 'unexpected release assets')
  for (const asset of release.assets) {
    assert.equal(asset.state, 'uploaded', 'incomplete upload: ' + asset.name)
    assert.equal(asset.digest, 'sha256:' + sha(files.get(asset.name)), 'release asset digest mismatch: ' + asset.name)
  }
}

export function checkAssets(release, plan, dir, digest = sha(readFileSync(join(dir, plan.filename)))) {
  verifyAssets(release, plan, assetFiles(plan, dir, digest))
}

export function publishRelease(env, plan, api, reserve = reserveTag, run = execFileSync) {
  const dir = join(env.RUNNER_TEMP, 'release')
  const files = assetFiles(plan, dir, env.BUILD_SHA256)
  if (plan.channel === 'latest') {
    for (const name of [stableFile, stableFile + '.sha256']) {
      const path = join(dir, name)
      const stat = lstatSync(path, { throwIfNoEntry: false })
      if (stat) {
        assert.ok(stat.isFile() && readFileSync(path).equals(files.get(name)), 'conflicting release asset: ' + name)
      } else writeFileSync(path, files.get(name), { flag: 'wx' })
    }
  }
  const target = reserve(env, api)
  assert.match(target, /^[0-9a-f]{40}$/u, 'missing verified tag commit')
  // A retry may verify an existing release, never overwrite it or patch a partial upload.
  if (!api('releases?per_page=100').some(r => r.tag_name === plan.tag)) {
    // Tag reservation makes several API calls. Recheck what gh will read
    // from disk before creating the immutable release.
    for (const [name, bytes] of files) {
      const path = join(dir, name)
      assert.ok(lstatSync(path).isFile() && readFileSync(path).equals(bytes), 'release asset changed: ' + name)
    }
    const flags = plan.channel === 'next' ? ['--prerelease', '--latest=false'] : ['--latest']
    run('gh', ['release', 'create', plan.tag, ...files.keys(),
      '--repo', project, '--target', target, '--verify-tag', '--title', 'dsh-nextcue ' + plan.tag,
      '--notes-file', join(env.RUNNER_TEMP, 'notes.md'), ...flags], {
      cwd: dir, stdio: 'inherit', timeout: 90000, env: { ...env, GH_TOKEN: env.APP_TOKEN },
    })
  }
  const release = api('releases/tags/' + plan.tag)
  verifyAssets(release, plan, files)
  return release
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const env = process.env
  const api = githubApi
  const dir = join(env.RUNNER_TEMP, 'release')
  const file = join(env.RUNNER_TEMP, 'notes.md')
  const tag = verifyTarget(env, api)
  const meta = manifest(JSON.parse(readFileSync('package.json')), tag)
  const plan = releasePlan(meta, tag)
  assert.equal(env.FILE, plan.filename)
  if (process.argv[2] === 'verify') {
    inspectArchive(plan, dir, env.BUILD_SHA256)
    const prs = api('commits/' + env.GITHUB_SHA + '/pulls')
    writeFileSync(file, notes(env, meta, readFileSync('CHANGELOG.md','utf8'), prs))
  } else {
    assert.equal(process.argv[2], 'publish')
    const release = publishRelease(env, plan, api)
    console.log('Published and verified ' + release.html_url)
  }
}
