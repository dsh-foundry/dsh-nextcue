import assert from 'node:assert/strict'
import test from 'node:test'
import { createSuggestionService } from '../lib/host/index.js'
import { nextCueProjectionDefinition as projection } from '../lib/host/projection.js'
import { constraintsFor, safeDraft } from '../lib/host/safety.js'

const block = text => ({ type: 'text', text })
const image = { type: 'image', data: 'private-image' }
const restricted = ['只分析 #12，不改文件，不跑测试。', '先看支付模块还是登录模块？']

function replay(turns, userFirst = false) {
  let state = projection.init({ id: 'scope', createdAt: 100, version: 5 })
  let seq = 0
  const history = []
  function tick(type, data) {
    state = projection.apply(state, { seq: ++seq, time: 100 + seq, type, data })
    projection.stateSchema.parse(state)
  }
  for (const [index, [input, response]] of turns.entries()) {
    const turn = index + 1
    const user = { role: 'user', content: Array.isArray(input) ? input : [block(input)] }
    const message = { role: 'assistant', content: [block(response)] }
    history.push(user, message)
    if (!userFirst) tick('turn/start', { turn })
    tick('user/message', { source: { kind: 'user' }, content: user.content })
    if (userFirst) tick('turn/start', { turn })
    tick('assistant/message', { turn, message })
    tick('turn/end', { turn, reason: { kind: 'completed' } })
  }
  return { state, history }
}

test('a scope answer inherits only opt-outs across repeated clarifications and either user event order', () => {
  for (const userFirst of [true, false]) {
    for (const [first, choice, focus] of [
      [restricted, '就第二个。', '先看登录模块'],
      [['Just review #12. Do not run tests or change files.', 'Which area first?'], 'The second one.', 'Focus on the login module.'],
    ]) {
      const { state } = replay([first, [choice, 'Which module?'], [focus, 'Here are the findings.']], userFirst)
      assert.equal(state.userIntent.readOnly, true)
      assert.equal(state.userIntent.noTests, true)
      assert.deepEqual(state.userIntent.refs, [])
      assert.deepEqual(state.currentRefs, [])
      assert.deepEqual(state.view.candidates, [])
      assert.equal(state.view.modelEligible, true)
      assert.doesNotMatch(JSON.stringify(state), /#12|登录模块|login module|Which module/)
    }
  }
})

test('a new request, an attachment or changed instructions end the old scope', () => {
  for (const input of [
    '换个话题，先看登录模块。', '就第二个，现在可以改文件并跑测试。', '请重写登录流程。',
    'Continue, but now edit the files and run tests.', 'Start with a new task.',
    [image], [image, block('就第二个')], [image, block('继续')],
  ]) {
    const { state } = replay([restricted, [input, 'OK.']])
    assert.equal(state.userIntent.readOnly, false)
    assert.equal(state.userIntent.noTests, false)
    assert.doesNotMatch(JSON.stringify(state), /private-image/)
  }
  const answered = [restricted[0], '已分析完成。']
  assert.equal(replay([answered, ['先看登录模块', 'OK.']]).state.userIntent.readOnly, false)
  assert.equal(replay([answered, ['继续', 'OK.']]).state.userIntent.noTests, true)
  assert.equal(replay([restricted, [[image], 'Which one?'], ['Option 2', 'OK.']]).state.userIntent.readOnly, false)
})

test('choosing an option never renews an earlier grant or reference', () => {
  const first = ['Send the report to Finance. No tools. Check #91 with @sam.', 'Which report?']
  const currentUserText = 'Option 2'
  const { state } = replay([first, [currentUserText, 'Ready.']])
  const constraints = constraintsFor(state, currentUserText)
  assert.equal(constraints.noTools, true)
  assert.deepEqual(state.currentRefs, [])
  const request = { constraints, currentUserText, userFacts: [first[0], currentUserText] }
  assert.equal(safeDraft('Send the report to Finance.', request, reason => reason), 'externalAction')
})

test('the host rejects conflicting model drafts but keeps a grounded question after a clarification', async () => {
  const { state, history } = replay([restricted, ['先看登录模块', '登录模块还缺少超时原因分析。']])
  const session = { id: 'scope', deriveMessages: () => history, requestContext: () => ({ provider: 'fixture', model: 'offline' }) }
  for (const text of ['请修改登录模块的代码。', '请运行测试定位超时原因。', '请继续分析登录模块的超时原因。']) {
    const frame = { state: 'partial', decision: 'continue', scope: 'text', need: 'latest', confidence: 0.9, current: '超时原因分析', text }
    const services = {
      agents: { get: () => ({ session }) },
      llm: { async *stream() {
        yield { type: 'text-delta', text: JSON.stringify(frame) }
        yield { type: 'finish', reason: { kind: 'stop' } }
      } },
    }
    const host = createSuggestionService({ get: key => services[key] }, { stateOf: () => state })
    const start = await host.start('scope', [], { trigger: 'auto', protocol: 2 })
    assert.ok(start.requestId, start.error)
    const result = await host.poll('scope', start.requestId, true)
    if (text.includes('继续分析')) {
      assert.equal(result.outcome, 'accepted')
      assert.equal(result.suggestions[0].insert.zh, text)
    } else {
      assert.equal(result.outcome, 'invalid')
      assert.deepEqual(result.rejections, { constraint: 1 })
    }
  }
})
