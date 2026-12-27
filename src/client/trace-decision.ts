import type { NextCue, PollResult, Trigger } from '../types.js'
import { readDecisionTrace } from '../host/decision-trace.js'
import type { RankingObservation } from './ranking.js'
import { impressionFacts } from './trace-examples.js'

// Join host order, validated client order and the final slate once. Future
// feedback and changed settings must never rerank a historical trace.
export function resolveDecisionTrace(value: Partial<PollResult>, cues: readonly NextCue[], trigger: Trigger,
  observation?: RankingObservation) {
  const trace = readDecisionTrace(value.decisionTrace)
  if (!trace) return
  delete trace.ranking
  if (cues.length) trace.ranking = observation?.reason ?? (trigger === 'manual' ? 'manual' : 'scope')
  for (const frame of trace.frames) {
    for (const slot of frame.slots) {
      if (!slot.rank) continue
      const host = value.suggestions?.[slot.rank-1]
      const index = cues.findIndex(item => item.id === host?.id && item.intent === slot.intent)
      const cue = cues[index]
      const rank = cue && impressionFacts(cue).validatedRank
      delete slot.score
      if (!rank) {
        slot.stop = 'client'
        delete slot.rank
        delete slot.final
        delete slot.intent
        delete slot.role
        continue
      }
      slot.rank = rank
      slot.final = index + 1
      const score = observation?.scores[rank-1]
      if (score !== undefined) slot.score = score
    }
  }
  return trace
}
