import assert from 'node:assert/strict'
import test from 'node:test'
import { readDecision } from '../lib/host/decision.js'
import { compactHistory, contiguousQuote } from '../lib/host/history.js'

const message = (role, text) => ({ role, content: [{ type: 'text', text }] })
const user = text => message('user', text)
const answer = text => message('assistant', text)
const flags = () => ({ clippedRequest: false, clippedAnswer: false })
const size = rows => rows.reduce((n, row) => n + row.text.length, 0)
const request = 'List the tasks and include the order.'
const draft = {
  state: 'partial', decision: 'continue', need: 'latest', scope: 'text', confidence: 0.89,
  current: 'Here are the tasks', text: 'Please include their order.',
}

test('a short request can share the full compact window with a long answer', () => {
  for (const length of [4000, 4001, 6300, 10000 - request.length, 10001 - request.length]) {
    const reply = draft.current.padEnd(length, 'a')
    const coverage = flags()
    const rows = compactHistory([user(request), answer(reply)], coverage)
    const decision = readDecision(draft, { coverage, currentDialogue: rows, userFacts: [request] })
    assert.equal(rows[0].text, request)
    assert.ok(size(rows) <= 10000)
    if (length + request.length <= 10000) {
      assert.equal(rows[1].text, reply)
      assert.deepEqual(coverage, flags())
      assert.equal(decision.kind, 'draft')
    } else {
      assert.equal(coverage.clippedAnswer, true)
      assert.equal(coverage.clippedRequest, false)
      assert.deepEqual(decision, { kind: 'invalid', reason: 'evidence', evidenceIssue: 'clipped' })
    }
  }
})

test('a long request fits beside a short answer and earlier constraints before old replies', () => {
  const constraint = 'Keep all original names.'
  const prompt = request.padEnd(6300, '字')
  const coverage = flags()
  const history = [user(constraint), answer('旧'.repeat(6000)), user(prompt), answer('Here are the tasks.')]
  const rows = compactHistory(history, coverage)
  assert.equal(rows[0].text, constraint)
  assert.equal(rows.at(-2).text, prompt)
  assert.equal(rows.at(-1).text, 'Here are the tasks.')
  assert.equal(coverage.clippedRequest, false)
  assert.equal(coverage.clippedAnswer, false)
  assert.ok(size(rows) <= 10000)
})

test('oversized request and answer both retain real ends and independent quote boundaries', () => {
  const long = 'start' + '🔷'.repeat(9500) + 'end'
  const coverage = flags()
  const rows = compactHistory([user(long), answer(long)], coverage)
  assert.equal(rows.length, 2)
  assert.ok(size(rows) <= 10000)
  assert.ok(coverage.clippedRequest && coverage.clippedAnswer)
  const cuts = [coverage.cuts.users[0], coverage.cuts.current]
  for (const [i, { text }] of rows.entries()) {
    assert.ok(text.startsWith('start') && text.endsWith('end'))
    assert.ok(text.length > 4900)
    assert.ok(text.isWellFormed() && !text.includes('�'))
    assert.equal(text.indexOf('\n…\n'), cuts[i])
    assert.equal(contiguousQuote('🔷\n…\n🔷', text, cuts[i]), false)
  }
})

test('a second cut cannot turn an otherwise blank excerpt into user evidence', () => {
  const padded = ' '.repeat(3000) + request + ' '.repeat(6000)
  const coverage = flags()
  const rows = compactHistory([user('Old request.'), answer('Old answer.'), user(padded), answer('a'.repeat(9000))], coverage)
  assert.deepEqual(rows, [])
  assert.equal(coverage.missingUserText, true)
})
