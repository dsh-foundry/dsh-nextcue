import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { prepareRelease, inspectArchive, registryState, releasePlan } from '../scripts/release.mjs'
import { checkEnvironment, checkReleaseRef, checkReleaseSource } from '../scripts/release-guards.mjs'
import { checkApproval, checkEvaluatedBuild } from '../scripts/release-approval.mjs'

const meta = JSON.parse(readFileSync(new URL('../package.json', import.meta.url)))
const releaseScript = fileURLToPath(new URL('../scripts/release.mjs', import.meta.url))
const plan = releasePlan(meta)
const beta = { ...meta, version: '1.2.3-beta.10', publishConfig: { access: 'public', tag: 'next' } }
const stable = { ...meta, version: '1.2.3', publishConfig: { access: 'public', tag: 'latest' } }

test('release routing accepts only matching repository, package, tag and npm channel', () => {
  assert.equal(releasePlan(beta, 'v1.2.3-beta.10').channel, 'next')
  assert.equal(releasePlan(stable, 'v1.2.3').channel, 'latest')
  for (const tag of ['1.2.3', 'v1.2.3-beta.10', 'v1.2.4', 'v1.2.3/latest']) {
    assert.throws(() => releasePlan(stable, tag))
  }
  for (const change of [
    { name: 'other-package' }, { private: true }, { repository: { url: meta.repository.url.replace('dsh-nextcue.git', 'other.git') } },
    { version: '01.2.3' },
    { publishConfig: beta.publishConfig }, { publishConfig: { ...stable.publishConfig, registry: 'https://untrusted.invalid' } },
  ]) assert.throws(() => releasePlan({ ...stable, ...change }))
  for (const version of ['0.2.0-rc.1', '0.2.0-alpha.1', '0.2.0-beta', '0.2.0-beta.01', '0.2.0-beta.1+build']) {
    assert.throws(() => releasePlan({ ...beta, version }), /X.Y.Z/)
  }
  assert.throws(() => releasePlan({ ...beta, publishConfig: stable.publishConfig }), /publish settings/)
})

test('offline rehearsal writes the exact verified archive and a matching portable checksum', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'nextcue-release-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const report = await prepareRelease(plan.tag, dir)
  assert.equal(report.reproducible, true)
  assert.equal(report.published, false)
  assert.equal(report.productionPass, false)
  assert.equal(report.archive, join(dir, plan.filename))
  assert.equal(inspectArchive(plan, dir, report.sha256).length, report.size)
  const inspect = overrides => execFileSync(process.execPath, [releaseScript, 'inspect', dir, report.sha256], {
    stdio: 'pipe',
    env: { ...process.env, GITHUB_REF_NAME: plan.tag, CHANNEL: plan.channel, FILE: plan.filename, ...overrides },
  })
  inspect({})
  assert.throws(() => inspect({ CHANNEL: plan.channel === 'next' ? 'latest' : 'next' }), /incorrect release channel/)
  assert.throws(() => inspect({ FILE: 'other.tgz' }), /incorrect release filename/)
  const checksum = readFileSync(report.checksum)
  writeFileSync(report.checksum, report.sha256 + '  other.tgz\n')
  assert.throws(() => inspectArchive(plan, dir, report.sha256), /checksum mismatch/)
  writeFileSync(report.checksum, checksum)
  writeFileSync(report.archive, 'replacement')
  assert.throws(() => inspectArchive(plan, dir, report.sha256), /differs/)
})

test('single-pack CLI verifies the shared candidate without claiming a reproducibility check', t => {
  const dir = mkdtempSync(join(tmpdir(), 'nextcue-candidate-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const prepare = (...args) => execFileSync(process.execPath, [releaseScript, plan.tag, dir, ...args], { stdio: 'pipe' })
  assert.throws(() => prepare('--unknown'), /Usage:/)
  assert.throws(() => prepare('--single-pack', '--extra'), /Usage:/)
  const report = JSON.parse(prepare('--single-pack'))
  assert.equal(report.reproducible, null)
  assert.equal(report.entriesLoaded, true)
  assert.equal(report.channel, plan.channel)
  assert.equal(report.published, false)
  assert.equal(report.productionPass, false)
  assert.equal(inspectArchive(plan, dir, report.sha256).length, report.size)
})

test('npm retries require identical bytes, matching repository and dist-tag and cannot roll back a channel', () => {
  const bytes = Buffer.from('local-only')
  const integrity = 'sha512-' + createHash('sha512').update(bytes).digest('base64')
  const preview = releasePlan(beta)
  const packument = { name: preview.name, repository: beta.repository, 'dist-tags': { next: '1.2.3-beta.9' }, versions: {} }
  assert.equal(registryState(preview, packument, bytes), 'ready')
  assert.throws(() => registryState(preview, { ...packument, repository: {} }, bytes), /repository/)
  assert.throws(() => registryState(preview, { ...packument, name: 'other' }, bytes), /package/)
  packument['dist-tags'].next = '1.2.3-beta.11'
  assert.throws(() => registryState(preview, packument, bytes), /backwards/)
  packument.versions[preview.version] = { dist: { integrity } }
  assert.throws(() => registryState(preview, packument, bytes), /dist-tag/)
  packument['dist-tags'].next = preview.version
  assert.throws(() => registryState(preview, packument, Buffer.from('different')), /different bytes/)
  assert.equal(registryState(preview, packument, bytes), 'published')
  packument['dist-tags'].latest = '1.2.4'
  assert.throws(() => registryState(releasePlan(stable), packument, bytes), /backwards/)
})

test('production approval cannot be missing, partial or reused across builds', () => {
  const target = { version: stable.version, commit: 'a'.repeat(40), sha256: 'b'.repeat(64) }
  const valid = { ...target, manifestSha256: 'c'.repeat(64), scorePin: 'd'.repeat(64) }
  checkApproval(valid, target)
  for (const entry of [null, {}, target, { ...valid, scorePin: 'partial' }, { ...valid, manifestSha256: null },
    { ...valid, version: beta.version }, { ...valid, commit: 'e'.repeat(40) }, { ...valid, sha256: 'f'.repeat(64) }]) {
    assert.throws(() => checkApproval(entry, target), /approval/)
  }
})

test('release requires a protected tag push and fails closed on missing context', () => {
  const tag = { GITHUB_EVENT_NAME:'push', GITHUB_REF_TYPE:'tag', GITHUB_REF_PROTECTED:'true' }
  checkReleaseRef(tag)
  for (const override of [
    { GITHUB_EVENT_NAME:'workflow_dispatch' }, { GITHUB_REF_TYPE:'branch' },
    { GITHUB_REF_PROTECTED:'false' }, { GITHUB_REF_PROTECTED:undefined },
  ]) assert.throws(() => checkReleaseRef({ ...tag, ...override }))
})

test('release environments reject missing, extra, branch or broadened deployment policies', () => {
  const policy = { custom_branch_policies:true, protected_branches:false }
  for (const name of ['preview', 'production', 'npm']) {
    const environment = { name, deployment_branch_policy:policy }
    const tag = { type:'tag', name:name === 'preview' ? 'v*.*.*-beta.*' : 'v*.*.*' }
    const policies = { total_count:1, branch_policies:[tag] }
    checkEnvironment(name, environment, policies)
    assert.throws(() => checkEnvironment(name, { name }, policies))
    for (const change of [
      { total_count:2 }, { branch_policies:[] }, { branch_policies:[tag, tag] },
      { branch_policies:[{ ...tag, type:'branch' }] }, { branch_policies:[{ ...tag, name:'v*' }] },
    ]) assert.throws(() => checkEnvironment(name, environment, { ...policies, ...change }))
  }
})

test('approval binds the exact semantic version and the full evaluated build digest', () => {
  const pin = 'e'.repeat(64)
  const id = 'cue-' + stable.version + '+build-' + pin
  checkEvaluatedBuild(id, stable.version)
  for (const invalid of [null, stable.version, id.slice(0, -1), id + '1', id.replace(pin, 'z'.repeat(64)),
    id.replace(stable.version, beta.version), id.replace(stable.version, '1.2.30')]) {
    assert.throws(() => checkEvaluatedBuild(invalid, stable.version), /release build/)
  }
})

test('release tags must resolve to the exact head of their channel branch', () => {
  const sha = 'a'.repeat(40)
  const old = 'b'.repeat(40)
  const commit = sha => ({ object: { type: 'commit', sha } })
  for (const [pkg, branch] of [[beta, 'develop'], [stable, 'main']]) {
    const tag = 'v' + pkg.version
    const head = 'git/ref/heads/' + branch
    const ref = 'git/ref/tags/' + tag
    const entries = { [head]: commit(sha), [ref]: commit(sha) }
    const check = patch => checkReleaseSource(pkg, tag, sha, path => ({ ...entries, ...patch })[path])
    assert.equal(check({}), branch)
    assert.throws(() => check({ [head]: commit(old) }), /tip of/)
    assert.throws(() => check({ [ref]: commit(old) }), /tag moved/)
    const annotated = { [ref]: { object: { type: 'tag', sha: old } } }
    assert.equal(check({ ...annotated, ['git/tags/' + old]: commit(sha) }), branch)
    assert.throws(() => check({ ...annotated, ['git/tags/' + old]: commit(old) }), /tag moved/)
  }
})
