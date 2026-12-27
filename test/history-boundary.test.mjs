import assert from 'node:assert/strict'
import test from 'node:test'
import { compactHistory, visibleHistory } from '../lib/host/history.js'
import { createSuggestionService } from '../lib/host/index.js'

const message = (role, text) => ({ role, content: [{ type: 'text', text }] })
const user = text => message('user', text)
const answer = text => message('assistant', text)
const image = { role: 'user', source: { kind: 'user' }, content: [{ type: 'image', data: 'private-image' }] }
const old = [user('Compare database indexes.'), answer('Indexes can help locate rows.')]
const task = { goal: { objective: 'Compare database indexes.', phase: 'active' } }
const coverage = () => ({ clippedAnswer: false, clippedRequest: false })

async function replay(history, draft, { state = {}, protocol = 2, contextMode = 'compact' } = {}) {
  const view = { turn: 2, opportunityId: 'test:2', open: false, modelEligible: true, lang: 'en', cacheReadTokens: 100 }
  const session = {
    id: 'test', deriveMessages: () => history,
    requestContext: () => ({ provider: 'fixture', model: 'offline' }),
  }
  const calls = []
  const services = {
    agents: { get: () => ({ session }) },
    llm: { async *stream(request) {
      calls.push(request.messages)
      yield { type: 'text-delta', text: JSON.stringify(draft) }
      yield { type: 'finish', reason: { kind: 'stop' } }
    } },
  }
  const host = createSuggestionService({ get: key => services[key] }, { stateOf: () => ({ view, ...state }) })
  const start = await host.start('test', [], { trigger: 'manual', contextMode, ...(protocol === 2 && { protocol }) })
  const result = start.requestId ? await host.poll('test', start.requestId, true) : start
  return { calls, result }
}

test('an attachment-only user cannot restore previous permissions or fall back to a task', async () => {
  for (const protocol of [1, 2]) {
    for (const input of [image, user('  '), { role: 'user', content: [] }]) {
      const history = [...old, input, answer('Here is your photo.')]
      const { calls, result } = await replay(history, {}, { protocol, state: task })
      assert.equal(result.error, 'missing-dialogue')
      assert.deepEqual(calls, [])
    }
  }
})

test('fresh visible text after an attachment boundary keeps only the new conversation', async () => {
  const caption = user('Describe the lighting.')
  caption.content.unshift(...image.content)
  const history = [...old, image, answer('A waterfront.'), caption, answer('The scene is backlit.')]
  const { calls, result } = await replay(history, { state: 'complete', decision: 'silent' })
  assert.equal(result.outcome, 'abstained')
  assert.equal(calls.length, 1)
  const prompt = JSON.stringify(calls[0])
  assert.match(prompt, /Describe the lighting/u)
  assert.doesNotMatch(prompt, /private-image|database indexes|waterfront/u)
})

test('a credential split at an excerpt boundary cannot leak a partial value to inference', async () => {
  for (const contextMode of ['compact', 'cached']) {
    const limit = contextMode === 'compact' ? 10000 : 32000
    const head = Math.floor((limit - 3) / 3)
    const value = 'x'.repeat(head - 16) + ' password = ' + 'sample'.repeat(4) + ' '.repeat(limit) + 'end'
    for (const protocol of [1, 2]) {
      const { result, calls } = await replay([old[0], answer(value)], {}, { protocol, contextMode })
      assert.equal(result.error, 'ineligible')
      assert.deepEqual(calls, [])
    }
  }
  const hidden = message('tool', 'password = ' + 'sample'.repeat(4))
  const { result } = await replay([...old, hidden], { state: 'complete', decision: 'silent' })
  assert.equal(result.outcome, 'abstained')
})

test('the twelve-message cutoff signals an omitted user even behind older assistant or tool entries', () => {
  const twelve = Array.from({ length: 6 }, () => old).flat()
  for (const preceding of [[], [answer('Introduction.')], [user('Remember this.'), answer('OK.'), { role: 'tool' }]]) {
    const flags = coverage()
    const rows = compactHistory([...preceding, ...twelve], flags)
    assert.equal(rows.length, 12)
    assert.equal(flags.clippedRequest, preceding.some(row => row.role === 'user'))
    assert.equal(flags.clippedAnswer, false)
  }
})

const draft = {
  state: 'conflict', decision: 'correct', need: 'latest', scope: 'text', confidence: 0.9,
  text: 'Can you correct the comparison using the original criteria?',
}
const crossing = 'aaaaaaaa\n…\nbbbbbbbb'
const long = 'a'.repeat(23500) + 'b'.repeat(23500)

test('a quote spanning an artificial gap fails on compact and cached current answers', async () => {
  const history = [old[0], answer(long)]
  for (const contextMode of ['compact', 'cached']) {
    const rows = contextMode === 'cached' ? visibleHistory(history, 32000) : compactHistory(history)
    assert.ok(rows.at(-1).text.includes(crossing))
    assert.ok(!long.includes(crossing))
    for (const current of [crossing, 'aaaaaaaa', 'bbbbbbbb']) {
      const { result } = await replay(history, { ...draft, current }, { contextMode })
      assert.equal(result.contextMode, contextMode)
      assert.equal(result.outcome, current === crossing ? 'invalid' : 'accepted')
      if (current === crossing) assert.deepEqual(result.rejections, { evidence: 1 })
    }
  }
})

test('prior evidence remains tied to the right numbered user after two clipping passes', async () => {
  const history = [user(long), old[1], user('Review now.' + 'c'.repeat(3990)), answer('Data compared.' + 'd'.repeat(3990))]
  const rows = compactHistory(history)
  assert.ok(rows[0].text.length < 4000)
  assert.ok(rows[0].text.includes(crossing))
  assert.ok(rows.every(row => Object.keys(row).join(',') === 'role,text'))
  for (const quote of [crossing, 'aaaaaaaa', 'bbbbbbbb']) {
    const { result } = await replay(history, { ...draft, need: 'U1', prior: [quote], current: 'Data compared.' })
    assert.equal(result.outcome, quote === crossing ? 'invalid' : 'accepted')
    if (quote === crossing) assert.deepEqual(result.rejections, { evidence: 1 })
  }
})

test('a literal ellipsis is valid evidence when it occurs within an intact fragment', async () => {
  for (const text of [crossing, crossing + long, long + crossing]) {
    const { result } = await replay([old[0], answer(text)], { ...draft, current: crossing })
    assert.equal(result.outcome, 'accepted')
  }
})

test('neither open drafts nor redundant silence metadata may bridge a clipped latest user message', async () => {
  const history = [user(long), answer('Here are the available options.')]
  for (const contextMode of ['compact', 'cached']) {
    for (const current of [crossing, 'bbbbbbbb']) {
      for (const candidate of [
        { ...draft, state:'open', decision:'verify', current },
        { ...draft, state:'complete', decision:'silent', current, text:'' },
      ]) {
        const { result } = await replay(history, candidate, { contextMode })
        assert.equal(result.outcome, current === crossing ? 'invalid'
          : candidate.decision === 'silent' ? 'abstained' : 'accepted')
      }
    }
  }
})
