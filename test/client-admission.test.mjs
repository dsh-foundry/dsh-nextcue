import assert from 'node:assert/strict'
import test from 'node:test'
import { mountTrace } from './trace-harness.mjs'

const ledger = 'dsh-cue.ledger.v2'
const carry = 'dsh-nextcue.budget-carry.v1'

async function composer(t, seedRows = [], modelAuto = true, candidateFields = {}) {
  const starts = []
  const view = { turn: 2, sessionId: 's', opportunityId: 's:2', lang: 'en', open: false,
    hardSilence: false, modelEligible: true }
  const text = { en: 'Explain the result.', zh: '解释结果。' }
  const nextCueSuggestions = {
    async start(_session, _memory, options) {
      starts.push(options.trigger)
      return { ok: true, value: { requestId: 'request', supportsWait: true } }
    },
    async poll() {
      return { ok: true, value: { requestId: 'request', done: true, outcome: 'accepted', charged: true,
        suggestions: [{ id: 'candidate', source: 'model.followup', kind: 'next', carrier: 'draft',
          safety: 'fill', intent: 'explain-result', turn: view.turn, text, insert: text,
          createdAt: Date.now(), ttlMs: 60000, confidence: 0.8, ...candidateFields }] } }
    },
  }
  const app = await mountTrace(t, { view, modelAuto, nextCueSuggestions, seedRows })
  const editor = app.document.querySelector('[data-composer-input]')
  function tab(options = {}) {
    editor.focus()
    const event = new app.window.KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true, ...options })
    editor.dispatchEvent(event)
    return event.defaultPrevented
  }
  return { ...app, starts, tab }
}

const padding = n => Array.from({ length: n }, () => ({ event: 'opportunity' }))

test('rolling a charge out of the ledger does not refund the daily automatic budget', async t => {
  const row = { ts: Date.now(), sessionId: 'previous', trigger: 'auto', event: 'model-call', usage: { inputTokens: 99000 } }
  const app = await composer(t, [row, ...padding(1999)])
  assert.deepEqual(app.starts, [])
  assert.equal(app.rows('opportunity').at(-1).gateReason, 'budget')
  assert.equal(JSON.parse(app.localStorage.getItem(ledger)).length, 2000)
  const saved = JSON.parse(app.localStorage.getItem(carry))
  assert.deepEqual(saved, [{ ts: saved[0].ts, trigger: 'auto', event: 'model-call', estimatedTokens: 99000 }])
})

test('a settled reservation crossing the ledger cutoff does not count twice', async t => {
  const base = { ts: Date.now(), sessionId: 'previous', trigger: 'auto', attemptId: 'earlier' }
  const app = await composer(t, [
    { ...base, event: 'model-attempt', estimatedTokens: 14000 },
    { ...base, event: 'model-call', usage: { inputTokens: 1234 } },
    ...padding(1998),
  ], false)
  assert.equal(app.rows('model-attempt').length, 0)
  assert.equal(app.rows('model-call').length, 1)
  assert.equal(app.localStorage.getItem(carry), null)
})

test('another session cannot settle a pending reservation by reusing its attempt ID', async t => {
  const base = { ts: Date.now(), trigger: 'auto', attemptId: 'same-id' }
  const app = await composer(t, [
    { ...base, sessionId: 'first', event: 'model-attempt', estimatedTokens: 14000 },
    { ...base, sessionId: 'other', event: 'model-call', usage: { inputTokens: 80000 } },
  ])
  assert.deepEqual(app.starts, [])
  assert.equal(app.rows('opportunity').at(-1).gateReason, 'budget')
})

test('an invalid ledger pauses automatic requests without overwriting records or blocking a click', async t => {
  const app = await composer(t, 'unknown-ledger-format')
  assert.deepEqual(app.starts, [])
  app.click('[data-nextcue-trigger]')
  assert.deepEqual(app.starts, ['manual'])
  assert.equal(app.localStorage.getItem(ledger), JSON.stringify('unknown-ledger-format'))
})

for (const key of ['intent', 'kind']) {
  test('arbitrary RPC text in ' + key + ' cannot enter the ledger or composer', async t => {
    const app = await composer(t, [], true, { [key]: 'unexpected free text' })
    await app.waitForRows('model-call', 1)
    assert.equal(app.rows('model-call')[0].modelOutcome, 'invalid')
    assert.doesNotMatch(app.localStorage.getItem(ledger), /unexpected free text/)
    assert.equal(app.tab(), false)
    assert.deepEqual(app.drafts, [])
  })
}

test('the inline shortcut ignores IME processing and held keys before a normal Tab', async t => {
  const app = await composer(t)
  await app.waitForImpressions(1)
  assert.equal(app.tab({ keyCode: 229 }), false)
  assert.equal(app.tab({ repeat: true }), false)
  assert.deepEqual(app.drafts, [])
  assert.equal(app.tab(), true)
  assert.deepEqual(app.drafts, ['Explain the result.'])
})

for (const change of [{ modelFirstOnly: true }, { phrasing: 'direct' }]) {
  test('a queued ' + Object.keys(change)[0] + ' change withdraws the old automatic draft before Tab', async t => {
    const app = await composer(t)
    await app.waitForImpressions(1)
    app.localStorage.setItem('dsh-cue.settings.v1', JSON.stringify({ modelAuto: true, ...change }))
    assert.equal(app.tab(), false)
    assert.deepEqual(app.drafts, [])
    assert.deepEqual(app.starts, ['auto'])
  })
}
