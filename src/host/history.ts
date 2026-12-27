import type { ContextReceipt } from '../types.js'
import { containsCredential } from './preferences.js'

/** Only visible dialogue can be used as model evidence or cache prefix. */
export interface Dialogue {
  role: 'user' | 'assistant'
  text: string
}

interface TextBlock {
  type: 'text'
  text: string
}

interface VisibleMessage {
  role: Dialogue['role']
  content: TextBlock[]
}

function isTextBlock(value: unknown): value is TextBlock {
  return typeof value === 'object' && value !== null
    && 'type' in value && value.type === 'text' && 'text' in value && typeof value.text === 'string'
}

function visibleRole(message: unknown) {
  if (typeof message !== 'object' || message === null || !('role' in message)) return null
  if (message.role === 'assistant') return 'assistant'
  if (message.role !== 'user') return null
  const source = 'source' in message ? message.source : undefined
  return source === undefined || (typeof source === 'object' && source !== null && 'kind' in source && source.kind === 'user')
    ? 'user' : null
}

export function isVisibleMessage(message: unknown): message is VisibleMessage {
  return visibleRole(message) !== null && typeof message === 'object' && message !== null && 'content' in message
    && Array.isArray(message.content) && message.content.length > 0 && message.content.every(isTextBlock)
}

/** The trace may explain omissions, but must never copy an excluded
 * message, a dynamic tool name, an attachment or hidden reasoning. */
export function historyOmissions(history:readonly unknown[], included:number):ContextReceipt['omitted'] {
  const counts={system:0,runtime:0,tools:0,other:0,dialogue:0,mixed:0}
  for (const message of history) {
    if (visibleRole(message)) {
      counts.dialogue++
      if (!isVisibleMessage(message)) counts.mixed++
      continue
    }
    if (typeof message!=='object' || message===null) { counts.other++; continue }
    const role='role' in message ? message.role : undefined
    const source='source' in message ? message.source : undefined
    const kind=source && typeof source==='object' && 'kind' in source ? source.kind : undefined
    if (role==='system' || kind==='agent-instructions' || kind==='skill-catalog') counts.system++
    else if (role==='tool' || role==='toolResult' || role==='tool_result') counts.tools++
    else if (kind==='runtime-context' || kind==='time-context') counts.runtime++
    else counts.other++
  }
  counts.dialogue=Math.max(0,counts.dialogue-included)
  return counts
}

const MAX_COMPACT_CHARS = 10000
// Preserve some context from each prior user even when the latest turn
// is very long. At most ten such messages precede a request/answer pair.
const PRIOR_REQUEST_RESERVE = 180

export interface Coverage {
  clippedAnswer: boolean
  clippedRequest: boolean
  missingUserText?: boolean
  credential?: boolean
  // Positions only. Neither original text nor evidence metadata travels
  // with the rendered dialogue or needs to survive in the result cache.
  cuts?: { current: number | undefined, users: (number | undefined)[] }
}

function messageText(message: unknown) {
  if (message === null || typeof message !== 'object' || !('content' in message) || !Array.isArray(message.content)) return ''
  const blocks = message.content.filter(isTextBlock)
  return blocks.map(block => block.text).join('\n')
}

const GAP = '\n…\n'
type Excerpt = Dialogue & { cut?: number }

function excerpt(message: Excerpt, max: number): Excerpt {
  // Long answers typically put the conclusion and remaining work at the end.
  const { role, text } = message
  if (text.length <= max) return message
  const head = Math.floor((max - GAP.length) / 3)
  const tail = text.length - (max - GAP.length - head)
  // Avoid introducing synthetic replacement characters at emoji boundaries.
  const left = text.slice(0, Math.min(head, message.cut ?? head)).replace(/[\ud800-\udbff]$/u, '')
  const right = text.slice(Math.max(tail, message.cut === undefined ? 0 : message.cut + GAP.length)).replace(/^[\udc00-\udfff]/u, '')
  return { role, text: (left + GAP + right).toWellFormed(), cut: left.length }
}

function hasVisibleText({ text, cut }: Excerpt) {
  return cut === undefined ? !!text.trim()
    : !!(text.slice(0, cut).trim() || text.slice(cut + GAP.length).trim())
}

function windowed(history: readonly unknown[], currentTurnMax: number, coverage?: Coverage) {
  const messages: Excerpt[] = []
  let currentTurn = true
  for (let index = history.length - 1; index >= 0; index -= 1) {
    const message = history[index]
    const role = visibleRole(message)
    if (!role) continue
    const human = role === 'user'
    // Reserve one slot for the actual user request even after many tool steps.
    if (messages.length >= 12) {
      if (!coverage || coverage.clippedRequest) break
      if (human) {
        coverage.clippedRequest = true
        break
      }
      continue
    }
    if (currentTurn && !human && messages.length === 11) {
      if (coverage) coverage.clippedAnswer = true
      continue
    }
    const full = messageText(message)
    // Scan only the visible window, before either clipping pass. A cut
    // between a credential label and its value can leave the value exposed.
    if (coverage && containsCredential(full)) coverage.credential = true
    const item = excerpt({ role, text: full }, currentTurn ? currentTurnMax : 4000)
    if (coverage && item.cut !== undefined) {
      if (human) coverage.clippedRequest = true
      else if (currentTurn) coverage.clippedAnswer = true
    }
    const visible = hasVisibleText(item)
    if (human && !visible) {
      // An attachment-only turn is a boundary. A previous user cannot
      // become the latest request, or supply consent across the gap.
      if (coverage) {
        coverage.clippedRequest = true
        if (currentTurn) coverage.missingUserText = true
      }
      if (currentTurn) return []
      // Replies to the omitted attachment belong to the hidden turn too.
      return messages.slice(messages.findIndex(item => item.role === 'user'))
    }
    if (visible) messages.unshift(item)
    if (human) currentTurn = false
  }
  return messages
}

function dialogue(messages: Excerpt[], coverage?: Coverage): Dialogue[] {
  if (coverage && messages.some(item => item.cut !== undefined)) {
    coverage.cuts = {
      current: messages.at(-1)?.cut,
      users: messages.filter(item => item.role === 'user').map(item => item.cut),
    }
  }
  return messages.map(({ role, text }) => ({ role, text }))
}

/** A synthetic ellipsis and the text on either side are not one quote.
 * A literal ellipsis in an intact passage is ordinary user data. */
export function contiguousQuote(quote: string, text: string, cut?: number) {
  return cut === undefined || text.slice(0, cut).includes(quote) || text.slice(cut + GAP.length).includes(quote)
}

export function visibleHistory(history: readonly unknown[], currentTurnMax = 4000, coverage?: Coverage) {
  return dialogue(windowed(history, currentTurnMax, coverage), coverage)
}

export function compactHistory(history: readonly unknown[], coverage?: Coverage) {
  // A per-message cap on the current exchange would flag missing content
  // even when the complete answer and its request fit the compact budget.
  const recent = windowed(history, MAX_COMPACT_CHARS, coverage)
  if (recent.reduce((sum, item) => sum + item.text.length, 0) <= MAX_COMPACT_CHARS) return dialogue(recent, coverage)

  // Share space between the latest request and final answer. The shorter
  // one can give up its unused share to the longer one, without a single
  // oversized request squeezing out its answer (or vice versa).
  const newestUser = recent.findLastIndex(item => item.role === 'user')
  const quotas = recent.map(() => 0)
  let remaining = MAX_COMPACT_CHARS
  function reserve(index: number, available = remaining) {
    const item = recent[index]
    if (!item) return
    const size = Math.min(available, item.text.length)
    if (size < 16 && size < item.text.length) return
    quotas[index] = size
    remaining -= size
  }
  const earlier = recent.map((_, index) => index)
    .filter(index => index < newestUser && recent[index]?.role === 'user')
    .sort((a, b) => recent[a]!.text.length - recent[b]!.text.length)
  const priorReserve = earlier.reduce((n, i) => n + Math.min(recent[i]!.text.length, PRIOR_REQUEST_RESERVE), 0)
  const last = recent.length - 1
  if (newestUser >= 0 && newestUser !== last) {
    const budget = remaining - priorReserve
    reserve(newestUser, Math.max(Math.floor(budget / 2), budget - recent[last]!.text.length))
  }
  reserve(last, remaining - priorReserve)
  for (const [i, index] of earlier.entries()) reserve(index, Math.floor(remaining / (earlier.length - i)))
  for (let i = recent.length - 2; i >= 0 && remaining > 0; i--) {
    if (recent[i]?.role === 'assistant') reserve(i)
  }
  const compact: Excerpt[] = []
  for (let index = recent.length - 1; index >= 0; index--) {
    const item = recent[index]!
    const quota = quotas[index]!
    if (coverage && quota < item.text.length) {
      if (item.role === 'user') coverage.clippedRequest = true
      else if (index > newestUser) coverage.clippedAnswer = true
    }
    if (!quota) continue
    const part = excerpt(item, quota)
    // The second cut can remove the last real words of a padded request.
    // Keep the same boundary as an attachment-only message in windowed().
    if (part.role === 'user' && !hasVisibleText(part)) {
      if (index === newestUser) {
        if (coverage) coverage.missingUserText = true
        return []
      }
      return dialogue(compact.slice(compact.findIndex(row => row.role === 'user')), coverage)
    }
    compact.unshift(part)
  }
  return dialogue(compact, coverage)
}

// The current quote is mandatory. Only earlier user messages can supply
// additional constraints, never new permissions or reference targets.
export function dialogueForPrediction(dialogue: readonly Dialogue[]) {
  const lastUser = dialogue.findLastIndex(item => item.role === 'user')
  const start = lastUser < 0 ? Math.max(0, dialogue.length - 1) : lastUser
  return JSON.stringify({ earlier: dialogue.slice(0, start), latest: dialogue.slice(start) })
}
