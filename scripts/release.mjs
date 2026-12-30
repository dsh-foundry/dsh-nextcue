#!/usr/bin/env node
// No publishing credentials or mutations here. The default command only
// builds a release candidate from the files already compiled on this machine.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { basename, dirname, join } from 'node:path'
import { lstatSync, readFileSync, writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { isEarlier, releaseChannel, packageName } from './versioning.mjs'

const repository = 'git+https://github.com/dsh-foundry/dsh-nextcue.git'
const digest = (bytes, algorithm = 'sha256', encoding = 'hex') => createHash(algorithm).update(bytes).digest(encoding)
const metadata = () => JSON.parse(readFileSync(new URL('../package.json', import.meta.url)))

export const registryUrl = name => 'https://registry.npmjs.org/' + name.replace('/', '%2f')

export function releasePlan(meta, tag = 'v' + meta.version) {
  const { name, version } = meta
  assert.equal(name, packageName, 'unexpected npm package')
  assert.equal(meta.repository?.url, repository, 'repository mismatch')
  const channel = releaseChannel(version)
  assert.equal(tag, 'v' + version, 'release tag must match package.json')
  assert.ok(!meta.private, 'package is private')
  assert.deepEqual(meta.publishConfig, { access: 'public', tag: channel }, 'unexpected npm publish settings')
  return { name, version, tag, channel, filename: 'dsh-nextcue-' + version + '.tgz' }
}

export function inspectArchive({ filename }, dir, sha256) {
  const path = join(dir, filename)
  assert.ok(lstatSync(path).isFile() && lstatSync(path + '.sha256').isFile(), 'invalid release file')
  const bytes = readFileSync(path)
  assert.equal(digest(bytes), sha256, 'archive differs from the verified build')
  assert.equal(readFileSync(path + '.sha256', 'utf8'), sha256 + '  ' + filename + '\n', 'checksum mismatch')
  return bytes
}

export async function prepareRelease(tag, output, { singlePack = false } = {}) {
  const plan = releasePlan(metadata(), tag)
  // Promotion and publication run without project dependencies.
  const { verifyPackage } = await import('./verify-package.mjs')
  const report = await verifyPackage({ output, singlePack })
  assert.ok(report.ok && report.entriesLoaded && (singlePack || report.reproducible), 'archive verification failed')
  assert.equal(report.name, plan.name)
  assert.equal(report.version, plan.version)
  assert.equal(basename(report.archive), plan.filename)
  const checksum = report.archive + '.sha256'
  writeFileSync(checksum, report.sha256 + '  ' + plan.filename + '\n', { flag: 'wx' })
  inspectArchive(plan, dirname(report.archive), report.sha256)
  return { ...report, ...plan, checksum }
}

// Fail closed on a mismatched repository, a stale tag or an occupied version.
// A retry can finish only when the bytes already on npm are identical.
export function registryState(plan, packument, bytes) {
  const { name, version, channel } = plan
  assert.equal(packument.name, name, 'registry package mismatch')
  assert.equal(packument.repository?.url, repository, 'registry repository mismatch')
  const current = packument['dist-tags']?.[channel]
  const existing = packument.versions?.[version]
  if (existing) {
    assert.equal(existing.dist?.integrity, 'sha512-' + digest(bytes, 'sha512', 'base64'), 'different bytes already published')
    assert.equal(current, version, 'existing version is not the current dist-tag')
    return 'published'
  }
  if (current) {
    assert.ok(isEarlier(current, version), 'refusing to move a dist-tag backwards')
  }
  return 'ready'
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [command, dir, option] = process.argv.slice(2)
  if (command === 'inspect' || command === 'registry') {
    const plan = releasePlan(metadata(), process.env.GITHUB_REF_NAME ?? '')
    assert.equal(process.env.CHANNEL, plan.channel, 'incorrect release channel')
    assert.equal(process.env.FILE, plan.filename, 'incorrect release filename')
    const bytes = inspectArchive(plan, dir, option)
    if (command === 'registry') {
      assert.equal(process.env.NEXTCUE_NPM_PACKAGE, plan.name, 'npm target must be explicitly enabled')
      const response = await fetch(registryUrl(plan.name), {
        redirect: 'error', signal: AbortSignal.timeout(15000),
      })
      assert.ok(response.ok, 'cannot verify the npm package and repository')
      console.log(registryState(plan, await response.json(), bytes))
    }
  } else {
    const singlePack = process.argv.length === 5 && option === '--single-pack'
    assert.ok(!dir?.startsWith('--') && (process.argv.length <= 4 || singlePack),
      'Usage: node scripts/release.mjs [vX.Y.Z[-beta.N] [directory [--single-pack]]]')
    console.log(JSON.stringify(await prepareRelease(command, dir, { singlePack }), null, 2))
  }
}
