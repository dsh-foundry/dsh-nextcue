/**
 * Pure, synchronous session projection. Retain bounded execution facts and
 * explicit boundaries, never user/assistant messages or local suggestions.
 * Live and replay use the same fold. Unknown events preserve object identity.
 */
import type { NextCueView, Posture } from '../types.js'
import {
  FILE_TOOLS, SHELL_TOOLS, UNFINISHED_SHELL, categoryOfFile, classifyFailure, commandFlags,
  commandOf, exitCodeOf, fileCounts, fingerprint, isObject, isTextBlock, jobExitCodeOf,
  langOf, mergeFiles, parseTestFailures, pathsOf, tailText,
} from './execution.js'
import { intentTransition, refsOf, unsafeRequest, userIntentOf } from './intent.js'
import { containsCredential } from './preferences.js'
import type { NextCueState, ExecutionState, FailureCategory, Goal, SessionState, Todo, TurnFacts } from './state.js'

export type { NextCueState, Goal, Todo, TurnFacts } from './state.js'

export const CUE_VERSION = 5

export const MAX_TODOS = 20
const MAX_GOAL_OBJECTIVE = 240
const MAX_TODO_CONTENT = 160
export const TOOL_MAP_LIMIT = 200
export const CHECKS = ['tests','build','lint','typecheck'] as const

export function isBlockCode(code:unknown):code is NonNullable<Goal['blockedBy']> {
  return code==='round-limit'||code==='queue-failed'||code==='prompt-rejected'||code==='model-reported'
}

// Scan the complete list with bounded storage. Prioritize active work and
// pending items, then recent completions. Preserve task order for citations.
function todoWindow(rows:readonly unknown[],cap:number) {
  type Item = { index:number; todo:Todo }
  const active:Item[]=[], pending:Item[]=[], completed:Item[]=[]
  let count=0
  for (const item of rows) {
    if (!isObject(item) || !isTodoStatus(item.status) || typeof item.content!=='string') continue
    // Exclude private task fields before truncation can split a credential.
    if (containsCredential(item.content)) continue
    const content=item.content.replace(/\s+/gu,' ').trim().slice(0,MAX_TODO_CONTENT)
    if (!content) continue
    const bucket=item.status==='in_progress' ? active : item.status==='pending' ? pending : completed
    if (bucket===completed && bucket.length===cap) bucket.shift()
    if (bucket.length<cap) bucket.push({index:count,todo:{content,status:item.status}})
    count++
  }
  return { count, todos:[...active,...pending,...completed.reverse()].slice(0,cap)
    .sort((a,b)=>a.index-b.index).map(item=>item.todo) }
}

export function selectTodos(todos:readonly Todo[]) {
  return todoWindow(todos,8).todos
}

export function activeTodos(state:SessionState) {
  if (state.todoSource==='skipped') return null
  if (state.todoSource==='carried' && Array.isArray(state.todos)) return state.todos.filter(todo=>todo?.status!=='completed')
  return state.todos ?? null
}

function isGoalPhase(value: unknown): value is Goal['phase'] {
  return value === 'active' || value === 'paused' || value === 'blocked' || value === 'complete'
}

function isTodoStatus(value: unknown): value is Todo['status'] {
  return value === 'pending' || value === 'in_progress' || value === 'completed'
}

function isTaskText(value: unknown, limit: number): value is string {
  return typeof value === 'string' && value.length <= limit && value.trim() !== '' && !containsCredential(value)
}

/** Snapshot data can arrive without schema validation. Copy only the fields
 * needed for evidence and inference, before checking those exact strings. */
export function modelTask(rawGoal: unknown, rawTodos: unknown): { goal: Goal | null, todos: Todo[] } | null {
  let goal: Goal | null = null
  const todos: Todo[] = []
  if (rawGoal !== null) {
    if (!isObject(rawGoal) || Array.isArray(rawGoal)) return null
    const { objective, phase } = rawGoal
    if (!isTaskText(objective, MAX_GOAL_OBJECTIVE) || !isGoalPhase(phase)) return null
    goal = { objective, phase }
    if (phase==='blocked' && isBlockCode(rawGoal.blockedBy)) goal.blockedBy=rawGoal.blockedBy
  }
  if (rawTodos !== null) {
    if (!Array.isArray(rawTodos) || rawTodos.length > MAX_TODOS) return null
    for (const item of rawTodos) {
      if (!isObject(item) || Array.isArray(item)) return null
      const { content, status } = item
      if (!isTaskText(content, MAX_TODO_CONTENT) || !isTodoStatus(status)) return null
      todos.push({ content, status })
    }
  }
  return { goal, todos }
}

const FAILURE_CATEGORIES: ReadonlySet<string> = new Set<FailureCategory>([
  'command-not-found', 'permission', 'tests', 'typecheck', 'build', 'lint', 'lookup', 'write', 'not-found', 'command',
])

export function isFailureCategory(value: unknown): value is FailureCategory {
  return typeof value === 'string' && FAILURE_CATEGORIES.has(value)
}

export function recoverable(kind: unknown): kind is NonNullable<TurnFacts['interruption']> {
  return kind === 'error' || kind === 'blocked' || kind === 'interrupted' || kind === 'max-tokens'
}

function isInteger(value: unknown): value is number {
  return Number.isSafeInteger(value)
}

export function isCount(value: unknown): value is number {
  return isInteger(value) && value >= 0
}

function isFiniteNumber(value: unknown): value is number {
  return Number.isFinite(value)
}

function hardSilence(state: SessionState) {
  return state.open || state.inputPending || state.approvals.length > 0 || state.pendingQuestion !== null
    || state.endKind === 'aborted' || state.endKind === 'forked'
    || state.requestKind === 'risky' || state.userIntent.stop
}

function postureFor(state: SessionState): Posture {
  if (state.open) return state.lastPosture
  if (state.endKind === 'aborted') return 'aborted-by-user'
  if (state.approvals.length > 0) return 'waiting-approval'
  if (state.pendingQuestion !== null) return 'waiting-answer'
  if (recoverable(state.endKind)) return 'failed'
  if (state.endKind !== 'completed') return state.lastPosture
  if (state.failure !== null) return 'tool-failed'
  if (state.jobFailure !== null) return 'job-settled'
  if (state.answerQuestion) return 'waiting-answer'
  if (state.editedFileCount > 0 || state.workspaceTurn === state.turn) return 'workspace-changed'
  return 'idle-after-answer'
}

/** Prompt-safe execution facts. Omit unobserved checks, tool arguments,
 * names supplied by plugins, paths, job labels, stderr, raw error codes
 * and all other free text. Absence of a signal never implies success.
 */
export function turnFacts(state: SessionState): TurnFacts {
  const facts: TurnFacts = {}
  if (recoverable(state.endKind)) facts.interruption = state.endKind
  if (isCount(state.toolResults) && state.toolResults > 0) facts.toolResults = state.toolResults
  if (state.failure) {
    const raw: unknown = state.failure.category
    const category = raw === 'test' ? 'tests' : raw
    const { exitCode } = state.failure
    if (isFailureCategory(category)) {
      facts.lastToolFailure = { category }
      if (isInteger(exitCode)) facts.lastToolFailure.exitCode = exitCode
    }
  }
  if (state.jobFailure) facts.failedJob = state.jobFailure.test ? 'test' : 'other'
  const edited = isCount(state.editedFileCount) && state.editedFileCount > 0
  if ((state.turn > 0 && state.workspaceTurn === state.turn) || edited) facts.workspaceChanged = true
  if (edited) {
    const { codeFileCount: code, testFileCount: tests, docFileCount: docs, configFileCount: config } = state
    if ([code, tests, docs, config].every(isCount)) facts.editedFiles = { code, tests, docs, config }
  }
  if (state.testsRan) facts.tests = state.testsPassed ? 'passed' : 'failed'
  if (isCount(state.testFailures) && state.testFailures > 0) facts.testFailures = state.testFailures
  if (state.buildRan) facts.build = state.buildFailed ? 'failed' : 'passed'
  if (state.lintRan) facts.lint = state.lintFailed ? 'failed' : 'passed'
  if (state.typecheckRan) facts.typecheck = state.typecheckFailed ? 'failed' : 'passed'
  const stale=CHECKS.filter(name=>facts[name]==='passed' && state.staleChecks?.includes(name))
  if (stale.length) {
    facts.needsRecheck=stale
    for (const name of stale) delete facts[name]
  }
  if (state.committed) facts.committed = true
  if (state.pushed) facts.pushed = true
  if (state.sawDiff) facts.ranDiff = true
  return facts
}

/** Preserve empty legacy slots on the wire. Only the inference service can
 * produce candidates. Even an acknowledgement or a short question can be
 * useful in context, so the fold only checks for evidence and boundaries.
 */
export function buildView(state: SessionState): NextCueView {
  const hard = hardSilence(state)
  const facts = turnFacts(state)
  const hasContext = state.hasUserInput || state.assistantMeaningful || state.planActive
    || state.goal !== null || Boolean(activeTodos(state)?.length) || Object.keys(facts).length > 0
  const modelEligible = !hard && state.turn > 0 && hasContext
    && (state.endKind === 'completed' || recoverable(state.endKind))
  const semantic = JSON.stringify({
    hard, modelEligible, lang: state.lang, endKind: state.endKind, userIntent: state.userIntent,
    user: state.lastUserMessage, assistant: state.answerHash,
    goal: state.goal, todos: activeTodos(state), planActive: state.planActive, facts,
  })
  const opportunityId = `${state.sessionId}:${state.turn}:${fingerprint(semantic)}`
  return {
    v: CUE_VERSION,
    sessionId: state.sessionId,
    turn: state.turn,
    open: state.open,
    endedAt: state.endedAt ?? null,
    posture: postureFor(state),
    lang: state.lang,
    contextTokens: Number.isFinite(state.contextTokens) ? Math.max(0, Math.min(Number.MAX_SAFE_INTEGER, Math.trunc(state.contextTokens))) : 0,
    cacheReadTokens: Number.isFinite(state.cacheReadTokens) ? Math.max(0, Math.min(Number.MAX_SAFE_INTEGER, Math.trunc(state.cacheReadTokens))) : 0,
    requestKind: state.requestKind,
    requestRefs: [],
    requestDetails: null,
    hardSilence: hard,
    modelEligible,
    opportunityId,
    candidates: [],
    lastUserMessage: state.lastUserMessage,
    cue: null,
    manual: null,
  }
}

function withView(state: SessionState): NextCueState {
  const view = buildView(state)
  return { ...state, view }
}

function executionDefaults(): ExecutionState {
  return {
    staleChecks: [],
    toolResults: 0,
    toolNames: {},
    toolFlags: {},
    toolCommands: {},
    pendingEdits: {},
    files: {},
    editedFileCount: 0,
    codeFileCount: 0,
    testFileCount: 0,
    docFileCount: 0,
    configFileCount: 0,
    failure: null,
    testsRan: false,
    testsPassed: false,
    testFailures: 0,
    buildRan: false,
    buildFailed: false,
    lintRan: false,
    lintFailed: false,
    typecheckRan: false,
    typecheckFailed: false,
    committed: false,
    pushed: false,
    sawDiff: false,
    workspaceTurn: -1,
    jobFailure: null,
  }
}

/** Initial state for a Session. */
export function initCueState(header?: { id?: string, createdAt?: number, version?: number } | null): NextCueState {
  return withView({
    sessionId: typeof header?.id === 'string' ? header.id : '',
    turn: 0,
    open: false,
    endKind: null,
    errorCode: null,
    lastEventTime: isFiniteNumber(header?.createdAt) ? header.createdAt : 0,
    lastPosture: 'first-session',
    lang: null,
    goal: null,
    todos: null,
    todoCount: 0,
    todoTurn: 0,
    todoSource: 'none',
    skippedBecause:null,
    relaxed:[],
    limits: {},
    pausedLimits: null,
    planActive: false,
    pendingQuestion: null,
    questionCalls: {},
    requestKind: null,
    userIntent: userIntentOf(''),
    currentRefs: [],
    hasUserInput: false,
    assistantMeaningful: false,
    answerHash: '',
    inputPending: false,
    lastUserMessage: null,
    contextTokens: 0,
    contextWindow: 0,
    cacheReadTokens: 0,
    answerQuestion: false,
    ...executionDefaults(),
    approvals: [],
  })
}

/** Keep only the newest entries of a per-call map. */
function capRecord<T>(record: Record<string, T>): Record<string, T> {
  if (Object.keys(record).length <= TOOL_MAP_LIMIT) return record
  return Object.fromEntries(Object.entries(record).slice(-TOOL_MAP_LIMIT))
}

/** Copy a plain record with one key removed. */
function withoutKey<T>(record: Record<string, T>, key: string): Record<string, T> {
  const next = { ...record }
  delete next[key]
  return next
}

/** Fold one committed Session event. */
export function applyCueEvent(state: NextCueState, event: unknown): NextCueState {
  if (!isObject(event)) return state
  // Replay files may contain older or third-party events. Narrow only the
  // fields this fold consumes, preserving unknown events by identity.
  const data = isObject(event.data) ? event.data : {}
  const time = isFiniteNumber(event.time) ? event.time : state.lastEventTime
  switch (event.type) {
    case 'turn/start': {
      const turn = data.turn
      if (!isInteger(turn) || turn <= state.turn) return state
      const next = {
        ...state,
        turn,
        open: true,
        endKind: null,
        endedAt: null,
        errorCode: null,
        lastEventTime: time,
        // Harness may emit the user message on either side of turn/start.
        // Retain just the question bit until that message consumes it.
        answerQuestion: state.answerQuestion && state.endKind === 'completed' && turn === state.turn + 1,
        requestKind: null,
        inputPending: false,
        // No user evidence yet. A following user/message may restore the
        // preceding work, on either side of the turn boundary.
        ...(!state.inputPending && {relaxed:[]}),
        ...(!state.inputPending && state.todoCount>0 && state.todoTurn<turn && {
          todoSource:'skipped' as const, skippedBecause:'unlinked' as const,
        }),
        hasUserInput: state.inputPending && state.hasUserInput,
        currentRefs: state.inputPending ? state.currentRefs : [],
        assistantMeaningful: false,
        answerHash: '',
        ...executionDefaults(),
      }
      return withView(next)
    }
    case 'goal/change': {
      if (data.kind !== 'goal/change') return state
      let goal: Goal | null = null
      if (data.operation !== 'clear' && isObject(data.goal)) {
        const objective = typeof data.goal.objective === 'string' && !containsCredential(data.goal.objective)
          ? data.goal.objective.replace(/\s+/gu, ' ').trim().slice(0, MAX_GOAL_OBJECTIVE)
          : ''
        const phase = data.goal.phase
        if (objective !== '' && isGoalPhase(phase)) {
          goal = { objective, phase }
          const block=data.goal.blockedReason
          if (phase==='blocked' && isObject(block) && isBlockCode(block.code)) goal.blockedBy=block.code
        }
      }
      const replaced=data.operation==='clear' || (state.goal && state.goal.objective!==goal?.objective)
      const next = { ...state, goal, lastEventTime: time,
        ...(replaced && state.todoCount>0 && {todos:null,todoSource:'skipped' as const,skippedBecause:'replaced' as const}),
      }
      return state.open ? next : withView(next)
    }
    case 'todo/write': {
      const raw = Array.isArray(data.todos) ? data.todos : []
      const {todos,count}=todoWindow(raw,MAX_TODOS)
      const next:NextCueState = { ...state, todos, lastEventTime: time, todoCount:count,
        todoTurn:state.turn, todoSource:count?'current':'none',skippedBecause:null }
      return state.open ? next : withView(next)
    }
    case 'plan/mode': {
      const active = data.active === true
      if (active === state.planActive) return state
      const next = { ...state, planActive: active, lastEventTime: time }
      return state.open ? next : withView(next)
    }
    case 'request/context': {
      const window = data.contextWindow
      if (!isInteger(window) || window <= 0 || window === state.contextWindow) return state
      const next = { ...state, contextWindow: window, lastEventTime: time }
      return state.open ? next : withView(next)
    }
    case 'user/message': {
      if (isObject(data.source) && data.source.kind==='user-question-reply') {
        const id=data.source.callId
        if (data.source.outcome!=='answered' || typeof id!=='string' || !Object.hasOwn(state.questionCalls,id)
          || state.questionCalls[id]!=='question') return state
        const questionCalls=withoutKey(state.questionCalls,id)
        return withView({...state,questionCalls,pendingQuestion:Object.values(questionCalls).at(-1) ?? null})
      }
      if (!isObject(data.source) || data.source.kind !== 'user') return state
      const content = Array.isArray(data.content) ? data.content : []
      const fullText = content.filter(isTextBlock).map(block => block.text).join('\n').trim()
      const previous = content.every(isTextBlock) ? state.userIntent : null
      const answering = state.answerQuestion && (state.open || state.endKind === 'completed')
      // A bare option label answers the question without changing the user's language.
      const lang = answering && previous && state.lang && /^[a-d][.。!！]?$/iu.test(fullText)
        ? state.lang : langOf(fullText)
      const turn=state.open ? state.turn : state.turn+1
      const {intent:userIntent,limits,relaxed,suspended,relation}=intentTransition(fullText,previous,answering,turn,state.limits,state.pausedLimits)
      const previousList=state.todoCount>0 && state.todoTurn<turn && !!state.todos?.length
      const canResume=previous && (relation==='resume'||(!state.pausedLimits && (relation==='continue'||relation==='amend')))
        && state.todos?.some(item=>item.status!=='completed')
      const keepAside=previous && (relation==='aside'||!!suspended)
      const lastUserMessage = {
        turn: state.turn, time, seq: isInteger(event.seq) ? event.seq : null,
        rpcId: typeof data.source.rpcId === 'string' ? data.source.rpcId : null,
        id: typeof data.id === 'string' ? data.id : null,
        textHash: fingerprint(fullText),
      }
      const next:NextCueState = {
        ...state, lang: lang ?? state.lang, userIntent, lastUserMessage,
        limits, relaxed, pausedLimits:previous ? suspended : null,
        // Explain a dropped list once. Later unrelated turns do not have
        // that list available to choose from, even as a diagnostic count.
        ...(state.todoSource==='skipped' && !state.todos && {
          todoSource:'none',todoCount:0,todoTurn:0,skippedBecause:null,
        }),
        ...(relation==='reset' && {goal:null}),
        ...(previousList && {
          todoSource:canResume ? 'carried' : 'skipped',
          skippedBecause:canResume ? null : relation==='reset' ? 'topic' : keepAside ? 'aside'
            : state.todos?.every(t=>t.status==='completed') ? 'completed' : 'unlinked',
          todos:canResume || keepAside ? state.todos : null,
        }),
        currentRefs: [...userIntent.refs], hasUserInput: fullText.length > 0,
        assistantMeaningful: false, answerHash: '', requestKind: null, answerQuestion: false,
        inputPending: !state.open, lastEventTime: time,
      }
      return withView(next)
    }
    case 'assistant/message': {
      if (Number.isSafeInteger(data.turn) && data.turn !== state.turn) return state
      const raw = isObject(data.message) ? tailText(data.message.content, Infinity).trim() : ''
      const usage = isObject(data.usage) ? data.usage : {}
      // A malformed provider counter must not invalidate a checkpoint.
      const { inputTokens, cacheReadTokens: read = 0, cacheWriteTokens: written = 0 } = usage
      const total = isCount(inputTokens) && isCount(read) && isCount(written) ? inputTokens + read + written : undefined
      const contextTokens = isCount(total) ? total : state.contextTokens
      const cacheReadTokens = isCount(usage.cacheReadTokens)
        ? usage.cacheReadTokens : state.cacheReadTokens
      // A tool-only block cannot replace a pending unsafe request.
      const next = { ...state, contextTokens, cacheReadTokens }
      if (raw) {
        next.assistantMeaningful = true
        next.answerHash = fingerprint(raw)
        next.answerQuestion = /[?？]$/u.test(raw)
        next.requestKind = unsafeRequest(raw, state.userIntent) ? 'risky' : null
        next.currentRefs = [...new Set([...state.userIntent.refs, ...refsOf(raw)])].slice(0, 12)
      }
      return state.open ? next : withView(next)
    }
    case 'tool/call': {
      if (Number.isSafeInteger(data.turn) && data.turn !== state.turn) return state
      const callId = data.callId
      const name = data.name
      if (typeof callId !== 'string' || typeof name !== 'string') return state
      const args = data.arguments
      const command = SHELL_TOOLS.has(name) ? commandOf(args) : ''
      const flags = commandFlags(command)
      const paths = pathsOf(name, args)
      const toolNames = capRecord({ ...state.toolNames, [callId]: name })
      const toolFlags = Object.keys(flags).length === 0 ? state.toolFlags : capRecord({ ...state.toolFlags, [callId]: flags })
      const toolCommands = command === '' ? state.toolCommands : capRecord({ ...state.toolCommands, [callId]: fingerprint(command) })
      const pendingEdits = paths.length === 0 ? state.pendingEdits : capRecord({ ...state.pendingEdits, [callId]: paths })
      const questionKind = name === 'ask_user_question' ? 'question' : name === 'exit_plan_mode' ? 'plan-review' : null
      if (questionKind === null) return { ...state, toolNames, toolFlags, toolCommands, pendingEdits }
      const next: NextCueState = {
        ...state, toolNames, toolFlags, toolCommands, pendingEdits, pendingQuestion: questionKind,
        questionCalls: capRecord({ ...state.questionCalls, [callId]: questionKind }),
      }
      return state.open ? next : withView(next)
    }
    case 'tool/result': {
      if (!isObject(data.message)) return state
      const callId = data.message.toolCallId
      const key = typeof callId === 'string' ? callId : ''
      if (!key) return state
      const question = Object.hasOwn(state.questionCalls, key)
      // Harness timed questions return a successful *pending* JSON result.
      // Only the matching, later reply event finishes that question.
      let waiting=false
      if (question && state.questionCalls[key]==='question' && data.message.isError!==true) {
        try {
          const result:unknown=JSON.parse(tailText(data.message.content,4000))
          waiting=isObject(result) && result.pending===true && result.callId===key
        } catch { /* Historical question tools also returned plain text. */ }
      }
      if (Number.isSafeInteger(data.turn) && data.turn !== state.turn) {
        // Only resolve the matching prior-turn question. Don't leak old
        // tool output into the new turn's execution summary.
        if (!question || waiting) return state
        const questionCalls = withoutKey(state.questionCalls, key)
        return withView({ ...state, questionCalls, pendingQuestion: Object.values(questionCalls).at(-1) ?? null })
      }
      // A duplicate or unpaired result cannot complete another call or
      // overwrite its outcome. Prior-turn questions may still need resolving.
      if (!Object.hasOwn(state.toolNames, key) && !question) return state
      const name = state.toolNames[key] ?? 'tool'
      const flags = Object.hasOwn(state.toolFlags, key) ? state.toolFlags[key] ?? {} : {}
      const command = Object.hasOwn(state.toolCommands, key) ? state.toolCommands[key] ?? '' : ''
      const text = tailText(data.message.content, 4000)
      const exitCode = SHELL_TOOLS.has(name) ? exitCodeOf(text) : undefined
      const failed = data.message.isError === true || (exitCode !== undefined && exitCode !== 0)
      const next = {
        ...state,
        toolResults: state.toolResults + 1,
        toolNames: withoutKey(state.toolNames, key),
        toolFlags: withoutKey(state.toolFlags, key),
        toolCommands: withoutKey(state.toolCommands, key),
        pendingEdits: withoutKey(state.pendingEdits, key),
      }
      if (question && !waiting) {
        const questionCalls = withoutKey(state.questionCalls, key)
        next.questionCalls = questionCalls
        next.pendingQuestion = Object.values(questionCalls).at(-1) ?? null
      }

      if (SHELL_TOOLS.has(name) && UNFINISHED_SHELL.test(text)) {
        return state.open ? next : withView(next)
      }

      if (flags.gitCommit === true && !failed) next.committed = true
      if (flags.gitDiff === true) next.sawDiff = true
      if (flags.gitPush === true && !failed) next.pushed = true

      if (flags.test === true) {
        const testFailures = parseTestFailures(text)
        next.testsRan = true
        next.testsPassed = !failed && testFailures === 0
        next.testFailures = testFailures
      }
      if (flags.build === true) {
        next.buildRan = true
        next.buildFailed = failed
      }
      if (flags.lint === true) {
        next.lintRan = true
        next.lintFailed = failed
      }
      if (flags.typecheck === true) {
        next.typecheckRan = true
        next.typecheckFailed = failed
      }
      if (flags.test || flags.build || flags.lint || flags.typecheck) {
        next.staleChecks=CHECKS.filter(name=>flags[name==='tests'?'test':name]
          ? flags.beforeEdit===true : state.staleChecks.includes(name))
      }

      if (!failed) {
        if (FILE_TOOLS.has(name)) {
          const ran={tests:state.testsRan,build:state.buildRan,lint:state.lintRan,typecheck:state.typecheckRan}
          next.staleChecks=CHECKS.filter(name=>ran[name])
          // A check already running when the edit succeeded is not evidence
          // for the new version, even if its result arrives after the edit.
          for (const [id,check] of Object.entries(next.toolFlags)) {
            if (check.test || check.build || check.lint || check.typecheck) next.toolFlags[id]={...check,beforeEdit:true}
          }
        }
        const paths = state.pendingEdits[key]
        if (Array.isArray(paths) && paths.length > 0) {
          const [files, counts] = mergeFiles(state.files, paths)
          if (counts !== null) {
            next.files = files
            Object.assign(next, counts)
          }
        }
        // A later successful call resolves the failure it retried. Same-tool
        // success covers read/edit/plugin/install/bash retries; a different
        // file tool also resolves a write failure.
        if (state.failure !== null) {
          const failure = state.failure
          const sameCommand = failure.commandKey === undefined || command === '' || failure.commandKey === command
          const sameTool = failure.tool === name && sameCommand
          const writeResolved = failure.category === 'write' && FILE_TOOLS.has(name)
          const checksResolved = (failure.category === 'tests' && flags.test === true && next.testsPassed === true)
            || (failure.category === 'build' && flags.build === true && next.buildFailed === false)
            || (failure.category === 'lint' && flags.lint === true && next.lintFailed === false)
            || (failure.category === 'typecheck' && flags.typecheck === true && next.typecheckFailed === false)
          const genericRecovered = failure.category === 'command'
          if (sameTool || writeResolved || checksResolved || genericRecovered) {
            next.failure = null
            if (failure.commandKey !== undefined && state.jobFailure?.labelKey === failure.commandKey) {
              next.jobFailure = null
            }
          }
        }
      }

      if (failed) {
        const category = classifyFailure(flags, name, text, exitCode)
        next.failure = {
          tool: name,
          category,
          ...(command === '' ? {} : { commandKey: command }),
          ...(exitCode === undefined ? {} : { exitCode }),
        }
      }

      return state.open ? next : withView(next)
    }
    case 'approval/asked': {
      const id = data.id
      if (typeof id !== 'string' || state.approvals.includes(id)) return state
      return withView({ ...state, approvals: [...state.approvals, id], lastEventTime: time })
    }
    case 'approval/decided': {
      const id = data.id
      if (typeof id !== 'string' || !state.approvals.includes(id)) return state
      return withView({ ...state, approvals: state.approvals.filter(value => value !== id), lastEventTime: time })
    }
    case 'workspace/changes': {
      const turn = data.turn
      if (!isInteger(turn) || turn !== state.turn) return { ...state, lastEventTime: time }
      const next = { ...state, workspaceTurn: turn, lastEventTime: time }
      return state.open ? next : withView(next)
    }
    case 'job/settled': {
      const detail = typeof data.detail === 'string' ? data.detail : ''
      const code = jobExitCodeOf(detail)
      const status = data.status
      const failed = status === 'failed' || (code !== undefined && code !== 0)
      const label = typeof data.label === 'string' ? data.label : ''
      if (!failed) {
        // A successful retry of the same job clears its failure instead of
        // leaving "check the job" after the job is already healthy.
        if (status === 'completed' && label && state.jobFailure?.labelKey === fingerprint(label)) {
          const next = { ...state, jobFailure: null, lastEventTime: time }
          return state.open ? next : withView(next)
        }
        return { ...state, lastEventTime: time }
      }
      const jobFailure = {
        test: /\b(?:test|tests|vitest|jest|pytest|mocha|phpunit)\b|测试/u.test(label),
        labelKey: fingerprint(label),
      }
      const next = { ...state, jobFailure, lastEventTime: time }
      return state.open ? next : withView(next)
    }
    case 'turn/end': {
      if (Number.isSafeInteger(data.turn) && data.turn !== state.turn) return state
      if (!state.open && state.endKind !== null) return state
      const reason = isObject(data.reason) ? data.reason : {}
      const kind = typeof reason.kind === 'string' ? reason.kind : 'unknown'
      const errorCode = isObject(reason.error) && typeof reason.error.code === 'string' ? reason.error.code : null
      const counts = fileCounts(state.files)
      const next: NextCueState = {
        ...state,
        open: false,
        endKind: kind,
        answerQuestion: state.assistantMeaningful && state.answerQuestion,
        endedAt: time,
        errorCode,
        lastEventTime: time,
        lastPosture: 'idle-after-answer',
        ...counts,
        toolNames: {},
        toolFlags: {},
        toolCommands: {},
        pendingEdits: {},
        files: {},
      }
      return withView(next)
    }
    default:
      return state
  }
}

export const cueInternals = {
  buildView, postureFor, parseTestFailures, commandFlags, categoryOfFile, langOf, exitCodeOf,
}
