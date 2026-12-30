#!/usr/bin/env node
import assert from 'node:assert/strict'
import { execFileSync, execSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { inspectArchive, releasePlan } from './release.mjs'
import { checkMetadata, packageName, smoke } from './verify-package.mjs'

const [archive, sha256] = process.argv.slice(2)
assert.ok(process.argv.length === 4 && archive && /^[a-f0-9]{64}$/u.test(sha256),
  'Usage: node scripts/test-installed-package.mjs <archive.tgz> <expected-sha256>')
const filename = basename(archive)
const bytes = inspectArchive({ filename }, dirname(archive), sha256)

// Keep test dependencies (React, jsdom) resolvable from the checkout. Only the
// installed package supplies the host, client and manifest under test.
const root = fileURLToPath(new URL('../', import.meta.url))
const dist = join(root, 'dist')
mkdirSync(dist, { recursive: true })
const temp = mkdtempSync(join(dist, 'consumer-'))
try {
  writeFileSync(join(temp, 'package.json'), '{"private":true}')
  writeFileSync(join(temp, 'verified.tgz'), bytes)
  // Use a fixed shell command for npm.cmd on Windows. No artifact paths or
  // other caller-controlled arguments are interpolated into the command.
  execSync('npm install --offline --ignore-scripts --no-audit --no-fund --no-save --no-package-lock --cache ./cache ./verified.tgz',
    { cwd: temp, stdio: 'inherit' })
  const installed = join(temp, 'node_modules', packageName)
  const plan = releasePlan(checkMetadata(installed))
  assert.equal(filename, plan.filename, 'archive filename must match the installed version')
  await smoke(installed)

  // These suites compile source, read repository-only assets or repack files.
  // CI already runs them on the build machine before uploading the archive.
  const buildOnly = new Set([
    'market-release.test.mjs', 'publish-github.test.mjs',
    'feedback.test.mjs', 'harness-install.test.mjs', 'harness-compat.test.mjs', 'locale.test.mjs', 'market.test.mjs', 'publish-npm.test.mjs',
    'release.test.mjs', 'release-flow.test.mjs', 'retry-runner.test.mjs', 'trace-markdown.test.mjs', 'verify-package.test.mjs',
  ])
  for (const dir of ['test', 'scripts/fixtures']) {
    cpSync(join(root, dir), join(installed, dir), { recursive: true })
  }
  const tests = readdirSync(join(installed, 'test'))
    .filter(name => name.endsWith('.test.mjs') && !buildOnly.has(name))
    .map(name => join('test', name))
  assert.ok(tests.length, 'no runtime tests found')
  console.log(`Testing ${filename} (${sha256}) on ${process.platform}/${process.arch} with ${tests.length} test files`)
  execFileSync(process.execPath, ['--test', ...tests], {
    cwd: installed, stdio: 'inherit', env: { ...process.env, DSH_HARNESS_ROOT: '' },
  })
} finally {
  rmSync(temp, { recursive: true, force: true, maxRetries: 3 })
}
