import { intentFeedback } from './feedback.js'
import { rememberPrompt } from './trace-prompt.js'
import { resolveDecisionTrace } from './trace-decision.js'
import { noteValidatedOrder } from './trace-examples.js'
import { canPersonalize, personalize, type RankingObservation } from './ranking.js'
import { cleanMemory, INTENTS, RULES_HEADER } from '../host/preferences.js'
import { bytes } from './trace-tokens.js'
import type { NextCue, NextCueConfig, NextCueView, PollResult, Preference, PreferenceReceipt, Trigger } from '../types.js'
import {
  AUTO_BUDGETS, AUTO_MAX_AGE_MS, MODEL_RPC_DEADLINE_MS, MODEL_SOURCES,
  preferencesAvailable, refreshSettings, removeKey, settingsState, writeJSON,
} from './store.js'
import {
  clearManual, ledgerRows, manualTargets, markBudgetGate, modelEligible, opportunityOf, recordLedger,
  recordModelCompletion, todayAutoUsage, turnKeyOf, wasRecorded,
} from './ledger.js'
import {
  cancelRemote, clearModelCue, historyGeneration, modelCues, modelInflight, modelRpc, notifyModel, type ManualNotice, type ModelRun,
} from './model-state.js'

export { useModelResult, useModelStatus } from './model-state.js'

export const EMPTY_MODEL_CUES: readonly NextCue[] = Object.freeze([])
// A cached auto request is limited to 8k context and can switch to compact.
// Reserve this amount even when the provider reports a warm cache.
const AUTO_RESERVE = 14_000
export function autoReserve(settings: NextCueConfig, contextTokens = 0) {
  // Reserve conservatively for arbitrary Unicode. Actual charges are always
  // taken from the provider, including cache reads and writes.
  return Math.max(AUTO_RESERVE, contextTokens + 1500)
    + (settings.generationRules ? bytes(RULES_HEADER + settings.generationRules) : 0)
}
export function autoBudgetBlock(used: number, budget: NextCueConfig['autoBudget'], estimate = AUTO_RESERVE) {
  const limit = AUTO_BUDGETS[budget] ?? AUTO_BUDGETS['100k']
  if (used + estimate > limit) return used >= limit ? 'budgetReached' : 'budgetReserve'
  return null
}
// The original key stores only accepted intent codes, shared across upgrades.
const MEMORY_KEY = 'dsh-cue.memory.v1'

// Transmit only the same intent codes the host accepts. Never forward
// legacy timestamps, labels, topics, identifiers or arbitrary stored text.
let memoryWriteFailed = false
function readPreferences() {
  let raw:string|null = null
  let value:unknown = []
  let read:PreferenceReceipt['read'] = 'ok'
  try {
    raw = window.localStorage.getItem(MEMORY_KEY)
    if (raw !== null) value = JSON.parse(raw)
    if (!Array.isArray(value)) read = 'invalid'
  } catch { read = raw === null ? 'unavailable' : 'invalid' }
  const rows:Preference[] = cleanMemory(value).map(intent=>({intent}))
  const receipt:PreferenceReceipt = {
    read, total:Array.isArray(value) ? value.length : 0, valid:rows.length, writeFailed:memoryWriteFailed,
    profile: !preferencesAvailable() ? 'unavailable' : settingsState.phrasing ? 'configured' : 'off',
  }
  return { rows, receipt }
}

export function rememberSuggestion(cue: NextCue) {
  if (!INTENTS.has(cue?.intent)) return
  const { rows, receipt } = readPreferences()
  memoryWriteFailed = receipt.read === 'unavailable' ||
    !writeJSON(MEMORY_KEY, cleanMemory([...rows, { intent: cue.intent }]).map(intent => ({ intent })))
}

export function clearMemory() {
  const removed = removeKey(MEMORY_KEY)
  if (removed) memoryWriteFailed = false
  return removed
}

export function automaticExpiry(endedAt: number | null | undefined) {
  return typeof endedAt === 'number' && Number.isFinite(endedAt) ? endedAt + AUTO_MAX_AGE_MS : Infinity
}

export function automaticModelAllowed(view: NextCueView | null | undefined, settings: NextCueConfig) {
  if (!settings.modelSuggestions || !settings.modelAuto || !modelEligible(view)) return false
  if (settings.modelFirstOnly && view?.turn !== 1) return false
  return Date.now() < automaticExpiry(view.endedAt)
}

// Only the terminal RPC snapshot supplies drafts. Never hydrate a cue
// from projection data, local storage, an interim frame or a chip label.
export function freshModelCue(item: NextCue) {
  return MODEL_SOURCES.has(item?.source) && item.safety === 'fill' && item.carrier === 'draft'
    // Older transports can omit categorical fields. Never persist arbitrary
    // RPC text as a category in the local ledger or exported feedback.
    && (item.kind === undefined || item.kind === 'next')
    && (item.intent === undefined || INTENTS.has(item.intent))
    && typeof item.id === 'string' && item.id.length > 0
    && Number.isFinite(item.confidence) && item.confidence >= 0 && item.confidence <= 1
    && Number.isFinite(item.ttlMs) && item.ttlMs > 0 && Number.isFinite(item.createdAt)
    && Date.now() - item.createdAt < item.ttlMs
    && (['zh', 'en'] as const).every(lang => typeof item.text?.[lang] === 'string'
      && item.text[lang].trim().length > 0 && item.text[lang] === item.insert?.[lang])
}

function completionNotice(value: Partial<PollResult>, source: Trigger, error = value.error): ManualNotice {
  switch (value.outcome) {
    case 'abstained':
      // A click that joined automatic work hasn't asked the manual prompt yet.
      if (source === 'auto') return 'joined'
      if (value.assessment === 'waiting_user') return 'waiting'
      if (value.assessment === 'complete' || value.assessment === 'withdrawn') return value.assessment
      return 'uncertain'
    case 'timeout': return 'timeout'
    case 'empty':
    case 'invalid': return 'invalid'
    case 'cancelled': return 'cancelled'
    case 'error':
      // A failed start may have no request record. Keep the actual error
      // local and expose only a recognized, localized category to the picker.
      switch (error) {
        case 'route-unavailable': return 'route'
        case 'model-error':
        case 'model-failed': return 'provider'
        case 'inactive-session':
        case 'missing-session': return 'session'
        case 'missing-dialogue': return 'dialogue'
        case 'busy': return 'busy'
      }
  }
  return 'failed'
}

function finalModelCues(value: PollResult, view: NextCueView) {
  if (value.done !== true || value.outcome !== 'accepted' || value.error != null
    || !Array.isArray(value.suggestions)) return []
  const cues: NextCue[] = []
  const lang = view.lang === 'zh' ? 'zh' : 'en'
  for (const item of value.suggestions) {
    if (!freshModelCue(item) || item.turn !== view.turn
      || cues.some(other => other.id === item.id || other.text[lang] === item.text[lang])) continue
    // Keep an immutable text snapshot, including when the RPC is in-process.
    const text = Object.freeze({ zh: item.text.zh, en: item.text.en })
    cues.push(Object.freeze({ ...item, text, insert: text }))
    if (cues.length === 3) break
  }
  return cues
}

// Stale key handlers must re-check the active request, even before the
// next React commit. A reused id alone cannot authorize insertion.
export function withdrawn(sessionId: string, opportunityId: string | null, cue: NextCue, manual: boolean) {
  refreshSettings()
  const result = modelCues.get(sessionId)
  return !settingsState.enabled || !settingsState.modelSuggestions || modelRpc === null
    || (manual ? !settingsState.showTrigger : !settingsState.modelAuto || manualTargets.get(sessionId)?.opportunityId === opportunityId)
    || result?.opportunityId !== opportunityId || !result.done || result.invalidated
    || (!manual && ((settingsState.modelFirstOnly && cue.turn !== 1) || Date.now() >= automaticExpiry(result.endedAt)))
    || (!manual && result.withholdAuto === true) || !result.cues.includes(cue) || !freshModelCue(cue)
}

export async function requestModelCue(sessionId: string, projection: NextCueView, trigger: Trigger = 'auto') {
  refreshSettings()
  // A renderer can revise the same projection object while start/poll is
  // pending. Keep replies and usage bound to the originally admitted turn.
  const view = { ...projection }
  const generation = historyGeneration(sessionId)
  const opportunityId = opportunityOf(sessionId, view)
  if (opportunityId === null || !modelEligible(view) || !settingsState.enabled || !settingsState.modelSuggestions
    || (trigger === 'auto' ? !automaticModelAllowed(view, settingsState) : !settingsState.showTrigger)) return
  const cached = modelCues.get(sessionId)
  if (cached?.opportunityId === opportunityId && (cached.invalidated
    || trigger === 'auto' || (cached.trigger === 'manual' && !cached.cues.length && !cached.retryable)
    || (trigger === 'manual' && cached.cues.some(freshModelCue)))) return
  const inflight = modelInflight.get(sessionId)
  // A click can use the same live automatic result, including its
  // alternatives. Switching the presentation must not pay for a second call.
  if (inflight?.opportunityId === opportunityId && !inflight.cancelled) return
  if (inflight !== undefined) clearModelCue(sessionId)
  if (modelRpc === null || typeof sessionId !== 'string' || sessionId === '') {
    modelCues.set(sessionId, { opportunityId, trigger, cues: EMPTY_MODEL_CUES, done: true })
    notifyModel()
    return
  }
  // Never dispatch a second automatic request on the same turn, even
  // if the renderer was reloaded before the first reply was recorded.
  const turnKey = turnKeyOf(sessionId, view)
  if (trigger === 'auto' && ledgerRows().some(row => (row?.event === 'model-call' || row?.event === 'model-attempt' || row?.billingUnknown === true)
    && row.trigger === 'auto' && (row.opportunityId === opportunityId
      || row.turnKey === turnKey
      // Earlier ledger entries only have the host's session:turn:hash.
      || (row.sessionId === sessionId && typeof row.opportunityId === 'string' && row.opportunityId.startsWith(sessionId + ':' + view.turn + ':'))))) {
    modelCues.set(sessionId, { opportunityId, trigger, cues: EMPTY_MODEL_CUES, done: true })
    notifyModel()
    return
  }
  const contextTokens = Number(view.contextTokens ?? view.cacheReadTokens ?? 0)
  const contextMode = view.cacheReadTokens > 0 && contextTokens <= 64000
    && (trigger !== 'auto' || contextTokens <= 8000) ? 'cached' : 'compact'
  // The host can switch a warm request to compact when the history
  // contains tools. Reserve compact cost until actual usage arrives.
  const generationRules = settingsState.generationRules
  const phrasing = settingsState.phrasing
  const estimate = autoReserve(settingsState, contextMode === 'compact' ? 0 : contextTokens)
  if (trigger === 'auto') {
    const used = todayAutoUsage()
    if (used === null) return
    if (autoBudgetBlock(used, settingsState.autoBudget, estimate)) {
      markBudgetGate(sessionId, opportunityId)
      modelCues.set(sessionId, { opportunityId, trigger, cues: EMPTY_MODEL_CUES, done: true })
      notifyModel()
      return
    }
  }
  const rpc = modelRpc
  const attemptId = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`
  const reserved = recordLedger('model-attempt', null, sessionId, 'ghost', trigger, {
    opportunityId, turnKey, turn: view.turn, contextMode, attemptId, estimatedTokens: estimate,
  })
  // A budget and duplicate guard that cannot be persisted is not safe
  // for unattended spend. Explicit manual actions are still available.
  if (trigger === 'auto' && !reserved) return
  const run: ModelRun = { opportunityId, trigger, requestId: null, cancelled: false, rpc }
  modelInflight.set(sessionId, run)
  const pendingResult = { opportunityId, trigger, cues: EMPTY_MODEL_CUES, done: false }
  modelCues.set(sessionId, pendingResult)
  notifyModel()
  const startedAt = Date.now()
  const endedAt = view.endedAt
  let cues: NextCue[] = []
  let withholdAuto = false
  let reordered = false
  let ranking: RankingObservation | undefined
  let invalidated = false
  let retryable = false
  let source = trigger
  let notice: ManualNotice | undefined
  let delivery: 'unknown' | 'live' | 'cached' = 'unknown'
  let preferenceReceipt:PreferenceReceipt | undefined
  const complete = (value: Partial<PollResult> & { billingUnknown?: boolean }, startError?: string) => {
    if (generation !== historyGeneration(sessionId)) return
    // Another renderer can erase storage before its storage event reaches us.
    // A persisted attempt that has disappeared cannot authorize a write back.
    if (reserved && !ledgerRows().some(row => row.event === 'model-attempt' && row.attemptId === attemptId)) {
      run.cancelled = true
      return
    }
    if (!cues.length) notice = completionNotice(value, source, startError)
    retryable = !invalidated && (notice === 'joined' || value.outcome === 'invalid'
      || value.outcome === 'empty' || value.outcome === 'timeout' || value.outcome === 'error')
    const cached = Boolean(run.cached || value.cached || (run.requestId && (wasRecorded('model-call', 'requestId', run.requestId)
      || wasRecorded('model-result', 'requestId', run.requestId))))
    delivery = cached ? 'cached' : value.charged === true ? 'live' : 'unknown'
    // Count the validated, deduplicated transaction, not the first exposure.
    // Missing or interrupted responses have no known candidate count.
    const counted = value.done && (value.outcome === 'accepted' || value.outcome === 'abstained'
      || value.outcome === 'empty' || value.outcome === 'invalid')
    // Keep request bodies out of both the durable event and its input object.
    const { promptTrace, decisionTrace: receipt, ...completion } = value
    const inspectable = promptTrace && value.done && !run.cancelled && !run.cached && !invalidated
      && value.outcome !== 'cancelled' && value.requestId === run.requestId
      && value.opportunityId === opportunityId && value.turn === view.turn
    const decisionTrace = inspectable && receipt ? resolveDecisionTrace(value,cues,trigger,ranking) : undefined
    recordModelCompletion(cues[0] ?? null, sessionId, trigger, {
      contextMode, ...completion, requestId: run.requestId, opportunityId, attemptId, cached,
      ...(decisionTrace && { decisionTrace }),
      validatedCount: counted ? cues.length : undefined,
      selection: !counted || !cues.length ? undefined : withholdAuto ? 'withheld' : reordered ? 'reordered' : 'original',
      ...(cached ? { charged: false, billingUnknown: false, usage: null } : {}),
      estimatedTokens: estimate, turnKey,
    }, inspectable && promptTrace ? row => rememberPrompt(row, promptTrace, cues, view.lang==='zh'?'zh':'en', preferenceReceipt) : undefined)
  }
  const unverified = (error: string, stale = false) => {
    invalidated = stale
    // The host may have spent tokens even if the response was lost.
    // Reserve the estimate without asserting a confirmed model call.
    complete({
      charged: false, billingUnknown: !run.cached, error,
      outcome: stale ? 'cancelled' : error === 'rpc-timeout' ? 'timeout' : 'error',
    })
    cancelRemote(sessionId, run)
  }
  // Cover stalled start/poll RPCs as well as a responsive, slow model.
  let deadlineTimer: ReturnType<typeof setTimeout> | undefined
  const expired = Symbol('deadline')
  const deadline = new Promise<typeof expired>(resolve => {
    deadlineTimer = setTimeout(() => resolve(expired), MODEL_RPC_DEADLINE_MS)
  })
  try {
    const { rows, receipt } = readPreferences()
    preferenceReceipt = receipt
    const startup = Promise.resolve(rpc.start(sessionId, rows, { opportunityId, contextMode, trigger,
      protocol: 2, tracePrompt: true, traceOutput: true, traceContext:true, ...(receipt.profile === 'configured' && phrasing && { phrasing }),
      ...(generationRules && { generationRules }) }))
    const started = await Promise.race([startup, deadline])
    if (started === expired) {
      void startup.then(result => {
        if (!result?.ok || !result.value?.requestId) return
        run.requestId = result.value.requestId
        cancelRemote(sessionId, run)
      }).catch(() => {})
      return unverified('rpc-timeout')
    }
    if (generation !== historyGeneration(sessionId)) {
      if (started?.ok && started.value?.requestId) {
        run.requestId = started.value.requestId
        cancelRemote(sessionId, run)
      }
      return
    }
    if (started?.ok !== true || typeof started.value?.requestId !== 'string' || !started.value.requestId) {
      const reason = started?.value?.error
      if (started?.ok !== true || !reason) return unverified('rpc-start')
      const stale = reason === 'stale' || reason === 'ineligible'
      invalidated = stale
      complete({
        charged: false, outcome: stale ? 'cancelled' : 'error',
        error: ['stale', 'ineligible', 'inactive-session', 'missing-session', 'missing-dialogue'].includes(reason) ? reason : 'rpc-start',
      }, reason)
      return
    }
    run.requestId = started.value.requestId
    run.cached = started.value.cached === true
    if (started.value.sourceTrigger === 'auto') source = 'auto'
    if ((started.value.opportunityId != null && started.value.opportunityId !== opportunityId)
      || (started.value.turn != null && started.value.turn !== view.turn)) return unverified('stale', true)
    if (run.cancelled) cancelRemote(sessionId, run)
    // Updated hosts wake a single pending poll on completion. Keep the old
    // cadence for older hosts and transports that ignore the optional flag.
    let wait = started.value.supportsWait === true
    for (let attempt = 0; attempt < 80; attempt += 1) {
      // A cache hit is already terminal. Read it immediately even on a
      // legacy host, then restore backoff if it unexpectedly reports pending.
      if (!wait && (!run.cached || attempt > 0)) await new Promise(resolve => setTimeout(resolve, 150))
      if (generation !== historyGeneration(sessionId)) return
      const pollAt = Date.now()
      // The mounted gateway requires three arguments even for old hosts.
      // An undefined value omits the optional wire field for those hosts.
      const pending = rpc.poll(sessionId, run.requestId, wait ? true : undefined)
      const result = await Promise.race([pending, deadline])
      if (generation !== historyGeneration(sessionId)) return
      if (result === expired) return unverified('rpc-timeout')
      if (result?.ok !== true || typeof result.value?.done !== 'boolean') return unverified('rpc-poll')
      const value: PollResult = result.value
      if ((value.opportunityId != null && value.opportunityId !== opportunityId)
        || (value.turn != null && value.turn !== view.turn)
        || (value.requestId != null && value.requestId !== run.requestId)) return unverified('stale', true)
      if (value.error === 'not-found') return unverified('not-found')
      const stale = value.error === 'stale' || value.error === 'ineligible'
      if (stale || value.outcome === 'cancelled' || value.error === 'cancelled') {
        invalidated = stale
        if (value.done) complete({ ...value, outcome: 'cancelled' })
        else unverified(value.error ?? 'cancelled', stale)
        return
      }
      if (value.done) {
        cues = finalModelCues(value, view)
        noteValidatedOrder(cues)
        if (cues.length && canPersonalize(value, trigger)) {
          // Compute once at completion. A later ledger event must never
          // change what Tab will insert underneath an already visible cue.
          const stats = intentFeedback(ledgerRows(), sessionId, opportunityId, Date.now())
          const result = personalize(cues, stats, value.decisionTrace ? info => { ranking = info } : undefined)
          reordered = result.cues[0] !== cues[0]
          cues = result.cues
          withholdAuto = result.withholdAuto
        }
        complete(value.outcome === 'accepted' && !cues.length ? { ...value, outcome: 'invalid' } : value)
        return
      }
      if (Date.now() - pollAt < 150) wait = false
    }
    unverified('rpc-timeout')
  } catch {
    unverified(run.requestId ? 'rpc-poll' : 'rpc-start')
  } finally {
    clearTimeout(deadlineTimer)
    if (modelInflight.get(sessionId) === run) {
      modelInflight.delete(sessionId)
      const settings = refreshSettings()
      // A deliberate click can join an automatic call just before the
      // background admission window closes. Its original billing is unchanged.
      const joined = settings.showTrigger && settings.modelAuto
        && manualTargets.get(sessionId)?.opportunityId === opportunityId
      if (!run.cancelled && generation === historyGeneration(sessionId) && rpc === modelRpc
        && settings.enabled && settings.modelSuggestions && generationRules === settings.generationRules && phrasing === settings.phrasing
        && (trigger === 'auto' ? joined || automaticModelAllowed(view, settings) : settings.showTrigger)) {
        modelCues.set(sessionId, { opportunityId, trigger, cues, done: true, withholdAuto, invalidated, retryable,
          ...(notice && { notice }), attemptId, startedAt, endedAt, delivery })
        notifyModel()
      } else if (modelCues.get(sessionId) === pendingResult) {
        modelCues.delete(sessionId)
        // Settings may change in another window before its storage event.
        // Release only the manual target tied to this discarded result.
        if (manualTargets.get(sessionId)?.opportunityId === opportunityId) clearManual(sessionId)
        notifyModel()
      }
    }
  }
}
