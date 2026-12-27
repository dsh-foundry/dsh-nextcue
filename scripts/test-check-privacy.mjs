import assert from 'node:assert/strict'
import { test } from 'node:test'
import { privacyFindings } from './check-privacy.mjs'

const scan = (name, body) => privacyFindings([name], () => body)
const sample = 'x'.repeat(30)

test('private filenames are blocked before opening files', () => {
  const names = [
    '.env.local', 'local/.npmrc', 'out/key.pem', 'old.bundle', 'local/export.tgz',
    'benchmarks/runs/test.json', 'plan/' + 'a'.repeat(24) + '.json', 'run/manifest.jsonl',
    'run/observations.jsonl', 'run/host.jsonl', 'run/provider.jsonl', 'run/scored/A.json',
    'run/A/packet.json', 'run/private.json', 'progress-123.json', 'ballot-123.json',
    'downloads/dsh-cue-ledger (1).json', 'dsh-cue-summary.json',
    'downloads/dsh-nextcue-ledger (1).json', 'dsh-nextcue-summary.json',
  ]
  assert.equal(privacyFindings(names, () => assert.fail()).length, names.length)
})

test('renamed data exports and production source records are blocked', () => {
  for (const [record, reason] of [
    [{ rows: [], legacyRows: [] }, 'ledger'],
    [{ exportedAt: 1, rows: [] }, 'ledger'],
    [{ packetId: sample, cards: [] }, 'review material'],
    [{ packetPins: {} }, 'review material'],
    [{ history: [], boundary: 'ready' }, 'evaluation prefix'],
  ]) assert.deepEqual(scan('renamed.json', JSON.stringify(record, null, 2)), [{ index: 1, reason }])
})

test('findings never contain filenames or matching content, including test fixtures', () => {
  for (const [text, reason] of [
    ['/' + 'Users/' + sample, 'home path'],
    ['/' + 'home/' + sample, 'home path'],
    ['C:' + '\\Users\\' + sample, 'home path'],
    ['-----BEGIN ' + 'PRIVATE KEY-----', 'private key'],
    ['sk-' + sample, 'token'], ['github_pat_' + sample, 'token'], ['npm_' + sample, 'token'],
    ['Bearer ' + sample, 'token'], ['api_key=' + sample, 'credential'],
    ['https://chatgpt.com/' + 'share/' + sample, 'shared chat'],
  ]) {
    const found = privacyFindings(['ok.txt', 'scripts/fixtures/' + sample + '.jsonl'], name =>
      name === 'ok.txt' ? 'ok' : text)
    assert.deepEqual(found, [{ index: 2, reason }])
  }
})

test('synthetic fixtures and example config remain eligible for scanning', () => {
  assert.deepEqual(scan('.env.example', 'API_KEY='), [])
  assert.deepEqual(scan('scripts/install.mjs', 'process.env.npm_config_ignore_scripts'), [])
  assert.equal(scan('.env.example', 'API_KEY=' + sample).length, 1)
  assert.deepEqual(scan('benchmarks/holdout-v1/manifest.jsonl', '{}'), [])
  assert.deepEqual(scan('scripts/fixtures/cue-crossdomain-36.jsonl', JSON.stringify({ history: [] })), [])
  const testFile = 'test/verify-package.test.mjs'
  const sentinels = '/' + 'Users/DO_NOT_PRINT/test ' + 'sk-' + 'DO_NOT_PRINT00000000000'
  assert.deepEqual(scan(testFile, sentinels), [])
  assert.equal(scan(testFile, sentinels + ' sk-' + sample).length, 1)
  assert.equal(scan('other.mjs', sentinels).length, 1)
})

test('project links stay within the plugin repository', () => {
  const project = 'dsh-foundry/' + 'dsh-nextcue'
  for (const url of [project, project + '.git', 'https://github.com/' + project + '/issues']) {
    assert.deepEqual(scan('README.md', url), [])
  }
  for (const link of [project + '-example', 'github.com/dsh-foundry/' + 'example', '../' + '../dsh-example']) {
    assert.deepEqual(scan('guide.md', link), [{ index: 1, reason: 'external project' }])
  }
})
