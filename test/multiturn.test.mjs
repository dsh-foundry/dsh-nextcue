import test from 'node:test'
import assert from 'node:assert/strict'
import { applyCueEvent, initCueState, turnFacts } from '../lib/host/engine.js'

const header = { id: 'session-multi', createdAt: 1000, version: 1 }

function tick(state, event) {
  return applyCueEvent(state, { seq: 0, time: 2000, ...event })
}

function startTurn(state, turn) {
  return tick(state, { type: 'turn/start', data: { turn } })
}

function user(state, text) {
  return tick(state, {
    type: 'user/message',
    data: { source: { kind: 'user' }, content: [{ type: 'text', text }] },
  })
}

function assistant(state, text) {
  return tick(state, {
    type: 'assistant/message',
    data: { message: { content: [{ type: 'text', text }] } },
  })
}

function bash(state, command, output, { exitCode = 0, callId = `bash-${Math.random()}` } = {}) {
  state = tick(state, {
    type: 'tool/call',
    data: { turn: state.turn, step: 1, callId, name: 'bash', arguments: JSON.stringify({ command }) },
  })
  state = tick(state, {
    type: 'tool/result',
    data: {
      turn: state.turn,
      step: 1,
      message: {
        role: 'tool',
        toolCallId: callId,
        content: [{ type: 'text', text: `${output}\n[exit code: ${exitCode}]` }],
      },
    },
  })
  return state
}

function edit(state, path, callId = `edit-${Math.random()}`) {
  state = tick(state, {
    type: 'tool/call',
    data: { turn: state.turn, step: 1, callId, name: 'edit', arguments: JSON.stringify({ file_path: path }) },
  })
  return tick(state, {
    type: 'tool/result',
    data: {
      turn: state.turn,
      step: 1,
      message: { role: 'tool', toolCallId: callId, content: [{ type: 'text', text: 'ok' }] },
    },
  })
}

function end(state, kind = 'completed') {
  return tick(state, { type: 'turn/end', data: { turn: state.turn, reason: { kind } } })
}

function workspace(state) {
  return tick(state, { type: 'workspace/changes', data: { turn: state.turn } })
}

function assertModelOnly(state) {
  assert.equal(state.view.modelEligible, true)
  assert.equal(state.view.hardSilence, false)
  assert.equal(state.view.cue, null)
  assert.equal(state.view.manual, null)
  assert.deepEqual(state.view.candidates, [])
}

test('one session preserves current facts through request, failure, repair, commit and a fresh task', () => {
  let state = user(startTurn(initCueState(header), 1), '请给 src/config.ts 的 parseConfig 补单元测试')
  state = end(assistant(state, 'Should I continue with the unit tests?'))
  assertModelOnly(state)
  assert.equal(state.view.lang, 'zh')
  assert.equal(state.view.posture, 'waiting-answer')
  const ids = new Set([state.view.opportunityId])

  state = user(startTurn(state, 2), '继续')
  state = end(bash(state, 'pnpm test', 'Tests: 3 failed', { exitCode: 1 }))
  assertModelOnly(state)
  assert.equal(turnFacts(state).testFailures, 3)
  ids.add(state.view.opportunityId)

  state = user(startTurn(state, 3), '修一下')
  state = edit(state, 'src/config.ts')
  state = workspace(end(bash(state, 'pnpm test', 'Tests: 6 passed')))
  assertModelOnly(state)
  assert.equal(turnFacts(state).tests, 'passed')
  assert.equal(turnFacts(state).editedFiles.code, 1)
  assert.equal(turnFacts(state).lastToolFailure, undefined)
  ids.add(state.view.opportunityId)

  state = user(startTurn(state, 4), '提交吧')
  state = end(bash(state, 'git commit -m "feat: config tests"', 'committed'))
  assertModelOnly(state)
  assert.deepEqual(turnFacts(state), {toolResults: 1, committed: true})
  ids.add(state.view.opportunityId)

  state = user(startTurn(state, 5), 'Please help plan the meeting agenda.')
  state = end(assistant(state, 'First, set the meeting duration.'))
  assertModelOnly(state)
  assert.deepEqual(turnFacts(state), {})
  assert.equal(state.view.lang, 'en')
  ids.add(state.view.opportunityId)
  assert.equal(ids.size, 5)
  assert.doesNotMatch(JSON.stringify(state), /config.ts|parseConfig|meeting agenda/)
})

test('a user message can arrive before the next turn starts', () => {
  let state = user(initCueState(header), '先审查 #32，不要修改文件。')
  assert.equal(state.view.hardSilence, true)
  state = end(startTurn(state, 1))
  assertModelOnly(state)
  assert.equal(state.userIntent.readOnly, true)
  assert.deepEqual(state.currentRefs, ['#32'])

  state = user(state, 'Review #33 with @susan')
  assert.equal(state.view.hardSilence, true)
  state = startTurn(state, 2)
  state = end(assistant(state, 'Please check #33 and #34 before talking to @susan.'))
  assertModelOnly(state)
  assert.equal(state.userIntent.readOnly, false)
  assert.deepEqual(state.currentRefs, ['#33', '@susan', '#34'])
  assert.deepEqual(state.view.requestRefs, [])
  assert.doesNotMatch(JSON.stringify(state.view), /#32|#33|#34|@susan/)
})

test('queueing a new prompt invalidates a previous inference opportunity', () => {
  const first = end(assistant(user(startTurn(initCueState(header), 1), 'Explain cloud formation.'), 'Water droplets condense.'))
  assertModelOnly(first)
  const queued = user(first, 'Now stop here.')
  assert.equal(queued.view.hardSilence, true)
  assert.equal(queued.view.modelEligible, false)
  assert.notEqual(queued.view.opportunityId, first.view.opportunityId)
  const second = end(assistant(startTurn(queued, 2), 'OK.'))
  assert.equal(second.view.hardSilence, true)
  assert.equal(second.view.modelEligible, false)
  const resumed = end(assistant(user(startTurn(second, 3), 'Continue.'), 'Warm air rises.'))
  assertModelOnly(resumed)
})

test('changed answer, task state or workspace invalidates late model output, replay remains deterministic', () => {
  let state = user(startTurn(initCueState(header), 1), '请解释两个指标。')
  state = end(assistant(state, '指标 A 表示流量。'))
  const later = assistant(state, '指标 B 表示转化率。')
  assert.notEqual(later.view.opportunityId, state.view.opportunityId)
  const changed = workspace(later)
  assert.notEqual(changed.view.opportunityId, later.view.opportunityId)
  assert.deepEqual(workspace(JSON.parse(JSON.stringify(later))), changed)
  assert.equal(workspace(changed).view.opportunityId, changed.view.opportunityId)
  const stale = tick(changed, {type: 'assistant/message',data: {
    turn: 0, message: {content: [{type: 'text', text: 'Should I delete the file?'}]},
  }})
  assert.equal(stale, changed)
  assertModelOnly(stale)
})

test('plain acknowledgements and short replies are passed through for the model to assess', () => {
  let state = initCueState(header)
  for (const [i, query] of ['同时增加可视化图表来展示cue的使用情况。', '好的', 'A', '你好', 'Hi'].entries()) {
    state = end(assistant(user(startTurn(state, i + 1), query), 'OK.'))
    assertModelOnly(state)
    assert.equal(state.view.lang, /[\u3400-\u9fff]/u.test(query) ? 'zh' : 'en')
  }
})

test('bare option labels retain the language of a clarification in either event order', () => {
  for (const userFirst of [false, true]) {
    for (const [query, reply, expected] of [
      ['请比较两种解法。', 'B', 'zh'],
      ['请比较两种解法。', ' a。 ', 'zh'],
      ['请比较两种解法。', 'B. Please continue in English.', 'en'],
      ['Compare the two methods.', 'B', 'en'],
      ['Compare the two methods.', 'B，请用中文继续。', 'zh'],
    ]) {
      const first = end(assistant(user(startTurn(initCueState(header), 1), query), 'A or B?'))
      const restored = JSON.parse(JSON.stringify(first))
      const next = userFirst ? startTurn(user(restored, reply), 2) : user(startTurn(restored, 2), reply)
      const state = end(assistant(next, 'OK.'))
      assertModelOnly(state)
      assert.equal(state.view.lang, expected, reply)
    }
  }
})
