import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { gzipSync } from 'node:zlib'
import { checkAssets, notes, publishRelease } from '../scripts/publish-github.mjs'
import { manifest } from '../scripts/release-flow.mjs'
import { releasePlan } from '../scripts/release.mjs'

const meta = JSON.parse(readFileSync(new URL('../package.json', import.meta.url)))
const sha = bytes => createHash('sha256').update(bytes).digest('hex')
const stable = 'dsh-nextcue.tgz'
const target = 'b'.repeat(40)

function fixture(t, tag = 'v1.2.3') {
  const root = mkdtempSync(join(tmpdir(), 'nextcue-publish-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const dir = join(root, 'release')
  mkdirSync(dir)
  const plan = releasePlan(manifest(meta, tag), tag)
  const bytes = gzipSync('tested build ' + tag)
  const env = { RUNNER_TEMP: root, BUILD_SHA256: sha(bytes), FILE: plan.filename, RELEASE_TAG: tag,
    SOURCE_SHA: 'a'.repeat(40), GITHUB_RUN_ID: '42' }
  const checksum = name => sha(bytes) + '  ' + name + '\n'
  writeFileSync(join(dir, plan.filename), bytes)
  writeFileSync(join(dir, plan.filename + '.sha256'), checksum(plan.filename))
  const args = []
  let release
  const api = path => {
    if (path === 'releases?per_page=100') return release ? [release] : []
    assert.equal(path, 'releases/tags/' + tag)
    return release
  }
  function run(command, argv, options) {
    assert.equal(command, 'gh')
    assert.equal(options.cwd, dir)
    assert.deepEqual(argv.slice(0, 3), ['release', 'create', tag])
    assert.ok(argv.includes('--verify-tag'))
    assert.equal(argv[argv.indexOf('--target') + 1], target)
    args.push(argv)
    const files = argv.slice(3, argv.indexOf('--repo'))
    release = { tag_name: tag, draft: false, immutable: true, prerelease: argv.includes('--prerelease'),
      assets: files.map(name => ({ name, state: 'uploaded', digest: 'sha256:' + sha(readFileSync(join(dir, name))) })) }
  }
  const publish = (reserve = () => target) => publishRelease(env, plan, api, reserve, run)
  return { publish, plan, env, args, dir, bytes, checksum }
}

test('stable publishes one verified build with independently usable names and checksum files', t => {
  const { publish, plan, env, args, dir, bytes, checksum } = fixture(t)
  const release = publish()
  const names = [plan.filename, plan.filename + '.sha256', stable, stable + '.sha256']
  assert.deepEqual(release.assets.map(a => a.name), names)
  assert.ok(args[0].includes('--latest'))
  assert.equal(release.prerelease, false)
  for (const name of [plan.filename, stable]) {
    assert.deepEqual(readFileSync(join(dir, name)), bytes)
    assert.equal(readFileSync(join(dir, name + '.sha256'), 'utf8'), checksum(name))
  }
  assert.deepEqual(publish(), release)
  assert.equal(args.length, 1)
  // The subsequent npm job has only the original pair downloaded from CI.
  rmSync(join(dir, stable))
  rmSync(join(dir, stable + '.sha256'))
  checkAssets(release, plan, dir, env.BUILD_SHA256)
  assert.ok(!existsSync(join(dir, stable)))
  const body = notes(env, meta, '', [])
  const base = 'https://github.com/dsh-foundry/dsh-nextcue/releases/'
  for (const suffix of ['', '.sha256']) {
    assert.ok(body.includes(base + 'latest/download/' + stable + suffix + ')'))
    assert.ok(body.includes(base + 'download/' + plan.tag + '/' + plan.filename + suffix + ')'))
  }
  assert.ok(body.includes('/commit/' + env.SOURCE_SHA + ')') && !body.includes('/commit/' + target))
})

test('beta never creates, uploads, advertises or accepts a stable alias', t => {
  const { publish, plan, env, args, dir } = fixture(t, 'v1.2.3-beta.4')
  const release = publish()
  assert.equal(release.prerelease, true)
  assert.ok(args[0].includes('--latest=false') && !args[0].includes('--latest'))
  assert.deepEqual(release.assets.map(a => a.name), [plan.filename, plan.filename + '.sha256'])
  assert.ok(!existsSync(join(dir, stable)) && !existsSync(join(dir, stable + '.sha256')))
  const body = notes(env, meta, '', [])
  assert.ok(body.includes(plan.filename) && !body.includes(stable) && !body.includes('latest/download'))
  release.assets.push({ ...release.assets[0], name: stable })
  assert.throws(() => publish(), /unexpected release assets/)
  assert.equal(args.length, 1)
})

test('retries reject missing, duplicate, incomplete or corrupt uploads without editing the release', t => {
  const { publish, plan, args, dir } = fixture(t)
  const release = publish()
  for (const asset of release.assets) {
    const replace = changes => release.assets.map(a => a === asset ? { ...a, ...changes } : a)
    for (const assets of [
      release.assets.filter(a => a !== asset), replace({ state: 'new' }), replace({ digest: 'sha256:' + '0'.repeat(64) }),
    ]) assert.throws(() => checkAssets({ ...release, assets }, plan, dir))
  }
  release.assets[3] = { ...release.assets[1] }
  assert.throws(() => publish(), /unexpected release assets/)
  assert.equal(args.length, 1)
})

test('a changed source or conflicting alias fails before tag reservation and cannot be overwritten', t => {
  for (const name of ['dsh-nextcue-1.2.3.tgz', 'dsh-nextcue-1.2.3.tgz.sha256', stable, stable + '.sha256']) {
    const { publish, dir, args } = fixture(t)
    const path = join(dir, name)
    writeFileSync(path, 'changed')
    let reservations = 0
    assert.throws(() => publish(() => { reservations++; return target }), /archive differs|checksum mismatch|conflicting/)
    assert.equal(reservations, 0)
    assert.equal(args.length, 0)
    assert.equal(readFileSync(path, 'utf8'), 'changed')
  }
})

test('a missing tag commit never falls back to the source commit', t => {
  const { publish, args } = fixture(t)
  assert.throws(() => publish(() => undefined), /verified tag commit/)
  assert.equal(args.length, 0)
})

test('files changed during tag reservation cannot enter an immutable release', t => {
  const { publish, args, dir } = fixture(t)
  assert.throws(() => publish(() => {
    writeFileSync(join(dir, stable), 'changed during reservation')
    return target
  }), /release asset changed/)
  assert.equal(args.length, 0)
})
