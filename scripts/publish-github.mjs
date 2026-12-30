import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { manifest, reserveTag, verifyTarget } from './release-flow.mjs'
import { githubApi } from './release-guards.mjs'
import { inspectArchive, releasePlan } from './release.mjs'

const project = 'dsh-foundry/dsh-nextcue'
const url = 'https://github.com/' + project
const sha = bytes => createHash('sha256').update(bytes).digest('hex')

export function notes(env, meta, changes, prs) {
  const version = env.RELEASE_TAG.slice(1)
  const section = changes.split(/^## /mu).find(s => s.startsWith(version.split('-')[0] + '\n'))
  const items = prs.filter(pr => pr.merged_at && pr.base.ref === 'develop').map(pr =>
    '- ' + pr.title.replace(/[\r\n]/gu, ' ') + ' ([#' + pr.number + '](' + url + '/pull/' + pr.number + ') by @' + pr.user.login + ')')
  return [
    'dsh-nextcue ' + version + ' for DeepSeek Harness `' + meta.engines.dsh + '`',
    section?.slice(section.indexOf('\n')).trim(),
    items.length ? '### Merged changes\n\n' + items.join('\n') : '',
    '### Installation\n\nDownload **' + env.FILE + '** and its **.sha256** file. Verify the checksum and install the archive in the DeepSeek Harness plugin manager.',
    'The same archive passed offline installation and plugin tests on Windows, macOS and Linux. [Verification run](' +
      url + '/actions/runs/' + env.GITHUB_RUN_ID + ') · [Source](' + url + '/commit/' + env.SOURCE_SHA + ')',
    'SHA-256: ' + env.BUILD_SHA256,
    '<!-- dsh-nextcue:run=' + env.GITHUB_RUN_ID + ' -->',
  ].filter(Boolean).join('\n\n') + '\n'
}

export function checkAssets(release, plan, dir) {
  assert.equal(release.tag_name, plan.tag)
  assert.equal(release.draft, false)
  assert.equal(release.prerelease, plan.channel === 'next')
  assert.equal(release.immutable, true, 'enable immutable releases')
  for (const name of [plan.filename, plan.filename + '.sha256']) {
    const asset = release.assets.find(a => a.name === name && a.state === 'uploaded')
    assert.equal(asset?.digest, 'sha256:' + sha(readFileSync(join(dir, name))), 'release asset digest mismatch')
  }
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
  inspectArchive(plan, dir, env.BUILD_SHA256)
  if (process.argv[2] === 'verify') {
    const prs = api('commits/' + env.GITHUB_SHA + '/pulls')
    writeFileSync(file, notes(env, meta, readFileSync('CHANGELOG.md','utf8'), prs))
  } else {
    assert.equal(process.argv[2], 'publish')
    reserveTag(env, api)
    // Do not replace an existing or partially uploaded release on retry.
    const releases = api('releases?per_page=100')
    if (!releases.some(r => r.tag_name === tag)) {
      const flags = plan.channel === 'next' ? ['--prerelease', '--latest=false'] : ['--latest']
      execFileSync('gh', ['release', 'create', tag, plan.filename, plan.filename + '.sha256',
        '--repo', project, '--target', env.SOURCE_SHA, '--verify-tag', '--title', 'dsh-nextcue ' + tag,
        '--notes-file', file, ...flags], { cwd: dir, stdio: 'inherit', timeout: 90000,
        env: { ...env, GH_TOKEN: env.APP_TOKEN } })
    }
    const release = api('releases/tags/' + tag)
    checkAssets(release, plan, dir)
    console.log('Published and verified ' + release.html_url)
  }
}
