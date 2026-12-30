import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { checkMarketRelease } from '../scripts/check-market-release.mjs'

const repo = 'dsh-foundry/dsh-nextcue'
const releases = 'https://github.com/' + repo + '/releases'
const tag = 'v1.2.3'
const latest = releases + '/latest'
const archive = latest + '/download/dsh-nextcue.tgz'
const tagged = releases + '/download/' + tag + '/dsh-nextcue.tgz'
const signed = 'https://release-assets.githubusercontent.com/release-asset/test?sig=private'
const raw = 'https://raw.githubusercontent.com/' + repo + '/' + tag + '/package.json'
const entry = 'dsh-foundry__dsh-nextcue.yml'
const catalog = 'https://raw.githubusercontent.com/awesome-dsh-plugin/awesome-dsh-plugin/main/data/plugins/' + entry
const source = {
  ...JSON.parse(readFileSync(new URL('../package.json', import.meta.url))),
  version: tag.slice(1), publishConfig: { access: 'public', tag: 'latest' },
}
const bytes = Buffer.from('tested release bytes')
const digest = createHash('sha256').update(bytes).digest('hex')
const yaml = 'url: https://github.com/' + repo + '\nname: ' + repo + '\ncategory: ui\n' +
  'description:\n  zh: 保留这段描述\ntarball: "' + archive + '" # keep\n'
const redirect = location => new Response(null, { status: 302, headers: { location } })

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'nextcue-market-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const env = { RELEASE_TAG: tag, BUILD_SHA256: digest, RUNNER_TEMP: dir, GITHUB_STEP_SUMMARY: join(dir, 'summary.md') }
  const replies = new Map([
    [latest, () => redirect(releases + '/tag/' + tag)],
    [archive, () => redirect(tagged)],
    [tagged, () => redirect(signed)],
    [signed, () => new Response(bytes)],
    [archive + '.sha256', () => new Response(digest + '  dsh-nextcue.tgz\n')],
    [raw, () => Response.json(source)],
    [catalog, () => new Response(yaml)],
  ])
  const calls = []
  const delays = []
  async function fetch(url, options) {
    calls.push([url, options])
    return replies.get(url)()
  }
  const run = (overrides = {}) => checkMarketRelease(env, { source, fetch, wait: delay => delays.push(delay), ...overrides })
  return { env, replies, calls, delays, run, market: join(dir, 'market'), summary: () => readFileSync(env.GITHUB_STEP_SUMMARY, 'utf8') }
}

test('checks the stable redirect, GitHub asset, checksum and tagged metadata without credentials', async t => {
  const f = fixture(t)
  assert.deepEqual(await f.run(), { tag, asset: archive, catalog: 'ready' })
  assert.deepEqual(new Set(f.calls.map(([url]) => url)), new Set(f.replies.keys()))
  for (const [url, options] of f.calls) {
    assert.equal(options.credentials, 'omit')
    assert.equal(options.redirect, 'manual')
    assert.equal(options.method ?? 'GET', url === latest ? 'HEAD' : 'GET')
    assert.equal(options.headers, undefined)
    assert.ok(options.signal instanceof AbortSignal)
  }
  assert.match(f.summary(), /ready/u)
  assert.equal(existsSync(f.market), false)
})

test('catalog sync is pending until a one-line upstream change, preserving all other bytes', async t => {
  const f = fixture(t)
  const previous = releases + '/download/v0.1.1/dsh-nextcue-0.1.1.tgz'
  const original = yaml.replace(archive, previous).replaceAll('\n', '\r\n')
  f.replies.set(catalog, () => new Response(original))
  assert.equal((await f.run()).catalog, 'pending')
  assert.equal(readFileSync(join(f.market, entry), 'utf8'), original.replace(previous, archive))
  const patch = readFileSync(join(f.market, 'market.patch'), 'utf8')
  assert.deepEqual(patch.split('\n').filter(line => /^[+-][^+-]/u.test(line)), [
    '-tarball: "' + previous + '" # keep\r', '+tarball: "' + archive + '" # keep\r',
  ])
  assert.match(f.summary(), /pending/u)
})

test('retries stale CDN responses without repeating already verified downloads', async t => {
  const f = fixture(t)
  let n = 0
  f.replies.set(archive, () => [new Response(null, { status: 404 }), new Response('previous'), new Response(bytes)][n++])
  assert.equal((await f.run()).catalog, 'ready')
  assert.deepEqual(f.delays, [2000, 4000])
  assert.equal(f.calls.filter(([url]) => url === raw).length, 1)
})

test('rejects incorrect inputs including prereleases before fetching anything', async t => {
  const f = fixture(t)
  f.env.RELEASE_TAG = 'v1.2.3-beta.1'
  await assert.rejects(f.run({ source: { ...source, version: '1.2.3-beta.1', publishConfig: { access: 'public', tag: 'next' } } }), /stable/u)
  f.env.RELEASE_TAG = 'v1.2.4'
  await assert.rejects(f.run(), /tag/u)
  f.env.RELEASE_TAG = tag
  f.env.BUILD_SHA256 = 'bad'
  await assert.rejects(f.run())
  assert.equal(f.calls.length, 0)
})

for (const [reason, url, response, error] of [
  ['another stable tag', latest, () => redirect(releases + '/tag/v1.2.2'), /stable tag/u],
  ['a non-redirect', latest, () => new Response(null), /stable tag/u],
  ['a different repository', latest, () => redirect('https://example.org/releases/tag/' + tag), /stable tag/u],
  ['a non-GitHub asset host', archive, () => redirect('https://example.org/package'), /archive digest/u],
  ['a redirect loop', tagged, () => redirect(tagged), /archive digest/u],
  ['wrong archive bytes', signed, () => new Response('changed bytes'), /archive digest/u],
  ['an oversized declared archive', signed, () => new Response(bytes, { headers: { 'content-length': '999999999' } }), /archive digest/u],
  ['an oversized streamed checksum', archive + '.sha256', () => new Response('x'.repeat(257)), /checksum/u],
  ['a versioned checksum filename', archive + '.sha256', () => new Response(digest + '  dsh-nextcue-1.2.3.tgz\n'), /checksum/u],
  ['a different package name', raw, () => Response.json({ ...source, name: 'other' }), /package\.json/u],
  ['a stale package version', raw, () => Response.json({ ...source, version: '1.2.2' }), /package\.json/u],
  ['a different host declaration', raw, () => Response.json({ ...source, engines: { dsh: '*' } }), /package\.json/u],
]) {
  test('refuses ' + reason + ' and never generates a catalog change', async t => {
    const f = fixture(t)
    f.replies.set(url, response)
    await assert.rejects(f.run(), error)
    assert.equal(f.calls.some(([u]) => u === catalog || u.startsWith('https://example.org/')), false)
    assert.match(f.summary(), /Failed/u)
    assert.doesNotMatch(f.summary(), /sig=private/u)
    assert.equal(existsSync(f.market), false)
  })
}

test('an unreachable or ambiguous upstream entry does not invalidate a verified release', async t => {
  const f = fixture(t)
  for (const reply of [
    () => new Response(null, { status: 503 }),
    () => new Response(yaml.replace(repo, 'other/repository')),
    () => new Response(yaml + 'tarball: ' + archive + '\n'),
  ]) {
    f.replies.set(catalog, reply)
    assert.equal((await f.run()).catalog, 'unverified')
    assert.equal(existsSync(f.market), false)
  }
  assert.match(f.summary(), /unverified/u)
})
