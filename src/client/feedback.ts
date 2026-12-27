import { INTENTS } from '../host/preferences.js'
import type { StoredRow } from './ledger-stats.js'
import { isRecord, LEDGER_LIMIT, MODEL_SOURCES } from './store.js'

export interface IntentFeedback {
  verbatim: number
  edited: number
  dismissed: number
  undone: number
}

const HISTORY_MS = 7 * 24 * 60 * 60 * 1000
const RESPONSE_MS = 30 * 60 * 1000
const MAX_SAMPLES = 12
const IDENTITY = ['build', 'sessionId', 'opportunityId', 'turnKey', 'turn', 'trigger', 'carrier',
  'position', 'slateId', 'candidateId', 'cueId', 'intent', 'source', 'kind', 'posture'] as const

function id(value: unknown): value is string {
  return typeof value === 'string' && value.trim() !== ''
}

function positiveInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0
}

interface Exposure {
  row: StoredRow
  attemptId: string
  intent: string
  shown: number
  last: number
  accepted: boolean
  failed: boolean
  outcome?: keyof IntentFeedback
}

function impression(row: StoredRow, call: StoredRow | null | undefined, now: number): Exposure | null {
  // A manual view can reuse the automatic call. A chip may differ from
  // the first candidate recorded on that call, even in the same slate.
  if (!call || call.modelOutcome !== 'accepted' || call.error != null || call.billingUnknown
    || !id(call.requestId) || !id(row.attemptId)
    || !id(row.build) || row.build !== call.build || !id(row.sessionId) || row.sessionId !== call.sessionId
    || !id(row.opportunityId) || row.opportunityId !== call.opportunityId
    || !positiveInteger(row.turn) || row.turnKey !== `${row.sessionId}:turn:${row.turn}` || row.turnKey !== call.turnKey
    || (call.turn !== undefined && call.turn !== row.turn)
    || !positiveInteger(row.ts) || row.ts > now || now - row.ts > HISTORY_MS
    || !positiveInteger(call.ts) || call.ts > row.ts || row.ts - call.ts > RESPONSE_MS
    || !id(row.intent) || !INTENTS.has(row.intent) || !id(row.source) || !MODEL_SOURCES.has(row.source)
    || !id(row.slateId) || !id(row.candidateId) || !id(row.cueId)
    || (row.kind !== undefined && row.kind !== 'next')
    || (row.position === 0 && ((call.cueId !== undefined && call.cueId !== row.cueId)
      || (call.intent !== undefined && call.intent !== row.intent)
      || (call.source !== undefined && call.source !== row.source)))
    || (row.trigger !== 'auto' && row.trigger !== 'manual')
    || (row.position === 0 ? row.carrier !== 'ghost'
      : row.trigger !== 'manual' || row.carrier !== 'chip' || (row.position !== 1 && row.position !== 2))) return null
  return { row, attemptId: row.attemptId, intent: row.intent, shown: row.ts, last: row.ts, accepted: false, failed: false }
}

function followUp(view: Exposure, row: StoredRow, now: number) {
  if (!positiveInteger(row.ts) || row.ts < view.last || row.ts > now || row.ts - view.shown > RESPONSE_MS
    || (row.attemptId !== undefined && row.attemptId !== view.attemptId)
    || !IDENTITY.every(key => view.row[key] === row[key])) return false
  view.last = row.ts
  if (row.event === 'accept') {
    if (view.outcome) return false
    view.accepted = true
    return true
  }
  // A failed submission can be retried. A draft clear after a failure
  // cannot establish rejection. An edit can be reverted before sending.
  if (row.event === 'submit-failed' || row.event === 'edit') {
    if (row.event === 'submit-failed') view.failed = true
    return view.accepted && !view.outcome
  }
  let outcome: keyof IntentFeedback
  if (row.event === 'dismiss' && !view.accepted && row.carrier === 'ghost') outcome = 'dismissed'
  else if (row.event === 'undo' && view.accepted && !view.failed) outcome = 'undone'
  else if (row.event === 'send' && view.accepted && typeof row.edited === 'boolean') {
    outcome = row.edited ? 'edited' : 'verbatim'
  } else return false
  if (view.outcome && view.outcome !== outcome) return false
  view.outcome = outcome
  return true
}

/** Recompute from the bounded local ledger. Only allowlisted codes and counts escape. */
export function intentFeedback(
  rows: readonly unknown[], sessionId: string, opportunityId: string, now: number,
): Map<string, IntentFeedback> {
  const result = new Map<string, IntentFeedback>()
  if (!positiveInteger(now) || !id(sessionId) || !id(opportunityId)) return result
  const calls = new Map<string, StoredRow | null>()
  const exposures = new Map<string, Exposure | null>()
  // Use append order even on timestamp ties. A missing first link or
  // conflicting action invalidates the exposure, including earlier votes.
  for (const row of rows.slice(-LEDGER_LIMIT)) {
    if (!isRecord(row)) continue
    if (row.event === 'model-call' || row.event === 'model-result') {
      if (id(row.attemptId)) calls.set(row.attemptId, calls.has(row.attemptId) ? null : row)
      continue
    }
    if (!id(row.exposureId)) continue
    const view = exposures.get(row.exposureId)
    if (row.event === 'impression' && view === undefined) {
      const current = row.sessionId === sessionId && row.opportunityId === opportunityId
      exposures.set(row.exposureId, !current && id(row.attemptId)
        ? impression(row, calls.get(row.attemptId), now) : null)
    } else if (!view || !followUp(view, row, now)) exposures.set(row.exposureId, null)
  }

  // Reopening the same opportunity or showing several alternatives for
  // one intent gets at most one vote. Opposing outcomes stay neutral.
  const samples = new Map<string, Exposure | null>()
  for (const view of exposures.values()) {
    if (!view?.outcome || !calls.get(view.attemptId)) continue
    const key = JSON.stringify([view.row.sessionId, view.row.opportunityId, view.intent])
    const prior = samples.get(key)
    if (prior === undefined) samples.set(key, view)
    else if (prior?.outcome !== view.outcome) samples.set(key, null)
  }
  const recent = [...samples.values()].reverse().filter(view => view !== null).sort((a, b) => b.last - a.last)
  for (const { intent, outcome } of recent) {
    if (!outcome) continue
    const counts = result.get(intent) ?? { verbatim: 0, edited: 0, dismissed: 0, undone: 0 }
    if (counts.verbatim + counts.edited + counts.dismissed + counts.undone >= MAX_SAMPLES) continue
    counts[outcome]++
    result.set(intent, counts)
  }
  return result
}
