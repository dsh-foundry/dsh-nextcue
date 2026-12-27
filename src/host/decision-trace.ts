/**
 * The observable part of protocol 2. This is a bounded receipt, never a
 * second decoder. Only the decision engine may accept a frame or a draft.
 * No output text, prompt fragments, IDs, or open-ended provider fields.
 */
import type { ActionScope, Assessment, EvidenceIssue, Rejection } from '../types.js'

const variants = ['automatic','editorial','manual','task','user','standard'] as const
const routes = ['stay','fixed','resume','sequence','flexible','open','manual','conditional'] as const
const signals = ['plan','revision','edit','aside','sequence','limit','series','code','explore','parallel','quiz'] as const
const actions = ['continue','correct','clarify','deepen','apply','verify','refine'] as const
const intents = ['continue-task','complete-deliverable','correct-result','clarify','explain-result','apply-result','verify-result','refine-result'] as const
const states = ['open','partial','conflict','complete','withdrawn','waiting_user','uncertain'] as const
const scopes = ['text','data','workspace','external'] as const
const issues = ['missing','clipped','task','current','source','prior','unexpected-prior'] as const
const roles = ['user','assistant','both','task'] as const
const forms = ['ranked','full','silent','unknown'] as const
const faults = ['format','intent','evidence','mixed','limit'] as const
const stops = ['stay','fixed','same','anchors','primary','duplicate','retracted','client','frame'] as const
const rejections = ['format','intent','reference','language','confidence','evidence','repeat','constraint','externalAction','personalFact'] as const
const ranking = ['manual','scope','none','single','same','low','gap','insufficient','margin','promoted','ineligible'] as const
const MAX_FRAMES = 4 // Three manual records plus the first excess record.

// The output belongs exclusively to the same one-shot inspection document
// as the prompt. Never attach this to DecisionTrace, the reusable receipt.
export const MAX_OUTPUT_CHARS = 16_000
export const frameChecks = ['json','fields','intent','citation','options','batch'] as const
export const slotChecks = ['shape','references','language','score','anchor','repeat','content','personal','constraints','permission','dedupe'] as const
export const checkRules = [
  'syntax','keys','blank','spacing','controls','length','link','reference','range','threshold',
  'credential','command','consent','personalFact','noTests','noTools','readOnly','noBooking','noFormula',
  'noCommit','noPublish','unclearDelivery','delivery','authorization','destination',
] as const
export type CheckRule = typeof checkRules[number]
export interface SlotChecks {
  passed: (typeof slotChecks[number])[]
  rule?: CheckRule
  duplicateOf?: number
  /** UTF-16 range of the exact match that stopped the candidate. */
  hit?: [number,number]
  /** Exact fragment of the latest user turn matched by a sequencing gate. */
  instruction?: string
}
export interface OutputFrame {
  start: number
  end: number
  passed: (typeof frameChecks[number])[]
  rule?: CheckRule
  slots: SlotChecks[]
}
export interface OutputTrace {
  text: string
  complete: boolean
  truncated?: true
  threshold: number
  frames: OutputFrame[]
}

export type Signal = typeof signals[number]
export type Direction = typeof actions[number]
export type RankingReason = typeof ranking[number]
export interface PromptRoute {
  variant: typeof variants[number]
  route: typeof routes[number]
  signals: Signal[]
  sources?: Partial<Record<Signal, string[]>>
}
export interface DirectionSlot {
  action?: Direction
  confidence?: number
  /** A stopped slot has no delivered rank. A rejected slot names its actual validator. */
  stop?: typeof stops[number]
  reject?: Rejection
  intent?: typeof intents[number]
  role?: typeof roles[number]
  rank?: number
  final?: number
  score?: number
}
export interface DecisionFrame {
  form: typeof forms[number]
  elapsedMs: number
  state?: Assessment
  scope?: ActionScope
  need?: string
  fault?: typeof faults[number]
  issue?: EvidenceIssue
  slots: DirectionSlot[]
}
export interface DecisionTrace {
  version: 1
  prompt: PromptRoute
  frames: DecisionFrame[]
  truncated?: true
  ranking?: RankingReason
}

function member<T extends string>(value: unknown, set: readonly T[]): value is T {
  return typeof value === 'string' && set.includes(value as T)
}
function object(value: unknown): value is Record<string,unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}
function fraction(value: unknown): value is number {
  return typeof value === 'number' && value >= 0 && value <= 1
}
function rank(value: unknown): value is number {
  return value === 1 || value === 2 || value === 3
}
function need(value: unknown): value is string {
  return typeof value === 'string' && /^(?:latest|[UT][1-9]\d?)$/u.test(value)
}
function turnId(value:unknown):value is string {
  return typeof value==='string' && /^[UA](?:[1-9]|1[0-2])$/u.test(value)
}

/** Numbering refers to the exact request window, never a global turn ID. */
export function recordSignal(prompt:PromptRoute, key:Signal, sources?:readonly string[]) {
  if (!sources?.length) return
  const turns = [...new Set(sources.filter(turnId))]
  if (!turns.length) return
  if (!prompt.signals.includes(key)) prompt.signals.push(key)
  prompt.sources ??= {}
  prompt.sources[key] = turns
}
function proposed(action: unknown, confidence: unknown): DirectionSlot {
  return {
    ...(member(action,actions) && { action }),
    ...(fraction(confidence) && { confidence: Math.round(confidence * 10000) / 10000 }),
  }
}

// Snapshot the positions *before* the decoder removes shared-purpose or
// out-of-order alternatives. Unknown codes are never copied, even on failure.
export function observeFrame(trace: DecisionTrace, raw: unknown, elapsedMs: number) {
  if (trace.frames.length >= MAX_FRAMES) {
    trace.truncated = true
    return
  }
  const frame: DecisionFrame = { form:'unknown', elapsedMs, slots:[] }
  trace.frames.push(frame)
  if (!object(raw)) return frame
  if (member(raw.state,states)) frame.state = raw.state
  if (member(raw.scope,scopes)) frame.scope = raw.scope
  if (need(raw.need)) frame.need = raw.need
  const tuple = (value: unknown) => Array.isArray(value) ? proposed(value[0],value[1]) : {}
  if ('first' in raw) {
    frame.form = 'ranked'
    frame.slots.push(tuple(raw.first))
    if ('alt' in raw) frame.slots.push(tuple(raw.alt))
  } else if (raw.decision === 'silent') frame.form = 'silent'
  else if ('decision' in raw) {
    frame.form = 'full'
    frame.slots.push(proposed(raw.decision,raw.confidence))
    if (Array.isArray(raw.alternatives)) {
      for (const option of raw.alternatives.slice(0,2)) frame.slots.push(tuple(option))
      if (raw.alternatives.length > 2) trace.truncated = true
    }
  }
  return frame
}

export function recordPass(slot: DirectionSlot, position: number, intent: string, role?: string) {
  slot.rank = position
  if (member(intent,intents)) slot.intent = intent
  if (member(role,roles)) slot.role = role
}

// Rebuild an allowlisted, size-limited copy at both client boundaries. A
// ledger from another build is untrusted. Never spread an input object.
export function readDecisionTrace(raw: unknown): DecisionTrace | undefined {
  if (!object(raw) || raw.version !== 1 || !object(raw.prompt) || !Array.isArray(raw.frames) || raw.frames.length > MAX_FRAMES) return
  const { variant,route,signals: tags } = raw.prompt
  if (!member(variant,variants) || !member(route,routes) || !Array.isArray(tags) || tags.length > signals.length) return
  const prompt: PromptRoute = { variant,route,signals:[...new Set(tags.filter((s):s is Signal => member(s,signals)))] }
  if (object(raw.prompt.sources)) for (const key of prompt.signals) {
    const refs = raw.prompt.sources[key]
    if (Array.isArray(refs) && refs.length<=12) recordSignal(prompt,key,refs)
  }
  const trace: DecisionTrace = { version:1, prompt, frames:[] }
  if (raw.truncated === true) trace.truncated = true
  if (member(raw.ranking,ranking)) trace.ranking = raw.ranking
  const ranks = new Set<number>(), finals = new Set<number>()
  for (const row of raw.frames) {
    if (!object(row) || !member(row.form,forms) || !Array.isArray(row.slots) || row.slots.length > 3 ||
      typeof row.elapsedMs !== 'number' || !Number.isSafeInteger(row.elapsedMs) || row.elapsedMs < 0 || row.elapsedMs > 86_400_000) return
    const frame: DecisionFrame = { form:row.form, elapsedMs:row.elapsedMs, slots:[] }
    if (member(row.state,states)) frame.state = row.state
    if (member(row.scope,scopes)) frame.scope = row.scope
    if (need(row.need)) frame.need = row.need
    if (member(row.fault,faults)) frame.fault = row.fault
    if (frame.fault === 'evidence' && member(row.issue,issues)) frame.issue = row.issue
    for (const item of row.slots) {
      if (!object(item)) return
      const slot = proposed(item.action,item.confidence)
      if (frame.fault) slot.stop = 'frame'
      else if (member(item.stop,stops)) slot.stop = item.stop
      else if (member(item.reject,rejections)) slot.reject = item.reject
      else if (slot.action && rank(item.rank) && member(item.intent,intents)) {
        if (ranks.has(item.rank)) return
        ranks.add(item.rank)
        slot.rank = item.rank
        slot.intent = item.intent
        if (member(item.role,roles)) slot.role = item.role
        if (rank(item.final)) {
          if (finals.has(item.final)) return
          finals.add(item.final)
          slot.final = item.final
          if (fraction(item.score)) slot.score = Math.round(item.score * 10000) / 10000
        }
      } else return
      frame.slots.push(slot)
    }
    trace.frames.push(frame)
  }
  return trace
}
