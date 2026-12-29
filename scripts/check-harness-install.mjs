#!/usr/bin/env node
// Exercise trusted, already verified dsh-nextcue tarballs in disposable Harness profiles.
// No owner profile, API keys, external package registry or browser is needed.
import assert from 'node:assert/strict'
import { execFile, execFileSync, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { once } from 'node:events'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { dirname, isAbsolute, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { parseArgs, promisify } from 'node:util'
import { isEarlier, releaseChannel } from './versioning.mjs'

const run = promisify(execFile)
const cli = process.env.DSH_EXECUTABLE || '/Applications/DeepSeek Harness.app/Contents/Resources/runtime/cli/bin/dsh'
const id = 'dsh-nextcue'
const candidate = '@dsh-foundry/dsh-nextcue'
const repository = 'git+https://github.com/dsh-foundry/dsh-nextcue.git'
const sha = (buffer, algorithm = 'sha256', encoding = 'hex') => createHash(algorithm).update(buffer).digest(encoding)
const json = file => JSON.parse(readFileSync(file, 'utf8'))

export function readArchive(path) {
  const file = realpathSync(path)
  const lines = flag => execFileSync('tar', [flag, file], { encoding:'utf8' }).trimEnd().split('\n')
  const files = lines('-tzf')
  assert.ok(files.every(entry => /^package\/[a-zA-Z0-9_./-]+$/.test(entry)
    && !entry.split('/').some(segment => !segment || segment === '.' || segment === '..')), 'invalid file path')
  assert.equal(new Set(files).size, files.length, 'duplicate archive member')
  assert.ok(lines('-tvzf').every(entry => entry.startsWith('-')), 'non-regular tar member')
  const read = member => execFileSync('tar', ['-xOzf', file, 'package/' + member])
  const meta = JSON.parse(read('package.json'))
  assert.equal(meta.name, candidate, 'unexpected package identity')
  const channel = releaseChannel(meta.version)
  for (const key of ['dependencies', 'optionalDependencies', 'peerDependencies', 'bundledDependencies', 'bundleDependencies', 'bin']) assert.ok(!meta[key], 'unexpected dependency or binary')
  for (const key of ['preinstall', 'install', 'postinstall', 'prepare']) assert.ok(!meta.scripts?.[key], 'unexpected package hook')
  assert.equal(meta.dsh?.bundle?.patch, './cordis.patch.yml', 'missing dsh-nextcue bundle')
  assert.equal(meta.private, undefined, 'candidate must be a distribution build')
  assert.ok(meta.author === 'ai-zen-future' && meta.repository?.url === repository, 'unexpected package source')
  const patch = read('cordis.patch.yml').toString('utf8').replace(/\s+/gu, ' ').trim()
  assert.ok(patch === '- insert: - id: ' + id + ' name: ' + JSON.stringify(meta.name), 'unexpected bundle identity')
  const client = read('lib/client/index.js')
  const host = read('lib/host/index.js')
  return { file, meta, channel, client, host, sha256:sha(readFileSync(file)) }
}

// Use a metadata-only fixture when no verified earlier archive is supplied.
function olderFixture(root, archive) {
  execFileSync('tar', ['-xzf', archive.file, '-C', root])
  const meta = { ...archive.meta, version:'0.0.0-install-fixture.0', private:true }
  writeFileSync(join(root, 'package/package.json'), JSON.stringify(meta))
  const file = join(root, 'fixture.tgz')
  execFileSync('tar', ['-czf', file, '-C', root, 'package'], { env:{ ...process.env, COPYFILE_DISABLE:'1' } })
  return { ...archive, meta, file, channel:undefined, sha256:sha(readFileSync(file)) }
}

// Local npm protocol only. The candidate is served byte-for-byte.
async function withRegistry(packages, check) {
  const bodies = new Map()
  const fetched = new Set()
  const metadata = { name:candidate, versions:{}, 'dist-tags':{}, time:{} }
  const metadataPath = '/' + candidate
  const server = createServer((req, res) => {
    if (req.method === 'GET' && req.url.replace(/%2f/iu, '/') === metadataPath) {
      res.writeHead(200, { 'Content-Type':'application/json' }).end(JSON.stringify(metadata))
    } else if (req.method === 'GET' && bodies.has(req.url)) {
      fetched.add(req.url)
      res.writeHead(200, { 'Content-Type':'application/octet-stream' }).end(bodies.get(req.url))
    } else res.writeHead(404).end()
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  try {
    const origin = 'http://127.0.0.1:' + server.address().port
    for (const pkg of packages) {
      const { version } = pkg.meta
      const path = '/' + candidate + '/-/' + id + '-' + version + '.tgz'
      const bytes = readFileSync(pkg.file)
      assert.equal(sha(bytes), pkg.sha256, 'archive changed before registry verification')
      const dist = { tarball:origin + path, integrity:'sha512-' + sha(bytes, 'sha512', 'base64') }
      bodies.set(path, bytes)
      metadata.versions[version] = { ...pkg.meta, dist }
      metadata.time[version] = '2000-01-01T00:00:00Z'
      if (pkg.channel) metadata['dist-tags'][pkg.channel] = version
    }
    await check(origin)
    assert.equal(fetched.size, packages.length, 'expected a clean download of each package')
  } finally {
    server.close()
    server.closeAllConnections()
  }
}

export function isolatedEnv(root, registry) {
  if (registry !== undefined) assert.match(registry, /^http:\/\/127\.0\.0\.1:\d+$/, 'only a loopback registry is allowed')
  const home = join(root, 'home')
  return {
    HOME:home, DSH_HOME:join(root, 'dsh'), TMPDIR:join(root, 'tmp'),
    XDG_CONFIG_HOME:join(home, '.config'), XDG_CACHE_HOME:join(home, '.cache'), XDG_DATA_HOME:join(home, '.local/share'),
    PATH:[dirname(cli), dirname(process.execPath), '/usr/bin', '/bin', '/usr/sbin'].join(':'), LANG:'en_US.UTF-8', SHELL:'/bin/sh',
    DSH_TELEMETRY_DISABLED:'1', DO_NOT_TRACK:'1', CI:'1', npm_config_ignore_scripts:'true',
    npm_config_registry:registry || 'http://127.0.0.1:1', npm_config_offline:registry ? 'false' : 'true',
  }
}

async function inspectWeb(url, current) {
  const get = (address, cookie = '') => fetch(address, { redirect:'manual', headers:{ cookie }, signal:AbortSignal.timeout(5000) })
  const first = await get(url)
  const cookie = first.headers.getSetCookie().map(line => line.split(';')[0]).join('; ')
  const page = first.status === 303 ? await get(url.origin, cookie) : first
  assert.equal(page.status, 200, 'Harness Web startup failed')
  const html = await page.text()
  const matches = [...html.matchAll(new RegExp('"id":"' + candidate + '","url":"([^"]+)"', 'g'))]
  assert.equal(matches.length, current ? 1 : 0, 'unexpected Web module count for ' + candidate)
  if (!current) return
  const asset = new URL(matches[0][1], url.origin)
  assert.equal(asset.origin, url.origin)
  const response = await get(asset, cookie)
  assert.equal(response.status, 200, 'client module unavailable')
  assert.ok((await response.text()).startsWith(current.client.toString('utf8')), 'served script differs from archive')
}

// The startup URL contains a short-lived secret. Never print it or the logs.
async function boot(options, active) {
  const child = spawn(cli, ['--profile', 'web', '--host', '127.0.0.1', '--port', '0', '--no-open'], {
    ...options, stdio:['ignore','pipe','pipe'],
  })
  const exit = once(child, 'close')
  let deadline, inspected = false
  try {
    const ready = new Promise((resolve, reject) => {
      deadline = setTimeout(() => reject(new Error('Harness Web startup timed out')), 20000)
      for (const stream of [child.stdout, child.stderr]) {
        let output = ''
        stream.on('data', data => {
          output = (output + data).slice(-8192)
          const match = /dsh web: (http:\/\/127\.0\.0\.1:\d+\/\?token=\S+)\s/.exec(output)
          if (match) resolve(new URL(match[1]))
        })
      }
    })
    const url = await Promise.race([ready, exit.then(() => { throw new Error('Harness Web exited during startup') })])
    await inspectWeb(url, active)
    inspected = true
  } finally {
    clearTimeout(deadline)
    child.kill('SIGTERM')
    const timeout = setTimeout(() => child.kill('SIGKILL'), 10000)
    try {
      const [code] = await exit
      // Preserve a startup or inspection error if the process already exited.
      if (inspected) assert.equal(code, 0, 'Harness Web did not shut down cleanly')
    } finally { clearTimeout(timeout) }
  }
}

async function profile(root, report, registry) {
  const env = isolatedEnv(root, registry)
  for (const dir of [env.HOME, env.TMPDIR, env.DSH_HOME]) mkdirSync(dir, { recursive:true })
  const options = { cwd:root, env }
  const command = async (...args) => {
    try { return (await run(cli, args, { ...options, timeout:30000 })).stdout }
    catch (error) { throw new Error('Harness command failed (' + args.slice(0,4).join(' ') + '), status ' + error.code) }
  }
  const plugin = (...args) => command('plugin', '--profile', 'web', ...args)
  const dir = join(env.DSH_HOME, 'profiles/web')
  const entry = join(dir, 'cordis.patch.yml')
  const version = (await command('--version')).trim()
  if (report.harness) assert.equal(version, report.harness, 'Harness version changed during verification')
  report.harness = version
  async function verify(stage, installed, enabled = true) {
    const present = Boolean(installed)
    const [listed] = JSON.parse(await plugin('list', '--depth', '0', '--json'))
    const profile = json(join(dir, 'package.json'))
    const unquote = text => text.replaceAll(JSON.stringify(candidate), candidate).replaceAll("'" + candidate + "'", candidate)
    const config = unquote(await command('--profile', 'web', '--dump-config'))
    assert.deepEqual(profile.dsh.profile.bundles.filter(name => name === candidate), present ? [candidate] : [])
    const path = join(dir, 'node_modules', candidate)
    assert.equal(Boolean(listed.dependencies?.[candidate]), present)
    assert.equal(Boolean(profile.dependencies?.[candidate]), present)
    assert.equal(existsSync(path), present)
    if (!present) {
      assert.ok(!config.includes('\n- id: ' + id + '\n'), 'stale plugin configuration')
      assert.ok(!unquote(readFileSync(join(dir, 'pnpm-lock.yaml'), 'utf8')).includes('  ' + candidate + ':'), 'stale lockfile dependency')
    } else {
      assert.equal(listed.dependencies[candidate].version, installed.meta.version)
      assert.ok(realpathSync(path).startsWith(dir + '/node_modules/'), 'expected an installation, not a source link')
      assert.ok(readFileSync(join(path, 'lib/client/index.js')).equals(installed.client))
      assert.ok(readFileSync(join(path, 'lib/host/index.js')).equals(installed.host))
      const patch = '- id: ' + id + '\n  name: ' + candidate + '\n'
      assert.ok(config.includes(patch))
      assert.equal(config.includes(patch + '  disabled: true'), !enabled)
    }
    await boot(options, enabled ? installed : undefined)
    report.steps.push(stage)
  }
  return {
    verify,
    async add(pkg, stage) {
      const args = registry ? [candidate + '@' + pkg.meta.version, '--registry=' + registry] : [pkg.file]
      await plugin('add', ...args)
      await verify(stage, pkg)
    },
    async toggle(pkg, enabled) {
      writeFileSync(entry, enabled ? '[]\n' : '- id: ' + id + '\n  disabled: true\n')
      await verify(enabled ? 'enable' : 'disable', pkg, enabled)
    },
    async remove(pkg, stage) {
      await plugin('remove', pkg.meta.name)
      await verify(stage)
    },
  }
}

export function installPlan(...args) {
  const { positionals, values } = parseArgs({
    args, allowPositionals:true, options:{ prior:{ type:'string', multiple:true } },
  })
  assert.ok(positionals.length === 1 && positionals[0] && (!values.prior || (values.prior.length === 1 && values.prior[0])),
    'Usage: node scripts/check-harness-install.mjs <candidate.tgz> [--prior <prior.tgz>]')
  const pkg = readArchive(resolve(positionals[0]))
  const prior = values.prior && readArchive(resolve(values.prior[0]))
  if (prior) {
    assert.ok(isEarlier(prior.meta.version, pkg.meta.version), '--prior must be an earlier dsh-nextcue version')
    assert.ok(pkg.meta.engines?.dsh && prior.meta.engines?.dsh === pkg.meta.engines.dsh,
      '--prior must target the same Harness version')
  }
  const report = { name:candidate, version:pkg.meta.version, sha256:pkg.sha256, profile:'web', steps:[],
    registry:'loopback', simulatedPriorVersion:!prior, modelRequests:0, published:false, productionPass:false }
  if (prior) report.prior = { version:prior.meta.version, sha256:prior.sha256 }
  return { pkg, prior, report }
}

export async function lifecycle(...args) {
  assert.ok(isAbsolute(cli), 'DSH_EXECUTABLE must be an absolute path')
  const { pkg, prior, report } = installPlan(...args)
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'nextcue-lifecycle-')))
  try {
    const local = await profile(join(root, 'local'), report)
    assert.equal(report.harness, pkg.meta.engines?.dsh, 'candidate targets a different Harness version')
    await local.add(pkg, 'archive-install')
    await local.verify('restart', pkg)
    await local.toggle(pkg, false)
    await local.toggle(pkg, true)
    await local.remove(pkg, 'archive-remove')
    const previous = prior ?? olderFixture(root, pkg)
    await withRegistry([previous, pkg], async origin => {
      const npm = await profile(join(root, 'registry'), report, origin)
      await npm.add(pkg, 'registry-clean-install')
      await npm.remove(pkg, 'registry-clean-remove')
      await npm.add(previous, prior ? 'registry-prior-install' : 'registry-fixture-install')
      await npm.add(pkg, 'registry-upgrade')
      await npm.add(previous, 'registry-rollback')
      await npm.remove(previous, 'registry-remove')
    })
    assert.equal(sha(readFileSync(pkg.file)), pkg.sha256, 'archive changed during verification')
    if (prior) assert.equal(sha(readFileSync(prior.file)), prior.sha256, 'prior archive changed during verification')
    return { ...report, ok:true }
  } finally { rmSync(root, { recursive:true, force:true }) }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  lifecycle(...process.argv.slice(2)).then(report => console.log(JSON.stringify(report, null, 2))).catch(error => {
    console.error(JSON.stringify({ ok:false, error:error.message }))
    process.exitCode = 1
  })
}
