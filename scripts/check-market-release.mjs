#!/usr/bin/env node
// Verify public URLs as an unauthenticated Market client. Never edit the catalog.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { pathToFileURL } from 'node:url'
import { releasePlan } from './release.mjs'

const repo = 'dsh-foundry/dsh-nextcue'
const github = 'https://github.com/' + repo
const releases = github + '/releases'
const filename = 'dsh-nextcue.tgz'
const asset = releases + '/latest/download/' + filename
const entry = 'dsh-foundry__dsh-nextcue.yml'
const catalogPath = 'data/plugins/' + entry
const catalog = 'https://raw.githubusercontent.com/awesome-dsh-plugin/awesome-dsh-plugin/main/' + catalogPath
const assetHosts = new Set(['release-assets.githubusercontent.com', 'objects.githubusercontent.com', 'github-releases.githubusercontent.com'])
const request = { redirect: 'manual', credentials: 'omit', cache: 'no-store' }

// Limit both declared and streamed bytes. Follow only the expected release and
// GitHub's binary download service, without printing signed redirect locations.
async function download(fetch, url, limit, taggedAsset) {
  const signal = AbortSignal.timeout(15_000)
  for (let hop = 0; hop < 4; hop++) {
    const response = await fetch(url, { ...request, signal })
    if (taggedAsset && [301, 302, 303, 307, 308].includes(response.status)) {
      await response.body?.cancel()
      const location = response.headers.get('location')
      assert.ok(location, 'missing asset redirect')
      const next = new URL(location, url)
      assert.ok(next.href === taggedAsset || (next.protocol === 'https:' && !next.port &&
        !next.username && !next.password && assetHosts.has(next.hostname)), 'unexpected asset redirect')
      url = next.href
      continue
    }
    if (response.status !== 200 || !response.body || Number(response.headers.get('content-length')) > limit) {
      await response.body?.cancel()
      throw new Error('unexpected status or content length')
    }
    const parts = []
    let size = 0
    for await (const chunk of response.body) {
      size += chunk.byteLength
      assert.ok(size <= limit, 'response too large')
      parts.push(chunk)
    }
    assert.ok(size, 'empty response')
    return Buffer.concat(parts)
  }
  throw new Error('too many asset redirects')
}

async function retry(label, action, wait, attempts = 5) {
  for (let i = 0; i < attempts; i++) {
    try { return await action() } catch {
      // An edge can briefly serve the previous tag, checksum, or bytes.
      if (i === attempts - 1) throw new Error(label + ' verification failed')
      await wait(2000 * 2 ** i)
    }
  }
}

// Only replace the one plain top-level scalar used by the catalog. Reject
// unfamiliar shapes instead of reserializing author-maintained YAML.
function catalogCandidate(yaml, dir) {
  const lines = yaml.split('\n')
  const field = key => {
    const matches = lines.filter(line => line.startsWith(key + ':'))
    assert.equal(matches.length, 1)
    return /^\w+:[ \t]+(['"]?)([^\s'"]+)\1(?:[ \t]+#.*)?[ \t]*\r?$/u.exec(matches[0])?.[2]
  }
  assert.equal(field('url'), github)
  assert.equal(field('name'), repo)
  const old = field('tarball')
  if (old === asset) return 'ready'
  assert.ok(old?.startsWith(releases + '/download/') && old.endsWith('.tgz'))
  const index = lines.findIndex(line => line.startsWith('tarball:'))
  const before = lines[index]
  lines[index] = before.replace(old, asset)
  const candidate = lines.join('\n')
  if (lines.at(-1) === '') lines.pop()
  const start = Math.max(0, index - 3)
  const end = Math.min(lines.length, index + 4)
  const span = (start + 1) + ',' + (end - start)
  const patch = ['--- a/' + catalogPath, '+++ b/' + catalogPath, '@@ -' + span + ' +' + span + ' @@']
  for (let i = start; i < end; i++) {
    const suffix = i === lines.length - 1 && !yaml.endsWith('\n') ? '\n\\ No newline at end of file' : ''
    if (i === index) patch.push('-' + before + suffix)
    patch.push((i === index ? '+' : ' ') + lines[i] + suffix)
  }
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, entry), candidate, { flag: 'wx' })
  writeFileSync(join(dir, 'market.patch'), patch.join('\n') + '\n', { flag: 'wx' })
  return 'pending'
}

export async function checkMarketRelease(env, {
  fetch = globalThis.fetch, wait = sleep, source = JSON.parse(readFileSync(new URL('../package.json', import.meta.url))),
} = {}) {
  const summary = message => {
    if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, '### DSH Market\n\n' + message + '\n')
  }
  const tag = env.RELEASE_TAG
  const digest = env.BUILD_SHA256
  try {
    assert.equal(releasePlan(source, tag).channel, 'latest', 'expected a stable release')
    assert.equal(tag, 'v' + source.version)
    assert.match(digest, /^[0-9a-f]{64}$/u)
    assert.ok(source.engines?.dsh)
    const tagged = releases + '/download/' + tag + '/' + filename
    await Promise.all([
      retry('Latest stable tag', async () => {
        const res = await fetch(releases + '/latest', { ...request, method: 'HEAD', signal: AbortSignal.timeout(10_000) })
        assert.ok([301, 302].includes(res.status))
        assert.equal(new URL(res.headers.get('location'), github).href, releases + '/tag/' + tag)
      }, wait),
      retry('Market archive digest', async () => {
        const bytes = await download(fetch, asset, 10 * 1024 * 1024, tagged)
        assert.equal(createHash('sha256').update(bytes).digest('hex'), digest)
      }, wait),
      retry('Market checksum', async () => {
        const sum = await download(fetch, asset + '.sha256', 256, tagged + '.sha256')
        assert.equal(sum.toString(), digest + '  ' + filename + '\n')
      }, wait),
      retry('Tagged package.json', async () => {
        const raw = 'https://raw.githubusercontent.com/' + repo + '/' + tag + '/package.json'
        const manifest = JSON.parse(await download(fetch, raw, 128 * 1024))
        assert.equal(manifest.name, source.name)
        assert.equal(manifest.version, source.version)
        assert.deepEqual(manifest.engines, source.engines)
      }, wait),
    ])
  } catch (error) {
    summary('**Failed** — public release verification did not pass. Do not switch the catalog link.')
    throw error
  }
  let state
  try {
    const yaml = await retry('Catalog', () => download(fetch, catalog, 64 * 1024), wait, 3)
    state = catalogCandidate(new TextDecoder('utf-8', { fatal: true }).decode(yaml), join(env.RUNNER_TEMP, 'market'))
  } catch {
    state = 'unverified'
  }
  const detail = {
    ready: 'The catalog entry already points to this stable download.',
    pending: 'Submit a one-time PR to awesome-dsh-plugin using `market.patch` or the candidate YAML. Only the tarball URL changes.',
    unverified: 'Check the catalog entry manually. It was unavailable or could not be safely updated.',
  }
  summary('Verified [' + tag + '](' + asset + '), its SHA-256 checksum and the tagged package manifest.\n\n' +
    'Catalog **' + state + '**. ' + detail[state])
  return { tag, asset, catalog: state }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  console.log(JSON.stringify(await checkMarketRelease(process.env)))
}
