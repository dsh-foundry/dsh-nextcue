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
import { checkApproval } from '../scripts/release-approval.mjs'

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

const maintainer = { type: 'User', id: 21, login: 'release-maintainer' }
const reviewer = { type: 'User', reviewer: maintainer }
const rule = { type: 'required_reviewers', reviewers: [reviewer], prevent_self_review: false }
const production = { name: 'production', id: 8, protection_rules: [{ type: 'branch_policy' }, rule] }
const run = { GITHUB_REPOSITORY: 'dsh-foundry/dsh-nextcue', GITHUB_RUN_ID: '42', GITHUB_ACTOR: maintainer.login }
const approval = { state: 'approved', environments: [{ name: 'production', id: 8 }], user: maintainer }
const access = { role_name: 'maintain', permission: 'write', user: maintainer }
function reviewApi({ environment = production, history = [approval], permission = access } = {}) {
  const entries = {
    'environments/production': environment,
    'actions/runs/42/approvals': history,
    'collaborators/release-maintainer/permission': permission,
  }
  return path => entries[path]
}

test('stable releases require explicit approval for the current run and production environment', () => {
  checkApproval(run, reviewApi())
  checkApproval(run, reviewApi({ permission: { ...access, role_name: 'admin' } }))
  const other = { ...approval, environments: [{ name: 'preview', id: 9 }] }
  checkApproval(run, reviewApi({ history: [other, approval] }))
  for (const history of [
    null, {}, [], [other], [{ ...approval, environments: [] }],
    [{ ...approval, environments: [{ name: 'production', id: 9 }] }],
    [{ ...approval, environments: [{ name: 'preview', id: 8 }] }],
    [{ ...approval, state: 'bypassed' }], [approval, { ...approval, state: 'rejected' }],
  ]) assert.throws(() => checkApproval(run, reviewApi({ history })))
  for (const change of [
    { GITHUB_REPOSITORY: 'other/repository' }, { GITHUB_RUN_ID: undefined },
    { GITHUB_RUN_ID: '43' }, { GITHUB_RUN_ID: '42/other' },
  ]) assert.throws(() => checkApproval({ ...run, ...change }, reviewApi()))
  assert.throws(() => checkApproval(run, () => { throw new Error('unavailable') }), /unavailable/)
})

test('an approving user must remain a required reviewer with a maintainer or admin role', () => {
  for (const user of [null, { ...maintainer, id: 22 }, { ...maintainer, type: 'Bot' }]) {
    assert.throws(() => checkApproval(run, reviewApi({ history: [{ ...approval, user }] })))
  }
  for (const permission of [
    null, {}, { ...access, role_name: 'write' }, { ...access, user: { id: 22 } },
  ]) assert.throws(() => checkApproval(run, reviewApi({ permission })))
  const environment = { ...production, protection_rules: [] }
  assert.throws(() => checkApproval(run, reviewApi({ environment })))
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
    const environment = { ...(name === 'production' ? production : {}), name, deployment_branch_policy:policy }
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

test('production preflight requires individual reviewers before requesting deployment', () => {
  const policies = { total_count: 1, branch_policies: [{ type: 'tag', name: 'v*.*.*' }] }
  const deployment_branch_policy = { custom_branch_policies: true, protected_branches: false }
  const check = changes => checkEnvironment('production', { ...production, deployment_branch_policy, ...changes }, policies)
  check({})
  assert.throws(() => check({ id: undefined }))
  const team = { type: 'Team', reviewer: { id: 21 } }
  for (const protection_rules of [
    undefined, [], [rule, rule], [{ type: 'branch_policy' }],
    ...[undefined, [], [team], [reviewer, team], [{ type: 'User' }], [{ type: 'User', reviewer: { id: 0 } }]]
      .map(reviewers => [{ ...rule, reviewers }]),
  ]) assert.throws(() => check({ protection_rules }))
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
