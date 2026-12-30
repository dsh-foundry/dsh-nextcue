import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { setTimeout as sleep } from 'node:timers/promises'
import { checkInitiator } from './release-approval.mjs'
import { checkEnvironment, githubApi } from './release-guards.mjs'
import { harnessTargets, isEarlier, releaseChannel } from './versioning.mjs'
import { releasePlan } from './release.mjs'

const repo = 'dsh-foundry/dsh-nextcue'
const workflow = '.github/workflows/release.yml'
const commit = /^[0-9a-f]{40}$/u
const ref = (api, branch) => api('git/ref/heads/' + branch).object.sha
const tags = api => api('git/matching-refs/tags/v').map(t => ({ tag: t.ref.slice('refs/tags/'.length), sha: t.object.sha }))
const read = () => JSON.parse(readFileSync('package.json', 'utf8'))
const output = (key, value) => appendFileSync(process.env.GITHUB_OUTPUT, key + '=' + value + '\n')

export function nextBeta(base, refs, sha, api) {
  assert.equal(releaseChannel(base), 'latest')
  assert.match(sha, commit)
  let latest
  for (const { tag } of refs) {
    const v = tag.slice(1)
    if (/^v\d+\.\d+\.\d+$/u.test(tag) && (!latest || isEarlier(latest, v))) latest = v
  }
  // A released base advances automatically. A higher checked-in base opts into
  // a new minor or major line without introducing a version-only branch.
  if (latest && !isEarlier(latest, base)) {
    const [major, minor, patch] = latest.split('.')
    base = [major, minor, BigInt(patch) + 1n].join('.')
  }
  const prefix = 'v' + base + '-beta.'
  let n = 0n
  let current
  for (const { tag, sha: target } of refs) {
    if (!tag.startsWith(prefix) || !/^[1-9]\d*$/u.test(tag.slice(prefix.length))) continue
    const i = BigInt(tag.slice(prefix.length))
    if (i > n) { n = i; current = target }
  }
  // Older tags pointed directly at develop. A versioned tag has one parent.
  // Reuse the number on retries. The full tree is verified before any publish.
  const parents = current && current !== sha && api ? api('git/commits/' + current).parents : []
  const retry = current === sha || (parents.length === 1 && parents[0].sha === sha)
  return prefix + (retry ? n : n + 1n)
}

export function manifest(meta, tag) {
  releasePlan(meta)
  const version = tag.slice(1)
  const channel = releaseChannel(version)
  const result = { ...meta, version, publishConfig: { ...meta.publishConfig, tag: channel } }
  releasePlan(result, tag)
  return result
}

const stagedManifest = tag => JSON.stringify(manifest(read(), tag), null, 2) + '\n'

// A non-recursive tree includes the IDs of all subtrees. Compare every entry,
// including modes, and allow only the exact package.json used by the build.
function rootEntries(api, tree) {
  const result = api('git/trees/' + tree)
  assert.equal(result.truncated, false, 'incomplete release tree')
  return result.tree.map(({ path, mode, type, sha }) => ({ path, mode, type, sha }))
}

function checkSnapshot(source, tag, target, api) {
  assert.match(target, commit)
  const snapshot = api('git/commits/' + target)
  assert.deepEqual(snapshot.parents.map(p => p.sha), [source], 'wrong release parent')
  const expected = rootEntries(api, api('git/commits/' + source).tree.sha)
  const pkg = expected.find(entry => entry.path === 'package.json')
  assert.ok(pkg?.type === 'blob' && pkg.mode === '100644', 'invalid source manifest')
  const content = stagedManifest(tag)
  // Git's blob object ID, distinct from the SHA-256 of the release archive.
  pkg.sha = createHash('sha1').update('blob ' + Buffer.byteLength(content) + '\0').update(content).digest('hex')
  assert.deepEqual(rootEntries(api, snapshot.tree.sha), expected, 'unexpected release tree or manifest')
  return target
}

export function verifyTag(source, tag, api) {
  const { object } = api('git/ref/tags/' + tag)
  assert.equal(object.type, 'commit', 'expected a lightweight release tag')
  return checkSnapshot(source, tag, object.sha, api)
}

// A hand-created tag or a green rehearsal is insufficient. Require the
// immutable, versioned assets and the exact automatic run that produced them.
export function candidate(sha, tag, api) {
  assert.match(sha, commit)
  assert.equal(ref(api, 'develop'), sha, 'develop moved; accept the new beta')
  assert.match(tag, /^v\d+\.\d+\.\d+-beta\.[1-9]\d*$/u)
  const target = tag.split('-beta.')[0]
  const refs = tags(api)
  const existing = refs.find(r => r.tag === target)
  if (existing) {
    // Resume an interrupted publish only on the already promoted main commit.
    const main = ref(api, 'main')
    assert.ok(sameTree(sha, main, api), 'stable version already in use')
    assert.equal(verifyTag(main, target, api), existing.sha)
  }
  assert.equal(nextBeta(read().version, refs.filter(r => r !== existing), sha, api), tag, 'stale or superseded beta')
  assert.equal(releaseChannel(tag.slice(1)), 'next')
  const beta = refs.find(r => r.tag === tag)
  assert.ok(beta && verifyTag(sha, tag, api) === beta.sha, 'wrong beta commit')
  const release = api('releases/tags/' + tag)
  assert.ok(release.tag_name === tag && release.prerelease && !release.draft && release.immutable,
    'a published immutable beta is required')
  const file = 'dsh-nextcue-' + tag.slice(1) + '.tgz'
  const asset = name => release.assets.find(a => a.name === name && a.state === 'uploaded')
  const digest = asset(file)?.digest
  assert.match(digest, /^sha256:[0-9a-f]{64}$/u)
  assert.ok(asset(file + '.sha256') && release.body.includes(digest.slice(7)), 'missing checksums')
  const id = /<!-- dsh-nextcue:run=(\d+) -->/u.exec(release.body)?.[1]
  assert.ok(id, 'beta is missing its verification run')
  const path = 'actions/runs/' + id
  const run = api(path)
  assert.ok(run.head_sha === sha && run.path === workflow && run.head_branch === 'develop' &&
    run.event === 'push' && run.conclusion === 'success', 'invalid beta run')
  const { jobs } = api(path + '/jobs')
  const hosts = harnessTargets(read().engines.dsh).map(version => 'harness / Harness ' + version)
  const platforms = ['ubuntu-24.04','macos-26','windows-2025'].map(os => 'platforms / Install on ' + os)
  for (const job of ['build', 'github-release', ...platforms, ...hosts]) {
    assert.ok(jobs.some(j => j.name === job && j.conclusion === 'success'), 'missing successful job: ' + job)
  }
  return target
}

export function intent(env, api) {
  assert.equal(env.GITHUB_REPOSITORY, repo)
  assert.equal(env.GITHUB_REF, 'refs/heads/develop')
  assert.equal(env.GITHUB_REF_PROTECTED, 'true')
  assert.match(env.GITHUB_SHA, commit)
  assert.equal(ref(api, 'develop'), env.GITHUB_SHA, 'develop advanced; use the newest run')
  const base = read()
  assert.equal(releasePlan(base).channel, 'latest')
  if (env.GITHUB_EVENT_NAME === 'workflow_dispatch') {
    if (env.OPERATION === 'dry-run') return { tag: nextBeta(base.version, tags(api), env.GITHUB_SHA, api), mode: 'dry-run' }
    checkInitiator(env, api)
    return { tag: candidate(env.GITHUB_SHA, env.BETA_TAG, api), mode: 'stable' }
  }
  assert.equal(env.GITHUB_EVENT_NAME, 'push')
  assert.equal(env.OPERATION, 'beta')
  checkEnvironment('preview', api('environments/preview'), api('environments/preview/deployment-branch-policies'))
  return { tag: nextBeta(base.version, tags(api), env.GITHUB_SHA, api), mode: 'beta' }
}

export function sameTree(develop, main, api) {
  assert.match(main, commit)
  const merged = api('git/commits/' + main)
  return merged.parents.length === 2 && merged.parents[1].sha === develop &&
    merged.tree.sha === api('git/commits/' + develop).tree.sha
}

function write(path, data, method = 'POST') {
  assert.ok(process.env.APP_TOKEN)
  return JSON.parse(execFileSync('gh', ['api', '--method', method, 'repos/' + repo + '/' + path, '--input', '-'], {
    input: JSON.stringify(data), encoding: 'utf8', timeout: 30000,
    env: { ...process.env, GH_TOKEN: process.env.APP_TOKEN },
  }))
}

export async function promote(env, api, send = write, pause = sleep) {
  const { tag, mode } = intent(env, api)
  assert.equal(mode, 'stable')
  const sha = env.GITHUB_SHA
  const main = ref(api, 'main')
  if (sameTree(sha, main, api)) return main // Recover after an interrupted run.
  const existing = api('pulls?state=open&base=main&head=dsh-foundry:develop')
  assert.ok(existing.length <= 1)
  const pr = existing[0] ?? send('pulls', {
    base: 'main', head: 'develop', title: 'Release dsh-nextcue ' + tag,
    body: 'Promote the accepted [' + env.BETA_TAG + '](https://github.com/' + repo +
      '/releases/tag/' + env.BETA_TAG + ') at ' + sha + '. Requested by @' + env.GITHUB_ACTOR + '.',
  })
  assert.ok(Number.isSafeInteger(pr.number))
  const path = 'pulls/' + pr.number
  for (let i = 0; i < 90; i++) {
    const current = api(path)
    assert.ok(current.head.repo.full_name === repo && current.head.ref === 'develop' &&
      current.head.sha === sha && current.base.ref === 'main' && current.base.sha === main &&
      current.state === 'open' && current.mergeable !== false, 'release PR changed or conflicted')
    if (current.mergeable_state === 'clean' && current.mergeable) {
      const checks = api('commits/' + sha + '/check-runs?check_name=Verify%20plugin&filter=latest')
      const check = checks.check_runs.find(c => c.app.slug === 'github-actions')
      if (check?.conclusion === 'success') {
        assert.equal(intent(env, api).tag, tag)
        const result = send(path + '/merge', { sha, merge_method: 'merge' }, 'PUT')
        assert.ok(result.merged && sameTree(sha, result.sha, api), 'merge changed the approved tree')
        return result.sha
      }
    }
    await pause(5000)
  }
  throw new Error('Required PR checks did not pass in time. Inspect the release PR.')
}

export function verifyTarget(env, api) {
  const { tag, mode } = intent(env, api)
  assert.equal(env.RELEASE_TAG, tag)
  assert.notEqual(mode, 'dry-run')
  if (mode === 'stable') {
    assert.equal(ref(api, 'main'), env.SOURCE_SHA)
    assert.ok(sameTree(env.GITHUB_SHA, env.SOURCE_SHA, api), 'main differs from accepted beta')
  } else assert.equal(env.SOURCE_SHA, env.GITHUB_SHA)
  return tag
}

export function reserveTag(env, api, send = write) {
  const tag = verifyTarget(env, api)
  const source = env.SOURCE_SHA
  if (tags(api).some(t => t.tag === tag)) return verifyTag(source, tag, api)
  const tree = send('git/trees', {
    base_tree: api('git/commits/' + source).tree.sha,
    tree: [{ path: 'package.json', mode: '100644', type: 'blob', content: stagedManifest(tag) }],
  })
  const snapshot = send('git/commits', {
    message: 'Release ' + tag, tree: tree.sha, parents: [source],
  })
  checkSnapshot(source, tag, snapshot.sha, api)
  verifyTarget(env, api)
  send('git/refs', { ref: 'refs/tags/' + tag, sha: snapshot.sha })
  assert.equal(verifyTag(source, tag, api), snapshot.sha, 'tag already belongs to a different commit')
  return snapshot.sha
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const env = process.env
  const api = githubApi
  switch (process.argv[2]) {
    case 'plan': {
      const { tag, mode } = intent(env, api)
      output('tag', tag)
      output('mode', mode)
      console.log(mode, tag, env.GITHUB_SHA)
      break
    }
    case 'candidate': {
      const beta = nextBeta(read().version, tags(api), env.SOURCE_SHA, api)
      console.log('Verified beta for ' + candidate(env.SOURCE_SHA, beta, api))
      break
    }
    case 'promote': output('source', await promote(env, api)); break
    case 'stage': {
      writeFileSync('package.json', stagedManifest(env.RELEASE_TAG))
      break
    }
    case 'tag': reserveTag(env, api); break
    default: throw new Error('Unknown release command')
  }
}
