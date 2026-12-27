import type { DecisionTrace, OutputTrace } from './host/decision-trace.js'

/** dsh-nextcue 模型建议和会话投影的公共类型契约。 */
export type NextCueSource = 'model.followup' | 'model.request'
export type NextCueKind = 'next'
export type NextCueSafety = 'fill'

/** 两个语言槽均承载同一份模型原文，客户端不翻译、不改写。 */
export interface NextCueInsert {
  readonly zh: string
  readonly en: string
}

export interface NextCueEvidence {
  readonly posture: Posture
  readonly signal: 'model.cue'
  readonly source: NextCueSource
  /** Role of visible text matching the validated anchor. No quoted dialogue. */
  readonly matchedRole?: 'user' | 'assistant' | 'both' | 'task'
}

/** 仅 nextCueSuggestions 的成功响应能提供建议。采纳只填入草稿。 */
export interface NextCue {
  readonly id: string
  readonly turn: number
  readonly source: NextCueSource
  readonly kind: NextCueKind
  readonly safety: NextCueSafety
  readonly carrier: 'draft'
  readonly intent: string
  readonly text: NextCueInsert
  /** 必须和 text 相同。 */
  readonly insert: NextCueInsert
  readonly label: NextCueInsert
  readonly refs: readonly string[]
  readonly evidence: readonly NextCueEvidence[]
  readonly confidence: number
  readonly createdAt: number
  readonly ttlMs: number
}

/** 与真实提交事件对应的短指纹及标识。 */
export interface NextCueUserMessage {
  readonly turn: number
  readonly time: number
  readonly seq: number | null
  readonly rpcId: string | null
  readonly id: string | null
  readonly textHash: string
}

/** 会话投影只提供模型请求机会，保留为空的旧字段用于兼容宿主。 */
export interface NextCueView {
  readonly v: 5
  readonly sessionId: string
  readonly turn: number
  readonly open: boolean
  readonly posture: Posture
  readonly lang: 'zh' | 'en' | null
  readonly endedAt: number | null
  readonly cacheReadTokens: number
  readonly contextTokens: number
  readonly requestKind: 'risky' | null
  readonly requestRefs: readonly []
  readonly requestDetails: null
  readonly hardSilence: boolean
  readonly modelEligible: boolean
  readonly opportunityId: string
  readonly lastUserMessage: NextCueUserMessage | null
  readonly candidates: readonly []
  readonly cue: null
  readonly manual: null
}

/** 保留历史账本中的任务状态。 */
export type Posture =
  | 'idle-after-answer'
  | 'aborted-by-user'
  | 'failed'
  | 'tool-failed'
  | 'waiting-approval'
  | 'waiting-answer'
  | 'plan-pending'
  | 'planning'
  | 'waiting-confirmation'
  | 'waiting-choice'
  | 'waiting-info'
  | 'waiting-handoff'
  | 'goal-open'
  | 'task-active'
  | 'job-settled'
  | 'context-tight'
  | 'workspace-changed'
  | 'blocked'
  | 'draft-active'
  | 'first-session'

/** 来源分组仅用于账本统计，包含历史记录。 */
export type NextCueSourceGroup = 'model' | 'failures' | 'workspace' | 'questions' | 'turns' | 'jobs' | 'manual' | 'context'

export type ModelOutcome = 'accepted' | 'abstained' | 'invalid' | 'timeout' | 'cancelled' | 'error' | 'empty'

/** The observed automatic gate at admission. A later attempt supersedes it. */
export type GateReason = 'disabled' | 'manual-only' | 'first-turn' | 'draft' | 'running'
  | 'background' | 'fatigue' | 'budget' | 'ineligible' | 'blocked' | 'unavailable'

export type LengthPolicy = 'short' | 'standard' | 'detailed'
export type LengthSignal = 'clipped' | 'reference' | 'constraint' | 'execution' | 'revision' | 'series' | 'long' | 'technical' | 'default'
export type EvidenceIssue = 'missing' | 'clipped' | 'task' | 'current' | 'source' | 'prior' | 'unexpected-prior'

/** Counts and policy for the actual request, never its contents. */
export interface InputSummary {
  readonly userTurns: number
  readonly assistantTurns: number
  readonly taskItems: number
  readonly toolResults: number
  readonly truncated: boolean
  readonly lengthPolicy?: LengthPolicy
  readonly lengthSignal?: LengthSignal
  readonly draftLanguage?: 'zh' | 'en'
  readonly restrictions?: number
  readonly preferences?: number
}

/** 账本兼容早期来源。没有候选的请求、机会等事件允许空来源与空姿态。 */
export interface NextCueEvent {
  readonly ts: number
  /** 写入事件的客户端版本，旧账本可能没有此字段。 */
  readonly build?: string
  readonly sessionId: string
  readonly turn: number
  readonly cueId: string
  readonly opportunityId?: string
  readonly turnKey?: string | null
  readonly eligible?: boolean
  readonly modelEligible?: boolean
  readonly gateReason?: GateReason
  /** Observations at the initial check. Never infer these from current settings. */
  readonly conditions?: {
    readonly automatic: boolean
    readonly firstOnly: boolean
    readonly foreground: boolean
    readonly inputBusy: boolean
    readonly running: boolean
    readonly fatigued: boolean
    readonly ready: boolean
  }
  readonly clickState?: 'new' | 'retry' | 'inflight' | 'ready'
  readonly endedAt?: number
  readonly inputSummary?: InputSummary
  readonly decisionTrace?: DecisionTrace
  readonly localGate?: 'collecting' | 'material'
  readonly evidenceIssue?: EvidenceIssue
  /** Unicode code points in the displayed suggestion, before editing. */
  readonly draftChars?: number
  /** Non-text metadata recorded only on an actual impression. */
  readonly validatedRank?: number
  readonly matchedRole?: 'user' | 'assistant' | 'both' | 'task'
  readonly validatedCount?: number
  readonly selection?: 'original' | 'reordered' | 'withheld'
  readonly contextMode?: ContextMode
  readonly slateId?: string
  readonly exposureId?: string
  readonly candidateId?: string
  readonly intent?: string
  readonly position?: number
  readonly source: string
  readonly kind: NextCueKind | 'act' | 'fix' | 'fill' | 'handoff' | 'insight'
  readonly posture: Posture | ''
  readonly carrier: 'ghost' | 'inline' | 'chip' | 'card'
  readonly trigger?: Trigger
  readonly event:
    | 'opportunity'
    | 'impression'
    | 'accept'
    | 'dismiss'
    | 'type-through'
    | 'edit'
    | 'undo'
    | 'send'
    | 'reroll'
    | 'insert-failed'
    | 'submit-failed'
    | 'manual-request'
    | 'model-call'
    | 'model-attempt'
    | 'model-result'
  readonly billingUnknown?: boolean
  readonly attemptId?: string
  readonly requestId?: string | null
  readonly usage?: Partial<TokenUsage>
  readonly error?: string | null
  readonly delivery?: 'live' | 'cached' | 'reuse' | 'shared' | 'unknown'
  readonly firstDisplayMs?: number
  readonly turnDisplayMs?: number
  readonly estimatedTokens?: number
  readonly cached?: boolean
  readonly rejections?: Readonly<Record<string, number>>
  readonly assessment?: Assessment
  readonly actionScope?: ActionScope
  readonly modelOutcome?: ModelOutcome
  readonly latencyMs?: number
  readonly modelLatencyMs?: number | null
  readonly prepareMs?: number | null
  readonly firstTextMs?: number | null
  readonly firstCandidateMs?: number | null
  readonly edited?: boolean
}

/** 用户可配置项，仅保存在本机浏览器。 */
export type Phrasing = 'direct' | 'polite'
export interface NextCueConfig {
  readonly phrasing?: Phrasing | undefined
  readonly generationRules?: string | undefined
  readonly enabled: boolean
  readonly showTrigger: boolean
  /** 连续忽略 5 次后静默 30 分钟，采纳后重置。 */
  readonly fatigue: boolean
  /** 关闭时，自动和手动入口都不会生成草稿。 */
  readonly modelSuggestions: boolean
  /** 是否在合格回合结束后自动调用模型，默认关闭。 */
  readonly modelAuto: boolean
  readonly modelFirstOnly: boolean
  readonly autoBudget: '100k' | '500k' | 'unlimited'
}

/** Wire contracts shared by the host service and the client RPC adapter. */
export type SafetyRejection = 'constraint' | 'externalAction' | 'personalFact'
export type Rejection = SafetyRejection | 'format' | 'intent' | 'reference' | 'language' | 'confidence' | 'evidence' | 'repeat'
export type Trigger = 'manual' | 'auto'
export type ContextMode = 'compact' | 'cached'

export interface TokenUsage {
  inputTokens: number
  cacheReadTokens: number
  cacheWriteTokens: number
  outputTokens: number
}

export type Assessment = 'partial' | 'conflict' | 'open' | 'complete' | 'withdrawn' | 'waiting_user' | 'uncertain'
export type ActionScope = 'text' | 'data' | 'workspace' | 'external'

/** Counts at selection time. No rejected content, IDs, or arbitrary field names. */
export interface ContextReceipt {
  mode: 'prefix' | 'compact' | 'cold' | 'budget' | 'mixed' | 'window'
  omitted: { system:number; runtime:number; tools:number; other:number; dialogue:number; mixed:number }
  clippedUser:boolean
  clippedReply:boolean
  todoCount:number
  todoSource:'none'|'current'|'carried'|'skipped'
  skippedBecause?:'topic'|'aside'|'unlinked'|'completed'|'replaced'
  todoTurn:number
  inherited: Partial<Record<'noFormula'|'noBooking'|'readOnly'|'noCommit'|'noPublish'|'noTests'|'noTools',number>>
  relaxed?:(keyof ContextReceipt['inherited'])[]
}
export interface PreferenceReceipt {
  read:'ok'|'invalid'|'unavailable'
  total:number
  valid:number
  writeFailed:boolean
  profile:'off'|'configured'|'unavailable'
}

/** Optional, single-delivery inspection data. Never part of the ledger or reusable result. */
export interface PromptTrace {
  context?: ContextReceipt
  output?: OutputTrace
  messages: { role: 'system' | 'user' | 'assistant'; content: { type: 'text'; text: string }[] }[]
  evidence: {
    cueId: string
    need: string
    current: string
    prior?: string
    decision: string
    scope: ActionScope
    /** Host start to validation of this candidate. */
    elapsedMs: number
  }[]
}

export interface StartOptions {
  generationRules?: string
  phrasing?: Phrasing
  /** Optional for unversioned requests. Never downgrade a versioned request. */
  protocol?: 2
  tracePrompt?: boolean
  traceContext?: boolean
  /** Requires protocol 2 and a one-shot prompt requested by the initiating subscriber. */
  traceOutput?: boolean
  trigger?: Trigger
  opportunityId?: string
  contextMode?: ContextMode
}

export type StartResult =
  | { requestId: null, error: string }
  | { requestId: string, turn: number, opportunityId: string, cached: boolean, supportsWait?: true, sourceTrigger?: Trigger, error?: never }

export interface PollResult {
  inputSummary?: InputSummary
  evidenceIssue?: EvidenceIssue
  promptTrace?: PromptTrace
  decisionTrace?: DecisionTrace
  localGate?: 'collecting' | 'material'
  /** The initiating request owns the cost even if another subscriber polls first. */
  billingTrigger?: Trigger
  requestId: string
  turn?: number
  opportunityId?: string
  done: boolean
  suggestions: NextCue[]
  error: string | null
  assessment?: Assessment
  actionScope?: ActionScope
  outcome?: ModelOutcome
  rejections?: Partial<Record<Rejection, number>>
  reasoningEffort?: string | null
  usage?: TokenUsage
  latencyMs?: number
  /** Host preparation before starting the provider stream. */
  prepareMs?: number | null
  /** Stream dispatch to first nonempty text delta, including provider setup. */
  firstTextMs?: number | null
  firstCandidateMs?: number | null
  contextMode?: ContextMode
  cached: boolean
  charged: boolean
}

/** History preferences contain no previous draft or session text. */
export interface Preference {
  intent: string
}

/** Only these methods cross the browser boundary. Harness wraps each return value. */
export interface SuggestionApi {
  start(sessionId: string, memory: Preference[], options: Required<Pick<StartOptions, 'protocol'|'trigger'|'opportunityId'|'contextMode'>> & StartOptions): Promise<StartResult>
  poll(sessionId: string, requestId: string, waitForCompletion?: boolean): Promise<PollResult>
  cancel(sessionId: string, requestId: string): Promise<boolean>
}
