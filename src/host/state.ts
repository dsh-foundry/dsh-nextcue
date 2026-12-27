import type { ContextReceipt, NextCueUserMessage, NextCueView, Posture } from '../types.js'
import type { UserIntent } from './intent.js'

/** Bounded, structured task context shared by the projection and model service. */
export interface Goal {
  objective: string
  phase: 'active' | 'paused' | 'blocked' | 'complete'
  blockedBy?: 'round-limit'|'queue-failed'|'prompt-rejected'|'model-reported'
}

export interface Todo {
  content: string
  status: 'pending' | 'in_progress' | 'completed'
}

export type CommandFlags = Partial<Record<
  'test' | 'build' | 'typecheck' | 'lint' | 'gitCommit' | 'gitDiff' | 'gitPush' | 'beforeEdit', true
>>

export type FileCategory = 'test' | 'doc' | 'config' | 'code'
export interface FileEdit {
  key: string
  category: FileCategory
}

export interface FileCounts {
  editedFileCount: number
  codeFileCount: number
  testFileCount: number
  docFileCount: number
  configFileCount: number
}

export type FailureCategory =
  | 'command-not-found' | 'permission' | 'tests' | 'typecheck' | 'build' | 'lint'
  | 'lookup' | 'write' | 'not-found' | 'command'

interface ToolFailure {
  tool: string
  category: FailureCategory
  commandKey?: string
  exitCode?: number
}

type CheckResult = 'passed' | 'failed'
export type CheckName = 'tests' | 'build' | 'lint' | 'typecheck'

/** Facts exposed to the model. Never include a raw command, path, or output. */
export interface TurnFacts {
  interruption?: 'error' | 'blocked' | 'interrupted' | 'max-tokens'
  toolResults?: number
  lastToolFailure?: Pick<ToolFailure, 'category' | 'exitCode'>
  failedJob?: 'test' | 'other'
  workspaceChanged?: true
  editedFiles?: { code: number, tests: number, docs: number, config: number }
  tests?: CheckResult
  testFailures?: number
  build?: CheckResult
  lint?: CheckResult
  typecheck?: CheckResult
  needsRecheck?: CheckName[]
  committed?: true
  pushed?: true
  ranDiff?: true
}

/** Call state is cleared on each new turn. Question and approval state persists. */
export interface ExecutionState extends FileCounts {
  staleChecks: CheckName[]
  toolResults: number
  toolNames: Record<string, string>
  toolFlags: Record<string, CommandFlags>
  toolCommands: Record<string, string>
  pendingEdits: Record<string, FileEdit[]>
  files: Record<string, FileCategory>
  failure: ToolFailure | null
  testsRan: boolean
  testsPassed: boolean
  testFailures: number
  buildRan: boolean
  buildFailed: boolean
  lintRan: boolean
  lintFailed: boolean
  typecheckRan: boolean
  typecheckFailed: boolean
  committed: boolean
  pushed: boolean
  sawDiff: boolean
  workspaceTurn: number
  jobFailure: { test: boolean, labelKey: string } | null
}

type QuestionKind = 'question' | 'plan-review'

/** Host-only state. The compact wire view is derived after each visible change. */
export interface SessionState extends ExecutionState {
  sessionId: string
  turn: number
  open: boolean
  endKind: string | null
  endedAt?: number | null
  errorCode: string | null
  lastEventTime: number
  lastPosture: Posture
  lang: NextCueView['lang']
  goal: Goal | null
  todos: Todo[] | null
  todoCount: number
  todoTurn: number
  todoSource: ContextReceipt['todoSource']
  skippedBecause: NonNullable<ContextReceipt['skippedBecause']> | null
  relaxed: NonNullable<ContextReceipt['relaxed']>
  limits: ContextReceipt['inherited']
  pausedLimits: ContextReceipt['inherited'] | null
  planActive: boolean
  pendingQuestion: QuestionKind | null
  questionCalls: Record<string, QuestionKind>
  requestKind: NextCueView['requestKind']
  userIntent: UserIntent
  currentRefs: string[]
  hasUserInput: boolean
  assistantMeaningful: boolean
  answerHash: string
  inputPending: boolean
  lastUserMessage: NextCueUserMessage | null
  contextTokens: number
  contextWindow: number
  cacheReadTokens: number
  answerQuestion: boolean
  approvals: string[]
}

export interface NextCueState extends SessionState {
  view: NextCueView
}
