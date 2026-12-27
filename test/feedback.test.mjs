import assert from 'node:assert/strict'
import test from 'node:test'
import { build } from 'tsdown'

// The browser bundle exposes only its plugin entry. Load this internal
// module in memory without adding any exports to the shipped plugin.
const [bundle] = await build({
  config: false, entry: ['src/client/feedback.ts'], platform: 'node', write: false, clean: false, logLevel: 'silent',
})
const { intentFeedback } = await import('data:text/javascript;base64,' + Buffer.from(bundle.chunks[0].code).toString('base64'))

const now = Date.UTC(2026, 1, 14)
const minute = 60_000
const week = 7 * 24 * 60 * minute
const intent = 'verify-result'
const empty = { verbatim: 0, edited: 0, dismissed: 0, undone: 0 }
const history = rows => intentFeedback(rows, 's', 'current', now)

function trace(turn, actions, { ts = now - 500, sessionId = 's', opportunityId = 's:' + turn,
  trigger = 'auto', position = 0, code = intent } = {}) {
  const turnKey = sessionId + ':turn:' + turn
  const shared = { build: '1.0.0', sessionId, opportunityId, turnKey, turn, source: 'model.followup', intent: code }
  const attemptId = 'attempt-' + turn
  const call = { ...shared, ts, event: 'model-call', attemptId, requestId: 'request-' + turn, modelOutcome: 'accepted' }
  const slateId = trigger === 'auto' ? turnKey + ':auto' : opportunityId + ':manual:' + ts
  const cueId = 'cue-' + turn + '-' + position
  const candidateId = cueId + ':deadbeef'
  const exposureId = [slateId, candidateId, position].join(':')
  const metadata = { ...shared, exposureId, slateId, candidateId, cueId, position, trigger, carrier: position ? 'chip' : 'ghost' }
  return [call, { ...metadata, ts, event: 'impression', attemptId }, ...actions.map((action, i) => ({
    ...metadata, ts: ts + i, ...(typeof action === 'string' ? { event: action } : action),
  }))]
}

const original = { event: 'send', edited: false }
const edited = { event: 'send', edited: true }

test('only acknowledged sends, direct closes and accepted then undone drafts are feedback', () => {
  const rows = [
    ...trace(1, ['accept', 'edit', original]), // changed back before acknowledgement
    ...trace(2, ['accept', edited]),
    ...trace(3, ['dismiss']),
    ...trace(4, ['accept', 'undo']),
    ...trace(5, ['accept', 'submit-failed', original]),
  ]
  assert.deepEqual(history(rows), new Map([[intent, { verbatim: 2, edited: 1, dismissed: 1, undone: 1 }]]))
})

test('unresolved, failed, ambiguous and conflicting actions never imply a preference', () => {
  for (const actions of [
    [], ['type-through'], ['insert-failed'], ['accept'], ['accept', 'edit'], ['undo'], [original],
    ['accept', 'submit-failed'], ['accept', 'submit-failed', 'undo'], ['accept', 'dismiss'],
    ['accept', 'send'], ['accept', { event: 'send', edited: 'false' }], ['accept', original, edited],
    ['type-through', 'dismiss'], ['dismiss', 'accept', original], ['accept', 'undo', original],
    ['accept', original, 'undo'], ['dismiss', { event: 'send', edited: null }],
  ]) assert.equal(history(trace(1, actions)).size, 0, JSON.stringify(actions))
})

test('truncated or spliced histories and collisions across tabs cannot borrow another exposure', () => {
  const [call, view, accept, send] = trace(1, ['accept', original])
  for (const rows of [
    [view, accept, send], [call, accept, send], [call, view, send], [call, send, view, accept, send],
    [call, view, accept, send, { ...call, modelOutcome: 'cancelled' }],
    [call, view, accept, send, { ...view, sessionId: 'other' }],
  ]) assert.equal(history(rows).size, 0)
  for (const key of ['build', 'sessionId', 'opportunityId', 'turn', 'turnKey', 'exposureId', 'source',
    'intent', 'slateId', 'candidateId', 'cueId', 'position', 'trigger', 'carrier']) {
    assert.equal(history([call, view, { ...accept, [key]: 'other' }, send]).size, 0, key)
    assert.equal(history([call, view, accept, { ...send, [key]: null }]).size, 0, key)
  }
  for (const change of [{ build: '' }, { error: 'stale' }, { requestId: null }, { billingUnknown: true },
    { modelOutcome: 'abstained' }, { sessionId: 'other' }, { opportunityId: 'other' }, { attemptId: 'other' },
    { turnKey: 'other' }, { ts: view.ts + 1 }]) {
    assert.equal(history([{ ...call, ...change }, view, accept, send]).size, 0)
  }
})

test('repeated terminal events, manual reuse and chips share at most one vote per opportunity and intent', () => {
  const auto = trace(1, ['accept', original, original])
  const [, chip, accept, send] = trace(1, ['accept', original], { trigger: 'manual', position: 2 })
  const reused = [{ ...chip, delivery: 'reuse' }, accept, send]
  assert.deepEqual(history([...auto, ...reused]).get(intent), { ...empty, verbatim: 1 })
  assert.equal(history([...trace(1, ['dismiss']), ...reused]).size, 0)
  const call = { ...auto[0], event: 'model-result', cached: true }
  assert.deepEqual(history([call, ...reused]).get(intent), { ...empty, verbatim: 1 })
  assert.equal(history([call, chip, { ...accept, event: 'dismiss' }]).size, 0)
})

test('history excludes the current opportunity, invalid clocks, expired exposures and stale cross-session data', () => {
  const [call, view, accept, send] = trace(1, ['accept', original], { ts: now - 31 * minute })
  for (const rows of [
    trace(1, ['dismiss'], { opportunityId: 'current' }),
    trace(1, ['dismiss'], { ts: now - week - 1, sessionId: 'previous' }),
    trace(1, ['dismiss'], { ts: now + 1 }), trace(1, ['dismiss'], { ts: NaN }),
    [call, view, { ...accept, ts: view.ts + 20 }, send], [call, view, accept, { ...send, ts: now }],
  ]) assert.equal(history(rows).size, 0)
  const other = trace(1, ['dismiss'], { sessionId: 'previous', opportunityId: 'current', ts: now - week })
  assert.deepEqual(history(other).get(intent), { ...empty, dismissed: 1 })
  assert.equal(intentFeedback(other, 's', 'current', NaN).size, 0)
})

test('the most recent twelve distinct outcomes are retained independently per intent', () => {
  const rows = [
    ...trace(1, ['dismiss'], { ts: now - 999 }),
    ...trace(2, ['dismiss'], { code: 'explain-result', ts: now - 999 }),
    ...Array.from({ length: 12 }, (_, i) => trace(3 + i, ['accept', edited])).flat(),
  ]
  assert.deepEqual(history(rows).get(intent), { ...empty, edited: 12 })
  assert.deepEqual(history(rows).get('explain-result'), { ...empty, dismissed: 1 })
  assert.equal(history([...rows, ...Array(2000).fill({ event: 'opportunity' })]).size, 0)
})

test('only allowlisted codes and numerical counts leave the ledger, with no cache after clearing', () => {
  const rows = [
    null, [], 'junk', {}, ...trace(1, ['dismiss'], { code: 'arbitrary legacy text' }),
    ...trace(2, ['dismiss'], { code: '__proto__' }),
    ...trace(3, ['dismiss']).map(row => ({ ...row, source: 'model.unknown' })),
    ...trace(4, ['dismiss']).map(row => Object.freeze({ ...row, draft: 'private', topic: 'private' })),
  ]
  assert.deepEqual(history(Object.freeze(rows)), new Map([[intent, { ...empty, dismissed: 1 }]]))
  assert.equal(history([]).size, 0)
})
