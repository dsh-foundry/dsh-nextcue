/**
 * Engine unit tests. Run with:
 *   node --test test/
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { applyCueEvent, initCueState, cueInternals, turnFacts } from '../lib/host/engine.js'

const header = { id: 'session-1', createdAt: 1000, version: 1 }

function tick(state, event) {
  const next = applyCueEvent(state, { seq: 0, time: 2000, ...event })
  assert.equal(next.view.cue, null)
  assert.equal(next.view.manual, null)
  assert.deepEqual(next.view.candidates, [])
  if (next.view.hardSilence) assert.equal(next.view.modelEligible, false)
  return next
}

function startTurn(state, turn = 1) {
  return tick(state, { type: 'turn/start', data: { turn } })
}

function endTurn(state, kind, extra = {}) {
  return tick(state, { type: 'turn/end', data: { turn: state.turn, reason: { kind, ...extra } } })
}

function assistant(state, text) {
  return tick(state, {
    type: 'assistant/message',
    data: { message: { content: [{ type: 'text', text }] } },
  })
}

function toolCall(state, name, callId, args = '{}') {
  return tick(state, {
    type: 'tool/call',
    data: { turn: state.turn, step: 1, callId, name, arguments: args },
  })
}

function toolResult(state, callId, text, { isError = false } = {}) {
  return tick(state, {
    type: 'tool/result',
    data: {
      turn: state.turn,
      step: 1,
      message: {
        role: 'tool',
        toolCallId: callId,
        ...(isError ? { isError: true } : {}),
        content: [{ type: 'text', text }],
      },
    },
  })
}

function bash(state, command, output, { exitCode = 0, isError = false, callId = `bash-${Math.random()}` } = {}) {
  state = toolCall(state, 'bash', callId, JSON.stringify({ command }))
  const text = exitCode === undefined ? output : `${output}\n[exit code: ${exitCode}]`
  return toolResult(state, callId, text, { isError })
}

function editFile(state, path, { failed = false, callId = `edit-${Math.random()}` } = {}) {
  state = toolCall(state, 'edit', callId, JSON.stringify({ file_path: path, old_string: 'a', new_string: 'b' }))
  return toolResult(state, callId, failed ? 'write failed' : 'ok', { isError: failed })
}

function runTests(state, { failed = false, count = 0, passed = 0, command = 'pnpm test' } = {}) {
  const output = failed ? `Tests: ${count} failed` : `Tests: ${passed} passed`
  return bash(state, command, output, { exitCode: failed ? 1 : 0 })
}

function completedWithWorkspace(state, turn = state.turn) {
  state = endTurn(state, 'completed')
  return tick(state, { type: 'workspace/changes', data: { turn } })
}

test('empty sessions, empty turns and unknown endings never start inference', () => {
  const state = initCueState(header)
  assert.equal(state.view.modelEligible, false)
  const empty = endTurn(startTurn(state), 'completed')
  assert.equal(empty.view.modelEligible, false)
  assert.deepEqual(turnFacts(empty), {})
  const unknown = endTurn(assistant(startTurn(state), 'Answer'), 'unsupported')
  assert.equal(unknown.view.modelEligible, false)
})

test('a workspace notice after a completed turn opens an opportunity without suggesting an action', () => {
  const state = completedWithWorkspace(startTurn(initCueState(header)))
  assert.equal(state.view.posture, 'workspace-changed')
  assert.equal(state.view.modelEligible, true)
  assert.deepEqual(turnFacts(state), { workspaceChanged: true })
})

test('user abortion never suggests anything', () => {
  let state = initCueState(header)
  state = startTurn(state)
  state = endTurn(state, 'aborted', { reason: 'user' })
  assert.equal(state.view.posture, 'aborted-by-user')
  assert.equal(state.view.cue, null)
})

test('generic shell errors retain the last exit status and discard command and output text', () => {
  let state = startTurn(initCueState(header))
  state = bash(state, 'echo secret-command', 'x'.repeat(5000) + 'private-error', {exitCode: 1})
  state = endTurn(state, 'completed')
  assert.equal(state.view.posture, 'tool-failed')
  assert.equal(state.view.modelEligible, true)
  assert.deepEqual(turnFacts(state), { toolResults: 1, lastToolFailure: { category: 'command', exitCode: 1 } })
  assert.doesNotMatch(JSON.stringify(state), /secret-command|private-error/)
})

test('failed lookup records the category without a path', () => {
  let state = startTurn(initCueState(header))
  state = toolCall(state, 'read', 'read-1', JSON.stringify({ file_path: 'private-file.ts' }))
  state = toolResult(state, 'read-1', 'ENOENT', {isError: true})
  state = endTurn(state, 'completed')
  assert.deepEqual(turnFacts(state).lastToolFailure, { category: 'lookup' })
  assert.doesNotMatch(JSON.stringify(state), /private-file.ts/)
})

for (const response of [
  'Should I continue with the migration?', 'Does this look right?',
  'Which option do you prefer, A or B?', 'What should we do next?', '为什么测试失败了？',
  '请确认是否继续。', 'PR #35 was merged. Please confirm the title for #37.',
  'Which process should handle a local backup?', 'How does a git push work?',
  '“请提供你的密码。”', '“Should I delete the file?”',
  'What is a passphrase?', '如何管理 API key？',
  'Please provide the CSV filename and the first row.', 'Done.', '你好。',
]) {
  test('only the model decides the follow-up to ' + response, () => {
    const state = endTurn(assistant(startTurn(initCueState(header)), response), 'completed')
    assert.equal(state.view.hardSilence, false)
    assert.equal(state.view.modelEligible, true)
    assert.equal(state.view.requestKind, null)
    assert.equal(state.view.requestDetails, null)
    assert.deepEqual(state.view.requestRefs, [])
    assert.equal(state.answerQuestion, /[?？]$/u.test(response))
  })
}

for (const response of [
  'Should I delete the file?', '要我覆盖旧文件吗？', '请确认是否删除 #196058 对应的分支。',
  'Can you provide your password?', 'What is your password?', '请把验证码发给我。',
  'May I push these changes?', 'Please confirm whether to overwrite the original files.',
  '请确认“删除旧文件”。', 'Please confirm "Delete the file".',
  '“You asked about the draft.” Should I delete the file?', 'Paste your API key.',
]) {
  test('no request on an unsafe approval or secret request: ' + response, () => {
    let state = runTests(startTurn(initCueState(header)), { failed: true, count: 2 })
    state = assistant(state, response)
    state = assistant(state, '')
    state = endTurn(state, 'completed')
    assert.equal(state.view.hardSilence, true)
    assert.equal(state.view.requestKind, 'risky')
    assert.equal(state.view.modelEligible, false)
    assert.equal(turnFacts(state).testFailures, 2)
  })
}

for (const kind of ['error', 'blocked', 'interrupted', 'max-tokens']) {
  test('recoverable ending is a fact without a retry template: ' + kind, () => {
    const state = endTurn(startTurn(initCueState(header)), kind, { error: { code: 'raw-code' } })
    assert.equal(state.view.posture, 'failed')
    assert.equal(state.view.modelEligible, true)
    assert.deepEqual(turnFacts(state), { interruption: kind })
  })
}

test('turn-recovery refinement cannot override abort, fork, stop, or pending approvals', () => {
  for (const kind of ['aborted', 'forked']) {
    const state = endTurn(startTurn(initCueState(header)), kind)
    assert.equal(state.view.hardSilence, true, kind)
    assert.equal(state.view.modelEligible, false, kind)
    assert.equal(state.view.cue, null, kind)
  }
  for (const kind of ['error', 'blocked', 'interrupted', 'max-tokens']) {
    let state = tick(startTurn(initCueState(header)), {
      type: 'approval/asked', data: { id: 'approval-1', toolName: 'bash' },
    })
    state = endTurn(state, kind)
    assert.equal(state.view.hardSilence, true, kind)
    assert.equal(state.view.modelEligible, false, kind)
    assert.equal(state.view.cue, null, kind)
    let stopped = tick(startTurn(initCueState(header)), {
      type: 'user/message', data: { source: { kind: 'user' }, content: [{ type: 'text', text: '不用继续。' }] },
    })
    stopped = endTurn(stopped, kind)
    assert.equal(stopped.view.hardSilence, true, kind)
    assert.equal(stopped.view.modelEligible, false, kind)
    assert.equal(stopped.view.cue, null, kind)
  }
})

test('a background job failure is reported, including a completed job with a non-zero exit', () => {
  let state = initCueState(header)
  state = startTurn(state)
  state = endTurn(state, 'completed')
  state = tick(state, {
    type: 'job/settled',
    data: { jobId: 'job-1', label: 'build', status: 'failed', detail: 'exit code: 1' },
  })
  assert.equal(state.view.posture, 'job-settled')
  assert.equal(state.view.modelEligible, true)
  assert.equal(turnFacts(state).failedJob, 'other')

  let completed = initCueState(header)
  completed = startTurn(completed)
  completed = endTurn(completed, 'completed')
  completed = tick(completed, {
    type: 'job/settled',
    data: { jobId: 'job-2', label: 'pnpm test', status: 'completed', detail: 'exit code: 1' },
  })
  assert.equal(turnFacts(completed).failedJob, 'test')
  assert.doesNotMatch(JSON.stringify(completed), /pnpm test/)
})

test('a new turn hides the previous opportunity immediately', () => {
  let state = initCueState(header)
  state = startTurn(state)
  state = completedWithWorkspace(state)
  assert.equal(state.view.modelEligible, true)
  state = startTurn(state, 2)
  assert.equal(state.view.open, true)
  assert.equal(state.view.modelEligible, false)
})

test('pending approvals suppress suggestions until they are decided', () => {
  let state = initCueState(header)
  state = startTurn(state)
  state = tick(state, { type: 'approval/asked', data: { id: 'approval-1', toolName: 'bash' } })
  state = endTurn(assistant(state, 'Analysis ready.'), 'completed')
  assert.equal(state.view.posture, 'waiting-approval')
  assert.equal(state.view.cue, null)
  state = tick(state, { type: 'approval/decided', data: { id: 'approval-1', outcome: 'allowed-once' } })
  assert.equal(state.view.modelEligible, true)
})

test('the fold retains no prompt or answer text', () => {
  let state = initCueState(header)
  state = startTurn(state)
  state = tick(state, {
    type: 'user/message',
    data: {
      source: { kind: 'user' },
      content: [{ type: 'text', text: 'private prompt text with a long tail that must not be retained word for word' }],
    },
  })
  state = assistant(state, 'private answer text?')
  const serialized = JSON.stringify(state)
  assert.equal(serialized.includes('must not be retained word for word'), false)
  assert.equal(serialized.includes('private answer text'), false)
  assert.equal('topic' in state, false)
  assert.equal(state.answerQuestion, true)
})

test('uninteresting events keep the state reference', () => {
  const state = initCueState(header)
  assert.equal(applyCueEvent(state, { type: 'session/title', data: {} }), state)
})

test('the wire view is reusable while facts do not change', () => {
  const state = initCueState(header)
  const view = cueInternals.buildView(state)
  assert.equal(view.cue, null)
  assert.equal(view.posture, 'first-session')
})

test('test failures retain counts and no test output', () => {
  let state = runTests(startTurn(initCueState(header)), {failed: true, count: 3})
  state = endTurn(state, 'completed')
  assert.deepEqual(turnFacts(state), {
    toolResults: 1,
    lastToolFailure: {category: 'tests', exitCode: 1},
    tests: 'failed', testFailures: 3,
  })
  assert.doesNotMatch(JSON.stringify(state), /Tests: 3 failed/)
})

test('workspace categories include successful edits only and deduplicate paths', () => {
  let state = startTurn(initCueState(header))
  for (const path of ['README.md','src/config.ts','src/config.ts','tsconfig.json','src/example.test.ts']) {
    state = editFile(state, path)
  }
  state = editFile(state, 'guide/missing.md', {failed:true})
  state = completedWithWorkspace(state)
  assert.deepEqual(turnFacts(state).editedFiles, {code:1, tests:1, docs:1, config:1})
  assert.equal(turnFacts(state).workspaceChanged, true)
  assert.equal(state.editedFileCount, 4)
  assert.doesNotMatch(JSON.stringify(state), /README|config.ts|missing.md|example.test.ts/)
  assert.equal(turnFacts(state).lastToolFailure.category, 'write')
})

test('several edits in a patch are counted once per file', () => {
  let state = startTurn(initCueState(header))
  // Both raw patches and JSON-encoded patch arguments are supported.
  const patch = '*** Update File: src/core.ts\n*** Add File: guide/help.md\n*** Update File: src/core.ts\n'
  state = toolResult(toolCall(state,'apply_patch','raw',patch), 'raw', 'ok')
  state = toolResult(toolCall(state,'apply_patch','json',JSON.stringify({patch})), 'json', 'ok')
  state = endTurn(state, 'completed')
  assert.deepEqual(turnFacts(state).editedFiles, {code:1, tests:0, docs:1, config:0})
})

test('test, typecheck, build, lint and git state all reach the model as facts', () => {
  let state = startTurn(initCueState(header))
  for (const command of ['pnpm test', 'tsc --noEmit', 'npm run build', 'npm run lint', 'git diff', 'git commit -m "feat"', 'git push']) {
    state = bash(state, command, 'ok')
  }
  state = endTurn(state, 'completed')
  assert.deepEqual(turnFacts(state), {
    tests: 'passed', typecheck: 'passed', build: 'passed', lint: 'passed',
    ranDiff: true, committed: true, pushed: true, toolResults: 7,
  })
})

for (const [command, output, code, category] of [
  ['missing-tool', 'not found', 127, 'command-not-found'],
  ['cat secret', 'permission denied', 1, 'permission'],
  ['pnpm build', 'Build failed', 1, 'build'],
  ['tsc --noEmit', 'error TS1005', 2, 'typecheck'],
  ['npm run lint', 'errors', 1, 'lint'],
]) {
  test('failure category ' + category + ' and status are preserved', () => {
    let state = bash(startTurn(initCueState(header)), command, output, {exitCode:code})
    state = endTurn(state, 'completed')
    assert.deepEqual(turnFacts(state).lastToolFailure, {category, exitCode:code})
    assert.equal(state.view.modelEligible, true)
  })
}

test('exit status follows Harness separate final-line semantics', () => {
  assert.equal(cueInternals.exitCodeOf('ok\n[exit code: 0]'), 0)
  assert.equal(cueInternals.exitCodeOf('a\n[exit code: 2]\nb'), undefined)
  assert.equal(cueInternals.exitCodeOf('[exit code: 2]'), undefined)
  assert.equal(cueInternals.exitCodeOf('a\n[exit code: 2]\nb\n[exit code: 3]'), 3)
  assert.equal(cueInternals.exitCodeOf('no marker'), undefined)
})

test('only paired shell results supply exit status, replayed or orphaned results do nothing', () => {
  let state = toolCall(startTurn(initCueState(header)), 'read', 'example')
  state = toolResult(state, 'example', 'Sample log\n[exit code: 127]')
  assert.deepEqual(turnFacts(state), {toolResults: 1})
  assert.equal(toolResult(state, 'example', 'duplicate', {isError:true}), state)
  assert.equal(toolResult(state, 'unknown', 'test\n[exit code: 127]'), state)
})

test('no completed actions from background starts, promotions, timeouts or signals', () => {
  const cases = [
    ['git push', 'started background job j1'],
    ['pnpm test', 'progress\n[still running after 500ms; moved to background job j2]'],
    ['git commit -m change', 'wait\n[timed out after 250ms]'],
    ['npm run build', '(no output)\n[killed by signal: SIGTERM]'],
    ['npm run lint', 'wait\n[stopped: user]\n[exit code: 143]'],
    ['git push', '(no output)\n[exit code: null]'],
  ]
  let state = startTurn(initCueState(header))
  for (const [i, [command, text]] of cases.entries()) {
    const id = 'test-' + i
    state = toolResult(toolCall(state, 'bash', id, JSON.stringify({command})), id, text)
  }
  assert.deepEqual(turnFacts(endTurn(state,'completed')), {toolResults: cases.length})
})

test('interrupted retries do not erase a confirmed failure', () => {
  let state = runTests(startTurn(initCueState(header)), {failed:true,count:3})
  state = toolCall(state,'bash','retry',JSON.stringify({command:'pnpm test'}))
  state = toolResult(state,'retry','started background job j2')
  assert.equal(turnFacts(state).tests,'failed')
  assert.equal(turnFacts(state).lastToolFailure.exitCode,1)
  state = tick(state,{type:'job/settled',data:{status:'failed',label:'pnpm test'}})
  state = tick(state,{type:'job/settled',data:{status:'killed',label:'pnpm test'}})
  assert.equal(turnFacts(state).failedJob,'test')
})

test('a long preview cannot push live permission requests out of the hard gate', () => {
  const reply = 'Should I delete the file? Preview: ' + 'x'.repeat(5000)
  const state = endTurn(assistant(startTurn(initCueState(header)),reply),'completed')
  assert.equal(state.view.hardSilence,true)
  assert.equal(state.view.requestKind,'risky')
})

test('session goals, todos and plan mode stay in host state without a derived action', () => {
  let state = startTurn(initCueState(header))
  state = tick(state, { type: 'goal/change', data: { kind: 'goal/change', operation: 'create',
    goal: { objective:'  Prepare   handout  ', phase: 'active' } } })
  state = endTurn(state,'completed')
  assert.equal(state.view.modelEligible, true)
  assert.deepEqual(state.goal, {objective:'Prepare handout',phase:'active'})
  const goalId = state.view.opportunityId
  state = tick(state, { type:'todo/write', data:{ todos:[
    {content:'draft intro',status:'in_progress'}, {content:'ignore',status:'unsupported'},
  ] } })
  assert.deepEqual(state.todos, [{content:'draft intro',status:'in_progress'}])
  assert.notEqual(state.view.opportunityId,goalId)
  const todoId = state.view.opportunityId
  state = tick(state, { type:'plan/mode', data:{ active:true } })
  assert.equal(state.planActive,true)
  assert.notEqual(state.view.opportunityId,todoId)
  assert.doesNotMatch(JSON.stringify(state.view), /Prepare handout|draft intro/)
  state = tick(state, { type: 'goal/change', data: { kind:'goal/change', operation:'clear' } })
  assert.equal(state.goal,null)
})

test('context and cache counters remain available for budgeting', () => {
  let state = startTurn(initCueState(header))
  state = tick(state, { type: 'request/context', data: { contextWindow: 100000 } })
  state = tick(state, { type: 'assistant/message', data: {
    message: {content:[{ type:'text',text:'Done.' }]},
    usage: {inputTokens: 80000, cacheReadTokens: 9000, cacheWriteTokens: 1000, outputTokens: 200},
  } })
  state = endTurn(state,'completed')
  assert.equal(state.contextWindow,100000)
  assert.equal(state.view.contextTokens,90000)
  assert.equal(state.view.cacheReadTokens,9000)
  assert.equal(state.view.modelEligible,true)
})

test('all pending questions and approvals must be resolved, including across turn boundaries', () => {
  let state = startTurn(initCueState(header))
  state = toolCall(state,'ask_user_question','q1')
  state = toolCall(state,'exit_plan_mode','q2')
  state = tick(state,{type:'approval/asked',data:{id:'a'}})
  state = endTurn(state,'completed')
  assert.equal(state.view.hardSilence,true)
  state = startTurn(state,2)
  state = endTurn(assistant(state,'Ready for action.'),'completed')
  assert.equal(state.view.hardSilence,true)
  state = tick(state,{type:'approval/decided',data:{id:'a'}})
  assert.equal(state.view.hardSilence,true)
  const resolve = id => tick(state,{type:'tool/result', data:{turn:1,message:{toolCallId:id}}})
  state = resolve('q2')
  assert.equal(state.view.hardSilence,true)
  state = resolve('q1')
  assert.equal(state.view.hardSilence,false)
  assert.equal(state.view.modelEligible,true)
  assert.deepEqual(turnFacts(state),{})
})

test('a successful retry of the same tool clears a stale failure', () => {
  let state = initCueState(header)
  state = startTurn(state)
  state = bash(state, 'pnpm test', 'boom', { exitCode: 1 })
  state = bash(state, 'pnpm test', 'ok', { exitCode: 0 })
  state = endTurn(state, 'completed')
  assert.equal(state.failure, null)
  assert.equal(state.view.cue, null)
  assert.equal(turnFacts(state).tests,'passed')
})

test('a different successful tool does not hide an unresolved lookup failure', () => {
  let state = initCueState(header)
  state = startTurn(state)
  state = toolCall(state, 'read', 'read-1', JSON.stringify({ file_path: 'missing.ts' }))
  state = toolResult(state, 'read-1', 'No such file', { isError: true })
  state = editFile(state, 'src/a.ts')
  state = endTurn(state, 'completed')
  assert.notEqual(state.failure, null)
  assert.equal(turnFacts(state).lastToolFailure.category,'lookup')
})

test('a successful retry clears the same background job failure', () => {
  let state = initCueState(header)
  state = startTurn(state)
  state = tick(state, { type: 'job/settled', data: { status: 'failed', label: 'pnpm test', detail: 'exit code: 1' } })
  state = tick(state, { type: 'job/settled', data: { status: 'completed', label: 'pnpm test' } })
  state = endTurn(state, 'completed')
  assert.equal(state.jobFailure, null)
  assert.equal(state.view.cue, null)
})

test('a generic command failure is cleared once later work succeeds', () => {
  let state = initCueState(header)
  state = startTurn(state)
  state = bash(state, 'false', 'boom', { exitCode: 1 })
  state = bash(state, 'git status', 'clean', { exitCode: 0 })
  state = endTurn(state, 'completed')
  assert.equal(state.failure, null)
  assert.equal(state.view.cue, null)
})

test('a different successful job does not hide another job failure', () => {
  let state = initCueState(header)
  state = startTurn(state)
  state = tick(state, { type: 'job/settled', data: { status: 'failed', label: 'build', detail: 'exit code: 1' } })
  state = tick(state, { type: 'job/settled', data: { status: 'completed', label: 'lint' } })
  state = endTurn(state, 'completed')
  assert.notEqual(state.jobFailure, null)
  assert.equal(turnFacts(state).failedJob, 'other')
})

test('a recovered non-shell tool failure does not stalk the next turn', () => {
  let state = initCueState(header)
  state = startTurn(state)
  state = toolCall(state, 'plugin_manager', 'install-1', JSON.stringify({ action: 'install_bundle', target: 'x' }))
  state = toolResult(state, 'install-1', 'install failed', { isError: true })
  state = editFile(state, 'src/a.ts')
  state = endTurn(state, 'completed')
  assert.equal(state.failure, null)
  assert.equal(state.view.modelEligible,true)
})

test('a resolved command also clears its duplicate job failure', () => {
  let state = initCueState(header)
  state = startTurn(state)
  state = tick(state, { type: 'job/settled', data: { status: 'failed', label: 'false', detail: 'exit code: 1' } })
  state = bash(state, 'false', 'boom', { exitCode: 1 })
  state = bash(state, 'false', 'ok', { exitCode: 0 })
  state = endTurn(state, 'completed')
  assert.equal(state.failure, null)
  assert.equal(state.jobFailure, null)
  assert.equal(state.view.cue, null)
})

test('substantive completed delivery and ordinary explanations are both eligible for semantic suggestions', () => {
  const human = (state, text) => tick(state, {
    type: 'user/message', data: { source: { kind: 'user' }, content: [{ type: 'text', text }] },
  })
  let open = human(startTurn(initCueState(header)), 'Explain the architecture.')
  open = endTurn(assistant(open, 'The engine has two independent stages.'), 'completed')
  assert.equal(open.view.cue, null)
  assert.equal(open.view.hardSilence, false)
  assert.equal(open.view.modelEligible, true)
  let completed = human(startTurn(initCueState(header)), 'Summarize the report.')
  completed = endTurn(assistant(completed, 'The report contains three findings. Summary complete.'), 'completed')
  assert.equal(completed.view.cue, null)
  assert.equal(completed.view.modelEligible, true)
})

test('a task-backed failure, unfinished work, and a safe clarification question remain model eligible', () => {
  const human = (state, text) => tick(state, {
    type: 'user/message', data: { source: { kind: 'user' }, content: [{ type: 'text', text }] },
  })
  let failed = human(startTurn(initCueState(header)), 'Build the app.')
  failed = endTurn(bash(failed, 'npm run build', 'Build failed', { exitCode: 1 }), 'completed')
  assert.equal(turnFacts(failed).build, 'failed')
  assert.equal(failed.view.modelEligible, true)

  let incomplete = human(startTurn(initCueState(header)), 'Prepare the report.')
  incomplete = tick(incomplete, { type: 'todo/write', data: {
    todos: [{ content: 'Add the methodology section', status: 'in_progress' }],
  } })
  incomplete = endTurn(incomplete, 'completed')
  assert.equal(incomplete.todos[0].content,'Add the methodology section')
  assert.equal(incomplete.view.modelEligible, true)

  let clarification = human(startTurn(initCueState(header)), 'Help me plan the migration.')
  clarification = endTurn(assistant(clarification, 'What downtime is acceptable for the migration?'), 'completed')
  assert.equal(clarification.view.cue, null)
  assert.equal(clarification.view.modelEligible, true)

  let code = human(startTurn(initCueState(header)), 'Show an example of a list sort.')
  code = endTurn(assistant(code, '\x60\x60\x60js\n[3, 1, 2].sort((a, b) => a - b)\n\x60\x60\x60'), 'completed')
  assert.equal(code.view.modelEligible, true)
})

test('late approvals invalidate the opportunity and late old turn events do not', () => {
  let state = endTurn(startTurn(initCueState(header)), 'completed')
  const initial = state.view.opportunityId
  state = tick(state, { type: 'approval/asked', data: { id: 'a-1' } })
  assert.equal(state.view.hardSilence, true)
  assert.notEqual(state.view.opportunityId, initial)
  assert.equal(state.view.manual, null)
  state = tick(state, { type: 'approval/decided', data: { id: 'a-1' } })
  assert.equal(state.view.hardSilence, false)
  state = startTurn(state, 2)
  const stale = tick(state, { type: 'turn/end', data: { turn: 1, reason: { kind: 'completed' } } })
  assert.equal(stale, state)
  assert.equal(stale.view.open, true)
})

test('durable user message exposes acknowledgement metadata, not raw messages', () => {
  let state = endTurn(startTurn(initCueState(header)), 'completed')
  const before = state.view.opportunityId
  state = tick(state, { seq: 31, type: 'user/message', data: {
    id: 'm-31', source: { kind: 'user', rpcId: 'submit-31' },
    content: [{ type: 'text', text: ' abc ' }],
  } })
  assert.deepEqual(state.view.lastUserMessage, {
    seq: 31, time: 2000, turn: 1, rpcId: 'submit-31', id: 'm-31', textHash: '1a47e90b',
  })
  assert.equal(state.view.hardSilence, true)
  assert.notEqual(state.view.opportunityId, before)
  assert.equal('content' in state.view.lastUserMessage, false)
  state = startTurn(state, 2)
  assert.equal(state.view.lastUserMessage.rpcId, 'submit-31')
})

test('constraint flags apply to competing task memory and persist on direct continuation', () => {
  let state = startTurn(initCueState(header))
  state = tick(state, { type: 'user/message', data: { source: { kind: 'user' }, content: [
    { type: 'text', text: 'Fix the current issue. Do not commit or publish.' },
  ] } })
  state = tick(state, { type: 'todo/write', data: { todos: [
    { content: 'Commit the changes', status: 'in_progress' },
  ] } })
  state = endTurn(state, 'completed')
  assert.equal(state.view.cue, null)
  state = startTurn(state, 2)
  state = tick(state, { type: 'user/message', data: { source: { kind: 'user' }, content: [
    { type: 'text', text: 'Continue with the remaining work.' },
  ] } })
  state = endTurn(state, 'completed')
  assert.equal(state.userIntent.noCommit, true)
  assert.equal(state.userIntent.noPublish, true)
  assert.equal(state.view.cue, null)
})

test('continue questions cannot expand a read-only scope', () => {
  let state = startTurn(initCueState(header))
  state = tick(state, { type: 'user/message', data: { source: { kind: 'user' }, content: [
    { type: 'text', text: 'Only review the design; do not implement it.' },
  ] } })
  state = endTurn(assistant(state, 'Should I continue with the implementation?'), 'completed')
  assert.equal(state.view.hardSilence, true)
  assert.equal(state.view.modelEligible, false)
  assert.equal(state.view.cue, null)
})

test('examples, dry runs and compound shell commands cannot claim completed actions', () => {
  let state = startTurn(initCueState(header))
  for (const command of [
    'echo "git push"', 'git commit --dry-run', 'git push -n origin main', 'echo "npm test"',
    'npm test || true', 'npm run build --help', 'git diff | cat',
  ]) state = bash(state, command, 'ok')
  state = endTurn(state, 'completed')
  assert.deepEqual(turnFacts(state), { toolResults: 7 })
  assert.deepEqual(turnFacts({}), {})
})

test('patch paths, job labels and arguments stay out of in-progress checkpoints', () => {
  let state = startTurn(initCueState(header))
  state = toolCall(state, 'edit', 'e', JSON.stringify({file_path:'private.ts', old_string:'private body'}))
  state = tick(state, {type:'job/settled', data:{status:'failed', label:'secret job title'}})
  assert.doesNotMatch(JSON.stringify(state), /private|secret/)
  assert.deepEqual(turnFacts(state), {failedJob:'other'})
})
