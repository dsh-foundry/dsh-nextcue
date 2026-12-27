import test from 'node:test'
import assert from 'node:assert/strict'
import { createSuggestionService } from '../lib/host/index.js'
import { predictionInstruction } from '../lib/host/prediction.js'
import { nextCueProjectionDefinition as projection } from '../lib/host/projection.js'

const header = { id: 'session-2', createdAt: 1000, version: 1 }
const { stateSchema, wire } = projection

function checkProjection(state) {
  const restored = JSON.parse(JSON.stringify(state))
  assert.deepEqual(stateSchema.parse(restored), state)
  const view = wire.view(restored)
  assert.equal(wire.viewSchema.parse(view), restored.view)
  assert.equal(view.cue, null)
  assert.equal(view.manual, null)
  assert.deepEqual(view.candidates, [])
  assert.equal(view.requestDetails, null)
  assert.deepEqual(view.requestRefs, [])
  return view
}

function completedTurn() {
  let state = projection.init(header, 0)
  for (const [index, [type, data]] of [
    ['turn/start', { turn: 1 }],
    ['user/message', { source: { kind: 'user' }, content: [{ type: 'text', text: 'Explain condensation. Next turn, give an example.' }] }],
    ['assistant/message', { message: { content: [{ type: 'text', text: 'Condensation happens when water vapor becomes liquid.' }] } }],
    ['turn/end', { turn: 1, reason: { kind: 'completed' } }],
  ].entries()) {
    state = projection.apply(state, { seq: index + 1, time: 2000 + index, type, data })
    const view = checkProjection(state)
    if (view.open) assert.equal(view.modelEligible, false)
  }
  return state
}

test('first session has no automatic or manual text and requires the new checkpoint version', () => {
  assert.equal(projection.key, 'nextcue')
  assert.equal(projection.stateVersion, 24)
  const view = checkProjection(projection.init(header, 0))
  assert.equal(view.v, 5)
  assert.equal(view.posture, 'first-session')
  assert.equal(view.lang, null)
  assert.equal(view.modelEligible, false)
})

test('credential-bearing goals and todos are excluded before checkpoint truncation', () => {
  const field = length => 'x'.repeat(length - 16) + ' password = ' + 'sample'.repeat(4)
  const goal = { objective: field(240), phase: 'active' }
  const keep = { content: 'Check the report.', status: 'pending' }
  const withGoal = projection.apply(completedTurn(), {
    seq: 5, time: 2200, type: 'goal/change', data: { kind: 'goal/change', operation: 'set', goal },
  })
  const state = projection.apply(withGoal, {
    seq: 6, time: 2300, type: 'todo/write', data: { todos: [keep, { ...keep, content: field(160) }] },
  })
  assert.equal(state.goal, null)
  assert.deepEqual(state.todos, [keep])
  assert.equal(state.todoCount, 1)
  checkProjection(state)
  assert.throws(() => stateSchema.parse({ ...state, goal: { ...goal, objective: field(60) } }), /invalid state/)
})

test('malformed provider counts and event timestamps do not poison a checkpoint', () => {
  let state = completedTurn()
  for (const usage of [
    { inputTokens: 200, cacheReadTokens: 40 },
    { inputTokens: -1, cacheReadTokens: 1.5 },
    { inputTokens: Number.MAX_SAFE_INTEGER, cacheWriteTokens: 10 },
    { inputTokens: 100, cacheWriteTokens: NaN },
  ]) {
    state = projection.apply(state, { type: 'assistant/message', time: NaN, data: { usage } })
    checkProjection(state)
    assert.equal(state.contextTokens, 240)
    assert.equal(state.cacheReadTokens, 40)
  }
})

test('a completed turn projects an opportunity and pending approval blocks it', () => {
  const completed = completedTurn()
  assert.equal(completed.view.modelEligible, true)
  assert.ok(completed.view.opportunityId)
  const pending = projection.apply(completed, {
    seq: 5, time: 2200, type: 'approval/asked', data: { id: 'approval' },
  })
  const view = checkProjection(pending)
  assert.equal(view.modelEligible, false)
  assert.equal(view.hardSilence, true)
})

test('neither checkpoint nor wire accepts embedded drafts, including ones claiming model origin', () => {
  const state = completedTurn()
  const text = { zh: '继续', en: 'Continue' }
  for (const source of ['rule.answer-continue', 'manual.start', 'context.goal', 'model.followup']) {
    const cue = {
      id: 'legacy', turn: 1, kind: 'next', safety: 'fill', text, insert: text, label: text,
      source, intent: 'continue', carrier: 'draft', refs: [], confidence: 0.95,
      evidence: [{ source, posture: 'idle-after-answer', signal: 'model.cue' }],
      createdAt: 2000, ttlMs: 1000,
    }
    for (const slot of [{ cue }, { manual: cue }, { candidates: [cue] }]) {
      const view = { ...state.view, ...slot }
      assert.throws(() => wire.viewSchema.parse(view), /invalid view/)
      assert.throws(() => stateSchema.parse({ ...state, view }), /invalid state/)
    }
  }
})

test('old request metadata and contradictory eligibility cannot survive restoration', () => {
  const state = completedTurn()
  for (const changes of [
    { v: 4 }, { requestKind: 'confirm' }, { requestRefs: ['#194612'] }, { requestDetails: {} },
    { opportunityId: '' }, { open: true }, { hardSilence: true }, { requestKind: 'risky' },
    { turn: 0 }, { endedAt: null },
  ]) {
    const view = { ...state.view, ...changes }
    assert.throws(() => wire.viewSchema.parse(view), /invalid view/)
    assert.throws(() => stateSchema.parse({ ...state, view }), /invalid state/)
  }
  assert.doesNotThrow(() => wire.viewSchema.parse({
    ...state.view, requestKind: 'risky', hardSilence: true, modelEligible: false,
  }))
})

test('restored opportunities must match the same session and turn and respect pending user actions', () => {
  const state = completedTurn()
  assert.throws(() => stateSchema.parse({ sessionId: 1 }), /invalid state/)
  for (const changes of [
    { sessionId: 'other' }, { turn: 2 }, { open: true }, { approvals: ['blocked'] },
    { pendingQuestion: 'question' }, { inputPending: true }, { requestKind: 'risky' },
    { userIntent: { ...state.userIntent, stop: true } },
  ]) {
    assert.throws(() => stateSchema.parse({ ...state, ...changes }), /invalid state/)
  }
})

const goal = { objective: 'Prepare an example', phase: 'active' }
const todo = { content: 'Explain the water cycle', status: 'pending' }
const extra = { localMetadata: 'PRIVATE LOCAL DATA' }

test('unknown checkpoint fields are rejected even while an open view is waiting for a turn end', () => {
  const state = projection.apply(completedTurn(), { type: 'turn/start', data: { turn: 2 } })
  checkProjection(state)
  for (const changes of [
    extra, { lastUserMessage: { ...state.lastUserMessage, ...extra } },
    { goal: { ...goal, ...extra } }, { todos: [{ ...todo, ...extra }] },
    { userIntent: { ...state.userIntent, ...extra } }, { userIntent: { ...state.userIntent, refs: [extra] } },
    { toolFlags: { id: { test: true, ...extra } } }, { pendingEdits: { id: [{ key: 'fa', category: 'code', ...extra }] } },
    { failure: { tool: 'shell', category: 'command', ...extra } }, { jobFailure: { test: true, labelKey: 'abc', ...extra } },
    { failure: { tool: 'shell', category: extra } }, { toolResults: extra }, { codeFileCount: extra },
  ]) {
    assert.throws(() => stateSchema.parse({ ...state, ...changes }), /invalid state/)
  }
})

test('raw and restored views reject metadata, malformed identifiers and mismatched message records', () => {
  const state = completedTurn()
  for (const changes of [
    extra, { lastUserMessage: { ...state.lastUserMessage, ...extra } },
    { lastUserMessage: { ...state.lastUserMessage, textHash: 'PRIVATE LOCAL DATA' } },
    { lastUserMessage: { ...state.lastUserMessage, id: extra } },
    { requestRefs: Object.assign([], extra) }, { candidates: Object.assign([], { toJSON: () => extra }) },
    { posture: 'PRIVATE LOCAL DATA' }, { opportunityId: 'PRIVATE LOCAL DATA' },
  ]) {
    const view = { ...state.view, ...changes }
    assert.throws(() => wire.viewSchema.parse(view), /invalid view/)
    assert.throws(() => wire.view({ ...state, view }), /invalid view/)
    assert.throws(() => stateSchema.parse({ ...state, view }), /invalid state/)
  }
  const view = { ...state.view, lastUserMessage: { ...state.lastUserMessage, rpcId: 'other' } }
  assert.throws(() => stateSchema.parse({ ...state, view }), /invalid state/)
})

test('task changes and execution facts survive a real checkpoint roundtrip without arbitrary host fields', () => {
  let state = projection.init(header, 0)
  for (const [type, data] of [
    ['turn/start', { turn: 1 }],
    ['goal/change', { kind: 'goal/change', goal: { ...goal, ...extra } }],
    ['todo/write', { todos: [{ ...todo, ...extra }] }],
    ['tool/call', { name: 'write', callId: 'a', arguments: JSON.stringify({ path: 'plan.md' }) }],
    ['tool/result', { message: { toolCallId: 'a', content: [] } }],
    ['tool/call', { name: 'bash', callId: 'b', arguments: JSON.stringify({ command: 'npm test' }) }],
    ['tool/result', { message: { toolCallId: 'b', isError: true, content: [] } }],
    ['turn/end', { turn: 1, reason: { kind: 'completed' } }],
  ]) {
    state = projection.apply(state, { type, data })
    checkProjection(state)
    assert.doesNotMatch(JSON.stringify(state), /PRIVATE|localMetadata/)
  }
  assert.deepEqual(state.goal, goal)
  assert.deepEqual(state.todos, [todo])
  assert.equal(state.view.modelEligible, true)
  assert.equal(projection.apply(state, { type: 'plugin/unknown' }), state)
})

async function captureRequest(state) {
  const session = {
    id: header.id, header, deriveMessages: () => [],
    requestContext: () => ({ provider: 'fixture', model: 'offline' }),
  }
  const calls = []
  const ctx = {
    agents: { get: () => ({ session }) },
    llm: { async *stream(request) { calls.push(request); yield { type: 'finish', reason: { kind: 'stop' } } } },
    get(key) { return this[key] },
  }
  const service = createSuggestionService(ctx, { stateOf: () => state })
  const result = await service.start(header.id)
  await new Promise(resolve => setImmediate(resolve))
  return { calls, result }
}

test('a task-only request omits private host metadata even if the host bypasses restoration', async () => {
  const { calls } = await captureRequest({
    ...completedTurn(), goal: { ...goal, ...extra }, todos: [{ ...todo, ...extra }],
    failure: { category: 'PRIVATE', exitCode: 1 }, editedFileCount: 1, codeFileCount: extra,
  })
  assert.equal(calls.length, 1)
  const payload = JSON.stringify(calls[0].messages)
  assert.doesNotMatch(payload, /PRIVATE|localMetadata/)
  assert.ok(payload.includes(goal.objective) && payload.includes(todo.content))
})

test('malformed or oversized task records cannot reach inference even if the host bypasses restoration', async () => {
  const state = completedTurn()
  const open = projection.apply(state, { type: 'turn/start', data: { turn: 2 } })
  for (const changes of [
    { goal: { ...goal, phase: 'PRIVATE' } }, { goal: { ...goal, objective: extra } },
    { goal: { ...goal, objective: 'x'.repeat(241) } }, { goal: { ...goal, objective: ' ' } },
    { todos: [null] }, { todos: extra }, { todos: [{ ...todo, content: extra }] },
    { todos: [{ ...todo, status: 'PRIVATE' }] }, { todos: [{ ...todo, content: 'x'.repeat(161) }] },
    { todos: Array.from({ length: 21 }, () => todo) },
  ]) {
    assert.throws(() => stateSchema.parse({ ...open, ...changes }), /invalid state/)
    const { calls, result } = await captureRequest({ ...state, ...changes })
    assert.deepEqual(result, { requestId: null, error: 'ineligible' })
    assert.equal(calls.length, 0)
  }
})

test('prompt serialization selects only scalar fields from tasks, nested facts and preferences', () => {
  const task = {
    ...extra, goal: { ...goal, ...extra }, todos: [{ ...todo, ...extra }], planActive: true,
    facts: {
      ...extra, toolResults: 2, tests: 'failed', testFailures: extra, build: 'PRIVATE',
      lastToolFailure: { category: 'tests', exitCode: 1, ...extra },
      editedFiles: { code: 1, docs: 0, tests: 1, config: 0, ...extra },
    },
  }
  const input = { task, trigger: 'auto', language: 'en', allowedRefs: ['#7', extra],
    constraints: { noTools: true, PRIVATE: true } }
  function prompt(value) { return predictionInstruction(value, ['draft-plan', extra, 'PRIVATE']) }
  const instruction = prompt(input)
  assert.doesNotMatch(instruction, /PRIVATE|localMetadata/)
  const line = instruction.split('\n').find(value => value.startsWith('Turn facts'))
  assert.deepEqual(JSON.parse(line.slice(line.indexOf('{'))), {
    goal, todos: [todo], planActive: true, toolResults: 2, tests: 'failed',
    lastToolFailure: { category: 'tests', exitCode: 1 }, editedFiles: { code: 1, docs: 0, tests: 1, config: 0 },
    restrictions: ['noTools'], allowedRefs: ['#7'], priorAcceptedIntents: ['draft-plan'],
  })
  assert.throws(() => prompt({ ...input, task: { ...task, goal: { ...goal, phase: extra } } }), /Invalid dsh-nextcue task/)
  assert.throws(() => prompt({ ...input, task: { ...task, todos: [{ ...todo, content: extra }] } }), /Invalid dsh-nextcue task/)
})
