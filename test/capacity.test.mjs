import assert from 'node:assert/strict'
import test from 'node:test'
import { setImmediate as tick } from 'node:timers/promises'
import { createSuggestionService } from '../lib/host/index.js'

const capacity = 30
const blocked = { requestId: null, error: 'busy' }

function fixture(t, { onHistory, prepareCall, delayText = false } = {}) {
  const gate = Promise.withResolvers()
  t.after(() => gate.resolve())
  const calls = []
  const llm = {
    prepareCall,
    async *stream({ sessionId, signal }) {
      calls.push({ sessionId, signal })
      if (delayText) await gate.promise
      const text = JSON.stringify({
        text: 'Please clarify the query.', basis: 'clarification',
        anchor: 'Review the query', confidence: 0.9,
      })
      yield { type: 'text-delta', text: text + '\n' }
      if (sessionId.startsWith('slow')) await gate.promise
      yield { type: 'usage', usage: { inputTokens: 82, outputTokens: 11 } }
      yield { type: 'finish', reason: { kind: 'stop' } }
    },
  }
  const agents = {
    get: id => ({ session: {
      id,
      header: {},
      requestContext: () => ({ provider: 'offline', model: 'mock' }),
      deriveMessages: () => {
        onHistory?.(id)
        return [{ role: 'user', content: [{ type: 'text', text: 'Review the query.' }] }]
      },
    } }),
  }
  const service = createSuggestionService({ get: key => ({ agents, llm })[key] }, {
    stateOf: session => ({
      view: { turn: 1, opportunityId: session.id + ':1', lang: 'en', modelEligible: true, open: false },
    }),
  })
  const start = id => service.start(id, [], { trigger: 'auto' })
  async function collect(id, { requestId }) {
    const result = await service.poll(id, requestId)
    assert.equal(result.outcome, 'accepted', id)
    assert.equal(result.charged, true)
    assert.equal(result.suggestions.length, 1)
  }
  return { service, start, calls, release: gate.resolve, collect }
}

test('a burst of completed calls cannot evict an older in-flight call', async t => {
  const { service, start, calls, release, collect } = fixture(t)
  const slow = await start('slow')
  await tick()
  for (let i = 0; i < capacity; i++) {
    const id = 'fast' + i
    const fast = await start(id)
    await tick()
    await collect(id, fast)
  }
  assert.equal(calls.length, capacity + 1)
  assert.equal(calls[0].signal.aborted, false)
  const waiting = await service.poll('slow', slow.requestId)
  assert.equal(waiting.done, false)
  assert.equal(waiting.charged, true)
  assert.deepEqual(waiting.suggestions, [])
  release()
  await tick()
  await collect('slow', slow)
})

test('full capacity rejects new work without billing or consuming its automatic turn', async t => {
  const reads = []
  const { service, start, calls, release, collect } = fixture(t, {
    onHistory(id) {
      reads.push(id)
      if (id === 'broken') throw Error('no history')
    },
  })
  const slots = await Promise.all(Array.from({ length: capacity }, (_, i) => start('slow' + i)))
  await tick()
  const reader = await start('slow0')
  assert.notEqual(reader.requestId, slots[0].requestId)
  assert.deepEqual(await start('overflow'), blocked)
  await tick()
  assert.equal(calls.length, capacity)
  assert.ok(calls.every(call => !call.signal.aborted))

  release()
  await tick()
  // An uncollected result still belongs to its original caller.
  assert.deepEqual(await start('overflow'), blocked)
  await collect('slow0', slots[0])
  assert.deepEqual(await start('overflow'), blocked)
  assert.equal(reads.length, capacity, 'joins and blocked starts never derive history')
  const shared = await service.poll('slow0', reader.requestId)
  assert.equal(shared.outcome, 'accepted')
  assert.equal(shared.charged, false)
  assert.deepEqual(await start('broken'), { requestId: null, error: 'missing-dialogue' })
  assert.deepEqual(await service.poll('slow0', reader.requestId), shared, 'failed admission keeps the previous result')
  const admitted = await start('overflow')
  await tick()
  await collect('overflow', admitted)
  for (let i = 1; i < capacity; i++) await collect('slow' + i, slots[i])
  assert.deepEqual(calls.slice(capacity).map(call => call.sessionId), ['overflow'])
})

test('preparation includes deriving history, separately from waiting for the first text', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: 1000 })
  const { service, start, release } = fixture(t, {
    onHistory: () => t.mock.timers.tick(23),
    delayText: true,
  })
  const first = await start('fast')
  await tick()
  t.mock.timers.tick(41)
  release()
  const result = await service.poll('fast', first.requestId, true)
  assert.equal(result.prepareMs, 23)
  assert.equal(result.firstTextMs, 41)
  assert.equal(result.latencyMs, 64)
})

test('final cancellation during unresponsive preparation wakes readers without dispatching', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const pending = Promise.withResolvers()
  t.after(() => pending.resolve())
  const signals = []
  const { service, start, calls } = fixture(t, {
    async prepareCall(config, signal) {
      signals.push(signal)
      await pending.promise
      return { config, stream: this.stream }
    },
  })
  const a = await start('fast')
  const b = await start('fast')
  const wait = service.poll('fast', b.requestId, true)
  await service.cancel('fast', a.requestId)
  assert.equal(signals.length, 1)
  assert.equal(signals[0].aborted, false)
  assert.equal((await service.poll('fast', b.requestId)).done, false)
  await service.cancel('fast', b.requestId)
  assert.equal(signals[0].aborted, true)
  const result = await service.poll('fast', b.requestId)
  assert.equal(result.done, true)
  assert.deepEqual(await wait, result)
  assert.equal(result.outcome, 'cancelled')
  assert.equal(result.charged, false)
  assert.ok(Object.values(result.usage).every(value => value === 0))
  pending.resolve()
  await tick()
  assert.equal(calls.length, 0)
  assert.deepEqual(await service.poll('fast', b.requestId), result)
})

test('unary suggestions accept late first text and stop at the same host timeout', async t => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 1000 })
  for (const delay of [6620, 10_000]) {
    const { service, calls, release } = fixture(t, { delayText: true })
    const waiting = service.suggest('fast')
    await tick()
    // Flush each wait separately, including the old six-second cutoff.
    for (let elapsed = 0; elapsed < delay; elapsed += 100) {
      t.mock.timers.tick(Math.min(100, delay - elapsed))
      await tick()
    }
    assert.equal(calls.length, 1)
    if (delay === 10_000) {
      assert.equal(calls[0].signal.aborted, true)
      assert.equal(await waiting, null)
    } else {
      assert.equal(calls[0].signal.aborted, false)
      release()
      assert.equal((await waiting).suggestions.length, 1)
    }
  }
})

test('only abandoned results past the collection window can free a slot without polling', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() })
  const { start, calls, collect } = fixture(t)
  await Promise.all(Array.from({ length: capacity }, (_, i) => start('fast' + i)))
  await tick()
  t.mock.timers.tick(29_999)
  assert.deepEqual(await start('overflow'), blocked)
  t.mock.timers.tick(1)
  const next = await start('overflow')
  await tick()
  await collect('overflow', next)
  assert.equal(calls.length, capacity + 1)
})

test('cancelling either tab or any cached reader leaves all other subscribers untouched', async t => {
  for (const cancelOriginal of [true, false]) {
    const { service, start, calls, release } = fixture(t)
    const original = await start('slow')
    const joined = await start('slow')
    const [closing, reading] = cancelOriginal ? [original, joined] : [joined, original]
    await tick()
    assert.notEqual(closing.requestId, reading.requestId)
    assert.equal(await service.cancel('other', reading.requestId), false)
    assert.equal(await service.cancel('slow', closing.requestId), true)
    assert.equal(await service.cancel('slow', closing.requestId), true)
    const detached = await service.poll('slow', closing.requestId)
    assert.equal(detached.done, true)
    assert.equal(detached.outcome, 'cancelled')
    assert.equal(detached.charged, false)
    assert.deepEqual(detached.suggestions, [])
    assert.equal(calls[0].signal.aborted, false)
    release()
    await tick()
    const delivered = await service.poll('slow', reading.requestId)
    assert.equal(delivered.outcome, 'accepted')
    assert.equal(delivered.charged, true)
    assert.equal(delivered.usage.inputTokens, 82)
    assert.deepEqual(await service.poll('slow', closing.requestId), detached)
    const first = await start('slow')
    const second = await start('slow')
    assert.equal(first.cached, true)
    assert.notEqual(first.requestId, second.requestId)
    assert.equal(await service.cancel('slow', first.requestId), true)
    assert.equal(await service.cancel('slow', reading.requestId), true)
    assert.equal((await service.poll('slow', first.requestId)).outcome, 'cancelled')
    for (const cached of [second, await start('slow')]) {
      assert.equal((await service.poll('other', cached.requestId)).error, 'not-found')
      assert.equal(await service.cancel('other', cached.requestId), false)
      const result = await service.poll('slow', cached.requestId)
      assert.deepEqual(result.suggestions, delivered.suggestions)
      assert.equal(result.cached, true)
      assert.equal(result.charged, false)
      assert.ok(Object.values(result.usage).every(n => n === 0))
    }
    assert.equal(calls.length, 1)
  }
})

test('only the final cancellation aborts the provider and collects late usage', async t => {
  const { service, start, calls, release } = fixture(t)
  const [a, b] = await Promise.all([start('slow'), start('slow')])
  await tick()
  await service.cancel('slow', a.requestId)
  assert.equal(calls[0].signal.aborted, false)
  await service.cancel('slow', b.requestId)
  assert.equal(calls[0].signal.aborted, true)
  release()
  await tick()
  const other = await service.poll('slow', a.requestId)
  assert.equal(other.charged, false)
  assert.equal(other.outcome, 'cancelled')
  const last = await service.poll('slow', b.requestId)
  assert.equal(last.charged, true)
  assert.equal(last.usage.outputTokens, 11)
  assert.equal(last.outcome, 'cancelled')
  assert.deepEqual(last.suggestions, [])
  assert.equal((await start('slow')).error, 'stale')
  assert.equal(calls.length, 1)
})

test('first terminal poll can claim usage even if the starting tab disappeared', async t => {
  const { service, start, calls, release } = fixture(t)
  const a = await start('slow')
  const b = await start('slow')
  release()
  await tick()
  const result = await service.poll('slow', b.requestId)
  assert.equal(result.charged, true)
  assert.equal(result.usage.inputTokens, 82)
  assert.deepEqual(await service.poll('slow', b.requestId), result)
  const late = await service.poll('slow', a.requestId)
  assert.equal(late.charged, false)
  assert.equal(late.cached, true)
  assert.equal(late.usage.inputTokens, 0)
  assert.deepEqual(late.suggestions, result.suggestions)
  assert.equal(calls.length, 1)
})

test('a manual click may join automatic work without reassigning its budget', async t => {
  const { service, start, calls, release } = fixture(t)
  const auto = await start('slow')
  const manual = await service.start('slow', [], { trigger: 'manual' })
  await tick()
  await service.cancel('slow', auto.requestId)
  assert.equal(calls[0].signal.aborted, false)
  release()
  await tick()
  const result = await service.poll('slow', manual.requestId)
  assert.equal(result.outcome, 'accepted')
  assert.equal(result.billingTrigger, 'auto')
  assert.equal(result.charged, true)
  assert.equal(calls.length, 1)
})

test('a burst of unpolled handles has a bounded lifetime without evicting live subscribers', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() })
  const { service, start, calls, release, collect } = fixture(t)
  const readers = await Promise.all(Array.from({ length: 32 }, () => start('slow')))
  assert.equal(new Set(readers.map(r => r.requestId)).size, 32)
  assert.deepEqual(await start('slow'), blocked)
  release()
  await tick()
  await collect('slow', readers[0])
  assert.equal((await start('slow')).cached, true)
  assert.deepEqual(await start('slow'), blocked)
  t.mock.timers.tick(30_000)
  assert.equal((await start('slow')).cached, true)
  assert.equal((await service.poll('slow', readers.at(-1).requestId)).outcome, 'accepted')
  assert.equal(calls.length, 1)
})

test('a completed call with only abandoned readers does not block future cache reads', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() })
  const { service, start, calls, release } = fixture(t)
  const readers = await Promise.all(Array.from({ length: 32 }, () => start('slow')))
  release()
  await tick()
  t.mock.timers.tick(29_999)
  assert.deepEqual(await start('slow'), blocked)
  t.mock.timers.tick(1)
  const replay = await start('slow')
  assert.equal(replay.cached, true)
  assert.equal((await service.poll('slow', replay.requestId)).outcome, 'accepted')
  assert.equal((await service.poll('slow', readers[0].requestId)).error, 'not-found')
  assert.equal(calls.length, 1)
})
