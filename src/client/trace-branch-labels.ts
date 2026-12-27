import type { DecisionFrame, Direction, DirectionSlot, PromptRoute, RankingReason, Signal } from '../host/decision-trace.js'
import { REJECTION_LABELS } from './store.js'
import { caption } from './trace-labels.js'
import { protocol as messages } from './catalogs.js'
import type { Language, Localized } from './messages.js'

export function traceBuild(value:unknown) {
  return typeof value==='string' && /^\d{1,4}\.\d{1,4}\.\d{1,4}(?:-(?:beta|rc)\.\d{1,4})?$/u.test(value) ? value : '—'
}

export const actionLabels = messages.group('actionLabels') satisfies Record<Direction, Localized>
export const variantLabels = messages.group('variantLabels') satisfies Record<PromptRoute['variant'], Localized>
export const routeLabels = messages.group('routeLabels') satisfies Record<PromptRoute['route'], Localized>
export const signalLabels = messages.group('signalLabels') satisfies Record<Signal, Localized>
export const rankingLabels = messages.group('rankingLabels') satisfies Record<RankingReason, Localized>
const stops = messages.group('stops') satisfies Record<NonNullable<DirectionSlot['stop']>, Localized>
const faults = messages.group('faults') satisfies Record<NonNullable<DecisionFrame['fault']>, Localized>
export function stopLabel(frame: DecisionFrame, slot: DirectionSlot | undefined, language: Language) {
  const tr = messages.t(language)
  if (frame.fault) return frame.issue ? caption('issues',frame.issue,language) : faults[frame.fault][language]
  if (slot?.reject) return slot.reject === 'confidence' && slot.confidence !== undefined && slot.confidence < 0.6
    ? tr('modelScoreBelow60')
    : REJECTION_LABELS[slot.reject][language] + tr('checkFailed')
  return slot?.stop ? stops[slot.stop][language] : ''
}
