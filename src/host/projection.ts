/**
 * Project only the opportunity to ask the model. Editable drafts arrive via
 * nextCueSuggestions and must never be restored from a projection checkpoint.
 */
import type { NextCueUserMessage, NextCueView, Posture } from '../types.js'
import { isSkipReason, LIMIT_KEYS } from './preferences.js'
import {
  applyCueEvent, buildView, initCueState, isCount, isFailureCategory, modelTask,
  CHECKS, CUE_VERSION, MAX_TODOS, TOOL_MAP_LIMIT, isBlockCode,
} from './engine.js'
import type { CommandFlags, NextCueState, FileEdit, Goal, Todo } from './state.js'

type Check = (value: unknown) => boolean

function schema<T>(label: string, validate: (value: unknown) => value is T) {
  return {
    parse(value: unknown): T {
      if (!validate(value)) throw new TypeError(`nextcue projection: invalid ${label}`)
      return value
    },
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    && !('toJSON' in value && typeof value.toJSON === 'function')
}

// Checkpoints are untrusted JSON. Require explicit coverage for each field,
// even when a future change adds a property to a TypeScript contract.
function exact<T>(fields: Record<keyof T, Check>) {
  const checks = Object.entries<Check>(fields)
  return (value: unknown): value is T => isRecord(value)
    && Object.getOwnPropertyNames(value).every(key => Object.hasOwn(fields, key))
    && checks.every(([key, check]) => check(value[key]))
}

const nullable = (check: Check): Check => value => value === null || check(value)
const optional = (check: Check): Check => value => value === undefined || check(value)
const list = (check: Check, max = Infinity): Check => value =>
  Array.isArray(value) && value.length <= max && value.every(check)
const mapOf = (check: Check): Check => value =>
  isRecord(value) && Object.keys(value).length <= TOOL_MAP_LIMIT && Object.values(value).every(check)
const bool: Check = value => typeof value === 'boolean'
const string: Check = value => typeof value === 'string'
const hash: Check = value => typeof value === 'string' && /^[0-9a-f]{0,8}$/u.test(value)
const empty: Check = value => value === null
const emptyList: Check = value => Array.isArray(value) && value.length === 0
  && Object.getOwnPropertyNames(value).length === 1 && !('toJSON' in value)
const lang = nullable(value => value === 'zh' || value === 'en')
const requestKind = nullable(value => value === 'risky')
const question: Check = value => value === 'question' || value === 'plan-review'
const postures: ReadonlySet<string> = new Set<Posture>([
  'idle-after-answer', 'aborted-by-user', 'failed', 'tool-failed', 'waiting-approval', 'waiting-answer',
  'plan-pending', 'planning', 'waiting-confirmation', 'waiting-choice', 'waiting-info', 'waiting-handoff',
  'goal-open', 'task-active', 'job-settled', 'context-tight', 'workspace-changed', 'blocked', 'draft-active', 'first-session',
])
export function isPosture(value: unknown): value is Posture {
  return typeof value === 'string' && postures.has(value)
}

const lastUserMessage = nullable(exact<NextCueUserMessage>({
  turn: isCount, time: Number.isFinite, seq: nullable(Number.isSafeInteger),
  rpcId: nullable(string), id: nullable(string), textHash: hash,
}))

const viewShape = exact<NextCueView>({
  v: value => value === CUE_VERSION, sessionId: string, turn: isCount, open: bool, posture: isPosture, lang,
  cacheReadTokens: isCount, contextTokens: isCount, hardSilence: bool, endedAt: nullable(Number.isFinite),
  modelEligible: bool, opportunityId: string, lastUserMessage, requestKind,
  // Keep the legacy slots empty even for a candidate claiming model origin.
  requestDetails: empty, requestRefs: emptyList, cue: empty, manual: empty, candidates: emptyList,
})

function isCueView(value: unknown): value is NextCueView {
  if (!viewShape(value)) return false
  const prefix = `${value.sessionId}:${value.turn}:`
  return value.opportunityId.startsWith(prefix) && /^[0-9a-f]{1,8}$/u.test(value.opportunityId.slice(prefix.length))
    && (!value.modelEligible || (value.turn > 0 && value.endedAt !== null && !value.open && !value.hardSilence))
    && (value.requestKind === null || value.hardSilence)
}

const flag = optional(value => value === true)
const limits=exact<NextCueState['limits']>({
  noTools:optional(isCount),readOnly:optional(isCount),noBooking:optional(isCount),noFormula:optional(isCount),
  noCommit:optional(isCount),noPublish:optional(isCount),noTests:optional(isCount),
})
const fileCategory: Check = value => value === 'test' || value === 'doc' || value === 'config' || value === 'code'
const refs = list(value => typeof value === 'string' && /^(?:#\d{1,8}|@[A-Za-z0-9_-]{2,39})$/u.test(value), 12)
const stateShape = exact<NextCueState>({
  view: isCueView, sessionId: string, turn: isCount, open: bool, lastPosture: isPosture, lang, requestKind,
  endKind: nullable(string), endedAt: optional(nullable(Number.isFinite)), errorCode: nullable(string),
  lastEventTime: Number.isFinite, lastUserMessage, answerHash: hash, currentRefs: refs,
  contextTokens: isCount, contextWindow: isCount, cacheReadTokens: isCount,
  hasUserInput: bool, inputPending: bool, assistantMeaningful: bool, answerQuestion: bool,
  planActive: bool, approvals: list(string), pendingQuestion: nullable(question), questionCalls: mapOf(question),
  userIntent: exact<NextCueState['userIntent']>({
    stop: bool, refs, noFormula: bool, noBooking: bool, readOnly: bool,
    noCommit: bool, noPublish: bool, noTests: bool, noTools: bool,
  }),
  goal: nullable(exact<Goal>({ objective: string, phase: string, blockedBy:optional(isBlockCode) })),
  limits, pausedLimits:nullable(limits), todoCount:isCount, todoTurn:isCount,
  skippedBecause:nullable(isSkipReason), relaxed:list(key=>LIMIT_KEYS.some(k=>k===key),LIMIT_KEYS.length),
  todoSource:value=>value==='none'||value==='current'||value==='carried'||value==='skipped',
  staleChecks:list(value=>CHECKS.some(name=>value===name),4),
  todos: nullable(list(exact<Todo>({ content: string, status: string }), MAX_TODOS)),
  toolResults: isCount, toolNames: mapOf(string), toolCommands: mapOf(hash),
  toolFlags: mapOf(exact<CommandFlags>({
    test: flag, build: flag, typecheck: flag, lint: flag, gitCommit: flag, gitDiff: flag, gitPush: flag, beforeEdit:flag,
  })),
  pendingEdits: mapOf(list(exact<FileEdit>({ key: hash, category: fileCategory }), 20)),
  files: mapOf(fileCategory), editedFileCount: isCount, codeFileCount: isCount, testFileCount: isCount,
  docFileCount: isCount, configFileCount: isCount, workspaceTurn: Number.isSafeInteger,
  failure: nullable(exact<NonNullable<NextCueState['failure']>>({
    tool: string, category: isFailureCategory, exitCode: optional(Number.isSafeInteger), commandKey: optional(hash),
  })),
  jobFailure: nullable(exact<NonNullable<NextCueState['jobFailure']>>({ test: bool, labelKey: hash })),
  testsRan: bool, testsPassed: bool, testFailures: isCount, buildRan: bool, buildFailed: bool,
  lintRan: bool, lintFailed: bool, typecheckRan: bool, typecheckFailed: bool,
  committed: bool, pushed: bool, sawDiff: bool,
})

function sameMessage(a: NextCueUserMessage | null, b: NextCueUserMessage | null) {
  if (!a || !b) return a === b
  return a.turn === b.turn && a.time === b.time && a.seq === b.seq
    && a.id === b.id && a.rpcId === b.rpcId && a.textHash === b.textHash
}

const nextCueStateSchema = schema('state', (value: unknown): value is NextCueState => {
  if (!stateShape(value) || !modelTask(value.goal, value.todos)) return false
  const { view } = value
  if (value.sessionId !== view.sessionId || value.turn !== view.turn || value.open !== view.open
    || (value.endedAt ?? null) !== view.endedAt || value.lang !== view.lang
    || !sameMessage(value.lastUserMessage, view.lastUserMessage)) return false
  // During an open turn, tool and task events can legitimately leave the
  // visible view unchanged. Closed opportunities must match the current fold.
  if (value.open) return view.hardSilence && !view.modelEligible
  const expected = buildView(value)
  return view.opportunityId === expected.opportunityId && view.modelEligible === expected.modelEligible
    && view.hardSilence === expected.hardSilence && view.requestKind === expected.requestKind
    && view.posture === expected.posture && view.contextTokens === expected.contextTokens
    && view.cacheReadTokens === expected.cacheReadTokens
})
const nextCueViewSchema = schema('view', isCueView)

export const nextCueProjectionDefinition = {
  key: 'nextcue',
  // Rebuild from events so old task excerpts cannot retain partial secrets.
  stateVersion: 24,
  stateSchema: nextCueStateSchema,
  init: initCueState,
  apply: applyCueEvent,
  wire: {
    viewSchema: nextCueViewSchema,
    view: (state: NextCueState) => nextCueViewSchema.parse(state.view),
    summary: false,
  },
} as const
