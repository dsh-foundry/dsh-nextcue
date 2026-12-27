import type { Piece, Snapshot } from './trace-prompt.js'
import type { TraceDetails } from './trace.js'

// Billing describes the whole call. A cache read/write is still input,
// whereas a reused result or a partial usage record has no measured total.
export function measuredInput(d: TraceDetails) {
  const n = d.total === null ? 0 : d.total - (d.usage.outputTokens ?? 0)
  return n > 0 ? n : undefined
}

// Local estimate for visible text only. UTF-8 weighting keeps CJK, emoji
// and mixed code distinct. Never reinterpret ledger character counts as tokens.
export function bytes(text: string) {
  let n = 0
  for (const c of text) {
    const code = c.codePointAt(0)!
    n += code < 128 ? 1 : code < 2048 ? 2 : code < 65536 ? 3 : 4
  }
  return n
}
export function estimatedSize(text: string) {
  return tokenLabel(Math.ceil(bytes(text)/4),true)
}
export function tokenLabel(n: number, estimated: boolean) {
  return (estimated ? '≈' : '') + n.toLocaleString('en-US') + ' Token'
}

// Round once, then assign spare tokens by largest remainder. This keeps
// every inspector, raw message and layer on the same integer partition.
function allocate(weights: number[], total: number) {
  const sum = weights.reduce((n,w) => n+w,0)
  if (sum===0) return weights.map((_,i)=>i===0?total:0)
  const exact = weights.map(w => w/sum*total)
  const result = exact.map(Math.floor)
  const spare = total - result.reduce((n,v) => n+v,0)
  const order = exact.map((v,i) => ({i, fraction:v-result[i]!})).sort((a,b) => b.fraction-a.fraction)
  if (spare>0) for (const {i} of order.slice(0,spare)) result[i]!++
  return result
}

export function promptTokens(snapshot: Snapshot, parts: Piece[], measured?: number) {
  const estimates = snapshot.messages.map(m => Math.ceil(bytes(m.text)/4)+8)
  const total = measured ?? estimates.reduce((n,v) => n+v,0)
  const messages = measured ? allocate(estimates,total) : estimates
  const sizes = new Map<Piece, number>()
  const result = {total, estimated:measured===undefined, messages, sizes}
  const unknown = () => { sizes.clear(); return result }
  let at = 0
  for (const [index,{text}] of snapshot.messages.entries()) {
    const start = at, weights: number[] = []
    let end = 0
    while (parts[at]?.message === index) {
      const part = parts[at++]!
      if (part.start !== end || part.end < end || part.end > text.length) return unknown()
      weights.push(bytes(text.slice(end,part.end)))
      end = part.end
    }
    // Preserve the raw view for unknown prompt formats, without guessed shares.
    if (end !== text.length || weights.length !== at-start || !weights.length) return unknown()
    const portions = allocate(weights,messages[index]!)
    for (const [i,n] of portions.entries()) sizes.set(parts[start+i]!,n)
  }
  return at===parts.length ? result : unknown()
}
export type PromptTokens = ReturnType<typeof promptTokens>
