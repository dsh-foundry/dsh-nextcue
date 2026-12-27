import type { StoredRow } from './ledger-stats.js'
import { knownOutcome, stageTime, tokenUsage } from './ledger-stats.js'

// A turn may have more than one projection and more than one model attempt.
// Never join turns, devices or attempts by their timestamps.
export interface TraceTurn {
  turn: number
  attempts: StoredRow[][]
}

const id = (value: unknown) => typeof value === 'string' && value.length ? value : null
const terminal = (row: StoredRow) => row.event === 'model-call' || row.event === 'model-result'
export const userEvents = new Set(['accept', 'undo', 'edit', 'send', 'dismiss', 'type-through', 'insert-failed', 'submit-failed'])

function groupAttempts(rows: StoredRow[]) {
  const attempts = new Map<string, StoredRow[]>()
  const slates = new Map<string, string>()
  const exposures = new Map<string, string>()
  const keys = new Map<StoredRow, string>()
  let opportunity: StoredRow | undefined
  // A manual click may precede a new attempt or join an automatic one.
  // Bind the entire slate by the actual display event, even after a retry.
  for (const row of rows) {
    const key = id(row.attemptId)
    if (key && row.event === 'impression') {
      if (id(row.slateId)) slates.set(String(row.slateId), key)
      if (id(row.exposureId)) exposures.set(String(row.exposureId), key)
    }
  }
  let previous: string | null = null
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i]!
    if (row.event === 'opportunity') { opportunity = row; continue }
    let key = id(row.attemptId) ?? exposures.get(id(row.exposureId) ?? '') ?? slates.get(id(row.slateId) ?? '')
    if (!key && row.event === 'manual-request') {
      const next = rows[i + 1]
      if (next?.event === 'model-attempt' && next.trigger === 'manual') key = id(next.attemptId) ?? undefined
      else key = previous ?? undefined
    }
    // A legacy display without its owning request is deliberately kept apart.
    key ??= 'legacy:' + (id(row.slateId) ?? 'unknown')
    if (row.event === 'model-attempt' || terminal(row)) previous = key
    keys.set(row, key)
  }
  for (const [row, key] of keys) {
    if (!attempts.has(key)) attempts.set(key, opportunity ? [opportunity] : [])
    attempts.get(key)!.push(row)
  }
  return attempts.size ? [...attempts.values()] : [rows]
}

// For older records fall back to the first trace event, excluding feedback
// which may arrive long after the request or survive on its own.
export function requestTime(rows: StoredRow[]) {
  return stageTime(rows.find(row=>row.event==='model-attempt')?.ts)
    ?? stageTime(rows.find(row=>row.event==='manual-request')?.ts)
    ?? stageTime(rows.findLast(terminal)?.ts)
    ?? stageTime(rows.find(row=>typeof row.event==='string' && !userEvents.has(row.event))?.ts)
}

// A gate is useful for inspecting a specific turn, but it is not a new
// prediction. Never let an automatic check replace a real manual request.
export function manualOnly(rows: StoredRow[]) {
  return rows.length>0 && rows.every(row=>row.event==='opportunity' && row.gateReason==='manual-only')
}

export function liveTurn(turns: TraceTurn[]) {
  const latest=turns.at(-1)
  if (latest?.attempts.every(manualOnly)) {
    const requested=turns.findLastIndex(turn=>turn.attempts.some(rows=>rows.some(row=>
      row.event==='manual-request' || row.event==='model-attempt' || terminal(row) || row.event==='impression')))
    if (requested>=0) return requested
  }
  return turns.length-1
}

// A send is recorded only after admission of a new user message. Keep the
// originating request and the following turn separate, even when linked.
export function sentTurnLink(turns: TraceTurn[], index:number, attempt:number) {
  const current=turns[index]!
  const rows=current.attempts[attempt]!
  const back=manualOnly(rows)
  if (!back && !rows.some(r=>r.event==='send')) return
  const other=turns.findIndex(t=>t.turn===current.turn+(back?-1:1))
  if (other<0) return
  const destination=back ? current : turns[other]!
  if (!destination.attempts.every(manualOnly)) return
  const target=destination.attempts.at(-1)!
  const checked=stageTime(target[0]?.ts)
  if (checked===null) return
  const source=back ? turns[other]! : current
  const origin=source.attempts.findLastIndex(items=>items.some(row=>row.event==='send') &&
    traceDetails(items).linkedActions.some(row=>row.event==='send' && id(row.exposureId) &&
      (stageTime(row.ts) ?? Infinity)<=checked))
  if (origin<0 || (!back && origin!==attempt)) return
  return {back,index:other,turn:turns[other]!.turn,attempt:back ? origin : undefined}
}

export function sessionTrace(rows: StoredRow[], sessionId: string): TraceTurn[] {
  if (!sessionId) return []
  const groups = new Map<number, Map<string, StoredRow[]>>()
  const prefix = sessionId + ':turn:'
  for (const row of rows) {
    if (row.sessionId !== sessionId || !id(row.event)) continue
    const turnKey = id(row.turnKey)
    if (turnKey && !turnKey.startsWith(prefix)) continue
    const projection = id(row.opportunityId)
    const number = turnKey ? Number(turnKey.slice(prefix.length)) : stageTime(row.turn)
      || (projection?.startsWith(sessionId + ':') ? Number(projection.slice(sessionId.length + 1).split(':')[0]) : 0)
    if (!Number.isSafeInteger(number) || number < 1) continue
    if (!groups.has(number)) groups.set(number, new Map())
    const turn = groups.get(number)!
    const key = projection ?? ''
    if (!turn.has(key)) turn.set(key, [])
    turn.get(key)!.push(row)
  }
  // Sort once when the ledger changes. A retry can move an old turn to
  // the front of the ribbon, but later feedback on a draft must not.
  const ordered = [...groups].map(([turn, entries]) => {
    const attempts = [...entries.values()].flatMap(groupAttempts)
    // A request on projection A can arrive after a check on projection B.
    // The map preserves the first appearance of each projection, not retries.
    if (entries.size>1) attempts.sort((a,b)=>Number(manualOnly(b))-Number(manualOnly(a))
      || (requestTime(a) ?? -1)-(requestTime(b) ?? -1))
    const hasRequest=entries.size>1 && !manualOnly(attempts.at(-1)!)
    let latest = -1
    for (const attempt of attempts) {
      if (hasRequest && manualOnly(attempt)) continue
      const time = requestTime(attempt)
      if (time !== null) latest = Math.max(latest,time)
    }
    return {item:{turn,attempts}, latest}
  })
  return ordered.sort((a,b)=>a.latest-b.latest || a.item.turn-b.item.turn).map(({item})=>item)
}

export function elapsed(end: unknown, start: unknown) {
  const a = stageTime(end), b = stageTime(start)
  return a !== null && b !== null && a >= b ? a - b : null
}

// All values are relative to the same host clock. Do not combine with
// timestamps on the client, or add cumulative stage values together.
export function hostPhases(row: StoredRow) {
  const h = stageTime(row.modelLatencyMs), p = stageTime(row.prepareMs)
  const f = stageTime(row.firstTextMs), c = stageTime(row.firstCandidateMs)
  if (row.event !== 'model-call' || row.cached || row.billingUnknown || !h || p === null || f === null || p + f > h) return []
  if (c === null) return [p, f, h - p - f]
  return c >= p + f && c <= h ? [p, f, c - p - f, h - c] : []
}

function uniqueBy(rows: StoredRow[], field: 'exposureId' | 'candidateId') {
  const seen = new Set<string>()
  return rows.filter(row => {
    const key = id(row[field])
    if (!key) return true
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

// A timeline entry describes what happened. Attributing it to this request
// also requires a matching impression, even if the attempt ID is present.
export function feedbackState(row: StoredRow) {
  if (row.event==='impression') return 'shown'
  if (row.event==='send') return row.edited===true ? 'edited-send' : row.edited===false ? 'verbatim' : 'send'
  return typeof row.event==='string' && userEvents.has(row.event) ? row.event : 'unknown'
}

function linkFeedback(views: StoredRow[], actions: StoredRow[]) {
  const matchedViews = new Map<StoredRow,StoredRow>()
  if (!views.length || !actions.length) return { matchedViews, linkedActions: [] as StoredRow[] }
  // Completely unkeyed legacy traces can establish activity on an attempt
  // but cannot identify any particular draft or display.
  const keyed = (row:StoredRow) => row.exposureId || row.candidateId || row.slateId || row.cueId
  if (!views.some(keyed) && !actions.some(keyed)) return { matchedViews, linkedActions: actions }
  const exposures = new Map<string,StoredRow>()
  const candidates = new Map<string,StoredRow>()
  for (const view of views) {
    const exposure = id(view.exposureId), candidate = id(view.candidateId)
    if (exposure) exposures.set(exposure,view)
    if (candidate && !candidates.has(candidate)) candidates.set(candidate,view)
  }
  for (const action of actions) {
    const exposure = id(action.exposureId), candidate = id(action.candidateId)
    // An unknown exposure must never fall back to a familiar candidate.
    const view = exposure ? exposures.get(exposure) : candidate && candidates.get(candidate)
    if (!view || (view.candidateId && action.candidateId && view.candidateId!==action.candidateId)
      || (view.slateId && action.slateId && view.slateId!==action.slateId)
      || (view.cueId && action.cueId && view.cueId!==action.cueId)) continue
    matchedViews.set(action,view)
  }
  return { matchedViews, linkedActions: [...matchedViews.keys()] }
}

export function traceDetails(rows: StoredRow[]) {
  const entry = rows.find(row => row.event === 'opportunity')
  const attempt = rows.find(row => row.event === 'model-attempt')
  const call = rows.findLast(terminal)
  const clicks = rows.filter(row => row.event === 'manual-request')
  const click = clicks[0]
  const views = uniqueBy(rows.filter(row => row.event === 'impression'), 'exposureId')
  const candidates = uniqueBy(views, 'candidateId')
  const shown = views[0]
  const actions = rows.filter(row => typeof row.event === 'string' && userEvents.has(row.event))
  const { matchedViews, linkedActions } = linkFeedback(views,actions)
  const last = actions.at(-1)
  const manual = (attempt ?? call ?? click ?? shown)?.trigger === 'manual'
  const outcome = knownOutcome(call?.modelOutcome) ? call.modelOutcome : null
  const reason = !attempt && !call && !click && !shown ? entry?.gateReason : null
  const state = last ? last===linkedActions.at(-1) ? feedbackState(last) : 'unresolved'
    : shown ? 'shown' : call?.selection === 'withheld' ? 'withheld'
    : outcome ?? (reason ? 'skipped' : 'unknown')
  const source = manual ? click?.ts : entry?.endedAt
  const turnDelay = !manual && shown?.delivery === 'live' ? stageTime(shown.turnDisplayMs) : null
  const approx = manual && shown && id(click?.slateId) && click?.slateId === shown.slateId
    ? elapsed(shown.ts, click?.ts) : null
  const display = turnDelay ?? approx ?? (shown?.delivery === 'live' ? stageTime(shown.firstDisplayMs) : null)
  const usage = tokenUsage(call?.usage)
  const sum = Object.values(usage).reduce((n,v) => n + v,0)
  const total = call?.event === 'model-call' && !call.cached && !call.billingUnknown && Object.keys(usage).length === 4
    && Number.isSafeInteger(sum) && sum > 0 ? sum : null
  const cached = call?.cached === true
  const localGate = !cached && !call?.billingUnknown && call?.event==='model-result' && call.assessment==='waiting_user'
    && outcome==='abstained' && (call.localGate==='collecting' || call.localGate==='material') ? call.localGate : undefined
  const valid = stageTime(call?.validatedCount)
  const count = valid !== null && valid <= 3 ? valid : null
  // The host uses the same outcome for both kinds of silence. Only an
  // explicit local gate establishes that inference never ran.
  return { state:localGate && state==='abstained' ? 'local-wait' : state,
    entry, attempt, call, click, clicks, views, candidates, shown, actions, linkedActions, matchedViews, last, manual, outcome, reason, source,
    display, approx, turnDelay, total, usage, cached, localGate, count, phases: call ? hostPhases(call) : [] }
}

export type TraceDetails = ReturnType<typeof traceDetails>
