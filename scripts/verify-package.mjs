#!/usr/bin/env node
// Offline packaging gate for a trusted local checkout. It never publishes or
// starts a session. GitHub handles maintainer approval for stable releases.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { chmodSync, constants, copyFileSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, posix, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import vm from 'node:vm'
import { releaseChannel, packageName } from './versioning.mjs'
import { checkHarnessRange, updateCompatibility } from './harness-compat.mjs'

const root = fileURLToPath(new URL('../', import.meta.url))
const pluginId = 'dsh-nextcue'
export { packageName }
const repository = 'https://github.com/dsh-foundry/dsh-nextcue'
const hostFiles = [
  'candidates', 'closure', 'decision', 'decision-trace', 'engine', 'execution', 'harness', 'history',
  'index', 'intent', 'prediction', 'preferences', 'projection', 'safety',
]
const detail = { en: 'README.md', zh: 'README.zh-CN.md' }
const iconPath = 'assets/icon.svg'
const files = [
  'package.json', 'LICENSE', ...Object.values(detail), 'cordis.patch.yml', iconPath,
  'locale/en.json', 'locale/zh.json', 'lib/client/index.js', ...hostFiles.map(name => 'lib/host/' + name + '.js'),
].sort()
const digest = bytes => createHash('sha256').update(bytes).digest('hex')
const read = (dir, name) => readFileSync(join(dir, name), 'utf8')

// The allowlist is independent of npm's "files" rules. Also check actual
// members: npm forces README, LICENSE and some other files into an archive.
function checkMembers(names) {
  assert.ok(names.length === files.length && names.slice().sort().every((name, i) => name === files[i]),
    'unexpected, duplicate or missing package files')
}

export function checkMetadata(dir) {
  const meta = JSON.parse(read(dir, 'package.json'))
  assert.equal(meta.name, packageName, 'unexpected distribution package name')
  assert.equal(meta.private, undefined, 'remove the private flag from the distribution package')
  const tag = releaseChannel(meta.version)
  assert.deepEqual(meta.publishConfig, { access: 'public', tag }, 'unexpected npm publication settings')
  checkHarnessRange(meta.engines?.dsh)
  assert.equal(meta.author, 'ai-zen-future', 'unexpected package author')
  assert.deepEqual(meta.repository, { type: 'git', url: 'git+' + repository + '.git' }, 'invalid package repository')
  assert.equal(meta.homepage, repository, 'invalid package homepage')
  assert.deepEqual(meta.bugs, { url: repository + '/issues' }, 'invalid issue tracker')
  assert.ok(Array.isArray(meta.keywords) && meta.keywords.includes('dsh-plugin') && meta.keywords.includes('deepseek-harness'),
    'missing Harness keywords')
  assert.equal(meta.type, 'module')
  assert.equal(meta.license, 'MIT', 'MIT metadata required')
  const license = read(dir, 'LICENSE').replace(/\r\n/g, '\n').trim()
  assert.ok(digest(license) === '6c1ae578a2c5d976ea981b4c33f18cef3e39e22b8c1b37b7cafcc9e059acc94b', 'unexpected MIT license or copyright notice')
  assert.equal(meta.icon, iconPath, 'invalid package icon path')
  assert.deepEqual(meta.exports, {
    '.': './lib/host/index.js', './client': './lib/client/index.js',
    './locale/*.json': './locale/*.json', './icon': './' + iconPath,
  })
  assert.deepEqual(meta.dsh.bundle, { patch: './cordis.patch.yml' }, 'unexpected Harness bundle')
  assert.deepEqual(meta.dsh.client, {
    platform: 'web', immediately: true, inject: ['@deepseek-ai/dsh-client-ui-conversation'],
  })
  for (const field of ['dependencies', 'optionalDependencies', 'peerDependencies', 'bundledDependencies', 'bundleDependencies', 'bin']) {
    assert.equal(meta[field], undefined, 'unexpected package dependency or executable: ' + field)
  }
  for (const hook of ['preinstall', 'install', 'postinstall', 'preprepare', 'prepare', 'postprepare',
    'prepack', 'postpack', 'prepublish', 'prepublishOnly', 'publish', 'postpublish']) {
    assert.equal(meta.scripts?.[hook], undefined, 'unexpected lifecycle hook: ' + hook)
  }
  assert.match(read(dir, 'cordis.patch.yml'), /^-\s+insert:\s+-\s+id:\s+dsh-nextcue\s+name:\s+"@dsh-foundry\/dsh-nextcue"\s*$/u,
    'invalid Cordis package identity')
  assert.match(read(dir, iconPath), /^<svg\b/u)
  for (const [lang, path] of Object.entries(detail)) {
    const { meta: locale } = JSON.parse(read(dir, 'locale/' + lang + '.json'))
    assert.equal(locale.title, pluginId, 'invalid display name for ' + lang)
    assert.ok(locale.description?.trim(), 'missing ' + lang + ' description')
    assert.equal(locale.detail, path, 'invalid detail path for ' + lang)
    const doc = read(dir, path)
    assert.ok(doc === updateCompatibility(doc, lang, meta.engines.dsh), 'stale Harness compatibility in ' + path + ', run npm run docs:harness')
    assert.match(doc, lang === 'zh' ? /^## 快速开始$/mu : /^## Quick start$/mu)
    assert.ok(doc.includes('Tab') && doc.includes('Esc'), 'incomplete ' + lang + ' detail')
  }
  return meta
}

// The GitHub README uses HTML for sizing images and navigation.
function* documentLinks(body) {
  for (const [, target] of body.matchAll(/\]\(([^)]+)\)/gu)) yield target
  for (const [tag] of body.matchAll(/<(?:a|img)\b[^>]*>/giu)) {
    const attr = tag.match(/\s(?:href|src)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/iu)
    if (attr) yield attr[1] ?? attr[2] ?? attr[3]
  }
}

// Only common accidental leaks. This does not replace a source review.
// Never include the matching line in a CI error.
function checkContents(dir) {
  const absolute = /(?:\/(?:Users|home|private\/tmp|tmp|var\/folders)\/|[A-Z]:[\\/]Users[\\/]|file:\/\/)/iu
  const credential = /(?:-----BEGIN [A-Z ]*PRIVATE KEY-----|\b(?:sk-|ghp_|github_pat_|npm_)[\w-]{20,}|(?:_authToken|api[_-]?key)\s*[:=]\s*['"]?[A-Za-z0-9_-]{12,})/iu
  for (const file of files) {
    const body = read(dir, file)
    assert.ok(body.trim() && !body.includes('\0'), 'empty or binary member: ' + file)
    assert.ok(!absolute.test(body) && !credential.test(body), 'local path or credential in ' + file)
    if (!file.endsWith('.md')) continue
    for (const href of documentLinks(body)) {
      const relative = href.trim().split(/[?#]/u, 1)[0]
      if (!relative || /^https:\/\//iu.test(relative)) continue
      assert.ok(!posix.isAbsolute(relative) && files.includes(posix.join(posix.dirname(file), relative)),
        'unresolved local documentation link in ' + file)
    }
  }
}

// Load from the extracted archive, never from a working-copy import. This
// detects omitted local modules and a broken browser loader registration.
export async function smoke(dir) {
  const host = await import(pathToFileURL(join(dir, 'lib/host/index.js')))
  assert.equal(host.name, pluginId, 'host package identity mismatch')
  const services = new Map()
  let projection
  await host.apply({
    sessionProjections: { register(value) { projection = value; return {} } },
    provide: (key, service) => services.set(key, service),
  })
  assert.equal(projection.key, 'nextcue')
  const state = projection.init({ id:'pack-test', version:4, createdAt:1 })
  projection.stateSchema.parse(state)
  projection.wire.viewSchema.parse(projection.wire.view(state))
  const service = services.get('nextCueSuggestions')
  for (const method of ['start', 'poll', 'cancel']) assert.equal(typeof service?.[method], 'function')
  const registrations = []
  const window = { __ModuleLoader__: { load: entry => registrations.push(entry) } }
  vm.runInNewContext(read(dir, 'lib/client/index.js'), { window }, { timeout: 2000 })
  assert.equal(registrations.length, 1, 'invalid client loader registration')
  assert.equal(registrations[0].id, packageName, 'client loader must register the full npm package name')
  const client = registrations[0].factory(name => {
    assert.equal(name, 'react')
    return {}
  })
  assert.equal(client.name, host.name)
  const ids = []
  // Effects require browser APIs and are covered by the React DOM tests.
  client.apply({ effect() {}, slots:{
    inject: (_, register) => register(),
    register: ({ name, id }, component) => {
      assert.equal(typeof component, 'function')
      ids.push(name + '/' + id)
    },
  } })
  assert.deepEqual(ids.sort(), [
    'conversation.input.overlay/dsh-nextcue-ghost', 'conversation.input.right/dsh-nextcue-trigger',
    'conversation.input.overlay/dsh-nextcue-picker', 'conversation.composer.dock/dsh-nextcue-hint',
    'settings.section/nextcue', 'settings.section.icon/nextcue',
  ].sort(), 'unexpected plugin slots')
}

// npm preserves owner-only files as 0600. Normalize permissions in a separate
// staging directory without touching the developer's files or global umask.
function stage(source, temp) {
  const dir = mkdtempSync(join(temp, 'stage-'))
  for (const file of files) {
    const target = join(dir, file)
    mkdirSync(dirname(target), { recursive:true })
    copyFileSync(join(source, file), target, constants.COPYFILE_EXCL)
    chmodSync(target, 0o644)
  }
  return dir
}

function pack(source, temp, version, dryRun = false) {
  const destination = mkdtempSync(join(temp, 'build-'))
  // Local cache avoids writes to the user's default npm cache. npm may add
  // unrelated warnings to stderr, so parse only its JSON stdout.
  const stdout = execFileSync('npm', [
    'pack', ...(dryRun ? ['--dry-run'] : []), '--ignore-scripts', '--offline', '--json', '--no-update-notifier',
    '--cache', join(destination, 'cache'), '--pack-destination', destination,
  ], { cwd:source, encoding:'utf8', timeout:30000, stdio:['ignore', 'pipe', 'pipe'] })
  // npm 11 emits an array. npm 12 keys each result by package name.
  const result = JSON.parse(stdout)
  const output = Array.isArray(result) ? result : Object.values(result)
  assert.equal(output.length, 1, 'expected one package')
  const [bundle] = output
  assert.equal(bundle.name, packageName)
  assert.equal(bundle.version, version)
  assert.equal(bundle.filename, 'dsh-foundry-dsh-nextcue-' + version + '.tgz')
  checkMembers(bundle.files.map(file => file.path))
  if (dryRun) return
  const archive = join(destination, bundle.filename)
  const bytes = readFileSync(archive)
  assert.equal(bytes.length, bundle.size)
  assert.equal('sha512-' + createHash('sha512').update(bytes).digest('base64'), bundle.integrity)
  // Preserve existing GitHub asset URLs independently of npm pack naming.
  return { archive, filename:pluginId + '-' + version + '.tgz', sha256:digest(bytes), size:bytes.length }
}

export async function verifyPackage({ source=root, output, singlePack=false } = {}) {
  const dir = realpathSync(source)
  const temp = mkdtempSync(join(tmpdir(), 'dsh-nextcue-pack-'))
  try {
    for (const file of files) {
      const path = join(dir, file)
      assert.ok(lstatSync(path).isFile() && realpathSync(path) === path, 'not a regular source file: ' + file)
    }
    checkContents(dir)
    const { name, version } = checkMetadata(dir)
    // Validate the original npm file selection before staging. An extra
    // wildcard match must fail even though it is absent from the allowlist.
    pack(dir, temp, version, true)
    const first = pack(stage(dir, temp), temp, version)
    // Actions runs the reproducibility test separately before creating its
    // shared candidate. Keep every check on that candidate's actual bytes.
    if (!singlePack) {
      const again = pack(stage(dir, temp), temp, version)
      assert.equal(first.sha256, again.sha256, 'repacked archive digest changed')
    }
    const list = flags => execFileSync('tar', [flags, first.archive], { encoding:'utf8' }).trimEnd().split('\n')
    checkMembers(list('-tzf').map(path => {
      assert.ok(path.startsWith('package/'), 'unexpected tar prefix')
      return path.slice('package/'.length)
    }))
    assert.ok(list('-tvzf').every(entry => entry.startsWith('-rw-r--r--')), 'unexpected tar member type or permissions')
    execFileSync('tar', ['-xzf', first.archive, '-C', temp])
    const extracted = join(temp, 'package')
    checkContents(extracted)
    assert.equal(checkMetadata(extracted).version, version)
    for (const file of files) {
      const bytes = readFileSync(join(extracted, file))
      assert.ok(bytes.equals(readFileSync(join(dir, file))), 'archive/source mismatch: ' + file)
    }
    await smoke(extracted)
    const parent = output ? resolve(output) : join(dir, 'dist')
    mkdirSync(parent, { recursive:true, mode:0o700 })
    const destination = output ? parent : mkdtempSync(join(parent, 'package-' + version + '-'))
    const archive = join(destination, first.filename)
    copyFileSync(first.archive, archive, constants.COPYFILE_EXCL)
    return { ok:true, name, version, archive, sha256:first.sha256, size:first.size, files:files.length,
      reproducible:singlePack ? null : true, entriesLoaded:true, published:false, productionPass:false }
  } finally {
    rmSync(temp, { recursive:true, force:true })
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    assert.ok(process.argv.length <= 3, 'Usage: npm run verify:package -- [directory]')
    console.log(JSON.stringify(await verifyPackage({ output:process.argv[2] }), null, 2))
  } catch (error) {
    console.error(JSON.stringify({ ok:false, productionPass:false, error:error.message }))
    process.exitCode = 1
  }
}
