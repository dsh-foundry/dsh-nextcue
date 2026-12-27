import type { NextCueEvent, NextCueSourceGroup, ModelOutcome, TokenUsage } from '../types.js'
import { BUILD, MODEL_OUTCOME_SET, isRecord, rejectionCounts } from './store.js'

// Storage is shared across builds. Legacy events can omit fields or have a
// different shape, so narrow individual values at the point of consumption.
export type StoredRow = Partial<Record<keyof NextCueEvent, unknown>>

function hasId(value: unknown): value is string {
  return typeof value === 'string' && value !== ''
}

export function storedRows(value: unknown): StoredRow[] {
  return Array.isArray(value) ? value.filter(isRecord) : []
}

export function knownOutcome(value: unknown): value is ModelOutcome {
  return typeof value === 'string' && MODEL_OUTCOME_SET.has(value)
}

function finite(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

function sourceGroup(source: unknown): NextCueSourceGroup | null {
  if (typeof source !== 'string') return null
  if (source.startsWith('manual.')) return 'manual'
  if (source.startsWith('rule.workspace')) return 'workspace'
  if (source.startsWith('rule.answer')) return 'questions'
  if (source.startsWith('rule.turn') || source === 'rule.max-tokens') return 'turns'
  if (source.startsWith('rule.job')) return 'jobs'
  if (source.startsWith('context.')) return 'context'
  if (source.startsWith('model.')) return 'model'
  if (source.startsWith('rule.')) return 'failures'
  return null
}

function emptyCounts() {
  return {
    impressions: 0, accepts: 0, dismissals: 0, typeThrough: 0, sends: 0, uneditedSends: 0,
    editedSends: 0, edits: 0, undos: 0, opportunities: 0, eligibleOpportunities: 0, modelCalls: 0,
    inputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 0,
  }
}

function localDayKey(value: unknown) {
  if (typeof value !== 'number' && typeof value !== 'string' && !(value instanceof Date)) return null
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return null
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

function lastSevenDays() {
  const days = []
  const today = new Date()
  for (let offset = 6; offset >= 0; offset -= 1) {
    const date = new Date(today.getFullYear(), today.getMonth(), today.getDate() - offset)
    days.push({
      key: localDayKey(date),
      label: `${date.getMonth() + 1}/${date.getDate()}`,
      impressions: 0,
      accepts: 0,
      dismissals: 0,
      typeThrough: 0,
    })
  }
  return days
}

export function stageTime(value: unknown) {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null
}

// Compare only identifiers generated at the same turn. A later projection
// of the turn can carry a different opportunity, as can an upgraded client.
function sameOpportunity(row: StoredRow, other?: StoredRow) {
  return hasId(row.opportunityId) && row.opportunityId === other?.opportunityId
    && hasId(row.sessionId) && row.sessionId === other.sessionId
    && hasId(row.build) && row.build === other.build && row.turnKey === other.turnKey
}

function liveTurnTime(view: StoredRow, opportunity?: StoredRow, call?: StoredRow) {
  if (view.delivery !== 'live' || !sameOpportunity(view, opportunity) || !sameOpportunity(view, call)
      || call?.modelOutcome !== 'accepted' || call.error || call.cached || call.billingUnknown) return null
  const first = view.firstDisplayMs
  const turn = view.turnDisplayMs
  return finite(first) && first >= 0 && finite(turn) && turn >= first ? turn : null
}

export function timings(values: number[]) {
  values.sort((a, b) => a - b)
  const quantile = (fraction: number): number | null => values[Math.ceil(fraction * values.length) - 1] ?? null
  return { count: values.length, p50: quantile(0.50), p95: quantile(0.95) }
}

export function tokenUsage(value: unknown): Partial<TokenUsage> {
  if (!isRecord(value)) return {}
  const usage: Partial<TokenUsage> = {}
  for (const key of ['inputTokens', 'cacheReadTokens', 'cacheWriteTokens', 'outputTokens'] as const) {
    const count = value[key]
    if (typeof count === 'number' && Number.isSafeInteger(count) && count >= 0) usage[key] = count
  }
  return usage
}

// The renderer can be reloaded between dispatch and completion. Keep the
// reservation until the terminal result settles it, even across remounts.
export function autoTokens(rows: readonly StoredRow[]) {
  const today = localDayKey(Date.now())
  const pending = new Map<string, number>()
  let used = 0
  for (const row of rows) {
    if (row.trigger !== 'auto') continue
    const estimate = finite(row.estimatedTokens) && Number.isSafeInteger(row.estimatedTokens) && row.estimatedTokens > 0
      ? row.estimatedTokens : 0
    if ((row.event === 'model-call' || row.event === 'model-result') && hasId(row.attemptId)) pending.delete(attemptKey(row))
    if (localDayKey(row.ts) !== today) continue
    if (row.event === 'model-attempt' && hasId(row.attemptId)) pending.set(attemptKey(row), estimate)
    if (row.event !== 'model-call' && !row.billingUnknown) continue
    const measured = Object.values(tokenUsage(row.usage)).reduce((sum, n) => sum + n, 0)
    used += measured || estimate
  }
  for (const amount of pending.values()) used += amount
  return used
}

export const ALL_BUILDS = 'all'

function taggedBuild(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 48 && /^\d+\.\d+\.\d+(?:-[\w.-]+)?$/u.test(value)
}

// A buildless record can inform all-time parsing metrics, never a live
// latency, even in the all-versions view. A stored attempt ID is not global.
function liveAttempt(row: StoredRow): row is StoredRow & { build: string } {
  return row.event === 'model-call' && row.trigger === 'auto' && !row.cached && !row.billingUnknown
    && hasId(row.attemptId) && taggedBuild(row.build)
}

function attemptKey(row: StoredRow) {
  return JSON.stringify([row.build, hasId(row.sessionId) ? row.sessionId : '', row.attemptId])
}

export function summarizeLedger(rows: readonly StoredRow[], requestedBuild: string, todayAutoTokens: number | null) {
  const builds = new Set<string>()
  const liveBuilds = new Set<string>()
  let untaggedCalls = 0
  for (const row of rows) {
    if (row.event !== 'model-call' && row.event !== 'impression') continue
    if (taggedBuild(row.build) && row.build !== BUILD) builds.add(row.build)
    if (liveAttempt(row)) liveBuilds.add(row.build)
    else if (row.event === 'model-call' && row.trigger === 'auto' && !row.cached && !taggedBuild(row.build)) untaggedCalls++
  }
  const defaultBuild = !liveBuilds.has(BUILD) && liveBuilds.size > 0 ? ALL_BUILDS : BUILD
  const selectedBuild = requestedBuild === BUILD || builds.has(requestedBuild)
    || (requestedBuild === ALL_BUILDS && builds.size > 0) ? requestedBuild : defaultBuild
  const inScope = (build: unknown) => selectedBuild === ALL_BUILDS ? taggedBuild(build) : build === selectedBuild
  let manualCalls = 0
  let attempts = 0
  let unverifiedCalls = 0
  const totals = { ...emptyCounts(), manual: 0 }
  const groups: Record<NextCueSourceGroup, ReturnType<typeof emptyCounts>> = {
    model: emptyCounts(), failures: emptyCounts(), workspace: emptyCounts(), questions: emptyCounts(),
    turns: emptyCounts(), jobs: emptyCounts(), manual: emptyCounts(), context: emptyCounts(),
  }
  const days = lastSevenDays()
  const dayMap = new Map(days.map(day => [day.key, day]))
  const autoExposed = new Set<string>()
  const autoModelExposed = new Set<string>()
  const modelExposures = new Set<string>()
  const sentExposures = new Set<string>()
  const candidateTimes: number[] = []
  const preparations: number[] = []
  const firstTexts: number[] = []
  const firstDisplays: number[] = []
  const turnDisplays: number[] = []
  const liveCalls = new Set<string>()
  const firstAvailable = new Set<string>()
  const delivery = { cached: 0, reuse: 0, shared: 0 }
  const modelEligibleTurns = new Set<string>()
  let modelImpressions = 0
  let modelAttempts = 0
  const rejected: Record<string, number> = {}
  const modelOutcomes: Record<ModelOutcome, number> = {
    accepted: 0, abstained: 0, invalid: 0, timeout: 0, cancelled: 0, error: 0, empty: 0,
  }
  const byTrigger = { auto: emptyCounts(), manual: emptyCounts() }
  const observedTurns = new Set<string>()
  const eligibleTurns = new Set<string>()
  const uneditedTurns = new Set<string>()
  const opportunities = new Map<string, StoredRow>()
  const autoCalls = new Map<string, StoredRow>()
  const firstAutoExposures = new Map<string, { row: StoredRow, time: number | null } | null>()
  const seenExposures = new Set<string>()
  let firstAutoUnedited = 0
  let timelyUnedited = 0
  let missingTime = 0
  for (const row of rows) {
    const group = sourceGroup(row.source)
    const bucket = group === null ? null : groups[group]
    const event = row.event
    const fromModel = group === 'model'
    const selected = inScope(row.build)
    if (selected && event === 'model-call' && row.trigger === 'manual' && !row.cached) manualCalls++
    if (row.trigger === 'auto') {
      if (selected && event === 'model-attempt') attempts++
      if (selected && event === 'model-call' && !row.cached && !liveAttempt(row)) unverifiedCalls++
      if (event === 'model-call' && hasId(row.attemptId) && !autoCalls.has(row.attemptId)) {
        autoCalls.set(row.attemptId, row)
      }
      if (selected && liveAttempt(row)) {
        // A missing stage (including legacy data) never counts as zero.
        const id = attemptKey(row)
        if (!liveCalls.has(id)) {
          const prepare = stageTime(row.prepareMs)
          const firstText = stageTime(row.firstTextMs)
          if (prepare !== null) preparations.push(prepare)
          if (firstText !== null) firstTexts.push(firstText)
          liveCalls.add(id)
          if (row.modelOutcome === 'accepted' && !row.error) firstAvailable.add(id)
        }
      }
      if (event === 'model-call' && finite(row.firstCandidateMs) && row.firstCandidateMs >= 0) {
        candidateTimes.push(row.firstCandidateMs)
      }
      if (event === 'impression' && hasId(row.exposureId) && fromModel) modelExposures.add(row.exposureId)
      if (event === 'send' && row.edited === false && hasId(row.exposureId)) sentExposures.add(row.exposureId)
      // Match in append order. A missing link or a consumed exposure locks
      // the turn so a later auto result cannot replace its first suggestion.
      if (hasId(row.turnKey)) {
        const first = firstAutoExposures.get(row.turnKey)
        if (event === 'impression' && first === undefined) {
          const primary = eligibleTurns.has(row.turnKey) && fromModel && row.position === 0 && row.carrier === 'ghost'
          const time = hasId(row.opportunityId) && hasId(row.attemptId) && hasId(row.exposureId)
            && !seenExposures.has(row.exposureId)
            ? liveTurnTime(row, opportunities.get(row.opportunityId), autoCalls.get(row.attemptId)) : null
          if (hasId(row.exposureId)) seenExposures.add(row.exposureId)
          firstAutoExposures.set(row.turnKey, primary && hasId(row.exposureId) ? { row, time } : null)
        } else if (event === 'send' && first && first.row.exposureId === row.exposureId) {
          firstAutoExposures.set(row.turnKey, null)
          if (row.edited === false) {
            firstAutoUnedited += 1
            // Keep the original all-build metric. Credit speed only when
            // the confirmed send also has a traceable live first display.
            if (first.time === null || !sameOpportunity(row, first.row)) missingTime += 1
            else if (first.time <= 2000) timelyUnedited += 1
          }
        }
      }
    }
    if (!row.cached && (event === 'model-call' || event === 'model-result') && knownOutcome(row.modelOutcome)) {
      modelOutcomes[row.modelOutcome] += 1
      for (const [key, n] of Object.entries(rejectionCounts(row.rejections))) rejected[key] = (rejected[key] ?? 0) + n
    }
    const triggerCounts = row.trigger === 'auto' || row.trigger === 'manual' ? byTrigger[row.trigger] : null
    if (triggerCounts) {
      if (event === 'impression') triggerCounts.impressions += 1
      else if (event === 'accept') triggerCounts.accepts += 1
      else if (event === 'dismiss') triggerCounts.dismissals += 1
      else if (event === 'type-through') triggerCounts.typeThrough += 1
      else if (event === 'send') {
        triggerCounts.sends += 1
        if (row.edited === false) triggerCounts.uneditedSends += 1
        else triggerCounts.editedSends += 1
      }
    }
    const day = dayMap.get(localDayKey(row.ts))
    if (event === 'impression') {
      totals.impressions += 1
      if (fromModel) {
        modelImpressions += 1
        if (row.trigger === 'auto' && hasId(row.turnKey)) autoModelExposed.add(row.turnKey)
        // Match both sides of the display measurement within the selected build.
        // Usage, budget and historical totals still include earlier builds.
        if (selected && row.position === 0 && row.carrier === 'ghost') {
          if (row.delivery === 'cached' || row.delivery === 'reuse' || row.delivery === 'shared') delivery[row.delivery] += 1
          if (row.delivery === 'live' && row.trigger === 'auto'
            && finite(row.firstDisplayMs) && row.firstDisplayMs >= 0
            && hasId(row.attemptId) && firstAvailable.delete(attemptKey(row))) {
            firstDisplays.push(row.firstDisplayMs)
            if (finite(row.turnDisplayMs) && row.turnDisplayMs >= row.firstDisplayMs) {
              turnDisplays.push(row.turnDisplayMs)
            }
          }
        }
      }
      if (bucket !== null) bucket.impressions += 1
      if (day !== undefined) day.impressions += 1
      if (row.trigger === 'auto' && hasId(row.turnKey)) autoExposed.add(row.turnKey)
    } else if (event === 'manual-request') {
      totals.manual += 1
    } else if (event === 'opportunity') {
      if (hasId(row.turnKey)) {
        observedTurns.add(row.turnKey)
        if (row.eligible === true) {
          eligibleTurns.add(row.turnKey)
          if (hasId(row.opportunityId)) opportunities.set(row.opportunityId, row)
        }
        if (row.modelEligible === true) modelEligibleTurns.add(row.turnKey)
      }
    } else if (event === 'model-attempt') {
      modelAttempts += 1
    } else if (event === 'accept') {
      totals.accepts += 1
      if (bucket !== null) bucket.accepts += 1
      if (day !== undefined) day.accepts += 1
    } else if (event === 'dismiss') {
      totals.dismissals += 1
      if (bucket !== null) bucket.dismissals += 1
      if (day !== undefined) day.dismissals += 1
    } else if (event === 'type-through') {
      totals.typeThrough += 1
      if (bucket !== null) bucket.typeThrough += 1
      if (day !== undefined) day.typeThrough += 1
    } else if (event === 'send') {
      totals.sends += 1
      if (bucket !== null) bucket.sends += 1
      const outcome = row.edited === false ? 'uneditedSends' : 'editedSends'
      totals[outcome] += 1
      if (row.edited === false && hasId(row.turnKey)) uneditedTurns.add(row.turnKey)
      if (bucket !== null) bucket[outcome] += 1
    } else if (event === 'edit') {
      totals.edits += 1
      if (bucket !== null) bucket.edits += 1
    } else if (event === 'undo') {
      totals.undos += 1
      if (bucket !== null) bucket.undos += 1
    } else if (event === 'model-call') {
      totals.modelCalls += 1
      const usage = tokenUsage(row.usage)
      totals.inputTokens += Number(usage.inputTokens ?? 0)
      totals.cacheReadTokens += Number(usage.cacheReadTokens ?? 0)
      totals.cacheWriteTokens += Number(usage.cacheWriteTokens ?? 0)
      totals.outputTokens += Number(usage.outputTokens ?? 0)
    }
  }
  totals.opportunities = observedTurns.size
  totals.eligibleOpportunities = eligibleTurns.size
  const rate = (part: number, whole: number) => whole > 0 ? Math.round((part / whole) * 1000) / 10 : 0
  const covered = [...autoExposed].filter(key => eligibleTurns.has(key)).length
  const modelCovered = [...autoModelExposed].filter(key => modelEligibleTurns.has(key)).length
  const unanswered = Math.max(0, totals.impressions - totals.accepts - totals.dismissals - totals.typeThrough)
  const totalTokens = totals.inputTokens + totals.cacheReadTokens + totals.cacheWriteTokens + totals.outputTokens
  const promptTokens = totals.inputTokens + totals.cacheReadTokens + totals.cacheWriteTokens
  return {
    totals,
    groups,
    byTrigger,
    days,
    todayAutoTokens,
    totalTokens,
    promptTokens,
    builds: [BUILD, ...[...builds].reverse()], covered, modelCovered,
    modelImpressions,
    modelAttempts,
    modelOutcomes, rejected,
    modelSent: [...modelExposures].filter(id => sentExposures.has(id)).length,
    modelExposures: modelExposures.size,
    prepare: timings(preparations), firstText: timings(firstTexts),
    latency: timings(candidateTimes), firstDisplay: timings(firstDisplays), turnDisplay: timings(turnDisplays),
    selectedBuild, historicalFallback: selectedBuild === ALL_BUILDS && defaultBuild === ALL_BUILDS,
    hasLiveHistory: liveBuilds.size > 0, untaggedCalls, manualCalls, attempts, unverifiedCalls,
    liveCalls: liveCalls.size, delivery,
    modelEligibleTurns: modelEligibleTurns.size,
    firstAutoPer100: totals.eligibleOpportunities ? rate(firstAutoUnedited, totals.eligibleOpportunities) : null,
    timelyAutoPer100: totals.eligibleOpportunities && (!missingTime || missingTime < firstAutoUnedited)
      ? rate(timelyUnedited, totals.eligibleOpportunities) : null,
    missingTime,
    effectivePer100: rate([...uneditedTurns].filter(key => eligibleTurns.has(key)).length, totals.eligibleOpportunities),
    outcomes: {
      accepts: totals.accepts,
      dismissals: totals.dismissals,
      typeThrough: totals.typeThrough,
      unanswered,
    },
  }
}
