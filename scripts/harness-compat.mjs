import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import semver from 'semver'
import { harnessTargets } from './versioning.mjs'

// Harness and DSH Market opt prereleases into range evaluation. npm's
// default would silently exclude other minor/patch prerelease lines.
const options = { includePrerelease:true }
export const compatible = (version, range) => typeof range === 'string' && range.trim() !== ''
  && semver.satisfies(version, range, options)

export function checkHarnessRange(range) {
  const targets = harnessTargets(range)
  const [floor] = targets
  assert.ok(semver.valid(floor) === floor && semver.gt(floor, '0.0.0') && !range.includes('||')
    && semver.validRange(range, options) && semver.minVersion(range, options)?.version === floor
    && targets.every(version => compatible(version, range)),
    'invalid Harness version range or missing regression host')
  return targets
}

export function harnessMatrix(range, registry, now = Date.now()) {
  const versions = new Set(checkHarnessRange(range))
  if (registry) {
    assert.equal(registry.name, '@deepseek-ai/dsh')
    const tags = registry['dist-tags']
    assert.ok(tags?.latest && registry.versions?.[tags.latest], 'missing Harness registry metadata')
    const add = version => {
      if (semver.valid(version) === version && registry.versions[version] && compatible(version, range)) versions.add(version)
    }
    for (const version of Object.values(tags)) add(version)
    // Include intermediate builds even if a dist-tag moved between daily runs.
    for (const [version, timestamp] of Object.entries(registry.time ?? {})) {
      if (Date.parse(timestamp) >= now - 7 * 86400000) add(version)
    }
  }
  return [...versions].sort(semver.compare)
}

export function updateCompatibility(doc, lang, range) {
  const versions = checkHarnessRange(range).map(v => '`' + v + '`')
  const start = '<!-- harness:start -->', end = '<!-- harness:end -->'
  assert.ok(doc.split(start).length === 2 && doc.split(end).length === 2 && doc.indexOf(start) < doc.indexOf(end),
    'missing or duplicate Harness compatibility markers')
  const summary = lang === 'zh'
    ? '**DeepSeek Harness** `' + range + '`，含 RC 和 Alpha 预发布版。固定测试版本为 ' + versions.join('、') +
      '。新版本每日自动检测，实际结果见[兼容性测试](https://github.com/dsh-foundry/dsh-nextcue/actions/workflows/harness.yml)。'
    : '**DeepSeek Harness** `' + range + '`, including RC and alpha builds. The test matrix covers ' + versions.join(', ') +
      '. New releases are checked daily. See [compatibility runs](https://github.com/dsh-foundry/dsh-nextcue/actions/workflows/harness.yml) for results.'
  return doc.slice(0, doc.indexOf(start) + start.length) + '\n' + summary + '\n' + doc.slice(doc.indexOf(end))
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { engines:{ dsh } } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url)))
  const mode = process.argv[2]
  if (mode === '--write') {
    for (const [lang, name] of [['en','README.md'], ['zh','README.zh-CN.md']]) {
      const file = new URL('../' + name, import.meta.url)
      const before = readFileSync(file, 'utf8')
      const after = updateCompatibility(before, lang, dsh)
      if (before !== after) writeFileSync(file, after)
    }
  } else {
    assert.ok(['--matrix','--discover'].includes(mode))
    let registry
    if (mode === '--discover') {
      const response = await fetch('https://registry.npmjs.org/@deepseek-ai%2fdsh', {
        signal:AbortSignal.timeout(30000), redirect:'error',
      })
      assert.ok(response.ok, 'cannot fetch Harness versions: ' + response.status)
      registry = await response.json()
    }
    console.log(JSON.stringify(harnessMatrix(dsh, registry)))
  }
}
