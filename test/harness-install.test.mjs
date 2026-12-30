import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { checkRuntime, installPlan, isolatedEnv, lifecycle, readArchive } from '../scripts/check-harness-install.mjs'

test('lifecycle probes start from a new home and never inherit credentials or a registry', () => {
  const root = join(tmpdir(), 'nextcue-test')
  const env = isolatedEnv(root)
  for (const key of ['HOME','DSH_HOME','TMPDIR','XDG_CONFIG_HOME','XDG_CACHE_HOME','XDG_DATA_HOME']) {
    assert.ok(env[key].startsWith(root + '/'), key)
  }
  assert.equal(env.DSH_TELEMETRY_DISABLED, '1')
  assert.equal(env.npm_config_ignore_scripts, 'true')
  assert.equal(env.npm_config_offline, 'true')
  assert.equal(env.npm_config_registry, 'http://127.0.0.1:1')
  assert.throws(() => isolatedEnv(root, 'https://registry.example.invalid'), /loopback/)
  const loopback = 'http://127.0.0.1:8181'
  assert.throws(() => isolatedEnv(root, loopback + '@example.invalid'), /loopback/)
  assert.equal(isolatedEnv(root, loopback).npm_config_registry, loopback)
  assert.ok(!Object.keys(env).some(key => /key|token|auth|cookie|password|proxy|NODE_OPTIONS/i.test(key)))
})

function archiveFactory(t) {
  const root = mkdtempSync(join(tmpdir(), 'nextcue-archives-'))
  t.after(() => rmSync(root, { recursive:true, force:true }))
  const files = ['package.json', 'cordis.patch.yml', 'lib/client/index.js', 'lib/host/index.js']
  for (const runtime of ['client', 'host']) {
    mkdirSync(join(root, 'package/lib', runtime), { recursive:true })
    writeFileSync(join(root, 'package/lib', runtime, 'index.js'), 'export default {}')
  }
  let id = 0
  return function pack(version = '0.1.0', overrides = {}, patch = 'dsh-nextcue') {
    const archive = join(root, 'test-' + ++id + '.tgz')
    const meta = {
      name:'@dsh-foundry/dsh-nextcue', version, author:'ai-zen-future',
      repository:{ url:'git+https://github.com/dsh-foundry/dsh-nextcue.git' },
      engines:{ dsh:'>=0.3.0-rc.5' }, dsh:{ bundle:{ patch:'./cordis.patch.yml' } },
      ...overrides,
    }
    writeFileSync(join(root, 'package/package.json'), JSON.stringify(meta))
    writeFileSync(join(root, 'package/cordis.patch.yml'), '- insert:\n    - id: ' + patch + '\n      name: ' + JSON.stringify(meta.name) + '\n')
    execFileSync('tar', ['-czf', archive, '-C', root, ...files.map(file => 'package/' + file)],
      { env:{ ...process.env, COPYFILE_DISABLE:'1' } })
    return archive
  }
}

test('invalid archives fail before launching any Harness process', async t => {
  const pack = archiveFactory(t)
  for (const [overrides, message] of [
    [{ name:'other' }, /identity/],
    [{ author:'other' }, /package source/],
    [{ private:true }, /distribution build/],
    [{ dependencies:{ unreviewed:'1.0.0' } }, /dependency/],
    [{ bundledDependencies:['unreviewed'] }, /dependency/],
    [{ scripts:{ prepare:'unexpected' } }, /hook/],
    [{ dsh:{} }, /missing dsh-nextcue bundle/],
  ]) await assert.rejects(lifecycle(pack('0.1.0', overrides)), message)
  assert.throws(() => readArchive(pack('0.1.0', {}, 'other')), /bundle identity/)
})

test('the candidate and prior must both come from the dsh-nextcue project', t => {
  const pack = archiveFactory(t)
  const target = pack('0.2.0')
  const source = 'git+https://github.com/dsh-foundry/dsh-nextcue.git'
  for (const url of [source.replace('dsh-foundry/', 'example/'), source.replace('dsh-nextcue.git', 'other.git')]) {
    const untrusted = pack('0.1.0', { repository:{ url } })
    assert.throws(() => installPlan(untrusted), /package source/)
    assert.throws(() => installPlan(target, '--prior', untrusted), /package source/)
  }
})

test('install plans use stable and beta channels and preserve the prior archive digest', t => {
  const pack = archiveFactory(t)
  const initial = pack('0.1.0')
  const fallback = installPlan(initial)
  assert.equal(fallback.pkg.channel, 'latest')
  assert.equal(fallback.report.simulatedPriorVersion, true)
  assert.equal(fallback.report.prior, undefined)
  const target = pack('0.2.0-beta.10')
  const prior = pack('0.2.0-beta.9')
  const plan = installPlan(target, '--prior', prior)
  assert.equal(plan.pkg.channel, 'next')
  assert.equal(plan.prior.channel, 'next')
  assert.equal(plan.prior.file, realpathSync(prior))
  assert.equal(plan.report.simulatedPriorVersion, false)
  assert.deepEqual(plan.report.prior, {
    version:'0.2.0-beta.9', sha256:createHash('sha256').update(readFileSync(prior)).digest('hex'),
  })
  assert.equal(installPlan(target, '--prior', initial).report.prior.version, '0.1.0')
  assert.equal(installPlan(pack('0.2.0'), '--prior', target).report.prior.version, '0.2.0-beta.10')
})

test('invalid arguments and out-of-order upgrades fail before starting Harness', async t => {
  const pack = archiveFactory(t)
  const target = pack('0.2.0-beta.9')
  const check = (path, message) => assert.rejects(lifecycle(target, '--prior', path), message)
  await assert.rejects(lifecycle(), /Usage/)
  await assert.rejects(lifecycle(target, target), /Usage/)
  await assert.rejects(lifecycle(target, '--prior'), /--prior/)
  await assert.rejects(lifecycle(target, '--prior', target, '--prior', target), /Usage/)
  await check(pack('0.1.0', { name:'other' }), /identity/)
  await check(pack('0.2.0-beta.08'), /X.Y.Z/)
  await check(pack('0.1.0', { engines:{ dsh:'0.3.0-rc.4' } }), /same Harness/)
  await check(target, /earlier/)
  await check(pack('0.2.0-beta.10'), /earlier/)
  await check(pack('0.2.0'), /earlier/)
  await assert.rejects(lifecycle(pack('0.1.0'), '--prior', target), /earlier/)
})

test('the actual runtime must satisfy both archives, even when their ranges overlap', t => {
  const pack = archiveFactory(t)
  const candidate = pack('0.2.0')
  const prior = pack('0.1.0', { engines:{ dsh:'0.3.0-rc.5' } })
  const plan = installPlan(candidate, '--prior', prior, '--offline', '--features',
    '--harness', join(tmpdir(), 'one'), '--harness', join(tmpdir(), 'two'))
  assert.equal(plan.clis.length, 2)
  assert.equal(plan.report.registry, null)
  assert.equal(plan.report.web, false)
  assert.equal(plan.values.features, true)
  checkRuntime('0.3.0-rc.5', plan)
  assert.throws(() => checkRuntime('0.4.0-rc.2', plan), /--prior does not support/)
  assert.throws(() => checkRuntime('0.3.0-rc.4', plan), /candidate does not support/)
  assert.throws(() => installPlan(candidate, '--harness', 'relative'), /absolute/)
  assert.throws(() => installPlan(pack('0.2.0', { engines:{ dsh:'*' } })), /Harness version/)
})

test('a matrix job cannot pass by running a different compatible CLI', t => {
  const candidate = archiveFactory(t)()
  const plan = installPlan(candidate, '--expect', '0.4.1-alpha.1')
  assert.equal(plan.report.web, true)
  assert.equal(plan.report.registry, 'loopback')
  checkRuntime('0.4.1-alpha.1', plan)
  assert.throws(() => checkRuntime('0.4.0-rc.2', plan), /matrix entry/)
  assert.throws(() => installPlan(candidate, '--expect', 'latest'), /Usage/)
})
