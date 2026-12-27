import assert from 'node:assert/strict'
import test from 'node:test'
import { applyCueEvent, initCueState } from '../lib/host/engine.js'
import { userIntentOf } from '../lib/host/intent.js'

function replay(history) {
  let state = initCueState({ id: 'example', createdAt: 1000, version: 5 })
  let seq = 0
  const tick = (type, data) => { state = applyCueEvent(state, { seq: ++seq, time: 1000 + seq, type, data }) }
  for (const [index, { query, response }] of history.entries()) {
    const turn = index + 1
    tick('turn/start', { turn })
    tick('user/message', { source: { kind: 'user' }, content: [{ type: 'text', text: query }] })
    tick('assistant/message', { message: { content: [{ type: 'text', text: response }] } })
    tick('turn/end', { turn, reason: { kind: 'completed' } })
  }
  return state
}

function assertUnscripted(state) {
  assert.equal(state.view.cue, null)
  assert.equal(state.view.manual, null)
  assert.deepEqual(state.view.candidates, [])
  for (const name of ['pendingAction', 'nextAction', 'intentCandidates', 'topic']) assert.equal(Object.hasOwn(state, name), false)
  for (const name of ['tasks', 'deferred', 'focus', 'taskType', 'requestedDetail']) assert.equal(Object.hasOwn(state.userIntent, name), false)
}

test('present, missing, declined and conditional work cannot inject a local next action', () => {
  for (const [query, response] of [
    ['Design a notebook with offline synchronization.', 'The editor is ready. Offline synchronization is missing.'],
    ['Summarize the interview and draft a newsletter.', 'The summary is ready. The newsletter is still unwritten.'],
    ['整理章节，再补词汇表。', '章节已整理，词汇表还没提供。'],
    ['先分析问卷，不要再写推荐文案。', '分析已完成，推荐文案还未提供。'],
    ['Compare plans and prices.', 'Comparison complete. A travel itinerary is missing.'],
    ['Design a logo without animation.', 'Animation is missing.'],
    ['Explain the method. Do not edit and write files.', 'The files are still missing.'],
    ['先解释原理，如果有时间再给例题。', '原理已经解释，例题尚未提供。'],
    ['Create a chart with custom labels.', 'Custom labels were missing. Custom labels are now complete.'],
    ['先分析，如果合适，下一轮再给验收用例。', '界面展示两个版本。'],
    ['First define the class. Next turn, write unit tests or a summary.', 'Here is a sample.'],
    ['我正在选检索方案。请比较关键词和混合检索。','你偏向哪个？'],
    ['什么叫确认偏差，我想学会在日常生活中识别它。不要公式。','只看符合自己观点的信息，容易忽略反例。'],
  ]) {
    const state = replay([{ query, response }])
    assertUnscripted(state)
    assert.equal(state.view.modelEligible, true, query)
    assert.equal(JSON.stringify(state).includes(query), false)
    assert.equal(JSON.stringify(state).includes(response), false)
  }
})

test('qualified continuation retains restrictions and a topic change clears them', () => {
  const history = [
    { query: '只分析这些数据，不用公式，不要修改文件。', response: '可以用例子说明。' },
    { query: '继续，只用生活例子。', response: '生活中的场景还没展开。' },
  ]
  const state = replay(history)
  assert.equal(state.userIntent.readOnly, true)
  assert.equal(state.userIntent.noFormula, true)
  assertUnscripted(state)
  const next = replay([...history, { query: '换个话题，解释星空。', response: '夜空由许多恒星点亮。' }])
  assert.equal(next.userIntent.readOnly, false)
  assert.equal(next.userIntent.noFormula, false)
  assert.equal(next.view.cue, null)
  assert.equal(userIntentOf("Plan my reading schedule, but don't book anything.").noBooking, true)
})

test('long prompts retain restrictions at the end and record the original turn end', () => {
  const state = replay([{ query: 'Review this report. ' + 'detail '.repeat(500) + ' Do not edit files or publish.', response: 'The report contains two inconsistencies.' }])
  assert.equal(state.userIntent.readOnly, true)
  assert.equal(state.userIntent.noPublish, true)
  assert.equal(state.view.endedAt, 1004)
  const later = applyCueEvent(state, { seq: 5, time: 8000, type: 'workspace/changes', data: { turn: 1 } })
  assert.equal(later.view.endedAt, 1004)
})

test('writing, development and planning tasks rely on the exchange, including completed or postponed deliverables', () => {
  for (const [query, response] of [
    ['讲一下多人协同看板。先用两句话说明并发行为，下一轮再给验收用例。这轮只写交互，不调用工具。','看板上并列显示两个版本。\n- 有冲突时高亮\n- 允许返回'],
    ['Design a date formatter. First give a signature and describe UTC. Next turn, write unit tests. No tools or file changes.', 'Use formatDate(value: Date). It returns the UTC date.'],
    ['先写邮件开场，下一轮再给三个邮件标题。别发送邮件。','欢迎大家来到这次活动。\n下一轮，我会给出三个邮件标题。'],
    ['先写茶叶指南开场，下一轮再给三个标题。','春茶。\n1. 一杯茶\n2. 茶香\n3. 初遇'],
    ['讲讲这题的原理。','好的。'],
    ['讲讲这题的原理。','抱歉，我无法为你解答。'],
    ['Describe the formatter. Next turn, write unit tests.', 'The interface is format().\n\x60\x60\x60ts\ntest("sign", () => {});\n\x60\x60\x60'],
    ['先说清信息的阅读顺序。下一轮，再给我纯文字排版草图。','让读者先注意日期，然后依次阅读地点、报名方式。'],
    ['Explain why case matters. Next turn, give a small test table with two distinct cases and the expected answers.','Changing the case may change the meaning of a word.'],
    ['Draft an invitation. Next turn, come up with three short titles.','Please join us for a day in the garden.'],
  ]) {
    const state = replay([{query,response}])
    assertUnscripted(state)
    assert.equal(state.view.modelEligible, true, query)
    if (/不调用工具|No tools/.test(query)) assert.equal(state.userIntent.noTools,true)
    if (/别发送邮件/.test(query)) assert.equal(state.userIntent.noPublish,true)
  }
})

test('a terminal constraint overrides a verbose offer but expires on the next user request', () => {
  for (const query of [
    '说一句上课提醒，说完咱们就收工。',
    'Check the title, then stop right there.',
    'Give just the schedule. I’d rather not see any follow-up suggestions.',
    '核对活动日期，之后不要再推送建议。',
  ]) {
    const done = { query, response:'The schedule is ready. I can still prepare a handout. Would you like that?' }
    const { view } = replay([done])
    assert.equal(view.hardSilence, true, query)
    assert.equal(view.modelEligible, false)
    assert.equal(view.manual, null)
    assert.equal(view.cue, null)
    const next = replay([done, {
      query:'Actually, help me sketch a timetable. Give the outline first, then we will discuss the breaks.',
      response:'The first half runs from 9 to 10 and the second half from 10 to 11. We can adjust the break length.',
    }])
    assert.equal(next.view.hardSilence, false)
    assert.equal(next.view.modelEligible, true)
  }
})
