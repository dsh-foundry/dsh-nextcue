/**
 * The deterministic projection never invokes a model. This auxiliary service
 * produces editable candidate messages, tied to one completed-turn opportunity.
 */
import type { Assessment, ActionScope, ContextMode, NextCue, ModelOutcome, PollResult, Posture, PromptTrace, Rejection, StartOptions, StartResult, TokenUsage } from '../types.js'
import type { NextCueState } from './state.js'
import type { Agent, HostContext, ModelMessage, ProjectionHandle, ServiceContext, SuggestionMethods, SuggestionService } from './harness.js'
import { decisionPrompt, draftLengthSignal, readDecision, type DecisionContext } from './decision.js'
import { MAX_OUTPUT_CHARS, observeFrame, recordPass, type DecisionTrace, type OutputFrame, type PromptRoute, type SlotChecks } from './decision-trace.js'
import { awaitingMaterial, collectingParts } from './closure.js'
import { auxiliaryCall } from './harness.js'
import { compactHistory, dialogueForPrediction, historyOmissions, isVisibleMessage, visibleHistory, type Coverage, type Dialogue } from './history.js'
import {
  candidateRecords, isSilent, isValidSilence, jsonFrames, MIN_CONFIDENCE, normalizedText, textRefs, uniqueRefs, validatedCue,
} from './candidates.js'
import { cleanMemory, generationRulesOf, LENGTH_POLICIES, LIMIT_KEYS, phrasingOf, readContextReceipt } from './preferences.js'
import { predictionDecision, predictionInstruction, selectTodos } from './prediction.js'
import { constraintsFor, type DraftContext } from './safety.js'
import { activeTodos, isCount, modelTask, turnFacts } from './engine.js'
import { nextCueProjectionDefinition, isPosture } from './projection.js'

export { parseCandidate, parseSuggestion } from './candidates.js'
export const name = 'dsh-nextcue'
export const inject = ['sessionProjections', 'agents', 'llm', 'sessionController']

const REMOTE_METHOD_DESCRIPTOR = '@deepseek-ai/dsh-typert-protocol/remote-methods'
const REQUEST_LIMIT = 30
const CACHE_LIMIT = 60
const SUBSCRIBER_LIMIT = 32
const POLL_WAIT_MS = 700
const COLLECT_MS = 30_000
const ABSTENTION_TTL_MS = 15 * 60_000
const MAX_CANDIDATES = 3
const AUTO_CANDIDATES = 1
const AUTO_TURN_LIMIT = 512
const MAX_CURRENT_EVIDENCE_CHARS = 32000
const MODEL_TIMEOUT_MS = 10000

const USAGE_KEYS = ['inputTokens', 'cacheReadTokens', 'cacheWriteTokens', 'outputTokens'] as const

type RequestError =
  | 'cancelled' | 'stale' | 'evicted' | 'timeout' | 'invalid-output'
  | 'route-unavailable' | 'model-error' | 'model-failed' | 'incomplete-stream'

type Evidence = Dialogue | { role: 'task', text: string }

interface Subscriber {
  cached: boolean
  createdAt: number
  collected: boolean
  cancelled: boolean
  wakePoll?: () => void
}

/** Mutable per-call state. finish() scrubs the input before caching a result. */
interface SuggestionRequest extends DecisionContext, DraftContext {
  protocol: 1 | 2
  routeKey: string | null
  preferenceKey: string | null
  assessment?: Assessment
  localGate?: 'collecting' | 'material'
  actionScope?: ActionScope
  inputSummary?: NonNullable<PollResult['inputSummary']>
  evidenceIssue?: NonNullable<PollResult['evidenceIssue']>
  records: number
  id: string
  sessionId: string
  turn: number
  opportunityId: string
  currentDialogue: Evidence[]
  posture: Posture
  contextMode: ContextMode
  suggestions: NextCue[]
  abstained: boolean
  invalidCandidates: number
  malformed: boolean
  rejections: Partial<Record<Rejection, number>>
  reasoningEffort: string | null
  usage: TokenUsage
  startedAt: number
  dispatchedAt: number | null
  firstTextAt: number | null
  firstCandidateAt: number | null
  finishedAt: number | null
  done: boolean
  error: RequestError | null
  charged: boolean
  subscribers: Map<string, Subscriber>
  collector?: string
  controller: AbortController
  timer: ReturnType<typeof setTimeout> | undefined
}

// Keep the model route local. A switch during preparation, streaming, or
// between two starts must not deliver a previous provider's recommendation.
function currentRoute(agent: Agent, automatic: boolean) {
  try {
    const last = agent.session.requestContext?.() ?? agent.session.requestHeader?.()?.config
    const selected = agent.model?.current?.() ?? last
    // Selection can change before another request/context is recorded.
    // Do not send an earlier turn to a new provider in the background.
    if (automatic && (selected?.provider !== last?.provider || selected?.model !== last?.model)) return
    if (typeof selected?.provider === 'string' && selected.provider && typeof selected.model === 'string' && selected.model) {
      return { provider: selected.provider, model: selected.model }
    }
  } catch { /* A detached session no longer has a usable route. */ }
  return undefined
}

function routeKey(agent: Agent, automatic: boolean) {
  const route = currentRoute(agent, automatic)
  return route ? JSON.stringify([route.provider, route.model]) : null
}

function eligible(state: NextCueState | null | undefined): state is NextCueState {
  const view = state?.view
  if (!view || state.userIntent?.stop === true || view.open === true || view.hardSilence === true || view.requestKind === 'risky') return false
  return view.modelEligible === true && typeof view.opportunityId === 'string' && view.opportunityId.length > 0
    && Number.isSafeInteger(view.turn) && view.turn > 0 && (view.posture === undefined || isPosture(view.posture))
}

function opportunity(state: NextCueState) {
  return state.view.opportunityId
}

function emptyUsage(): TokenUsage {
  return { inputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 0 }
}

function freshCandidate(item: NextCue) {
  return Date.now() - item.createdAt < item.ttlMs
}

function liveSubscriber(request: SuggestionRequest) {
  for (const [id, subscriber] of request.subscribers) {
    if (!subscriber.cached && !subscriber.cancelled) return id
  }
  return undefined
}

function collected(request: SuggestionRequest) {
  return [...request.subscribers.values()].every(subscriber => subscriber.cached || subscriber.collected)
}

// The provider call and candidate IDs are shared. Each start gets its own
// capability so cancelling a window cannot withdraw another window's result.
function subscribe(request: SuggestionRequest, cached: boolean): StartResult {
  const { subscribers, turn, opportunityId } = request
  const now = Date.now()
  if (subscribers.size >= SUBSCRIBER_LIMIT) {
    const slot = [...subscribers].find(([, subscriber]) => {
      const readyAt = subscriber.cached ? subscriber.createdAt : request.finishedAt
      return subscriber.collected || (readyAt !== null && now - readyAt >= COLLECT_MS)
    })
    if (!slot) return { requestId: null, error: 'busy' }
    subscribers.delete(slot[0])
  }
  const requestId = (cached ? 'cache:' : '') + crypto.randomUUID()
  subscribers.set(requestId, { cached, createdAt: now, collected: false, cancelled: false })
  return { requestId, turn, opportunityId, cached, supportsWait: true, sourceTrigger: request.trigger }
}

function requestOutcome(request: SuggestionRequest, current = true): ModelOutcome {
  if (!current || request.error === 'cancelled' || request.error === 'stale' || request.error === 'evicted') return 'cancelled'
  if (request.error === 'timeout') return 'timeout'
  if (request.error === 'invalid-output') return 'invalid'
  if (request.error !== null) return 'error'
  if (request.suggestions.length > 0) return 'accepted'
  if (request.abstained) return 'abstained'
  return request.invalidCandidates > 0 ? 'invalid' : 'empty'
}

export function createSuggestionService(ctx: ServiceContext, cueHandle: ProjectionHandle): SuggestionService {
  const prototype: SuggestionMethods = { start, poll, cancel, suggest }
  Object.defineProperty(prototype, REMOTE_METHOD_DESCRIPTOR, {
    value: {
      version: 1,
      methods: [
        { method: 'start', invocation: { kind: 'direct' } },
        { method: 'poll', invocation: { kind: 'direct' } },
        { method: 'cancel', invocation: { kind: 'direct' } },
      ],
    },
  })
  const requests = new Map<string, SuggestionRequest>()
  const cache = new Map<string, SuggestionRequest>()
  // Trace delivery belongs to the initiating handle, independently of which
  // subscriber collects usage. No prompt lives on a reusable request or cue.
  const traces = new Map<string, {
    owner: string, expires: number, timer: ReturnType<typeof setTimeout>, trace: PromptTrace, path: DecisionTrace
  }>()
  function dropTrace(id: string) {
    const entry = traces.get(id)
    if (!entry) return
    clearTimeout(entry.timer)
    traces.delete(id)
  }

  function capturePrompt(id: string, owner: string, messages: ModelMessage[], prompt: PromptRoute, output: boolean, context?:PromptTrace['context']) {
    // Snapshot before handing the mutable array to the provider adapter.
    // Only messages and requested text deltas, never route or provider objects.
    const trace: PromptTrace = { messages: structuredClone(messages), evidence: [], ...(context && {context}) }
    if (output) trace.output = { text:'', complete:false, threshold:MIN_CONFIDENCE, frames:[] }
    const timer: ReturnType<typeof setTimeout> & { unref?(): void } =
      setTimeout(() => traces.delete(id), COLLECT_MS)
    timer.unref?.()
    traces.set(id, { owner, expires: Date.now() + COLLECT_MS, timer, trace, path:{ version:1, prompt, frames:[] } })
  }

  function collectPrompt(id: string, owner: string, suggestions: NextCue[]) {
    const entry = traces.get(id)
    if (!entry || entry.owner !== owner) return
    dropTrace(id)
    if (Date.now() >= entry.expires) return
    // A malformed tail or provider failure can retract a staged candidate.
    const { messages, evidence, output, context } = entry.trace
    for (const frame of entry.path.frames) {
      for (const slot of frame.slots) {
        if (frame.fault) slot.stop = 'frame'
        if (!slot.rank) continue
        const cueId = evidence[slot.rank - 1]?.cueId
        const index = suggestions.findIndex(cue => cue.id === cueId)
        if (index >= 0) slot.rank = index + 1
        else {
          slot.stop = 'retracted'
          delete slot.rank
          delete slot.intent
          delete slot.role
        }
      }
    }
    const promptTrace = { messages, ...(output && { output }), ...(context && { context }), evidence: evidence.filter(item => suggestions.some(cue => cue.id === item.cueId)) }
    return { promptTrace, decisionTrace: entry.path }
  }

  // In-memory protection across browser tabs, including when a different
  // projection revision is mounted before the first charge is settled.
  const automaticTurns = new Set<string>()

  function sessionState(key: string) {
    const agent = ctx.get('agents')?.get(key)
    if (!agent?.session || agent.session.id !== key || agent.session.header?.origin === 'subagent'
      || (agent.session.header?.delegationDepth ?? 0) > 0) return { agent: null, state: null }
    const state = cueHandle.stateOf(agent.session)
    if (state?.view?.sessionId !== undefined && state.view.sessionId !== key) return { agent: null, state: null }
    return { agent, state }
  }

  function isCurrent(request: SuggestionRequest) {
    const { agent, state } = sessionState(request.sessionId)
    if (!agent || !eligible(state) || state.view.turn !== request.turn || opportunity(state) !== request.opportunityId) return false
    return request.protocol === 1 || routeKey(agent, request.trigger === 'auto') === request.routeKey
  }

  function lookup(key: string, id: string) {
    const pool = id.startsWith('cache:') ? cache : requests
    for (const request of pool.values()) {
      if (request.sessionId !== key) continue
      const subscriber = request.subscribers.get(id)
      if (subscriber) return { request, subscriber }
    }
    return undefined
  }

  function cancelRequest(request: SuggestionRequest, reason: RequestError) {
    if (reason !== 'invalid-output') dropTrace(request.id)
    request.suggestions = []
    request.error ??= reason
    if (request.done) return
    request.controller.abort()
    // A provider may ignore abort during preparation. Before dispatch there
    // is no usage to collect, so readers need not wait for it to settle.
    if (!request.charged) finish(request)
  }

  function finish(request: SuggestionRequest) {
    if (request.done) return
    clearTimeout(request.timer)
    request.done = true
    request.finishedAt = Date.now()
    // Neither polling nor cache hits require dialogue, references or tasks.
    request.currentUserText = ''
    request.currentDialogue = []
    request.allowedRefs = []
    request.userFacts = []
    request.task = null
    delete request.phrasing
    delete request.generationRules
    if (request.error || request.controller.signal.aborted) request.suggestions = []
    for (const subscriber of request.subscribers.values()) subscriber.wakePoll?.()
    // Only an explicit decision is reusable. Empty, invalid and failed calls
    // can be retried manually, while automaticTurns still guards paid retries.
    const reusable = request.abstained || request.suggestions.length > 0
    if (reusable && request.error === null && !request.controller.signal.aborted && isCurrent(request)) {
      cache.set(request.id, request)
      for (const id of cache.keys()) {
        if (cache.size <= CACHE_LIMIT) break
        cache.delete(id)
      }
    }
  }

  function consume(request: SuggestionRequest, frame: string) {
    const limit = request.trigger === 'auto' ? AUTO_CANDIDATES : MAX_CANDIDATES
    if (request.done || (request.protocol === 1 && request.abstained) || request.controller.signal.aborted) return
    if (!isCurrent(request)) {
      cancelRequest(request, 'stale')
      return
    }
    // The request holds only counters. Text belongs to the private inspection document.
    const reject = (reason: Rejection) => {
      request.rejections[reason] = (request.rejections[reason] ?? 0) + 1
      return null
    }
    if (request.protocol === 2) {
      // One atomic verdict per automatic turn. A second frame or a mixed
      // verdict invalidates the stream before it can be displayed or reused.
      let parsed: unknown
      let rule: OutputFrame['rule']
      try { parsed = JSON.parse(frame) } catch { parsed = null; rule = 'syntax' }
      // The v2 record is flat apart from arrays of primitive values.
      // JSON.parse alone silently overwrites duplicate state/decision keys.
      if (parsed && typeof parsed === 'object') {
        let keys = 0
        for (const token of frame.matchAll(/"(?:[^"\\]|\\.)*"(\s*:)?/gu)) if (token[1]) keys++
        if (keys !== Object.keys(parsed).length) { parsed = null; rule = 'keys' }
      }
      const entry = traces.get(request.id)
      const path = entry?.path
      const observed = path && observeFrame(path, parsed, Math.max(0, Date.now() - request.startedAt))
      const output = entry?.trace.output
      let audit: OutputFrame | undefined
      if (output && observed && output.frames.length + 1 === path?.frames.length) {
        // The splitter preserves every character within a frame. Advance past
        // the preceding one, even when two records are byte-for-byte equal.
        const start = output.text.indexOf(frame, output.frames.at(-1)?.end ?? 0)
        if (start >= 0) {
          audit = { start, end:start+frame.length, passed:rule ? [] : ['json'],
            ...(rule && {rule}), slots:observed.slots.map(() => ({passed:[]})) }
          output.frames.push(audit)
        }
      }
      const decision = readDecision(parsed, request, observed, audit)
      request.records++
      if (request.records > limit || request.abstained || decision.kind === 'invalid' ||
          (request.assessment && request.assessment !== decision.state)) {
        request.malformed = true
        if (observed) {
          observed.fault = decision.kind === 'invalid'
            ? decision.reason === 'evidence' || decision.reason === 'intent' ? decision.reason : 'format'
            : request.records > limit ? 'limit' : 'mixed'
          if (decision.kind === 'invalid' && decision.evidenceIssue) observed.issue = decision.evidenceIssue
        }
        if (decision.kind === 'invalid' && decision.evidenceIssue) request.evidenceIssue ??= decision.evidenceIssue
        reject(decision.kind === 'invalid' ? decision.reason : 'format')
        return
      }
      request.assessment = decision.state
      if (decision.kind === 'silent') {
        audit?.passed.push('batch')
        request.abstained = true
        return
      }
      // Preserve legacy manual NDJSON. A ranked envelope consumes its
      // candidate slots even if a subsequent safety check filters one out.
      if (request.trigger === 'manual') request.records += decision.alternatives.length
      if (request.records > limit) {
        request.malformed = true
        if (observed) observed.fault = 'limit'
        reject('format')
        return
      }
      audit?.passed.push('batch')
      const before = request.suggestions.length
      // readDecision may have skipped a slot before validation. Keep the
      // original indices so a later alternative never inherits its reason.
      const remaining = observed?.slots.filter(slot => !slot.stop)
      const stage = (choice: typeof decision.candidate) => {
        const slot = remaining?.shift()
        const checks = slot && observed ? audit?.slots[observed.slots.indexOf(slot)] : undefined
        const cue = stageCandidate(request, choice, reason => {
          if (slot) slot.reject = reason
          return reject(reason)
        }, checks)
        if (slot) {
          const accepted = request.suggestions.at(-1)
          if (cue && accepted) recordPass(slot, request.suggestions.length, accepted.intent, accepted.evidence[0]?.matchedRole)
          else if (!slot.reject) slot.stop = 'duplicate'
        }
        if (cue) traces.get(request.id)?.trace.evidence.push({
          cueId: cue.id, need: decision.need, current: choice.current,
          ...(choice.prior?.[0] && { prior: choice.prior[0] }),
          decision: choice.decision, scope: decision.scope,
          elapsedMs: Math.max(0, cue.validatedAt - request.startedAt),
        })
        return cue
      }
      if (!stage(decision.candidate)) {
        remaining?.forEach(slot => { slot.stop = 'primary' })
        return
      }
      if (!before) request.actionScope = decision.scope
      for (const other of decision.alternatives) stage(other)
      return
    }
    if (/^\x60{3}(?:jsonl?|ndjson)?$/iu.test(frame.trim())) return
    let records: unknown[]
    try {
      records = candidateRecords(JSON.parse(frame))
    } catch {
      request.malformed = true
      request.invalidCandidates += 1
      reject('format')
      return
    }
    const silence = records.filter(isSilent)
    if (silence.length) {
      request.suggestions = []
      // A contradictory decision retracts staged text but is not evidence
      // of a valid model abstention. Never cache it as one.
      if (silence.some(item => !isValidSilence(item))) {
        request.malformed = true
        reject('format')
        return
      }
      request.abstained = true
      return
    }
    for (const record of records) {
      if (request.suggestions.length >= limit) break
      stageCandidate(request, record, reject)
    }
  }

  function stageCandidate(request: SuggestionRequest, record: unknown, reject: (reason: Rejection) => null, checks?: SlotChecks) {
    const cue = validatedCue(record, request, request.suggestions.length, reject, checks)
    if (!cue) {
      request.invalidCandidates += 1
      return
    }
    const text = normalizedText(cue.text.zh)
    const duplicate = request.suggestions.findIndex(item => normalizedText(item.text.zh) === text)
    if (duplicate !== -1) {
      if (checks) checks.duplicateOf = duplicate + 1
      return
    }
    checks?.passed.push('dedupe')
    request.suggestions.push(cue)
    const validatedAt = Date.now()
    request.firstCandidateAt ??= validatedAt
    return { id: cue.id, validatedAt }
  }

  async function run(request: SuggestionRequest, agent: Agent, dialogue: Dialogue[], memory: string[], traceOwner?: string, traceOutput = false, context?:PromptTrace['context']) {
    try {
      const llm = ctx.get('llm')
      const route = request.protocol === 2
        ? currentRoute(agent, request.trigger === 'auto')
        : agent.session.requestContext?.() ?? agent.session.requestHeader?.()?.config
      if (typeof llm?.stream !== 'function' || typeof route?.provider !== 'string' || typeof route?.model !== 'string') {
        request.error = 'route-unavailable'
        return
      }
      // Only user messages actually included in this request can carry
      // older constraints. A restored turn number or tool step cannot.
      if (request.protocol === 2 && request.routeKey !== JSON.stringify([route.provider, route.model])) {
        return cancelRequest(request, 'stale')
      }
      const last = request.currentDialogue.at(-1)
      if (request.protocol === 2 && request.trigger === 'auto' && last?.role === 'assistant'
        && !request.coverage.clippedRequest && !request.coverage.clippedAnswer) {
        if (collectingParts(request.userFacts, last.text)) request.localGate = 'collecting'
        else if (awaitingMaterial(request.userFacts.at(-1) ?? '', last.text)) request.localGate = 'material'
      }
      if (request.localGate) {
        request.abstained = true
        request.assessment = 'waiting_user'
        return
      }
      const multiTurn = request.userFacts.length > 1
      const cached = request.contextMode === 'cached'
      const lengthSignal = request.protocol === 2 ? draftLengthSignal(request) : undefined
      let prompt: PromptRoute | undefined
      const decision = lengthSignal ? decisionPrompt(request, dialogue, cached, memory, LENGTH_POLICIES[lengthSignal],
        traceOwner ? route => { prompt = route } : undefined) : undefined
      const text = decision?.text ?? [
        predictionInstruction(request, memory, multiTurn),
        ...(!cached ? ['Prior visible dialogue (data):', dialogueForPrediction(dialogue), 'End of data.'] : []),
        predictionDecision(request, multiTurn),
      ].join('\n')
      const messages: ModelMessage[] = cached
        ? dialogue.map(({ role, text }) => ({ role, content: [{ type: 'text', text }] }))
        : []
      if (decision?.system) messages.unshift({ role: 'system', content: [{ type: 'text', text: decision.system }] })
      messages.push({ role: 'user', content: [{ type: 'text', text }] })

      request.timer = setTimeout(() => {
        request.error ??= 'timeout'
        request.controller.abort()
        finish(request)
      }, MODEL_TIMEOUT_MS)
      const call = await auxiliaryCall(llm, route, request)
      if (request.done || request.controller.signal.aborted) return
      if (!isCurrent(request)) return cancelRequest(request, 'stale')
      request.reasoningEffort = call.config.reasoningEffort ?? null
      const frames = jsonFrames(frame => consume(request, frame))
      // The persistent summary contains counts and a length category only. One-shot text
      // delivery uses a separate, short-lived channel.
      if (lengthSignal && request.task) {
        request.inputSummary = {
          userTurns: request.userFacts.length,
          assistantTurns: dialogue.filter(message => message.role === 'assistant').length,
          taskItems: selectTodos(request.task.todos).length + Number(!!request.task.goal),
          lengthPolicy: LENGTH_POLICIES[lengthSignal],
          lengthSignal,
          draftLanguage: request.language,
          restrictions: Object.values(request.constraints).filter(Boolean).length,
          preferences: memory.length,
          toolResults: request.task.facts.toolResults ?? 0,
          truncated: request.coverage.clippedAnswer || request.coverage.clippedRequest || !!request.coverage.cuts,
        }
      }
      if (traceOwner && prompt && request.subscribers.get(traceOwner)?.cancelled === false) {
        try { capturePrompt(request.id, traceOwner, messages, prompt, traceOutput, context) } catch { /* Inspection must never prevent generation. */ }
      }
      request.charged = true
      request.dispatchedAt = Date.now()
      const stream = call.stream({
        ...call.config,
        messages,
        tools: [],
        sessionId: agent.session.id,
        purpose: 'nextcue-suggestion',
        signal: request.controller.signal,
      })
      let stopped = false
      for await (const chunk of stream) {
        if (request.done) break
        if (chunk?.type === 'usage' && chunk.usage !== null && typeof chunk.usage === 'object') {
          // Usage messages are snapshots, sometimes of only one counter.
          // An output-only update must not erase previously billed input.
          for (const key of USAGE_KEYS) {
            const raw = chunk.usage[key]
            const count = typeof raw === 'string' && /^\d+$/u.test(raw) ? Number(raw) : raw
            if (isCount(count)) request.usage[key] = count
          }
        }
        if (!isCurrent(request)) cancelRequest(request, 'stale')
        if (request.controller.signal.aborted) continue
        // Do not interpret an error followed by a normal stop as a model
        // decision. The provider's error payload never reaches the browser.
        if (chunk?.type === 'error') {
          request.error = 'model-error'
          break
        }
        if (chunk?.type === 'text-delta' && typeof chunk.text === 'string') {
          const output = traces.get(request.id)?.trace.output
          if (output) {
            const left = MAX_OUTPUT_CHARS - output.text.length
            output.text += chunk.text.slice(0,left)
            if (chunk.text.length > left) output.truncated = true
          }
          if (stopped) {
            cancelRequest(request, 'invalid-output')
            break
          }
          // Harness consumes the provider's message_start.
          if (chunk.text.length > 0) request.firstTextAt ??= Date.now()
          if (!frames.push(chunk.text)) {
            cancelRequest(request, 'invalid-output')
            break
          }
        }
        if (chunk?.type === 'finish') {
          if (stopped || chunk.reason?.kind !== 'stop') {
            request.error = 'model-error'
            break
          }
          stopped = true
        }
      }
      if (!stopped) request.error ??= 'incomplete-stream'
      frames.finish()
      const output = traces.get(request.id)?.trace.output
      if (output) output.complete = stopped && !request.error && !output.truncated
      if (request.malformed) request.error ??= 'invalid-output'
    } catch {
      request.error ??= 'model-failed'
    } finally {
      finish(request)
    }
  }

  // The Harness source gateway accepts only plain identifier parameters.
  async function start(sessionId: string, memory?: unknown, options?: StartOptions): Promise<StartResult> {
    const startedAt = Date.now()
    const key = String(sessionId ?? '')
    if (!key) return { requestId: null, error: 'missing-session' }
    if (options?.protocol !== undefined && options.protocol !== 2) return { requestId: null, error: 'ineligible' }
    const protocol = options?.protocol ?? 1
    const rawRules = options?.generationRules
    const generationRules = protocol === 2 ? generationRulesOf(rawRules) : undefined
    if (rawRules !== undefined && !generationRules && (typeof rawRules !== 'string' || rawRules.trim())) {
      return { requestId: null, error: 'ineligible' }
    }
    // The exact normalized preferences sent to the model must also scope
    // live joins and cache hits. Retain only a digest after completion.
    const phrasing = protocol === 2 ? phrasingOf(options?.phrasing) : undefined
    const intents = cleanMemory(memory)
    const preferenceKey = generationRules || phrasing || intents.length ? new Uint8Array(await crypto.subtle.digest(
      'SHA-256', new TextEncoder().encode(JSON.stringify([generationRules, phrasing, intents])),
    )).join('.') : null
    // A history tab may be displaying a stored projection without a resident
    // agent. Resolve via the host only on a deliberate manual request.
    if (options?.trigger === 'manual' && options.opportunityId && !ctx.get('agents')?.get(key)) {
      try {
        const activated = await ctx.get('sessionController')?.resolveAgent(key)
        if (!activated?.agent) return { requestId: null, error: 'inactive-session' }
      } catch {
        return { requestId: null, error: 'inactive-session' }
      }
    }
    const { agent, state } = sessionState(key)
    if (!agent) return { requestId: null, error: 'inactive-session' }
    if (!eligible(state)) return { requestId: null, error: 'ineligible' }
    const view = state.view
    const opportunityId = opportunity(state)
    if (typeof options?.opportunityId === 'string' && options.opportunityId !== opportunityId) return { requestId: null, error: 'stale' }
    const trigger = options?.trigger === 'auto' ? 'auto' : 'manual'
    const modelRoute = protocol === 2 ? routeKey(agent, trigger === 'auto') : null
    if (protocol === 2 && !modelRoute) return { requestId: null, error: 'route-unavailable' }
    const cached = [...cache.values()].find(item => item.sessionId === key && item.turn === view.turn
      && item.opportunityId === opportunityId && item.trigger === trigger && item.protocol === protocol
      && item.routeKey === modelRoute && item.preferenceKey === preferenceKey)
    if (cached) {
      const fresh = cached.abstained
        ? cached.finishedAt !== null && Date.now() - cached.finishedAt < ABSTENTION_TTL_MS
        : cached.suggestions.some(freshCandidate)
      if (fresh) return subscribe(cached, true)
      // Reopening an old automatic opportunity must not bill again. A user
      // can still explicitly request fresh candidates on the manual path.
      if (trigger === 'auto') return { requestId: null, error: 'stale' }
      cache.delete(cached.id)
    }
    const turnId = JSON.stringify([key,view.turn])
    for (const request of requests.values()) {
      if (request.sessionId !== key || request.done || request.controller.signal.aborted) continue
      // A second tab's automatic render must never cancel a manual request.
      if (request.turn === view.turn && trigger === 'auto' && request.trigger === 'manual') {
        return { requestId: null, error: 'stale' }
      }
      // A manual click may join an automatic request, just as in one window.
      if (request.turn === view.turn && request.opportunityId === opportunityId) {
        if (request.protocol !== protocol || request.routeKey !== modelRoute) return { requestId: null, error: 'busy' }
        if (request.preferenceKey !== preferenceKey) continue
        return subscribe(request, false)
      }
      cancelRequest(request, 'stale')
    }
    if (trigger === 'auto' && automaticTurns.has(turnId)) return { requestId: null, error: 'stale' }
    // Admit joins even at capacity. For new work, check before reading the
    // dialogue but retain the old result until its replacement is ready.
    let slot: SuggestionRequest | undefined
    if (requests.size >= REQUEST_LIMIT) {
      const completed = [...requests.values()].filter(item => item.done)
      slot = completed.find(collected)
        ?? completed.find(item => item.finishedAt !== null && Date.now() - item.finishedAt >= COLLECT_MS)
      if (!slot) return { requestId: null, error: 'busy' }
    }
    let derived: unknown
    try {
      derived = typeof agent.session.deriveMessages === 'function' ? agent.session.deriveMessages() : []
    } catch {
      return { requestId: null, error: 'missing-dialogue' }
    }
    const history: unknown[] = Array.isArray(derived) ? derived : []
    // A hot prefix is usable only when it is ordinary visible dialogue.
    // Otherwise omit system messages, hidden reasoning, tools and raw outputs.
    const mode = !(view.cacheReadTokens > 0) ? 'cold'
      : view.contextTokens > (trigger === 'auto' ? 8000 : 64000) ? 'budget'
      : options?.contextMode === 'compact' ? 'compact'
      : !history.length || history.length>12 ? 'window'
      : !history.every(isVisibleMessage) ? 'mixed'
      : history.reduce((n,message)=>n+message.content.reduce((total,block)=>total+block.text.length,0),0)
        > (trigger==='auto'?16_000:64_000) ? 'budget' : 'prefix'
    const contextMode = mode==='prefix' ? 'cached' : 'compact'
    const coverage: Coverage = { clippedAnswer: false, clippedRequest: false, missingUserText: false }
    const recent = contextMode === 'cached' ? visibleHistory(history, MAX_CURRENT_EVIDENCE_CHARS, coverage) : compactHistory(history, coverage)
    if (coverage.credential) return { requestId: null, error: 'ineligible' }
    if (coverage.missingUserText) return { requestId: null, error: 'missing-dialogue' }
    const task = modelTask(state.goal ?? null, activeTodos(state))
    if (!task) return { requestId: null, error: 'ineligible' }
    const userIndex = recent.findLastIndex(message => message.role === 'user')
    const currentUserText = recent[userIndex]?.text ?? ''
    const currentDialogue: Evidence[] = userIndex >= 0 ? recent.slice(userIndex) : recent.slice(-1)
    // When a task was created without a chat message, let the model cite
    // the real goal or todo. Neither supplies permission for external acts.
    const todos = selectTodos(task.todos)
    if (!currentDialogue.length) {
      for (const text of [task.goal?.objective, ...todos.map(todo => todo.content)]) {
        if (typeof text === 'string' && text.trim()) currentDialogue.push({ role: 'task', text })
      }
      if (!currentDialogue.length) return { requestId: null, error: 'missing-dialogue' }
    }
    const language = view.lang === 'zh' ? 'zh' : 'en'
    const allowedRefs = uniqueRefs(currentDialogue.flatMap(message => textRefs(message.text)))
    const id = crypto.randomUUID()
    const request: SuggestionRequest = {
      id, sessionId: key, turn: view.turn, opportunityId, language, trigger,
      ...(phrasing && {phrasing}),
      preferenceKey, ...(generationRules && {generationRules}),
      protocol, coverage, records: 0, routeKey: modelRoute,
      currentUserText, currentDialogue, allowedRefs,
      userFacts: recent.filter(message => message.role === 'user').map(message => message.text),
      constraints: constraintsFor(state, currentUserText),
      posture: view.posture ?? 'idle-after-answer',
      task: {
        goal: task.goal,
        todos,
        planActive: state.planActive === true,
        facts: turnFacts(state),
      },
      contextMode,
      suggestions: [],
      abstained: false,
      invalidCandidates: 0,
      malformed: false,
      rejections: {},
      reasoningEffort: null,
      usage: emptyUsage(),
      startedAt,
      dispatchedAt: null,
      firstTextAt: null,
      firstCandidateAt: null,
      finishedAt: null,
      done: false,
      error: null,
      charged: false,
      subscribers: new Map(),
      controller: new AbortController(),
      timer: undefined,
    }
    if (slot) {
      // At most one trace per admitted request (REQUEST_LIMIT).
      dropTrace(slot.id)
      requests.delete(slot.id)
    }
    if (trigger === 'auto') {
      automaticTurns.add(turnId)
      if (automaticTurns.size > AUTO_TURN_LIMIT) {
        const oldest = automaticTurns.values().next()
        if (!oldest.done) automaticTurns.delete(oldest.value)
      }
    }
    const started = subscribe(request, false)
    requests.set(id, request)
    const owner = protocol === 2 && options?.tracePrompt === true ? started.requestId ?? undefined : undefined
    let context:PromptTrace['context']
    if (owner && options?.traceContext===true) {
      try {
        const inherited:NonNullable<PromptTrace['context']>['inherited']={}
        for (const key of LIMIT_KEYS) {
          const turn=state.limits?.[key]
          if (request.constraints[key] && isCount(turn) && turn>0 && turn<view.turn) inherited[key]=turn
        }
        context=readContextReceipt({mode,omitted:historyOmissions(history,recent.length),inherited,
          skippedBecause:state.skippedBecause,relaxed:state.relaxed,
          clippedUser:coverage.clippedRequest,clippedReply:coverage.clippedAnswer,
          todoSource:state.todoSource ?? 'none',todoTurn:state.todoTurn ?? 0,todoCount:state.todoCount ?? task.todos.length})
      } catch { /* A diagnostic cannot block a request. */ }
    }
    void run(request, agent, recent, intents, owner, options?.traceOutput === true, context)
    return started
  }

  async function poll(sessionId: string, requestId: string, waitForCompletion?: boolean): Promise<PollResult> {
    const key = String(sessionId ?? '')
    const id = String(requestId ?? '')
    const found = lookup(key, id)
    if (!found) return {
      requestId: id, done: true, suggestions: [], error: 'not-found', outcome: 'error',
      cached: id.startsWith('cache:'), charged: false,
    }
    const { request, subscriber } = found
    if (subscriber.cancelled && request.collector !== id) return {
      requestId: id, turn: request.turn, opportunityId: request.opportunityId,
      done: true, suggestions: [], error: 'cancelled', outcome: 'cancelled',
      cached: true, charged: false, usage: emptyUsage(),
    }
    const current = isCurrent(request)
    if (!current) dropTrace(request.id)
    if (!current && !request.done) cancelRequest(request, 'stale')
    // Only one outstanding wait per handle. Legacy and concurrent polls read
    // the current snapshot immediately. Recheck access and turn after waking.
    if (waitForCompletion === true && !request.done && !subscriber.wakePoll) {
      await new Promise<void>(resolve => {
        const wake = () => {
          clearTimeout(timer)
          delete subscriber.wakePoll
          resolve()
        }
        const timer = setTimeout(wake, POLL_WAIT_MS)
        subscriber.wakePoll = wake
      })
      return poll(key, id)
    }
    // Attribute the call to the first live terminal reader, even when the
    // original tab disappeared. Repeated polls of that handle are idempotent.
    if (request.done) {
      subscriber.collected = true
      if (!subscriber.cached) request.collector ??= id
    }
    const cached = subscriber.cached || (request.collector ?? liveSubscriber(request)) !== id
    const charged = !cached && request.charged
    const error = !request.done ? null : !current ? 'stale' : subscriber.cancelled ? 'cancelled' : request.error
    const suggestions = request.done && !error ? structuredClone(request.suggestions.filter(freshCandidate)) : []
    const inspection = request.done && current && !subscriber.cancelled && !subscriber.cached
      ? collectPrompt(request.id, id, suggestions) : undefined
    return {
      requestId: id,
      turn: request.turn,
      opportunityId: request.opportunityId,
      done: request.done,
      suggestions,
      ...inspection,
      ...(request.done && !error && !cached && request.localGate && { localGate:request.localGate }),
      error,
      ...(request.done ? { outcome: requestOutcome(request, current && !subscriber.cancelled), rejections: { ...request.rejections } } : {}),
      ...(request.done && current && !subscriber.cancelled && request.inputSummary
        ? { inputSummary: { ...request.inputSummary }, ...(request.evidenceIssue && { evidenceIssue: request.evidenceIssue }) } : {}),
      ...(request.done && !error && request.assessment ? {
        assessment: request.assessment, ...(request.actionScope && { actionScope: request.actionScope }),
      } : {}),
      reasoningEffort: request.reasoningEffort,
      usage: cached ? emptyUsage() : { ...request.usage },
      latencyMs: Math.max(0, (request.finishedAt ?? Date.now()) - request.startedAt),
      ...(charged && request.done && request.dispatchedAt !== null ? {
        prepareMs: Math.max(0, request.dispatchedAt - request.startedAt),
        firstTextMs: request.firstTextAt === null ? null : Math.max(0, request.firstTextAt - request.dispatchedAt),
      } : {}),
      firstCandidateMs: request.firstCandidateAt === null ? null : request.firstCandidateAt - request.startedAt,
      contextMode: request.contextMode,
      cached,
      charged,
      ...(charged ? { billingTrigger: request.trigger } : {}),
    }
  }

  async function cancel(sessionId: string, requestId: string) {
    const key = String(sessionId ?? '')
    const id = String(requestId ?? '')
    const found = lookup(key, id)
    if (!found) return false
    const { request, subscriber } = found
    if (subscriber.cancelled) return true
    subscriber.cancelled = true
    if (traces.get(request.id)?.owner === id) dropTrace(request.id)
    if (!subscriber.cached && !liveSubscriber(request)) {
      // The last live reader still needs the provider's final usage. Keep
      // completed candidates intact for independent cache readers.
      request.collector ??= id
      if (!request.done) cancelRequest(request, 'cancelled')
    }
    if (request.collector !== id) {
      subscriber.collected = true
      subscriber.wakePoll?.()
    }
    return true
  }

  // One unary compatibility method for local callers and tests.
  async function suggest(this: SuggestionMethods, sessionId: string, memory?: unknown) {
    const started = await prototype.start.call(this, sessionId, memory)
    if (!started?.requestId) return null
    // Reuse terminal wakeups and allow the full host timeout, even when
    // several bounded polls elapse before the first token.
    const waits = Math.ceil(MODEL_TIMEOUT_MS / POLL_WAIT_MS)
    for (let attempt = 0; attempt < waits; attempt += 1) {
      const result = await prototype.poll.call(this, sessionId, started.requestId, true)
      if (result.done) {
        return result.turn === undefined || result.suggestions.length === 0 ? null : { turn: result.turn, suggestions: result.suggestions }
      }
    }
    await prototype.cancel.call(this, sessionId, started.requestId)
    return null
  }

  const service: SuggestionService = Object.create(prototype)
  service.typertRemote = { service, serviceKey: 'nextCueSuggestions', namespace: 'nextCueSuggestions' }
  return service
}

export async function apply(ctx: HostContext) {
  const cueHandle = await ctx.sessionProjections.register(nextCueProjectionDefinition)
  const suggestions = createSuggestionService(ctx, cueHandle)
  ctx.provide('nextCueSuggestions', suggestions)
}
