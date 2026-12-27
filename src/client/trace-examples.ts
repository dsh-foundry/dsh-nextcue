import type { NextCue, NextCueEvent } from '../types.js'
import { DRAFT_LIMIT } from '../host/preferences.js'
import type { StoredRow } from './ledger-stats.js'
import { archivedExample } from './trace-archive.js'
import { isRecord } from './store.js'

// Bounded hot cache. Durable text is attached only to an archived impression,
// never to arbitrary rows restored from the localStorage ledger.
const MAX_EXAMPLES = 96
const MAX_AGE_MS = 15 * 60_000
interface Example {
  readonly text: string
  readonly expires: number
  readonly confidence?: number
}
const examples = new Map<string, Example>()
let ranks = new WeakMap<NextCue, number>()
let timer: ReturnType<typeof setTimeout> | undefined

// No draft text is copied here. A skipped or rejected candidate never gains
// an example. The key is the immutable cue before client personalization.
export function noteValidatedOrder(cues: readonly NextCue[]) {
  cues.forEach((cue, i) => ranks.set(cue, i + 1))
}

export function impressionFacts(cue: NextCue) {
  const rank = ranks.get(cue)
  const role = cue.evidence?.[0]?.matchedRole
  return {
    ...(rank && rank <= 3 ? { validatedRank: rank } : {}),
    ...(role === 'user' || role === 'assistant' || role === 'both' || role === 'task' ? { matchedRole: role } : {}),
  }
}

function exampleKey(row: StoredRow) {
  const { sessionId, turn, turnKey, opportunityId, attemptId, slateId, exposureId, candidateId, cueId,
    position, trigger, build, ts } = row
  if (row.event !== 'impression' || typeof turn !== 'number' || !Number.isSafeInteger(turn) || turn < 1
    || typeof position !== 'number' || !Number.isSafeInteger(position) || position < 0 || position > 2
    || (trigger !== 'manual' && trigger !== 'auto') || !Number.isSafeInteger(ts)
    || ![sessionId, opportunityId, attemptId, slateId, exposureId, candidateId, cueId, build]
      .every(value => typeof value === 'string' && value.length > 0)
    || turnKey !== `${sessionId}:turn:${turn}`) return null
  return JSON.stringify([sessionId, turn, turnKey, opportunityId, attemptId, slateId, exposureId, candidateId,
    cueId, position, trigger, build, ts])
}

// Expire retained text even if the sidebar is never opened. Use one timer
// for the bounded cache, not a closure over each model response.
function scheduleExpiry() {
  if (timer !== undefined) clearTimeout(timer)
  timer = undefined
  const now = Date.now()
  let first = Infinity
  for (const [key, example] of examples) {
    if (example.expires <= now) examples.delete(key)
    else first = Math.min(first, example.expires)
  }
  if (first < Infinity) timer = setTimeout(scheduleExpiry, first - now)
}

export function clearExamples(sessionId?:string) {
  if (sessionId) {
    for (const key of examples.keys()) if (JSON.parse(key)[0]===sessionId) examples.delete(key)
    scheduleExpiry()
    return
  }
  if (timer !== undefined) clearTimeout(timer)
  timer = undefined
  examples.clear()
  ranks = new WeakMap()
}

export function rememberExample(row: NextCueEvent, cue: NextCue, text: string) {
  const key = exampleKey(row)
  if (!key || examples.has(key) || !text || text.length > DRAFT_LIMIT.en || cue.id !== row.cueId || cue.turn !== row.turn
    || (text !== cue.text.zh && text !== cue.text.en)) return
  const expires = Math.min(cue.createdAt + cue.ttlMs, row.ts + MAX_AGE_MS)
  if (!Number.isFinite(expires) || expires <= Date.now()) return
  const confidence = cue.confidence
  examples.set(key, Object.freeze({
    text, expires,
    ...(Number.isFinite(confidence) && confidence >= 0 && confidence <= 1 ? { confidence } : {}),
  }))
  scheduleExpiry()
  if (examples.size > MAX_EXAMPLES) {
    const first = examples.keys().next()
    if (!first.done) examples.delete(first.value)
  }
}

export function getExample(row: StoredRow): Example | undefined {
  const key = exampleKey(row)
  if (!key) return undefined
  const saved = archivedExample(row)
  if (isRecord(saved) && saved.key===key && typeof saved.text==='string' && saved.text &&
    saved.text.length<=DRAFT_LIMIT.en && Array.from(saved.text).length===row.draftChars) {
    const confidence=saved.confidence
    return {text:saved.text,expires:Infinity,
      ...(typeof confidence==='number' && confidence>=0 && confidence<=1 ? {confidence} : {})}
  }
  const example = examples.get(key)
  return example && Date.now() < example.expires ? example : undefined
}

export function exampleRecord(row:StoredRow) {
  const key=exampleKey(row)
  const value=key && examples.get(key)
  return value ? {key,text:value.text,confidence:value.confidence} : undefined
}
