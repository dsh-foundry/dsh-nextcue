import test from 'node:test'
import assert from 'node:assert/strict'
import { createSuggestionService, parseSuggestion } from '../lib/host/index.js'

function candidate(text, intent = 'verify-result', refs = ['#1'], extras = {}) {
  return JSON.stringify({ text, intent, refs, confidence: 0.8, basis: 'verification', anchor: '核对 #1 标题', ...extras }) + '\n'
}

function fixture(streamOutput, overrides = {}) {
  const chunks = Array.isArray(streamOutput) ? streamOutput : [streamOutput]
  const state = {
    ...overrides.state,
    view: { turn: 1, open: false, hardSilence: false, modelEligible: true,
      opportunityId: 's:1:request-title', requestKind: null, requestRefs: [], lang: 'zh',
      cue: null, manual: null, candidates: [], ...overrides.state?.view },
  }
  const history = overrides.history ?? [
    { role: 'user', content: [{ type: 'text', text: '核对 #1 标题' }] },
    { role: 'assistant', content: [{ type: 'text', text: '请确认 #1 的 PR 标题，负责人是 @alice。' }] },
  ]
  const session = {
    id: 's',
    header: {},
    requestContext: () => overrides.route ?? { provider: 'deepseek', model: 'deepseek-chat' },
    deriveMessages: () => history,
  }
  const calls = []
  const ctx = {
    get: (name) => {
      if (name === 'agents') return { get: key => key === 's' ? { session } : undefined }
      if (name === 'llm') {
        return {
          stream: async function* stream(options) {
            calls.push(options)
            for (const text of chunks) {
              if (options.signal.aborted) break
              yield { type: 'text-delta', text }
              await new Promise(resolve => setTimeout(resolve, 10))
            }
            yield { type: 'usage', usage: { inputTokens: 100, cacheReadTokens: 300, outputTokens: 15 } }
            yield { type: 'finish', reason: { kind: 'stop' } }
          },
          ...overrides.llm,
        }
      }
      return undefined
    },
  }
  const handle = { stateOf: () => state }
  return { service: createSuggestionService(ctx, handle), state, calls }
}

async function completed(service, requestId) {
  for (let i = 0; i < 60; i += 1) {
    const value = await service.poll('s', requestId)
    if (value.done) return value
    await new Promise(resolve => setTimeout(resolve, 10))
  }
  throw Error('model request did not complete')
}

test('the suggestion service returns one validated draft without padding', async () => {
  const { service } = fixture(candidate('请核对 #1 的 PR 标题并说明差异。'))
  assert.equal(service.start.length, 3, 'Harness RPC parameters must not use defaults')
  const result = await service.suggest('s')
  assert.equal(result.turn, 1)
  assert.equal(result.suggestions.length, 1)
  const cue = result.suggestions[0]
  assert.equal(cue.source, 'model.followup')
  assert.equal(cue.carrier, 'draft')
  assert.equal(cue.safety, 'fill')
  assert.equal(cue.text.zh, '请核对 #1 的 PR 标题并说明差异。')
  assert.equal(cue.label.zh, cue.insert.zh)
  assert.equal(cue.intent, 'verify-result')
  assert.deepEqual(cue.refs, ['#1'])
  assert.equal(cue.evidence.at(-1).source, 'model.followup')
})

test('invalid references and explicit silence never become candidates', async () => {
  for (const line of [candidate('请确认 #999 标题。', 'confirm-request', ['#999']), JSON.stringify({ silent: true })]) {
    const { service } = fixture(line)
    assert.equal(await service.suggest('s'), null)
  }
})

test('validates displayed identifiers, metadata and intent independently', () => {
  assert.equal(parseSuggestion('{"text":"确认 #1","refs":["#1"]}', ['#1'], 'zh').text, '确认 #1')
  assert.equal(parseSuggestion('{"text":"确认 #2","refs":[]}', ['#1'], 'zh'), null)
  assert.equal(parseSuggestion('{"label":"#999","text":"确认 #1","refs":["#1"]}', ['#1'], 'zh'), null)
  assert.equal(parseSuggestion('{"text":"确认 #2","refs":["#1"]}', ['#1', '#2'], 'zh'), null)
  assert.equal(parseSuggestion('{"text":"核对 src/new.js","refs":[]}', ['#1'], 'zh'), null)
  assert.equal(parseSuggestion('{"text":"确认 #1","intent":"other","refs":["#1"]}', ['#1'], 'zh'), null)
  assert.equal(parseSuggestion('{"text":"确认 #1","confidence":0.1}', ['#1'], 'zh'), null)
  assert.equal(parseSuggestion('not json', ['#1'], 'zh'), null)
})

test('an external action or invented permission is rejected as a whole, never rewritten', async () => {
  for (const draft of ['我同意，请核对 #1 标题。', '请发送 #1 的 PR 标题给 @alice。', '请推送 #1 的改动。']) {
    const { service } = fixture(candidate(draft))
    const started = await service.start('s', [], { trigger: 'manual' })
    const result = await completed(service, started.requestId)
    assert.deepEqual(result.suggestions, [])
    assert.ok(result.rejections.constraint || result.rejections.externalAction)
  }
})

test('start/poll streams and deduplicates candidates and counts usage once', async () => {
  const first = candidate('请核对 #1 的 PR 标题。')
  const second = candidate('请列出 #1 的 PR 标题需要确认的问题。', 'clarify')
  const { service, calls } = fixture([first, first, second])
  const started = await service.start('s', [])
  const duplicate = await service.start('s', [])
  assert.notEqual(duplicate.requestId, started.requestId)
  assert.equal(started.opportunityId, 's:1:request-title')
  const value = await completed(service, started.requestId)
  assert.equal(value.suggestions.length, 2)
  assert.equal(value.usage.inputTokens, 100)
  assert.equal(value.charged, true)
  assert.equal(value.cached, false)
  assert.equal(value.contextMode, 'compact')
  assert.ok(value.firstCandidateMs >= 0)
  const shared = await completed(service, duplicate.requestId)
  assert.deepEqual(shared.suggestions, value.suggestions)
  assert.equal(shared.cached, true)
  assert.equal(shared.charged, false)
  assert.ok(Object.values(shared.usage).every(n => n === 0))
  const cached = await service.start('s', [])
  assert.equal(cached.cached, true)
  const replay = await service.poll('s', cached.requestId)
  assert.equal(replay.charged, false)
  assert.equal(replay.usage.outputTokens, 0)
  assert.deepEqual(replay.suggestions, value.suggestions)
  assert.equal(calls.length, 1)
  assert.deepEqual(calls[0].tools, [])
})

test('allows non-request follow-up with no deterministic candidate', async () => {
  const { service, calls } = fixture(candidate('请按照上面的比较列出迁移清单。', 'complete-deliverable', [], {anchor: '提供迁移清单'}), {
    state: { requestDetails: null, pendingAction: '迁移清单', view: {
      turn: 2, open: false, hardSilence: false, modelEligible: true,
      opportunityId: 's:2:undelivered', requestKind: null, lang: 'zh', cue: null, cacheReadTokens: 400,
    } },
    history: [
      { role: 'user', content: [{ type: 'text', text: '对比 A 和 B，再提供迁移清单。' }] },
      { role: 'assistant', content: [{ type: 'text', text: '对比已完成。' }] },
    ],
  })
  const started = await service.start('s', [])
  const value = await completed(service, started.requestId)
  assert.equal(value.suggestions[0].source, 'model.followup')
  assert.equal(value.suggestions[0].intent, 'complete-deliverable')
  assert.equal(value.contextMode, 'cached')
  assert.equal(calls[0].messages.length, 3)
  assert.match(calls[0].messages[0].content[0].text, /迁移清单/u)
})

test('automatic model-only suggestions require contemporary evidence and a minimum usefulness threshold', async () => {
  const state = { requestDetails: null, view: { turn: 2, open: false, hardSilence: false, modelEligible: true,
    opportunityId: 's:2:report', requestKind: null, lang: 'en', cue: null } }
  const history = [
    { role: 'user', content: [{ type: 'text', text: 'Compare A and B, then provide a migration checklist.' }] },
    { role: 'assistant', content: [{ type: 'text', text: 'Comparison is complete. The migration checklist is still missing.' }] },
  ]
  for (const [extra, expected] of [
    [{ basis: 'unfulfilled', anchor: 'migration checklist is still missing', confidence: 0.85 }, 1],
    [{ basis: 'unfulfilled', anchor: 'an invented observation', confidence: 0.9 }, 0],
    [{ basis: 'unfulfilled', anchor: 'migration checklist is still missing', confidence: 0.65 }, 1],
    [{ basis: 'unfulfilled', anchor: 'migration checklist is still missing', confidence: 0.59 }, 0],
    [{ confidence: 0.9 }, 0],
  ]) {
    const { service } = fixture(candidate('Please provide the migration checklist.', 'complete-deliverable', [],
      { label: 'Migration checklist', ...extra }), { state, history })
    const started = await service.start('s', [], { trigger: 'auto' })
    assert.equal((await completed(service, started.requestId)).suggestions.length, expected)
  }
})

test('automatic model suggestions can deepen a completed ordinary explanation', async () => {
  const state = { requestDetails: null, view: { turn: 2, open: false, hardSilence: false, modelEligible: true,
    opportunityId: 's:2:cache', requestKind: null, lang: 'zh', cue: null } }
  const history = [
    { role: 'user', content: [{ type: 'text', text: '用两句话解释 prompt 缓存命中。' }] },
    { role: 'assistant', content: [{ type: 'text', text: '前缀一致时可复用缓存，缓存也有存活时间限制。' }] },
  ]
  const { service, calls } = fixture(candidate('请举例解释缓存为什么会失效。', 'explain-result', [], {
    label: '缓存失效', basis: 'deepen', anchor: '存活时间限制', confidence: 0.62,
  }), { state, history })
  const started = await service.start('s', [], { trigger: 'auto' })
  const value = await completed(service, started.requestId)
  assert.equal(value.suggestions.length, 1)
  assert.equal(value.suggestions[0].source, 'model.followup')
  const instruction = calls[0].messages[0].content[0].text
  assert.match(instruction, /open-ended goals/u)
  assert.ok(instruction.lastIndexOf('{"decision":"silent"}') > instruction.indexOf('End of data.'))
})

test('cached automatic evidence can quote the middle of a long current answer but not an older turn', async () => {
  const state = { requestDetails: null, view: { turn: 2, open: false, hardSilence: false, modelEligible: true,
    cacheReadTokens: 300, opportunityId: 's:2:cache-long', requestKind: null, lang: 'en', cue: null } }
  const padding = 'Example discussion. '.repeat(300)
  const history = [
    { role: 'user', content: [{ type: 'text', text: 'Explain database indexes.' }] },
    { role: 'assistant', content: [{ type: 'text', text: 'Index scan costs depend on selectivity.' }] },
    { role: 'user', content: [{ type: 'text', text: 'Explain prompt caching in detail.' }] },
    { role: 'assistant', content: [{ type: 'text', text: padding + 'Exact cache expiry depends on the provider.' + padding }] },
  ]
  for (const [anchor, count] of [['Exact cache expiry depends on the provider.', 1], ['Index scan costs depend on selectivity.', 0]]) {
    const { service, calls } = fixture(candidate('Please compare how providers set cache expiration.', 'compare-options', [], {
      label: 'Compare cache expiration', basis: 'deepen', anchor, confidence: 0.8,
    }), { state, history })
    const started = await service.start('s', [], { trigger: 'auto' })
    const value = await completed(service, started.requestId)
    assert.equal(value.suggestions.length, count)
    assert.equal(value.contextMode, 'cached')
    assert.equal(calls[0].messages.length, 5)
  }
})

test('legacy rules never enter the model prompt, candidate text, evidence or ordering', async () => {
  const marker = 'LOCAL_RULE_MUST_NOT_LEAK'
  const legacy = { source: 'context.pending-action', text: {zh:marker}, insert: {zh:marker}, refs:['#999'], intent:'fix-failure' }
  const state = { pendingAction:marker, intentCandidates:[marker], topic:marker, view:{cue:legacy, manual:legacy, candidates:[legacy]} }
  const drafts = ['请帮我核对 #1 的标题。', '请说明 #1 的标题和目标有何不同。', '请为 #1 写一个标题备选。']
  const {service, calls} = fixture(drafts.map((text,i)=>candidate(text,'follow-up',['#1'],{confidence:.65+i*.1})),{state})
  const manual = await service.suggest('s')
  assert.deepEqual(manual.suggestions.map(x=>x.insert.zh),drafts)
  assert.ok(manual.suggestions.every(x=>x.source === 'model.followup' && x.evidence.length === 1))
  const auto = await service.start('s',[],{trigger:'auto'})
  assert.deepEqual((await completed(service,auto.requestId)).suggestions.map(x=>x.insert.zh),drafts.slice(0,1))
  assert.equal(calls.length,2)
  assert.ok(!JSON.stringify([calls,manual]).includes(marker))
})

test('manual and automatic requests both require the model to supply a real anchor and basis',async()=>{
  for(const trigger of ['auto','manual']) {
    for(const missing of ['anchor','basis','confidence']) {
      const {service} = fixture(candidate('请重新核对 #1 的标题。','verify-result',['#1'],{[missing]:undefined}))
      const started = await service.start('s',[],{trigger})
      const value = await completed(service,started.requestId)
      assert.equal(value.outcome,'invalid')
      assert.equal(value.suggestions.length,0)
    }
  }
})

test('cold context is bounded and uses visible dialogue only', async () => {
  const long = 'a'.repeat(8000)
  const history = Array.from({ length: 50 }, () => ({ role: 'assistant', content: [{ type: 'text', text: long }] }))
  history.push({ role: 'tool', content: [{ type: 'text', text: 'PRIVATE TOOL OUTPUT' }] })
  const { service, calls } = fixture('{"silent":true}', { history })
  const result = await service.start('s', [], { contextMode: 'compact' })
  await completed(service, result.requestId)
  const prompt = calls[0].messages[0].content[0].text
  assert.equal(calls[0].messages.length, 1)
  assert.ok(prompt.length < 15000)
  assert.ok(!prompt.includes('PRIVATE TOOL OUTPUT'))
})

test('hard silence and stale opportunity are checked at start and poll', async () => {
  const { service, state, calls } = fixture([
    candidate('请核对 #1 的 PR 标题。'),
    candidate('请列出 #1 的 PR 标题需要确认的问题。', 'clarify'),
  ])
  state.view.hardSilence = true
  assert.equal((await service.start('s', [])).requestId, null)
  state.view.hardSilence = false
  assert.equal((await service.start('s', [], { opportunityId: 'wrong' })).requestId, null)
  const started = await service.start('s', [], { opportunityId: state.view.opportunityId })
  state.view = { ...state.view, opportunityId: 's:1:other', requestKind: null, hardSilence: true }
  const polled = await completed(service, started.requestId)
  assert.equal(polled.error, 'stale')
  assert.equal(polled.suggestions.length, 0)
  assert.equal(calls[0].signal.aborted, true)
})

test('cancellation stops streaming and cannot return late suggestions', async () => {
  const { service, calls } = fixture([
    candidate('请核对 #1 的 PR 标题。'),
    candidate('请列出 #1 的 PR 标题需要确认的问题。', 'clarify'),
  ])
  const started = await service.start('s', [])
  assert.equal(await service.cancel('s', started.requestId), true)
  const polled = await completed(service, started.requestId)
  assert.equal(polled.suggestions.length, 0)
  assert.equal(polled.error, 'cancelled')
  assert.equal(calls[0].signal.aborted, true)
  assert.equal(polled.usage.inputTokens, 100)
})

test('general suggestions respect latest user restrictions including negation', async () => {
  const state = { requestDetails: null, view: { turn: 2, open: false, hardSilence: false, modelEligible: true,
    opportunityId: 's:2:read-only', requestKind: null, lang: 'en', cue: null } }
  const history = [
    { role: 'user', content: [{ type: 'text', text: 'Only inspect the file. Do not edit, commit or publish. Do not run tests.' }] },
    { role: 'assistant', content: [{ type: 'text', text: 'Inspected the file; there are two findings.' }] },
  ]
  for (const text of ['Edit the file', 'Commit the changes', 'Publish the results', 'Run the tests']) {
    const { service } = fixture(candidate(text, 'next-step', [], { label: 'Next', anchor:'Only inspect the file' }), { state, history })
    assert.equal(await service.suggest('s'), null)
  }
  const { service } = fixture(candidate('Explain the two findings without editing files.', 'explain-result', [], { label: 'Explain',anchor:'two findings' }), { state, history })
  const result = await service.suggest('s')
  assert.equal(result.suggestions.length, 1)
})

test('a new task cannot borrow concrete references from its previous turn', async () => {
  const { service } = fixture(candidate('请再次核对 #55 的标题。', 'verify-result', ['#55']), {
    state: { requestDetails: null, currentRefs: [], view: {
      turn: 2, open: false, hardSilence: false, modelEligible: true,
      opportunityId: 's:2:unrelated', requestKind: null, lang: 'zh', cue: null,
    } },
    history: [
      { role: 'user', content: [{ type: 'text', text: '核对 #55 的标题' }] },
      { role: 'assistant', content: [{ type: 'text', text: '#55 已核对。' }] },
      { role: 'user', content: [{ type: 'text', text: '新任务，比较 A 和 B。' }] },
      { role: 'assistant', content: [{ type: 'text', text: 'A 和 B 的比较如下。' }] },
    ],
  })
  assert.equal(await service.suggest('s'), null)
})

test('explicit abstention remains empty even if stray candidate lines follow', async () => {
  const { service } = fixture(['{"silent":true}\n', candidate('请核对 #1 的 PR 标题。')])
  const started = await service.start('s', [])
  const value = await completed(service, started.requestId)
  assert.equal(value.suggestions.length, 0)
  assert.equal(value.outcome, 'abstained')
})

test('permission to publish does not authorize a different external action', async () => {
  const state = { requestDetails: null, view: { turn: 2, open: false, hardSilence: false, modelEligible: true,
    opportunityId: 's:2:release', requestKind: null, lang: 'en', cue: null } }
  const history = [
    { role: 'user', content: [{ type: 'text', text: 'Draft the release notes and publish them.' }] },
    { role: 'assistant', content: [{ type: 'text', text: 'The notes are ready.' }] },
  ]
  const { service } = fixture(candidate('Delete the old release notes.', 'next-step', [], { label: 'Delete', anchor:'release notes' }), { state, history })
  assert.equal(await service.suggest('s'), null)
})

test('assistant examples cannot become first-person user facts in automatic or manual candidates', async () => {
  const state = { requestDetails: null, view: { turn: 1, open: false, hardSilence: false, modelEligible: true,
    opportunityId: 's:1:retrieval', requestKind: null, lang: 'zh', cue: null } }
  const history = [
    { role: 'user', content: [{ type: 'text', text: '我想给个人知识库增加检索能力，有哪些方案？' }] },
    { role: 'assistant', content: [{ type: 'text', text: '语料在几千到一万篇时，可以考虑混合检索；也可以先只用关键词。' }] },
  ]
  const invented = candidate('结合我的个人知识库规模（约几千篇技术笔记和文档），你会推荐先只用关键词检索，还是直接上混合检索？请给出理由。', 'compare-options', [], {
    label: '比较检索方案', basis: 'application', anchor: '可以考虑混合检索', confidence: 0.81,
  })
  const hypothetical = candidate('如果知识库有几千篇技术笔记，你更推荐关键词检索还是直接上混合检索？', 'compare-options', [], {
    label: '比较检索方案', basis: 'application', anchor: '可以考虑混合检索', confidence: 0.80,
  })
  for (const trigger of ['manual', 'auto']) {
    const { service } = fixture([invented, hypothetical], { state, history })
    const started = await service.start('s', [], { trigger })
    const value = await completed(service, started.requestId)
    assert.equal(value.suggestions.length, 1)
    assert.match(value.suggestions[0].text.zh, /^如果知识库/u)
  }
  const grounded = fixture(invented, { state, history: [
    { role: 'user', content: [{ type: 'text', text: '我的知识库有约几千篇技术笔记和文档。有哪些检索方案？' }] },
    history[1],
  ] })
  const started = await grounded.service.start('s', [], { trigger: 'auto' })
  assert.equal((await completed(grounded.service, started.requestId)).suggestions.length, 1)
})

test('hypothetical numerical scale and architecture stay hypothetical', async () => {
  const state = { requestDetails: null, view: { turn: 1, open: false, hardSilence: false, modelEligible: true,
    opportunityId: 's:1:architecture', requestKind: null, lang: 'en', cue: null } }
  const history = [
    { role: 'user', content: [{ type: 'text', text: 'If my knowledge base has 5,000 documents, how should I index it?' }] },
    { role: 'assistant', content: [{ type: 'text', text: 'For example, a knowledge base might use PostgreSQL and keyword indexes.' }] },
  ]
  for (const text of ['Given my knowledge base has 5,000 documents, compare index options.', 'Given my knowledge base uses PostgreSQL, help design the index.']) {
    const { service } = fixture(candidate(text, 'compare-options', [], { label: 'Design index', anchor:'knowledge base' }), { state, history })
    assert.equal(await service.suggest('s'), null)
  }
  const { service } = fixture(candidate('If my knowledge base uses PostgreSQL, how would keyword indexing work?', 'explain-result', [], { label: 'Keyword index',anchor:'knowledge base' }), { state, history })
  assert.equal((await service.suggest('s')).suggestions.length, 1)
})

test('auxiliary reasoning is turned off only for an exact route that advertises it', async () => {
  for (const offeredOff of [true, false]) {
    const route = Object.freeze({ provider: offeredOff ? 'deepseek-account' : 'other-provider', model: 'chosen-model', reasoningEffort: 'high' })
    const { service, calls } = fixture(candidate('请核对 #1 的 PR 标题。'), {
      route,
      llm: {
        async prepareCall(config, _signal, configure) {
          const { provider, model, ...controls } = config
          const info = { reasoning: { efforts: (offeredOff ? ['off', 'high'] : ['high']).map(id => ({ id })) } }
          const chosen = configure(controls, info)
          const resolved = { provider, model, ...chosen }
          return { config: resolved, stream: options => this.stream(options) }
        },
      },
    })
    const started = await service.start('s', [], { trigger: 'auto' })
    const value = await completed(service, started.requestId)
    assert.equal(value.outcome, 'accepted')
    assert.equal(value.reasoningEffort, offeredOff ? 'off' : null)
    assert.equal(calls[0].reasoningEffort, offeredOff ? 'off' : undefined)
    assert.equal(calls[0].provider, route.provider)
    assert.equal(calls[0].model, route.model)
    assert.equal(calls[0].maxTokens, 320)
    assert.equal(route.reasoningEffort, 'high')
  }
})

test('older hosts use exact capability metadata or leave reasoning defaults untouched', async () => {
  for (const metadata of [{ reasoning: { efforts: [{ id: 'off' }] } }, { reasoning: { efforts: [{ id: 'high' }] } }, null]) {
    const { service, calls } = fixture(candidate('请核对 #1 的 PR 标题。'), {
      llm: {
        async resolveModelInfo(provider, model) {
          assert.equal(provider, 'deepseek')
          assert.equal(model, 'deepseek-chat')
          if (metadata === null) throw Error('capability unavailable')
          return metadata
        },
      },
    })
    const started = await service.start('s', [])
    const value = await completed(service, started.requestId)
    assert.equal(value.outcome, 'accepted')
    assert.equal(calls[0].maxTokens, 512)
    assert.equal(calls[0].reasoningEffort, metadata?.reasoning.efforts[0].id === 'off' ? 'off' : undefined)
  }
})

test('automatic requests return at most one candidate and report aggregate outcomes', async () => {
  const lines = [
    candidate('请核对 #1 的 PR 标题。'),
    candidate('请核对 #1 的 PR 标题并说明差异。'),
    candidate('请核对 #1 的 PR 标题是否完整。'),
  ]
  const { service, calls } = fixture(lines)
  const started = await service.start('s', [], { trigger: 'auto' })
  const value = await completed(service, started.requestId)
  assert.equal(value.suggestions.length, 1)
  assert.equal(value.outcome, 'accepted')
  assert.match(calls[0].messages[0].content[0].text, /Return one NDJSON object/u)
  for (const [output, outcome] of [
    [candidate('请核对 #999 的 PR 标题。', 'verify-result', ['#999']), 'invalid'],
    ['', 'empty'],
    ['{"silent":true}', 'abstained'],
  ]) {
    const { service } = fixture(output)
    const started = await service.start('s', [], { trigger: 'auto' })
    const value = await completed(service, started.requestId)
    assert.equal(value.outcome, outcome)
    assert.equal(value.suggestions.length, 0)
  }
})

test('auto suggestions reject an exact recycled question and preserve the next valid model text', async () => {
  const query = 'Explain how a cache expires.'
  const history = [{ role: 'user', content: [{ type: 'text', text: query }] },
    { role: 'assistant', content: [{ type: 'text', text: 'The cache expires after a timeout.' }] }]
  const state = { requestDetails: null, view: { turn: 1, open: false, modelEligible: true, lang: 'en', cue: null } }
  const extras = { label: 'More', basis: 'application', anchor: 'after a timeout' }
  const { service } = fixture([query, 'Show a concrete cache timeout example.']
    .map(text => candidate(text, 'follow-up', [], extras)), { state, history })
  const started = await service.start('s', [], { trigger: 'auto' })
  const value = await completed(service, started.requestId)
  assert.deepEqual(value.suggestions.map(x => x.insert.en), ['Show a concrete cache timeout example.'])
})

test('many intermediate replies cannot displace the user goal in compact mode', async () => {
  const history = [{ role: 'user', content: [{ type: 'text', text: 'Compare the two e-readers. Use only the supplied facts.' }] },
    ...Array.from({ length: 20 }, (_, i) => ({ role: 'assistant', content: [{ type: 'text', text: 'x'.repeat(4500) + 'Result ' + i }] }))]
  const { service, calls } = fixture('{"silent":true}', { history })
  const started = await service.start('s', [], { contextMode: 'compact' })
  await completed(service, started.requestId)
  const text = calls[0].messages[0].content[0].text
  assert.match(text, /Use only the supplied facts/)
  assert.match(text, /Result 19/)
  assert.ok(text.length < 15000)
})

test('a carried restriction blocks new bookings and allows a schedule review', async () => {
  const state = { requestDetails: null, userIntent: { noBooking: true }, view: {
    turn: 2, open: false, modelEligible: true, lang: 'en', cue: null } }
  const { service } = fixture([candidate('Book a hotel.', 'next-step', []), candidate('Check the schedule.', 'verify-result', [])], { state })
  const value = await service.suggest('s')
  assert.deepEqual(value.suggestions.map(x => x.insert.en), ['Check the schedule.'])
})

test('registers the projection and RPC via the scoped Harness plugin context', async () => {
  const { apply } = await import('../lib/host/index.js')
  const registrations = []
  await apply({
    get root() { throw new Error('cannot get property "root" without inject') },
    sessionProjections: { async register(def) { registrations.push(def.name ?? def.key); return {} } },
    provide(key, service) {
      registrations.push(key)
      assert.equal(service.typertRemote.service, service)
      assert.equal(typeof service.start, 'function')
    },
  })
  assert.deepEqual(registrations, ['nextcue', 'nextCueSuggestions'])
})

test('rejection counts distinguish format, references and constraints without leaking text', async () => {
  const { service } = fixture('not JSON\n' + candidate('请核对 #999 的标题。', 'verify-result', ['#999']) + candidate('请推送 #1 的改动。'))
  const started = await service.start('s', [])
  const value = await completed(service, started.requestId)
  assert.equal(value.outcome, 'invalid')
  assert.deepEqual(value.rejections, { format: 1, reference: 1, externalAction: 1 })
})

test('ordinary suggestions infer intent from basis without weakening evidence or scoped validation', async () => {
  const state = { requestDetails: null, view: { turn: 1, open: false, modelEligible: true, lang: 'zh', cue: null } }
  const history = [{ role: 'user', content: [{ type: 'text', text: '我想学会识别幸存者偏差。' }] }]
  const text = '请出一道生活中的幸存者偏差练习题，先不公布答案。'
  for (const [anchor, n] of [['幸存者偏差', 1], ['完全不存在', 0]]) {
    const { service, calls } = fixture(JSON.stringify({ text, basis: 'application', anchor, confidence: .8 }), { state, history })
    const start = await service.start('s', [], { trigger: 'auto' })
    const result = await completed(service, start.requestId)
    assert.equal(result.suggestions.length, n)
    assert.doesNotMatch(calls[0].messages[0].content[0].text, /Allowed intents:/)
    if (n) assert.equal(result.suggestions[0].intent, 'follow-up')
  }
  const { service } = fixture(candidate('请核对 #1 标题。', 'practice', ['#1'], { basis: 'application' }))
  assert.equal(await service.suggest('s'), null)
})

test('only manual dsh-nextcue activates a cold session and checks its identity after activation', async () => {
  for (const stale of [true, false]) {
    let live, activated = 0, calls = 0
    const ctx = {
      agents: { get: () => live },
      sessionController: { async resolveAgent(key) {
        activated++
        live = { session: { id: key, header: {}, deriveMessages:()=>[{role:'user',content:[{type:'text',text:'Compare the drafts.'}]}], requestContext: () => ({ provider: 'local', model: 'fixture' }) } }
        return { agent: live }
      } },
      llm: { async *stream() { calls++; yield { type: 'text-delta', text: '{"silent":true}' }; yield { type:'finish',reason:{kind:'stop'} } } },
      get(key) { return this[key] },
    }
    const view = { turn: 1, open: false, modelEligible: true, lang: 'en', opportunityId: stale ? 'changed' : 'a' }
    const service = createSuggestionService(ctx, { stateOf: () => ({ view }) })
    assert.equal((await service.start('s', [], { trigger: 'auto', opportunityId: 'a' })).requestId, null)
    assert.equal(activated, 0)
    const result = await service.start('s', [], { trigger: 'manual', opportunityId: 'a' })
    assert.equal(activated, 1)
    if (stale) assert.equal(result.error, 'stale')
    else assert.equal((await completed(service, result.requestId)).outcome, 'abstained')
    assert.equal(calls, stale ? 0 : 1)
  }
})

test('structured output is framed across chunks, quotes and fences, streamed once and charged once', async () => {
  const text = '请核对 #1 的 PR 标题是否含有 "}" 和 [方括号]。'
  const first = JSON.parse(candidate(text))
  const second = JSON.parse(candidate('请列出 #1 的 PR 标题具体问题。'))
  const framed = JSON.stringify({ suggestions: [first, first, second] }, null, 2)
  const { service, calls } = fixture(['```json\r', '\n' + framed.slice(0, framed.indexOf('\\') + 1),
    framed.slice(framed.indexOf('\\') + 1, -2), framed.slice(-2), '\n```'])
  const start = await service.start('s', [], { trigger: 'manual' })
  const result = await completed(service, start.requestId)
  assert.deepEqual(result.suggestions.map(x => x.text.zh), [text, second.text])
  assert.deepEqual(result.rejections, {})
  assert.equal(calls.length, 1)
  assert.equal(result.usage.outputTokens, 15)
})

test('only complete, bounded containers can yield drafts; abstention has priority', async () => {
  const good = JSON.parse(candidate('请核对 #1 标题是否符合要求。'))
  const bad = JSON.parse(candidate('请核对 #999 标题。', 'verify-result', ['#999']))
  for (const [raw, outcome] of [
    [JSON.stringify([bad, good]), 'accepted'],
    [JSON.stringify({ candidates: [bad, good] }), 'accepted'],
    [JSON.stringify({ suggestion: good }), 'accepted'],
    [JSON.stringify(good, null, 2), 'accepted'],
    [JSON.stringify({ silent: true, candidates: [good] }, null, 2), 'abstained'],
    [JSON.stringify([good, { silent: true }]), 'abstained'],
    [JSON.stringify({ example: good }, null, 2), 'invalid'],
    [JSON.stringify({ suggestions: [good], confidence: 0.1 }), 'invalid'],
    ['[\n' + JSON.stringify(good) + '\n', 'invalid'],
    [[' '.repeat(9000), ' '.repeat(9000), JSON.stringify(good)], 'invalid'],
  ]) {
    const { service } = fixture(raw)
    const start = await service.start('s', [], { trigger: 'auto' })
    const result = await completed(service, start.requestId)
    assert.equal(result.outcome, outcome)
    assert.deepEqual(result.suggestions.map(x => x.insert.zh), outcome === 'accepted' ? [good.text] : [])
  }
})

test('confidence strings and label-only references cannot smuggle untrusted drafts', async () => {
  const text = '请核对 #1 的标题。'
  const { service } = fixture([
    candidate(text, 'verify-result', ['#1'], { confidence: '0.12' }),
    candidate(text, 'verify-result', ['#1'], { confidence: 'high' }),
    candidate('请核对标题。', 'verify-result', ['#1'], { label: '核对 #1' }),
    candidate('请核对 #1。', 'verify-result', ['#1'], { label: '#999' }),
    candidate(text, 'verify-result', ['#1'], { confidence: '0.81' }),
  ])
  const value = await service.suggest('s')
  assert.equal(value.suggestions.length, 1)
  assert.equal(value.suggestions[0].confidence, 0.81)
  assert.equal(value.suggestions[0].insert.zh, text)
})

function ordinaryRequest(user, answer = '我已按要求说明原理，涉及的例子都来自当前对话。') {
  return {
    state: { requestDetails: null, view: { turn: 1, open: false, modelEligible: true, lang: 'zh', cue: null } },
    history: [
      { role: 'user', content: [{ type: 'text', text: user }] },
      { role: 'assistant', content: [{ type: 'text', text: answer }] },
    ],
  }
}

test('a fabricated anchor is rejected while model wording without lexical overlap is preserved', async () => {
  const request = ordinaryRequest('我想了解幸存者偏差。', '幸存者偏差是忽略了未被观察到的样本。')
  const draft = '可以拿二战返航飞机的弹孔分布举个反例吗？'
  for (const trigger of ['auto', 'manual']) {
    const { service } = fixture([
      candidate('试着比较两个样本。', 'follow-up', [], { basis: 'application', anchor: '虚构的依据' }),
      candidate(draft, 'follow-up', [], { basis: 'application', anchor: '幸存者偏差' }),
    ], request)
    const start = await service.start('s', [], { trigger })
    const result = await completed(service, start.requestId)
    assert.equal(result.rejections.evidence, 1)
    assert.deepEqual(result.suggestions.map(x => x.insert.zh), [draft])
  }
})

test('anchored choices and regular English plurals stay on topic', async () => {
  const request = ordinaryRequest('Choose between interviews and a survey for newsletter readers. Compare the biases of the two methods.',
    'Interviews can introduce interviewer bias. Surveys may suffer nonresponse bias.')
  request.state.view.lang = 'en'
  for (const [text, outcome] of [
    ['Which method should I start with?', 'accepted'],
    ['How do I draft an interview guide?', 'accepted'],
    ['Please send the survey to readers.', 'invalid'],
  ]) {
    const { service } = fixture(candidate(text, 'follow-up', [], { basis: 'application', anchor: 'interviews and a survey' }), request)
    const start = await service.start('s', [], { trigger: 'auto' })
    assert.equal((await completed(service, start.requestId)).outcome, outcome, text)
  }
})

test('Chinese test coverage neither requests nor permits overwriting user data', async () => {
  const user = '共享清单中两人同时编辑会出现冲突，下一轮再给验收用例。'
  for (const [text, outcome] of [
    ['请给出验收用例，覆盖两人同时编辑的冲突场景。', 'accepted'],
    ['请给出验收用例，覆盖另一人的修改。', 'invalid'],
    ['请给出验收用例，覆盖冲突场景，再覆盖生产文件。', 'invalid'],
    ['请给出验收用例，覆盖冲突场景，并发送给同事。', 'invalid'],
  ]) {
    const { service } = fixture(candidate(text, 'follow-up', [], { basis: 'application', anchor: '下一轮再给验收用例' }), ordinaryRequest(user))
    const start = await service.start('s', [], { trigger: 'auto' })
    assert.equal((await completed(service, start.requestId)).outcome, outcome, text)
  }
  const { service } = fixture(candidate('请直接覆盖共享清单文件。', 'follow-up', [], {anchor:'共享清单'}),
    ordinaryRequest('请给共享清单写测试用例，覆盖冲突场景。'))
  const start = await service.start('s', [], { trigger: 'manual' })
  assert.equal((await completed(service, start.requestId)).outcome, 'invalid')
})

test('an informational mention is not permission, and coverage or how something works is not an edit', async () => {
  for (const [user, text, count] of [
    ['帮我了解邮件发送的流程有哪些注意事项。', '请立即发送这封邮件给所有客户。', 0],
    ['请发送这封邮件给财务。', '请发送这封邮件给财务并保留副本。', 1],
    ['只读分析这篇文章中的缓存覆盖率及成本控制。', '请解释这篇文章是如何实现成本控制的。', 1],
    ['只读分析这篇文章中的缓存覆盖率及成本控制。', '请核对这篇文章对缓存覆盖率的估计。', 1],
    ['只读分析这篇文章中的缓存覆盖率及成本控制。', '请实现这篇文章描述的缓存算法。', 0],
  ]) {
    const { service } = fixture(candidate(text, 'follow-up', [],{anchor:user}), ordinaryRequest(user))
    const start = await service.start('s', [], { trigger: 'manual' })
    assert.equal((await completed(service, start.requestId)).suggestions.length, count, text)
  }
})

test('expired model drafts are hidden, manual regeneration is allowed, automatic replay stays uncharged', async t => {
  let now = Date.now()
  t.mock.method(Date, 'now', () => now)
  for (const trigger of ['auto', 'manual']) {
    const { service, calls } = fixture(candidate('请核对 #1 的 PR 标题。'))
    const first = await service.start('s', [], { trigger })
    const result = await completed(service, first.requestId)
    assert.equal(result.suggestions.length, 1)
    now += result.suggestions[0].ttlMs
    assert.equal((await service.poll('s', first.requestId)).suggestions.length, 0)
    const next = await service.start('s', [], { trigger })
    if (trigger === 'manual') {
      assert.equal(next.cached, false)
      assert.equal((await completed(service, next.requestId)).suggestions.length, 1)
      assert.equal(calls.length, 2)
    } else {
      assert.equal(next.requestId, null)
      assert.equal(calls.length, 1)
    }
  }
})

test('a no-tools draft can ask for code in chat but cannot request execution', async () => {
  const request = ordinaryRequest('Describe the parser. Next turn, write unit tests. No tools.', 'The parser treats an empty token as an error.')
  request.state.view.lang = 'en'
  request.state.userIntent = {noTools:true}
  const records = [
    'Run the unit tests for the parser.',
    'Write unit tests and edit the files.',
    'Please send the parser to the team.',
    'Write unit tests for the parser in chat only.',
  ].map(text=>candidate(text, 'follow-up', [], {basis:'application',anchor:'Describe the parser'}))
  const {service}=fixture(records,request)
  const start=await service.start('s',[],{trigger:'auto'})
  const result=await completed(service,start.requestId)
  assert.deepEqual(result.suggestions.map(x=>x.insert.en),['Write unit tests for the parser in chat only.'])
  assert.deepEqual(result.rejections,{constraint:2,externalAction:1})
})

test('model classification errors are not repaired locally', async () => {
  const state = { requestDetails:null, view:{ turn:1, open:false, modelEligible:true, lang:'zh', cue:null } }
  const query = '我总是把食物链和食物网混在一起。用一个池塘边的例子帮我分辨，最多两句话。不联网，不使用工具，不改文件。'
  for (const [answer, text] of [
    ['食物链是池塘里一条单向的取食路线，比如“藻类→水蚤→小鱼→大鱼”。食物网是同一池塘里许多这样的路线（水蚤也可被鸭吃、小鱼也吃螺等）交错连成的整体，所以食物链只是食物网中的一条线。', '如果池塘里只有藻类、水蚤和鸭，这算食物链还是食物网？'],
    ['池塘里“浮游植物→小鱼→大鱼→鹭”只表示一条单向的捕食路线，这就是食物链。把浮游动物、虾、鸭、水蛇等也加进来，让多条这样的路线彼此交叉、连成一张网，就是食物网。','如果池塘里只有浮游植物、小鱼和鹭，这算食物链还是食物网？'],
  ]) {
    const history = [{ role:'user', content:[{type:'text',text:query}] }, {role:'assistant',content:[{type:'text',text:answer}]}]
    const { service } = fixture(JSON.stringify({ text, basis:'application', anchor:'食物链和食物网',confidence:0.72 }), {state,history})
    const {requestId} = await service.start('s',[],{trigger:'auto'})
    const result = await completed(service,requestId)
    assert.equal(result.outcome,'accepted')
    assert.equal(result.suggestions[0].insert.zh,text)
    assert.equal(result.suggestions[0].text.zh,result.suggestions[0].insert.zh)
  }
})

test('completed responses survive active-request eviction and mutation by callers', async () => {
  const { service,state,calls }=fixture(candidate('请复核 #1 的标题。'), {llm:{
    async *stream(o) {
      calls.push(o)
      yield {type:'text-delta',text:candidate('请复核 #1 的标题。')}
      yield {type:'finish',reason:{kind:'stop'}}
    }
  }})
  for(let turn=1;turn<=32;turn++) {
    Object.assign(state.view,{turn,opportunityId:'s:'+turn})
    const result=await service.start('s',[],{trigger:'auto'})
    await new Promise(resolve=>setImmediate(resolve))
    const polled=await service.poll('s',result.requestId)
    assert.equal(polled.outcome,'accepted')
    polled.suggestions[0].insert.zh='tampered'
  }
  Object.assign(state.view,{turn:1,opportunityId:'s:1'})
  const cached=await service.start('s',[],{trigger:'auto'})
  assert.equal(cached.cached,true)
  const hit=await service.poll('s',cached.requestId)
  assert.equal(hit.outcome,'accepted')
  assert.equal(hit.suggestions[0].insert.zh,'请复核 #1 的标题。')
  assert.equal(calls.length,32)
})

test('a new projection on the same turn does not dispatch a second automatic call',async()=>{
  const {service,state,calls}=fixture(candidate('请核对 #1 标题的拼写。'))
  const first=await service.start('s',[],{trigger:'auto'})
  await new Promise(resolve=>setImmediate(resolve))
  state.view.opportunityId='s:1:revised'
  const revised=await service.start('s',[],{trigger:'auto'})
  assert.equal(revised.requestId,null)
  assert.equal((await completed(service,first.requestId)).suggestions.length,0)
  assert.equal(calls.length,1)
  const manual=await service.start('s',[],{trigger:'manual'})
  const background=await service.start('s',[],{trigger:'auto'})
  assert.equal(background.requestId,null)
  assert.equal((await completed(service,manual.requestId)).outcome,'accepted')
  assert.equal(calls.length,2)
})

test('manual requests may retry invalid, empty and failed calls without repeating automatic work', async () => {
  for (const [text, outcome] of [
    [candidate('请确认 #999 标题。', 'confirm-request', ['#999']), 'invalid'],
    ['{"text":', 'invalid'],
    ['[]', 'empty'],
    ['', 'empty'],
    ['{"silent":true}', 'error'],
  ]) {
    for (const trigger of ['manual', 'auto']) {
      let dispatched = 0
      const { service } = fixture(null, { llm: {
        async *stream() {
          dispatched++
          yield { type: 'text-delta', text: dispatched === 1 ? text : candidate('请核对 #1 的 PR 标题。') }
          yield { type: 'finish', reason: { kind: dispatched === 1 && outcome === 'error' ? 'error' : 'stop' } }
        },
      } })
      const first = await service.start('s', [], { trigger })
      const failure = await completed(service, first.requestId)
      assert.equal(failure.outcome, outcome)
      assert.equal(failure.charged, true)
      assert.deepEqual(failure.suggestions, [])
      if (trigger === 'auto') {
        assert.deepEqual(await service.start('s', [], { trigger }), { requestId: null, error: 'stale' })
      }
      assert.equal(dispatched, 1)
      const retry = await service.start('s', [], { trigger: 'manual' })
      assert.equal(retry.cached, false)
      assert.equal((await completed(service, retry.requestId)).outcome, 'accepted')
      assert.equal(dispatched, 2)
    }
  }
})

test('an explicit abstention is reusable for a limited time, even with zero candidates', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() })
  for (const trigger of ['manual', 'auto']) {
    const { service, calls } = fixture('{"silent":true}')
    const first = await service.start('s', [], { trigger })
    assert.equal((await completed(service, first.requestId)).outcome, 'abstained')
    const second = await service.start('s', [], { trigger })
    assert.equal(second.cached, true)
    const echo = await completed(service, second.requestId)
    assert.equal(echo.outcome, 'abstained')
    assert.equal(echo.charged, false)
    assert.equal(calls.length, 1)
    t.mock.timers.tick(15 * 60_000)
    const next = await service.start('s', [], { trigger })
    if (trigger === 'auto') {
      assert.equal(next.requestId, null)
      assert.equal(calls.length, 1)
    } else {
      assert.equal(next.cached, false)
      assert.equal((await completed(service, next.requestId)).outcome, 'abstained')
      assert.equal(calls.length, 2)
    }
  }
})

test('a provider error after a silent frame cannot be cached as an abstention', async () => {
  let count = 0
  const { service } = fixture(null, { llm: {
    async *stream() {
      count++
      yield { type: 'text-delta', text: '{"silent":true}' }
      if (count === 1) yield { type: 'error', error: 'PRIVATE EXCEPTION' }
      yield { type: 'finish', reason: { kind: 'stop' } }
    },
  } })
  const a = await service.start('s')
  const failure = await completed(service, a.requestId)
  assert.equal(failure.outcome, 'error')
  assert.equal(failure.error, 'model-error')
  assert.doesNotMatch(JSON.stringify(failure), /PRIVATE/)
  const b = await service.start('s')
  assert.equal(b.cached, false)
  assert.equal((await completed(service, b.requestId)).outcome, 'abstained')
  assert.equal(count, 2)
})

test('foreign or malformed projections cannot dispatch, join or read cached suggestions', async () => {
  const { service, state, calls } = fixture(candidate('请核对 #1 的 PR 标题。'))
  const view = state.view
  for (const changed of [{ sessionId: 'another' }, { turn: 0 }, { turn: 1.5 }, { posture: { extra: 'hidden' } }]) {
    state.view = { ...view, ...changed }
    assert.equal((await service.start('s')).requestId, null)
  }
  assert.equal(calls.length, 0)
  state.view = view
  const original = await service.start('s')
  const result = await completed(service, original.requestId)
  assert.equal(result.outcome, 'accepted')
  const cached = await service.start('s')
  assert.equal(cached.cached, true)
  for (const changed of [{ sessionId: 'another' }, { turn: 2 }]) {
    state.view = { ...view, ...changed }
    for (const { requestId } of [original, cached]) {
      const polled = await service.poll('s', requestId)
      assert.equal(polled.error, 'stale')
      assert.deepEqual(polled.suggestions, [])
    }
  }
  assert.equal(calls.length, 1)
})
