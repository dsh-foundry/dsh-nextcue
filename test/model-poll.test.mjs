import assert from 'node:assert/strict'
import test from 'node:test'
import { setImmediate as tick } from 'node:timers/promises'
import { createSuggestionService } from '../lib/host/index.js'
import { runClient } from './client-runtime.mjs'

function fixture(t, overrides = {}) {
  const view = { turn: 1, opportunityId: 's:1', lang: 'en', modelEligible: true, open: false, hardSilence: false }
  const session = {
    id: 's',
    requestContext: () => ({ provider: 'fixture', model: 'offline' }),
    deriveMessages: () => [{ role: 'user', content: [{ type: 'text', text: 'Review the query.' }] }],
  }
  const gate = Promise.withResolvers()
  t.after(() => gate.resolve())
  const calls = []
  const llm = {
    async *stream({ signal, messages }) {
      calls.push(signal)
      yield { type: 'text-delta', text: JSON.stringify({
        text: 'Show a minimal example of this query.', confidence: 0.85,
        ...(messages.at(-1).content[0].text.includes('"need":"latest"')
          ? {state:'open', scope:'text', decision:'apply', need:'latest', current:'Review the query'}
          : {basis:'application', anchor:'Review the query'}),
      }) + '\n' }
      await gate.promise
      yield { type: 'usage', usage: { outputTokens: 11 } }
      yield { type: 'finish', reason: { kind: 'stop' } }
    },
  }
  Object.assign(llm, overrides)
  const agents = { get: () => ({ session }) }
  const service = createSuggestionService({ get: key => ({ agents, llm })[key] }, { stateOf: () => ({ view }) })
  const start = () => service.start('s', [], { trigger: 'auto' })
  return { service, start, view, release: gate.resolve, calls }
}

test('only one wait per handle, bounded to 700 ms and woken by final completion', async t => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 1000 })
  const { service, start, release, calls } = fixture(t)
  const { requestId, supportsWait } = await start()
  assert.equal(supportsWait, true)
  await tick()
  let settled = false
  const wait = service.poll('s', requestId, true).then(result => { settled = true; return result })
  for (const snapshot of [await service.poll('s', requestId), await service.poll('s', requestId, true)]) {
    assert.equal(snapshot.done, false)
    assert.ok(snapshot.firstCandidateMs != null, 'fixture must have an interim draft')
    assert.deepEqual(snapshot.suggestions, [])
  }
  assert.equal((await service.poll('other', requestId, true)).error, 'not-found')
  t.mock.timers.tick(699)
  await tick()
  assert.equal(settled, false)
  t.mock.timers.tick(1)
  assert.equal((await wait).done, false)
  const next = service.poll('s', requestId, true)
  t.mock.timers.tick(1)
  release()
  const accepted = await next
  assert.equal(accepted.outcome, 'accepted')
  assert.equal(accepted.suggestions.length, 1)
  assert.equal(accepted.latencyMs, 701)
  const cached = await start()
  assert.equal(cached.cached, true)
  const hit = await service.poll('s', cached.requestId, true)
  assert.deepEqual(hit.suggestions, accepted.suggestions)
  assert.equal(hit.charged, false)
  assert.equal(calls.length, 1)
})

test('detaching a waiting tab wakes only that reader, final cancellation collects usage', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { service, start, release, calls } = fixture(t)
  const a = await start(), b = await start()
  await tick()
  const first = service.poll('s', a.requestId, true)
  const last = service.poll('s', b.requestId, true)
  await service.cancel('s', a.requestId)
  const detached = await first
  assert.equal(detached.outcome, 'cancelled')
  assert.equal(detached.charged, false)
  assert.equal(calls.length, 1)
  assert.equal(calls[0].aborted, false)
  await service.cancel('s', b.requestId)
  assert.equal(calls[0].aborted, true)
  release()
  const final = await last
  assert.equal(final.outcome, 'cancelled')
  assert.equal(final.charged, true)
  assert.equal(final.usage.outputTokens, 11)
  assert.deepEqual(final.suggestions, [])
})

test('a wait rechecks the turn and cannot expose a stale or timed-out draft', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  for (const expected of ['stale', 'timeout']) {
    const { service, start, release, calls, view } = fixture(t)
    const { requestId } = await start()
    await tick()
    if (expected === 'timeout') t.mock.timers.tick(9800)
    const wait = service.poll('s', requestId, true)
    if (expected === 'stale') {
      view.turn++
      release()
    } else {
      t.mock.timers.tick(200)
    }
    const result = await wait
    assert.equal(result.error, expected)
    assert.equal(result.done, true)
    assert.deepEqual(result.suggestions, [])
    assert.equal(calls[0].aborted, true)
  }
})

test('client negotiates a waiting poll and backs off if the transport drops the flag', async t => {
  const { service, view, release, calls } = fixture(t)
  const flags = []
  const rpc = {
    start: async (...args) => ({ ok: true, value: await service.start(...args) }),
    async poll(id, key, wait) {
      flags.push(wait)
      const value = await service.poll(id, key)
      release()
      return { ok: true, value }
    },
  }
  const result = await runClient({
    sessionId: 's', view, settings: { modelAuto: true }, rpc, onImpression() {},
  })
  assert.deepEqual(flags, [true, undefined])
  assert.equal(result.impressions.length, 1)
  assert.equal(calls.length, 1)
})

test('preparation and first nonempty text use separate host clocks and never replay for cache hits', async t => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 1000 })
  const { service, start } = fixture(t, {
    async resolveModelInfo() {
      t.mock.timers.tick(37)
      return {}
    },
    async *stream() {
      t.mock.timers.tick(41)
      yield { type: 'block-start' }
      yield { type: 'text-delta', text: '' }
      t.mock.timers.tick(13)
      yield { type: 'text-delta', text: '{"silent":' }
      t.mock.timers.tick(100)
      yield { type: 'text-delta', text: 'true}' }
      yield { type: 'finish', reason: { kind: 'stop' } }
    },
  })
  const first = await start()
  await tick()
  const value = await service.poll('s', first.requestId)
  assert.equal(value.outcome, 'abstained')
  assert.equal(value.prepareMs, 37)
  assert.equal(value.firstTextMs, 54)
  assert.equal(value.firstCandidateMs, null)
  assert.equal(value.latencyMs, 191)
  const cached = await service.poll('s', (await start()).requestId)
  assert.equal(cached.cached, true)
  assert.equal(cached.prepareMs, undefined)
  assert.equal(cached.firstTextMs, undefined)
})

test('interrupted calls retain only the timing stages actually reached', async t => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 1000 })
  for (const outcome of ['error', 'cancelled', 'timeout', 'late-error']) {
    const gate = Promise.withResolvers()
    t.after(() => gate.resolve())
    const { service, start } = fixture(t, {
      async *stream() {
        t.mock.timers.tick(100)
        if (outcome === 'late-error') yield { type: 'text-delta', text: 'partial' }
        await gate.promise
        yield { type: 'error' }
      },
    })
    const { requestId } = await start()
    await tick()
    if (outcome === 'cancelled') await service.cancel('s', requestId)
    if (outcome === 'timeout') t.mock.timers.tick(10000)
    gate.resolve()
    await tick()
    const result = await service.poll('s', requestId)
    assert.equal(result.outcome, outcome === 'late-error' ? 'error' : outcome)
    assert.equal(result.charged, true)
    assert.equal(result.prepareMs, 0)
    assert.equal(result.firstTextMs, outcome === 'late-error' ? 100 : null)
    assert.deepEqual(result.suggestions, [])
  }
})
