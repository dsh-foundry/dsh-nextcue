import type { NextCue, PollResult, Trigger } from '../types.js'
import type { IntentFeedback } from './feedback.js'
import type { RankingReason } from '../host/decision-trace.js'

export interface RankingObservation {
  reason: RankingReason
  /** Scores actually evaluated, in validation order. */
  scores: number[]
}

// Compare only already-validated alternatives in a single open verdict.
// A self-reported confidence is not a measured probability. Use it as a
// prior with four observations of weight, discounted by local outcomes.
const PRIOR = 4
const MIN_EVENTS = 3
const MAX_GAP = 0.10
const TIE_MARGIN = 0.02

function estimate(cue: NextCue, history: ReadonlyMap<string, IntentFeedback>) {
  const events = history.get(cue.intent)
  const raw = cue.confidence
  const unchanged = { score: raw, preferred: false, quiet: false }
  if (!events) return unchanged
  const { verbatim, edited, dismissed, undone } = events
  const rejected = dismissed + undone
  const total = verbatim + edited + rejected
  if (total < MIN_EVENTS) return unchanged
  // Sent after editing is evidence for the direction but not the wording.
  // A mere edit, an ignored suggestion or typing through is not a vote.
  const score = (PRIOR * raw + verbatim + edited * 0.5) / (PRIOR + total)
  return {
    score,
    preferred: verbatim >= MIN_EVENTS && verbatim > rejected,
    quiet: rejected >= MIN_EVENTS && rejected > verbatim + edited && score < 0.60,
  }
}

export function canPersonalize(result: PollResult, trigger: Trigger) {
  return trigger === 'auto' && result.assessment === 'open'
    && (result.actionScope === 'text' || result.actionScope === 'data')
}

// The host returns one ranked envelope per automatic request. Never reorder
// manual NDJSON records: each may cite a different need or action scope.
export function personalize(cues: NextCue[], history: ReadonlyMap<string, IntentFeedback>,
  observe?: (observation: RankingObservation) => void) {
  const first = cues[0]
  const other = cues[1]
  if (!first || history.size === 0 || cues.length > 2 ||
      cues.some(c => !Number.isFinite(c.confidence) || c.confidence < 0.60 || c.confidence > 1)) {
    observe?.({ reason: history.size === 0 ? 'none' : 'ineligible', scores:[] })
    return { cues, withholdAuto: false }
  }
  const initial = estimate(first, history)
  if (other && other.intent !== first.intent && other.confidence >= 0.70
      && Math.abs(first.confidence - other.confidence) <= MAX_GAP + Number.EPSILON) {
    const alternate = estimate(other, history)
    if (alternate.preferred && !alternate.quiet && alternate.score > initial.score + TIE_MARGIN) {
      observe?.({ reason:'promoted', scores:[initial.score,alternate.score] })
      return { cues: [other, first], withholdAuto: false }
    }
    observe?.({ reason:alternate.preferred && !alternate.quiet ? 'margin' : 'insufficient', scores:[initial.score,alternate.score] })
  } else {
    observe?.({ reason:!other ? 'single' : other.intent === first.intent ? 'same' : other.confidence < 0.70 ? 'low' : 'gap',
      scores:[initial.score] })
  }
  // Keep the original envelope available on a deliberate manual click.
  return { cues, withholdAuto: initial.quiet }
}
