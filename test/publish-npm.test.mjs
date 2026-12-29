import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { checkRegistry, npmPlan } from '../scripts/publish-npm.mjs'

const meta = JSON.parse(readFileSync(new URL('../package.json', import.meta.url)))
const env = {
  OPERATION: 'stable', GITHUB_EVENT_NAME: 'workflow_dispatch', NEXTCUE_NPM_PACKAGE: '@dsh-foundry/dsh-nextcue',
  RELEASE_TAG: 'v1.2.4', FILE: 'dsh-nextcue-1.2.4.tgz',
}
const plan = npmPlan(env, meta)
const bytes = Buffer.from('tested archive')
const integrity = 'sha512-' + createHash('sha512').update(bytes).digest('base64')
const before = { name: plan.name, repository: meta.repository, 'dist-tags': { latest: '1.2.3' }, versions: {} }
const after = { ...before, 'dist-tags': { latest: plan.version }, versions: { [plan.version]: { dist: { integrity } } } }
const reply = doc => async url => {
  assert.equal(url, 'https://registry.npmjs.org/@dsh-foundry%2fdsh-nextcue')
  return { ok: true, json: async () => doc }
}

test('only explicitly enabled stable dispatches may use the tested archive', () => {
  assert.equal(plan.version, '1.2.4')
  for (const invalid of [
    { OPERATION: 'beta' }, { OPERATION: 'dry-run' }, { GITHUB_EVENT_NAME: 'push' },
    { NEXTCUE_NPM_PACKAGE: 'dsh-nextcue' }, { NEXTCUE_NPM_PACKAGE: undefined }, { NEXTCUE_NPM_PACKAGE: 'other' }, { FILE: 'other.tgz' },
    { RELEASE_TAG: 'v1.2.4-beta.1', FILE: 'dsh-nextcue-1.2.4-beta.1.tgz' },
  ]) assert.throws(() => npmPlan({ ...env, ...invalid }, meta))
})

test('an identical release is idempotent and delayed registry reads do not republish', async () => {
  assert.equal(await checkRegistry(plan, bytes, false, reply(before)), 'ready')
  assert.equal(await checkRegistry(plan, bytes, false, reply(after)), 'published')
  let waits = 0
  const read = url => reply(waits ? after : before)(url)
  assert.equal(await checkRegistry(plan, bytes, true, read, async () => { waits++ }), 'published')
  assert.equal(waits, 1)
  await assert.rejects(checkRegistry(plan, bytes, true, reply(before), async () => {}), /not confirmed/)
})

test('missing packages, changed repositories, stale tags and conflicting archives stop publication', async () => {
  await assert.rejects(checkRegistry(plan, bytes, false, async () => ({ ok: false, status: 404 })), /404/)
  await assert.rejects(checkRegistry(plan, bytes, false, reply({ ...before, repository: {} })), /repository/)
  await assert.rejects(checkRegistry(plan, bytes, false, reply({ ...before, 'dist-tags': { latest: '2.0.0' } })), /backwards/)
  await assert.rejects(checkRegistry(plan, Buffer.from('modified'), false, reply(after)), /different bytes/)
})
