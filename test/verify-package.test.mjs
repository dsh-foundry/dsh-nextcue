import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdirSync, chmodSync, cpSync, lstatSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { verifyPackage } from '../scripts/verify-package.mjs'

const root = fileURLToPath(new URL('../', import.meta.url))
function work(t) {
  const temp = mkdtempSync(join(tmpdir(), 'nextcue-pack-test-'))
  t.after(() => rmSync(temp, { recursive:true, force:true }))
  return temp
}
function fixture(t) {
  const source = work(t)
  const output = join(source, 'output')
  for (const item of ['package.json', 'LICENSE', 'cordis.patch.yml', 'README.md', 'README.zh-CN.md', 'assets/icon.svg', 'lib', 'locale']) {
    cpSync(join(root, item), join(source, item), { recursive:true })
  }
  return { source, output }
}

test('real package is reproducible and both entries load from the extracted tarball', async t => {
  const output = work(t)
  const report = await verifyPackage({ output })
  const meta = JSON.parse(readFileSync(join(root, 'package.json')))
  assert.equal(report.name, '@dsh-foundry/dsh-nextcue')
  assert.equal(report.version, meta.version)
  assert.equal(report.reproducible, true)
  assert.equal(report.entriesLoaded, true)
  assert.equal(report.productionPass, false)
  assert.equal(report.published, false)
  assert.equal(report.archive, join(output, 'dsh-nextcue-' + meta.version + '.tgz'))
  assert.equal(createHash('sha256').update(readFileSync(report.archive)).digest('hex'), report.sha256)
  const keep = 'already present'
  writeFileSync(report.archive, keep)
  await assert.rejects(verifyPackage({ output }), { code: 'EEXIST' })
  assert.equal(readFileSync(report.archive, 'utf8'), keep)
})

test('source modes do not affect archive identity or change during packaging', async t => {
  const opts = fixture(t)
  const readme = join(opts.source, 'README.md')
  const client = join(opts.source, 'lib/client/index.js')
  chmodSync(readme, 0o644)
  const normal = await verifyPackage(opts)
  chmodSync(readme, 0o600)
  chmodSync(client, 0o755)
  const restricted = await verifyPackage({ source:opts.source, output:work(t) })
  assert.equal(restricted.sha256, normal.sha256)
  const shared = await verifyPackage({ source:opts.source, output:work(t), singlePack:true })
  assert.equal(shared.sha256, normal.sha256)
  assert.equal(lstatSync(readme).mode & 0o777, 0o600)
  assert.equal(lstatSync(client).mode & 0o777, 0o755)
})

test('a beta package can be verified on the next channel', async t => {
  const opts = fixture(t)
  const manifest = join(opts.source, 'package.json')
  const meta = JSON.parse(readFileSync(manifest))
  meta.version = '0.2.0-beta.1'
  meta.publishConfig.tag = 'next'
  writeFileSync(manifest, JSON.stringify(meta))
  const report = await verifyPackage(opts)
  assert.equal(report.archive, join(opts.output, 'dsh-nextcue-0.2.0-beta.1.tgz'))
  assert.equal(report.published, false)
})

test('only the matching npm channel, package owner and tested Harness target are accepted', async t => {
  const opts = fixture(t)
  const manifest = join(opts.source, 'package.json')
  const meta = JSON.parse(readFileSync(manifest))
  for (const [patch, expected] of [
    [{ name: 'other-package' }, /distribution package name/],
    [{ private: true }, /private flag/],
    [{ version: '0.2.0-beta.01' }, /X.Y.Z/],
    [{ version: '0.2.0-rc.1', publishConfig: { access: 'public', tag: 'next' } }, /X.Y.Z/],
    [{ version: '0.2.0-beta.1', publishConfig: { access: 'public', tag: 'latest' } }, /npm publication/],
    [{ version: '0.1.0', publishConfig: { access: 'public', tag: 'next' } }, /npm publication/],
    [{ publishConfig: { access: 'public' } }, /npm publication/],
    [{ publishConfig: { ...meta.publishConfig, registry: 'https://other.invalid/' } }, /npm publication/],
    [{ engines: {} }, /Harness version/],
    [{ engines: { dsh: '*' } }, /Harness version/],
    [{ author: 'unknown' }, /package author/],
    [{ repository: { ...meta.repository, url: meta.repository.url.replace('dsh-nextcue.git', 'other.git') } }, /package repository/],
    [{ homepage: 'https://other.invalid' }, /package homepage/],
    [{ bugs: {} }, /issue tracker/],
    [{ keywords: [] }, /Harness keywords/],
    [{ icon: 'icon.svg' }, /package icon path/],
    [{ dsh: { ...meta.dsh, bundle: { patch: './missing.yml' } } }, /Harness bundle/],
    [{ dependencies: { react: '18' } }, /unexpected package dependency/],
    [{ peerDependencies: { '@deepseek-ai/dsh': '*' } }, /unexpected package dependency/],
  ]) {
    writeFileSync(manifest, JSON.stringify({ ...meta, ...patch }))
    await assert.rejects(verifyPackage(opts), expected)
  }
})

test('install and publish lifecycle hooks cannot enter the verified archive', async t => {
  const opts = fixture(t)
  const manifest = join(opts.source, 'package.json')
  const meta = JSON.parse(readFileSync(manifest))
  for (const hook of ['postinstall', 'prepare', 'prepack', 'prepublishOnly', 'publish', 'postpublish']) {
    writeFileSync(manifest, JSON.stringify({ ...meta, scripts: { ...meta.scripts, [hook]: 'exit 1' } }))
    await assert.rejects(verifyPackage(opts), /unexpected lifecycle hook/)
  }
})

test('the Cordis patch cannot alias another plugin on install or removal', async t => {
  const opts = fixture(t)
  const file = join(opts.source, 'cordis.patch.yml')
  const original = readFileSync(file, 'utf8')
  for (const line of ['id: dsh-nextcue', 'name: "@dsh-foundry/dsh-nextcue"']) {
    writeFileSync(file, original.replace(line, line.replace('dsh-nextcue', 'other-plugin')))
    await assert.rejects(verifyPackage(opts), /invalid Cordis package identity/)
  }
})

test('missing runtime, symlinks and invalid locale metadata fail before packaging', async t => {
  const fixture1 = fixture(t)
  const engine = join(fixture1.source, 'lib/host/engine.js')
  rmSync(engine)
  await assert.rejects(verifyPackage(fixture1), { code:'ENOENT' })
  symlinkSync('index.js', engine)
  await assert.rejects(verifyPackage(fixture1), /not a regular source file/)
  const fixture2 = fixture(t)
  const locale = join(fixture2.source, 'locale/zh.json')
  const metadata = JSON.parse(readFileSync(locale))
  metadata.meta.title = 'other display name'
  writeFileSync(locale, JSON.stringify(metadata))
  await assert.rejects(verifyPackage(fixture2), /invalid display name for zh/)
  const fixture3 = fixture(t)
  writeFileSync(join(fixture3.source, 'locale/en.json'), JSON.stringify({meta:{
    title:'dsh-nextcue', description:'dsh-nextcue plugin', detail:'README.zh-CN.md',
  }}))
  await assert.rejects(verifyPackage(fixture3), /invalid detail path for en/)
})

test('an unreviewed extra runtime file is blocked even if the wildcard allows it', async t => {
  const opts = fixture(t)
  writeFileSync(join(opts.source, 'lib/host/unreviewed.js'), 'export default 1')
  await assert.rejects(verifyPackage(opts), /unexpected, duplicate or missing package files/)
  await assert.rejects(verifyPackage({ ...opts, singlePack:true }), /unexpected, duplicate or missing package files/)
})

test('broken client registration blocks the built package', async t => {
  const opts = fixture(t)
  const file = join(opts.source, 'lib/client/index.js')
  writeFileSync(file, 'window.__ModuleLoader__.load({ id: "dsh-nextcue" })')
  await assert.rejects(verifyPackage(opts), /full npm package name/)
  writeFileSync(file, 'void 0')
  await assert.rejects(verifyPackage(opts), /client loader registration/)
  await assert.rejects(verifyPackage({ ...opts, singlePack:true }), /client loader registration/)
})

test('only the runtime icon from assets enters the npm package', async t => {
  const opts = fixture(t)
  const assets = join(opts.source, 'assets/screenshots')
  mkdirSync(assets, { recursive:true })
  writeFileSync(join(assets, 'directions.png'), 'not part of the runtime')
  await verifyPackage(opts)
  const manifest = join(opts.source, 'package.json')
  const meta = JSON.parse(readFileSync(manifest))
  meta.files.push('assets/')
  writeFileSync(manifest, JSON.stringify(meta))
  await assert.rejects(verifyPackage(opts), /unexpected, duplicate or missing package files/)
})

test('HTML links and images resolve relative to each document inside the archive', async t => {
  const opts = fixture(t)
  for (const [file, markup] of [
    ['README.md', '<img width="960" src="resources/DO_NOT_PRINT.svg" />'],
    ['README.zh-CN.md', '<img src="resources/DO_NOT_PRINT.png" />'],
    ['README.md', "<a href='../DO_NOT_PRINT.md#install'>中文</a>"],
    ['README.zh-CN.md', '<img src=resources/architecture.svg>'],
    ['README.md', '<a href="/README.md">Root</a>'],
  ]) {
    const path = join(opts.source, file)
    const original = readFileSync(path)
    writeFileSync(path, original + '\n' + markup)
    await assert.rejects(verifyPackage(opts), error => {
      assert.match(error.message, /unresolved local documentation link/)
      assert.doesNotMatch(error.message, /DO_NOT_PRINT/)
      return true
    })
    writeFileSync(path, original)
  }
})

test('local paths, credential-shaped strings and missing document links fail without echoing contents', async t => {
  const opts = fixture(t)
  const path = join(opts.source, 'README.zh-CN.md')
  const original = readFileSync(path, 'utf8')
  for (const note of ['/Users/DO_NOT_PRINT/test', 'sk-DO_NOT_PRINT00000000000', '[See](DO_NOT_PRINT.md)']) {
    writeFileSync(path, original + '\n' + note)
    await assert.rejects(verifyPackage(opts), e => {
      assert.match(e.message, /local path or credential|unresolved local documentation link/)
      assert.doesNotMatch(e.message, /DO_NOT_PRINT/)
      return true
    })
  }
})

test('the archive must preserve the MIT grant, notice and disclaimer', async t => {
  const opts = fixture(t)
  const manifest = join(opts.source, 'package.json')
  const meta = JSON.parse(readFileSync(manifest))
  writeFileSync(manifest, JSON.stringify({ ...meta, license: 'UNLICENSED' }))
  await assert.rejects(verifyPackage(opts), /MIT metadata/)
  writeFileSync(manifest, JSON.stringify(meta))
  const license = join(opts.source, 'LICENSE')
  writeFileSync(license, 'MIT License')
  await assert.rejects(verifyPackage(opts), /unexpected MIT license/)
  rmSync(license)
  await assert.rejects(verifyPackage(opts), { code: 'ENOENT' })
})
