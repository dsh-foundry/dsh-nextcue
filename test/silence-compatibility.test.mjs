import assert from 'node:assert/strict'
import test from 'node:test'
import { isSilent, isValidSilence, parseCandidate } from '../lib/host/candidates.js'

test('explicit abstention accepts the three metadata shapes seen from Flash, without producing a draft', () => {
  const current = 'How many remain after removing those three?'
  for (const fields of [
    {},
    { confidence: 0.9 },
    { confidence: 0.95, current },
    { confidence: 0.95, current, text: '' },
    { confidence: 0, current: '结束', prior: ['前面的要求'] },
    { confidence: 1, current: 'x'.repeat(180), prior: ['first constraint', 'second constraint'] },
  ]) {
    const value = { decision: 'silent', ...fields }
    assert.equal(isSilent(value), true)
    assert.equal(isValidSilence(value), true)
    assert.equal(parseCandidate(JSON.stringify(value), [], 'en'), null)
  }
})

test('malformed or conflicting abstentions still retract pending drafts but cannot count as silence', () => {
  const current = 'Earlier answer'
  for (const fields of [
    { text: 'Please do this.' }, { text: ' ' }, { text: '\u200b' }, { text: null },
    { silent: false }, { silent: true }, { basis: 'deepen' }, { refs: [] },
    { suggestions: [] }, { candidate: {} }, { intent: 'follow-up' }, { unknown: 0 },
    { confidence: '0.9' }, { confidence: -0.1 }, { confidence: 1.01 },
    { confidence: Infinity }, { confidence: NaN }, { confidence: null },
    { current: '' }, { current: ' ' }, { current: '\ud800' },
    { current: 'x'.repeat(181) }, { current: { quote: 'invented' } },
    { prior: ['past'] }, { current, prior: 'past' }, { current, prior: [current] },
    { current, prior: ['a', 'b', 'c'] }, { current, prior: ['a', 'a'] },
    { current, prior: [''] }, { current, prior: [{ quote: 'nested' }] },
  ]) {
    const value = { decision: 'silent', ...fields }
    assert.equal(isSilent(value), true)
    assert.equal(isValidSilence(value), false, JSON.stringify(fields))
    assert.equal(parseCandidate(JSON.stringify(value), [], 'en'), null)
  }
})

test('legacy silence stays compatible without allowing collisions with a structured decision', () => {
  assert.equal(isValidSilence({ silent: true }), true)
  assert.equal(isValidSilence({ silent: true, candidates: [{ text: 'Retracted' }] }), true)
  assert.equal(isValidSilence({ silent: true, decision: 'continue' }), false)
  for (const value of [null, 'silent', [], {}, { silent: false }, { decision: 'continue', text: '' }]) {
    assert.equal(isValidSilence(value), false)
  }
})
