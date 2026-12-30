import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { compatible, checkHarnessRange, harnessMatrix, updateCompatibility } from '../scripts/harness-compat.mjs'

const read = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8')
const range = JSON.parse(read('package.json')).engines.dsh
const baseline = ['0.3.0-rc.5', '0.4.0-rc.2', '0.4.1-alpha.1']

test('the host policy admits later releases, including prereleases of different patches', () => {
  assert.deepEqual(harnessMatrix(range), baseline)
  for (const host of [...baseline, '0.3.0', '0.4.1', '0.5.0-alpha.1', '1.0.0']) assert.ok(compatible(host, range), host)
  for (const host of ['0.3.0-rc.4', '0.3.0-alpha.10', '0.2.99', 'latest', '']) assert.ok(!compatible(host, range), host)
  for (const invalid of [undefined, {}, '*', '', '0.3.0-rc.5', '>=invalid', '>=0.0.0', '>=0.4.1', '>=0.3.0-rc.5 <0.4.0', range + ' || *']) {
    assert.throws(() => checkHarnessRange(invalid), /Harness version/)
  }
  assert.deepEqual(checkHarnessRange(range + ' <1.0.0-0'), baseline)
})

test('new tagged and intermediate releases enter the matrix once, stale and invalid keys stay out', () => {
  const now = Date.parse('2026-01-10T00:00:00Z')
  const registry = {
    name:'@deepseek-ai/dsh',
    'dist-tags':{ latest:'0.4.2', next:'0.4.2', alpha:'0.5.0-alpha.2', stage:'0.0.0-stage.1', broken:'not-a-version' },
    versions:Object.fromEntries(['0.4.2', '0.5.0-alpha.1', '0.5.0-alpha.2', '0.4.0', '0.0.0-stage.1', 'not-a-version'].map(v => [v, {}])),
    time:{ '0.4.0':'2025-12-01', '0.5.0-alpha.1':'2026-01-09', '0.5.0-alpha.2':'2026-01-09',
      '0.5.0-alpha.3':'2026-01-10', modified:'2026-01-10' },
  }
  assert.deepEqual(harnessMatrix(range, registry, now), [...baseline, '0.4.2', '0.5.0-alpha.1', '0.5.0-alpha.2'])
  assert.throws(() => harnessMatrix(range, { ...registry, versions:{} }), /metadata/)
  assert.throws(() => harnessMatrix(range, { ...registry, name:'wrong-package' }))
})

test('the English and Chinese package details are generated from the same range and test hosts', () => {
  for (const [lang, file] of [['en','README.md'], ['zh','README.zh-CN.md']]) {
    const doc = read(file)
    assert.equal(updateCompatibility(doc, lang, range), doc)
    for (const version of [range, ...baseline]) assert.ok(doc.includes(version))
    const changed = updateCompatibility(doc, lang, '>=0.3.0-rc.6')
    assert.ok(changed.includes('>=0.3.0-rc.6') && !changed.includes(range))
    assert.equal(updateCompatibility(changed, lang, range), doc)
    assert.throws(() => updateCompatibility(doc + doc, lang, range), /markers/)
    assert.throws(() => updateCompatibility('', lang, range), /markers/)
  }
})
