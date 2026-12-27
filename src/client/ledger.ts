import * as React from 'react'
import type { InputSummary, LengthSignal, NextCue, NextCueEvent, NextCueView, PollResult, TokenUsage, Trigger } from '../types.js'
import { DRAFT_LIMIT, LENGTH_POLICIES, MAX_MEMORY } from '../host/preferences.js'
import { readDecisionTrace } from '../host/decision-trace.js'
import { isPosture } from '../host/projection.js'
import { protocol } from './catalogs.js'
import type { Localized } from './messages.js'
import { type StoredRow, autoTokens, knownOutcome, stageTime, storedRows, summarizeLedger, tokenUsage } from './ledger-stats.js'
import { clearModelCue, invalidateModelHistory, modelCues } from './model-state.js'
import { archiveEvent, deleteTrace } from './trace-archive.js'
import { clearPrompts, forgetSessionPrompts, promptRecord } from './trace-prompt.js'
import { clearExamples, exampleRecord, impressionFacts, rememberExample } from './trace-examples.js'
import {
  BUILD, DISMISSED_KEY, DISMISSED_LIMIT, FATIGUE_KEY, LEDGER_KEY, LEDGER_LIMIT, LEGACY_LEDGER_KEY,
  forgetFatigue, isRecord, noteAccept, readJSON, rejectionCounts, removeKey, writeJSON,
} from './store.js'

export interface ManualTarget {
  readonly id: string
  readonly opportunityId: string
  readonly shared: boolean
  readonly open: boolean
  readonly anchorId: string
}

export type Exposure = ReturnType<typeof exposureOf>

export interface ShownCue {
  readonly cue: NextCue
  readonly trigger: Trigger
  readonly exposure: Exposure
}

export interface PendingAcceptance extends ShownCue {
  readonly text: string
  readonly acceptedAt: number
  readonly userSeq: number
  lastDraft: string
  rpcId: string | null
  submittedText: string | null
  edited: boolean
  undoTimer: ReturnType<typeof setTimeout> | undefined
}

type View = NextCueView | null | undefined
type LedgerDetails = Partial<Omit<NextCueEvent, 'ts' | 'build' | 'sessionId' | 'cueId' | 'source'
  | 'kind' | 'carrier' | 'trigger' | 'event' | 'intent' | 'latencyMs'>>

export type ModelCompletion = Partial<Omit<PollResult, 'usage' | 'requestId' | 'promptTrace'>> & {
  attemptId: string
  requestId: string | null
  opportunityId: string
  estimatedTokens: number
  turnKey: string | null
  usage?: TokenUsage | null
  billingUnknown?: boolean
  validatedCount?: number | undefined
  selection?: NextCueEvent['selection']
}

export const INTENT_LABELS: Readonly<Record<string, Localized>> = protocol.group('intents')

export const ledgerListeners = new Set<() => void>()
export const acceptedPending = new Map<string, PendingAcceptance>()

export function notifyLedger() {
  for (const listener of ledgerListeners) listener()
}

export function ledgerRows() {
  return storedRows(readJSON(LEDGER_KEY, []))
}

// Budget updates read from localStorage. Copy only known event metadata
// so untrusted fields, such as draft text, cannot enter the archive.
const scalarKeys = [
  'ts','build','sessionId','turn','cueId','opportunityId','turnKey','eligible','modelEligible',
  'gateReason','clickState','endedAt','localGate','evidenceIssue','draftChars','validatedRank',
  'matchedRole','validatedCount','selection','contextMode','slateId','exposureId','candidateId',
  'intent','position','source','kind','posture','carrier','trigger','event','billingUnknown',
  'attemptId','requestId','error','delivery','firstDisplayMs','turnDisplayMs','estimatedTokens',
  'cached','assessment','actionScope','modelOutcome','latencyMs','modelLatencyMs','prepareMs',
  'firstTextMs','firstCandidateMs','edited',
] as const satisfies readonly (keyof NextCueEvent)[]

function archiveMetadata(row:StoredRow) {
  const out:StoredRow={}
  for (const key of scalarKeys) {
    const value=row[key]
    if (value===null || typeof value==='boolean' || Number.isFinite(value) ||
        (typeof value==='string' && value.length<=4096)) out[key]=value
  }
  if (row.usage) out.usage=tokenUsage(row.usage)
  if (row.rejections) out.rejections=rejectionCounts(row.rejections)
  if (row.inputSummary) out.inputSummary=traceInput(row.inputSummary)
  if (row.decisionTrace) out.decisionTrace=readDecisionTrace(row.decisionTrace)
  if (isRecord(row.conditions)) {
    const flags:Record<string,boolean>={}
    for (const key of ['automatic','firstOnly','foreground','inputBusy','running','fatigued','ready']) {
      const v=row.conditions[key]
      if (typeof v==='boolean') flags[key]=v
    }
    out.conditions=flags
  }
  return out
}

// Scoped deletion and ledger rollover must not refund automatic spending.
// Keep only today's total, with no session or request identifiers.
const BUDGET_CARRY = 'dsh-nextcue.budget-carry.v1'

// A missing key starts empty. A failed read or invalid envelope must never
// become a fresh budget or authorize replacing existing records.
function readList(key: string): unknown[] | null {
  try {
    const list: unknown = JSON.parse(window.localStorage.getItem(key) ?? '[]')
    return Array.isArray(list) ? list : null
  } catch { return null }
}

function carryUsage(previous: unknown[], spent: number) {
  return writeJSON(BUDGET_CARRY, [{ ts: Date.now(), event: 'model-call', trigger: 'auto',
    estimatedTokens: spent + autoTokens(storedRows(previous)) }])
}

function saveLedger(list: unknown[]) {
  if (list.length <= LEDGER_LIMIT) return writeJSON(LEDGER_KEY, list)
  const retained = list.slice(-LEDGER_LIMIT)
  const evicted = storedRows(list.slice(0, -LEDGER_LIMIT))
  // Most events cost nothing. Avoid scanning the full ledger on each write.
  const removed = autoTokens(evicted)
  if (!removed) return writeJSON(LEDGER_KEY, retained)
  // Compare totals across the cut. An evicted reservation that is already
  // settled by a retained completion must not be carried a second time.
  const spent = evicted.some(row => row.event === 'model-attempt')
    ? autoTokens(storedRows(list)) - autoTokens(storedRows(retained)) : removed
  if (spent <= 0) return writeJSON(LEDGER_KEY, retained)
  const previous = readList(BUDGET_CARRY)
  if (!previous || !carryUsage(previous, spent)) return false
  if (writeJSON(LEDGER_KEY, retained)) return true
  // Quota failure left the original charges in the ledger.
  if (previous.length) writeJSON(BUDGET_CARRY, previous)
  else removeKey(BUDGET_CARRY)
  return false
}

export function todayAutoUsage(rows = readList(LEDGER_KEY)) {
  const carry = readList(BUDGET_CARRY), legacy = readList(LEGACY_LEDGER_KEY)
  if (!rows || !carry || !legacy) return null
  return autoTokens(storedRows(carry)) + autoTokens(storedRows(rows)) + autoTokens(storedRows(legacy))
}

export function computeLedgerStats(selectedBuild: string = BUILD) {
  const rows = readList(LEDGER_KEY)
  return summarizeLedger(storedRows(rows), selectedBuild, todayAutoUsage(rows))
}

export type LedgerStats = ReturnType<typeof computeLedgerStats>

function useRevision(listeners: Set<() => void>) {
  const [revision, setRevision] = React.useState(0)
  React.useEffect(() => {
    const listener = () => setRevision(value => value + 1)
    listeners.add(listener)
    return () => { listeners.delete(listener) }
  }, [listeners])
  return revision
}

export function useLedgerStats(build: string) {
  const revision = useRevision(ledgerListeners)
  React.useEffect(() => {
    // Same-window appends already notify. Refresh the settings projection
    // on another window's append without clearing pending model requests.
    function sync(event: StorageEvent) {
      if (event.key !== LEDGER_KEY || event.newValue === null) return
      try {
        if (event.storageArea && event.storageArea !== window.localStorage) return
      } catch { return }
      notifyLedger()
    }
    window.addEventListener?.('storage', sync)
    return () => window.removeEventListener?.('storage', sync)
  }, [])
  return React.useMemo(() => computeLedgerStats(build), [revision, build])
}

function downloadJSON(filename: string, data: unknown) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 0)
}

export function exportSummary() {
  // Only counters derived from events, never fields copied from storage.
  // Even valid historical rows can contain arbitrary text and identifiers.
  const { totals, modelAttempts } = summarizeLedger(ledgerRows(), BUILD, 0)
  const { opportunities, eligibleOpportunities, impressions, accepts, dismissals, typeThrough,
    sends, uneditedSends, editedSends, undos, manual, modelCalls } = totals
  downloadJSON('dsh-nextcue-summary.json', {
    version: 1,
    counts: { opportunities, eligibleOpportunities, impressions, accepts, dismissals, typeThrough,
      sends, uneditedSends, editedSends, undos, manualRequests: manual, modelAttempts, modelCalls },
  })
}

/** Explicitly confirmed raw export retains the original format for local analysis. */
export function exportRawLedger() {
  const stored = readJSON(LEDGER_KEY, [])
  const rows = Array.isArray(stored) ? stored : []
  downloadJSON('dsh-nextcue-ledger.json', {
    version: 2, exportedAt: Date.now(), rows, legacyRows: readJSON(LEGACY_LEDGER_KEY, []),
  })
}

// ---- dismissed cue ids ---------------------------------------------

function readDismissed() {
  const stored = readJSON(DISMISSED_KEY, [])
  return new Set<string>(Array.isArray(stored) ? stored.filter(id => typeof id === 'string') : [])
}

export const dismissedIds = readDismissed()
export const dismissedListeners = new Set<() => void>()

export function notifyDismissed() {
  for (const listener of dismissedListeners) listener()
}

export function dismissCue(id: string) {
  if (typeof id !== 'string' || id === '' || dismissedIds.has(id)) return
  dismissedIds.add(id)
  while (dismissedIds.size > DISMISSED_LIMIT) {
    const first = dismissedIds.values().next()
    if (first.done) break
    dismissedIds.delete(first.value)
  }
  writeJSON(DISMISSED_KEY, [...dismissedIds])
  notifyDismissed()
}

/** Also used by remote storage clear events. Never recreate a deleted key. */
export function resetRecordState(sessionId?:string) {
  if (sessionId) {
    clearExamples(sessionId)
    forgetSessionPrompts(sessionId)
    clearAccepted(sessionId)
    invalidateModelHistory(sessionId)
    clearManual(sessionId)
    notifyLedger()
    return
  }
  clearExamples()
  clearPrompts()
  for (const sessionId of acceptedPending.keys()) clearAccepted(sessionId)
  invalidateModelHistory()
  clearAllManual()
  dismissedIds.clear()
  notifyDismissed()
  forgetFatigue()
  notifyLedger()
}

export function clearLocalRecords() {
  const removed = [LEDGER_KEY, LEGACY_LEDGER_KEY, DISMISSED_KEY, FATIGUE_KEY, BUDGET_CARRY].map(removeKey)
  resetRecordState()
  const result=deleteTrace()
  return typeof result==='boolean' ? result && removed.every(Boolean) : result.then(ok=>ok && removed.every(Boolean))
}

export async function clearSessionRecords(sessionId:string) {
  if (!sessionId || typeof sessionId!=='string') return false
  let ok=true
  for (const key of [LEDGER_KEY,LEGACY_LEDGER_KEY]) {
    const rows = readList(key)
    if (!rows) { ok=false; continue }
    const other=rows.filter(row=>!isRecord(row) || row.sessionId!==sessionId)
    if (other.length===rows.length) continue
    // Keep an empty array so other windows do not treat this as a global clear.
    if (!writeJSON(key,other)) { ok=false; continue }
    const spent=autoTokens(storedRows(rows).filter(row=>row.sessionId===sessionId))
    if (spent) {
      const previous = readList(BUDGET_CARRY)
      if (!previous || !carryUsage(previous, spent)) ok=false
    }
  }
  resetRecordState(sessionId)
  return await deleteTrace(sessionId) && ok
}

/** Re-render both visible entries when a cue id is dismissed anywhere. */
export function useDismissed(cueId: string | null) {
  useRevision(dismissedListeners)
  return cueId !== null && dismissedIds.has(cueId)
}

// ---- manual trigger target -----------------------------------------

export const manualTargets = new Map<string, ManualTarget>()
export const manualListeners = new Set<() => void>()

export function notifyManual() {
  for (const listener of manualListeners) listener()
}

export function requestManual(sessionId: string, opportunityId: string, anchorId: string) {
  if (typeof sessionId !== 'string' || typeof opportunityId !== 'string') return
  const result = modelCues.get(sessionId)
  const shared = result?.opportunityId === opportunityId && result.trigger === 'auto' && !result.done
  const id = `${opportunityId}:manual:${Date.now()}:${Math.random().toString(36).slice(2, 8)}`
  manualTargets.set(sessionId, { opportunityId, shared, id, anchorId, open: true })
  notifyManual()
}

// Closing a chooser changes only its presentation. A live request can finish
// in the background. Reopening reuses both its draft and its exposure IDs.
export function togglePicker(sessionId: string, target: ManualTarget, open: boolean) {
  if (manualTargets.get(sessionId) !== target || target.open === open) return
  manualTargets.set(sessionId, { ...target, open })
  notifyManual()
}

export function clearManual(sessionId: string) {
  if (typeof sessionId !== 'string' || !manualTargets.has(sessionId)) return
  manualTargets.delete(sessionId)
  notifyManual()
}

export function clearAllManual() {
  if (manualTargets.size === 0) return
  manualTargets.clear()
  notifyManual()
}

export function useManualTarget(sessionId: string) {
  useRevision(manualListeners)
  return manualTargets.get(sessionId) ?? null
}

// ---- ledger ---------------------------------------------------------

export function recordLedger(
  event: NextCueEvent['event'], cue: NextCue | null, sessionId: string, carrier: NextCueEvent['carrier'],
  trigger: Trigger = 'auto', extra?: LedgerDetails,
  afterWrite?: (row: NextCueEvent) => void,
) {
  try {
    const list = readList(LEDGER_KEY)
    if (!list) return false
    const posture = event === 'opportunity' ? extra?.posture : cue?.evidence?.[0]?.posture
    const row: NextCueEvent = {
      ts: Date.now(),
      sessionId: typeof sessionId === 'string' ? sessionId : '',
      turn: cue !== null && Number.isSafeInteger(cue.turn) ? cue.turn : 0,
      cueId: cue === null ? '' : String(cue.id),
      source: cue === null ? '' : String(cue.source),
      kind: typeof cue?.kind === 'string' ? cue.kind : 'next',
      carrier,
      trigger,
      event,
      intent: cue === null ? '' : String(cue.intent ?? ''),
      latencyMs: trigger === 'manual' || cue === null
        ? 0
        : Math.max(0, Date.now() - Number(cue.createdAt || 0)),
      ...extra,
      posture: isPosture(posture) ? posture : '',
      build: BUILD,
    }
    list.push(row)
    if (!saveLedger(list)) return false
    // Keep raw text separate from localStorage, stats, exports and live state.
    try {
      afterWrite?.(row)
      archiveEvent(row,promptRecord(row),exampleRecord(row))
    } catch { /* Trace failures must not change metrics or delivery. */ }
    notifyLedger()
    return true
  } catch {
    return false
  }
}

// Only a real budget refusal is evidence of a budget gate. Annotate its
// existing opportunity without counting another opportunity or an attempt.
export function markBudgetGate(sessionId: string, opportunityId: string) {
  const rows = readJSON(LEDGER_KEY, [])
  if (!Array.isArray(rows)) return
  const opportunity = rows.findLast(row => row?.event === 'opportunity' && row.build === BUILD
    && row.sessionId === sessionId && row.opportunityId === opportunityId)
  if (!opportunity || opportunity.gateReason === 'budget') return
  opportunity.gateReason = 'budget'
  if (writeJSON(LEDGER_KEY, rows)) {
    archiveEvent(archiveMetadata(opportunity))
    notifyLedger()
  }
}

// Reconstruct the object field by field. A legacy or malformed RPC payload
// can include arbitrary text, even on an otherwise valid model completion.
export function traceInput(value: unknown): InputSummary | null {
  if (!isRecord(value)) return null
  const userTurns = stageTime(value.userTurns)
  const assistantTurns = stageTime(value.assistantTurns)
  const taskItems = stageTime(value.taskItems)
  const toolResults = stageTime(value.toolResults)
  if (userTurns === null || assistantTurns === null || taskItems === null || toolResults === null
    || typeof value.truncated !== 'boolean') return null
  const { lengthPolicy, draftLanguage } = value
  const signal = typeof value.lengthSignal === 'string' && Object.hasOwn(LENGTH_POLICIES, value.lengthSignal)
    ? value.lengthSignal as LengthSignal : null
  const restrictions = stageTime(value.restrictions), preferences = stageTime(value.preferences)
  return { userTurns, assistantTurns, taskItems, toolResults, truncated: value.truncated,
    ...(lengthPolicy === 'short' || lengthPolicy === 'standard' || lengthPolicy === 'detailed' ? { lengthPolicy } : {}),
    ...(signal && LENGTH_POLICIES[signal] === lengthPolicy ? { lengthSignal: signal } : {}),
    ...(draftLanguage === 'zh' || draftLanguage === 'en' ? { draftLanguage } : {}),
    ...(restrictions !== null && restrictions <= 7 ? { restrictions } : {}),
    ...(preferences !== null && preferences <= MAX_MEMORY ? { preferences } : {}),
  }
}

export const MODEL_ERRORS = new Set(['missing-session', 'inactive-session', 'missing-dialogue', 'ineligible',
  'route-unavailable', 'cancelled', 'stale', 'evicted', 'not-found', 'invalid-output', 'model-error',
  'model-failed', 'incomplete-stream', 'timeout', 'rpc-start', 'rpc-poll', 'rpc-timeout'])

const ASSESSMENTS = new Set(['partial', 'conflict', 'open', 'complete', 'withdrawn', 'waiting_user', 'uncertain'])
const SCOPES = new Set(['text', 'data', 'workspace', 'external'])
const EVIDENCE_ISSUES = new Set(['missing', 'clipped', 'task', 'current', 'source', 'prior', 'unexpected-prior'])

export function recordModelCompletion(
  cue: NextCue | null, sessionId: string, trigger: Trigger, value: ModelCompletion,
  afterWrite?: (row: NextCueEvent) => void,
) {
  const charged = value?.charged !== false
  const billingTrigger = value.billingTrigger === 'auto' ? 'auto' : trigger
  const inputSummary = traceInput(value.inputSummary)
  const decisionTrace = readDecisionTrace(value.decisionTrace)
  const validatedCount = stageTime(value.validatedCount)
  const selection = value.selection
  recordLedger(charged ? 'model-call' : 'model-result', cue, sessionId, 'ghost', billingTrigger, {
    opportunityId: value?.opportunityId,
    attemptId: value.attemptId,
    turnKey: value?.turnKey,
    requestId: value?.requestId,
    usage: tokenUsage(value.usage),
    ...(value.cached ? { cached: true } : {}),
    ...(value?.billingUnknown ? { billingUnknown: true } : {}),
    modelLatencyMs: typeof value.latencyMs === 'number' && Number.isFinite(value.latencyMs) ? value.latencyMs : null,
    ...(charged && !value.cached ? {
      prepareMs: stageTime(value.prepareMs),
      firstTextMs: stageTime(value.firstTextMs),
    } : {}),
    firstCandidateMs: typeof value.firstCandidateMs === 'number' && Number.isFinite(value.firstCandidateMs) ? value.firstCandidateMs : null,
    estimatedTokens: Number(value?.estimatedTokens ?? 0),
    contextMode: value.contextMode === 'cached' ? 'cached' : 'compact',
    error: value.error == null ? null : MODEL_ERRORS.has(value.error) ? value.error : 'other',
    // Keep only categorical diagnostics, never model-provided free text.
    ...(inputSummary ? { inputSummary } : {}),
    ...(decisionTrace && { decisionTrace }),
    ...(!charged && !value.cached && value.assessment === 'waiting_user' && value.outcome === 'abstained'
      && (value.localGate === 'collecting' || value.localGate === 'material') && { localGate:value.localGate }),
    ...(value.evidenceIssue && EVIDENCE_ISSUES.has(value.evidenceIssue) && rejectionCounts(value.rejections).evidence
      ? { evidenceIssue: value.evidenceIssue } : {}),
    ...(validatedCount !== null && validatedCount <= 3 ? { validatedCount } : {}),
    ...(selection === 'original' || selection === 'reordered' || selection === 'withheld' ? { selection } : {}),
    ...(value.assessment && ASSESSMENTS.has(value.assessment) ? { assessment: value.assessment } : {}),
    ...(value.actionScope && SCOPES.has(value.actionScope) ? { actionScope: value.actionScope } : {}),
    ...(knownOutcome(value.outcome) ? { modelOutcome: value.outcome, rejections: rejectionCounts(value.rejections) } : {}),
  }, afterWrite)
}

export function opportunityOf(sessionId: string, view: View) {
  if (view?.open !== false || !Number.isSafeInteger(view.turn) || view.turn < 1
    || (view.sessionId !== undefined && view.sessionId !== sessionId)) return null
  return typeof view.opportunityId === 'string' && view.opportunityId ? view.opportunityId : null
}

export function turnKeyOf(sessionId: string, view: View) {
  return view && Number.isSafeInteger(view.turn) ? `${sessionId}:turn:${view.turn}` : null
}

export function modelEligible(view: View): view is NextCueView & { open: false, hardSilence: false, modelEligible: true } {
  return view?.open === false && view.hardSilence === false && view.modelEligible === true
}

export function exposureOf(
  opportunityId: string, manualTarget: ManualTarget | null, cue: NextCue, position = 0, turnKey: string | null = null,
) {
  const slateId = manualTarget?.id ?? `${turnKey ?? opportunityId}:auto`
  // Candidate identity includes content, so unrelated same-turn projection
  // updates do not count the same visible line as a second exposure.
  const candidateId = `${cue.id}:${normalizedHash(JSON.stringify(cue.insert))}`
  return {
    opportunityId, turnKey,
    slateId,
    exposureId: `${slateId}:${candidateId}:${position}`,
    position,
    candidateId,
  }
}

export function wasRecorded(event: NextCueEvent['event'], property: 'exposureId' | 'requestId' | 'slateId', value: string) {
  return ledgerRows().some(row => row?.event === event && row[property] === value)
}

export function expose(cue: NextCue, sessionId: string, trigger: Trigger, exposure: Exposure, text: string) {
  const now = Date.now()
  const result = modelCues.get(sessionId)
  if (!result?.done || result.opportunityId !== exposure.opportunityId || !result.cues.includes(cue)) return
  if (wasRecorded('impression', 'exposureId', exposure.exposureId)) return
  const carrier = exposure.position === 0 ? 'ghost' : 'chip'
  const delivery = trigger === 'manual' && result.trigger === 'auto'
    ? manualTargets.get(sessionId)?.shared ? 'shared' : 'reuse'
    : result.delivery
  let details: LedgerDetails = {
    ...exposure,
    ...impressionFacts(cue),
    ...(text && text.length <= DRAFT_LIMIT.en ? { draftChars: Array.from(text).length } : {}),
    ...(delivery === undefined ? {} : { delivery }),
    ...(result.attemptId === undefined ? {} : { attemptId: result.attemptId }),
  }
  if (carrier === 'ghost' && trigger === 'auto' && delivery === 'live' && typeof result.startedAt === 'number' && now >= result.startedAt) {
    details = { ...details, firstDisplayMs: now - result.startedAt }
    if (typeof result.endedAt === 'number' && Number.isFinite(result.endedAt) && result.endedAt > 0 && result.endedAt <= result.startedAt) {
      details = { ...details, turnDisplayMs: now - result.endedAt }
    }
  }
  recordLedger('impression', cue, sessionId, carrier, trigger, details, row => rememberExample(row, cue, text))
}

export function recordOutcome(
  event: 'accept' | 'send' | 'submit-failed' | 'edit' | 'undo' | 'type-through',
  pending: ShownCue, sessionId: string, extra: Pick<NextCueEvent, 'edited'> = {},
) {
  recordLedger(event, pending.cue, sessionId, pending.exposure.position === 0 ? 'ghost' : 'chip',
    pending.trigger, { ...pending.exposure, ...extra })
}

export function closeOpportunity(sessionId: string, view: View) {
  const turnKey = turnKeyOf(sessionId, view)
  if (turnKey !== null) dismissCue(turnKey)
  clearManual(sessionId)
  clearModelCue(sessionId)
}

export function beginAccepted(
  cue: NextCue, text: string, sessionId: string, trigger: Trigger, exposure: Exposure, view: View,
) {
  const old = acceptedPending.get(sessionId)
  if (old?.undoTimer !== undefined) clearTimeout(old.undoTimer)
  const pending: PendingAcceptance = {
    cue, text, trigger, exposure,
    acceptedAt: Date.now(),
    userSeq: view?.lastUserMessage?.seq ?? -1,
    lastDraft: text,
    rpcId: null,
    submittedText: null,
    edited: false,
    undoTimer: undefined,
  }
  acceptedPending.set(sessionId, pending)
  recordOutcome('accept', pending, sessionId)
  while (acceptedPending.size > 50) {
    const first = acceptedPending.keys().next()
    if (first.done) break
    clearAccepted(first.value)
  }
  noteAccept()
}

export function normalizedHash(text: string) {
  const value = String(text ?? '').trim()
  let hash = 2166136261
  for (let index = 0; index < value.length; index += 1) {
    hash = Math.imul(hash ^ value.charCodeAt(index), 16777619)
  }
  return (hash >>> 0).toString(16)
}

export function clearAccepted(sessionId: string) {
  const pending = acceptedPending.get(sessionId)
  if (pending?.undoTimer !== undefined) clearTimeout(pending.undoTimer)
  acceptedPending.delete(sessionId)
}
