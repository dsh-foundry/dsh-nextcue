import { DRAFT_LIMIT, INTENTS } from './preferences.js'
import type { Assessment, NextCue, Posture, Rejection } from '../types.js'
import type { DraftContext } from './safety.js'
import { safeDraft } from './safety.js'
import { MAX_OUTPUT_CHARS, type CheckRule, type SlotChecks } from './decision-trace.js'

type Reject = (reason: Rejection) => null
type Language = 'zh' | 'en'

interface ParsedCandidate {
  label: string
  text: string
  refs: string[]
  intent: string | null
  confidence: number
  basis: string | null
  anchor: string
}

interface DraftRequest extends DraftContext {
  protocol?: 1 | 2
  assessment?: Assessment
  id: string
  turn: number
  posture: Posture
  allowedRefs: readonly string[]
  language: Language
  currentDialogue: readonly { text: string, role?: string }[]
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function isSilent(value: unknown): value is Record<string, unknown> {
  return isRecord(value) && (value.silent === true || value.decision === 'silent')
}

const MAX_CANDIDATE_CHARS = 4000
export const MIN_CONFIDENCE = 0.60

// Map only the model’s self-reported basis to existing analytics labels.
const BASIS_INTENT = new Map([
  ['unfulfilled', 'complete-deliverable'], ['correction', 'correct-result'],
  ['explicit-next', 'continue-task'], ['clarification', 'clarify'],
  ['answer-gap', 'follow-up'], ['verification', 'verify-result'],
  ['refinement', 'refine-result'], ['deepen', 'explain-result'],
  ['application', 'follow-up'], ['planning', 'draft-plan'],
])

// The model chooses one decision. Translate it to the existing intent
// vocabulary only for preferences and reporting, never for drafting.
const DECISION_BASIS = new Map([
  ['continue', 'explicit-next'], ['correct', 'correction'], ['clarify', 'clarification'],
  ['deepen', 'deepen'], ['apply', 'application'], ['verify', 'verification'], ['refine', 'refinement'],
])
export const DRAFT_DECISIONS = [...DECISION_BASIS.keys()]
const DECISION_KEYS = new Set(['decision', 'confidence', 'current', 'prior', 'text'])

export function validConfidence(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1
}

function validQuote(quote: unknown, limit = 180): quote is string {
  return typeof quote === 'string' && quote.length > 0 && quote.length <= limit
    && quote.isWellFormed() && quote === quote.trim()
}

// A provider may echo the entire final message. Allow longer evidence
// only for an exact, full visible message. Never relax substring matching,
// silence metadata, earlier quotes, unrelated roles or legacy anchors.
function fullCurrent(quote: string, request?: DraftRequest) {
  return quote.length > 180 && validQuote(quote, 512) && request?.currentDialogue.some(
    message => (message.role === 'user' || message.role === 'assistant') && message.text.trim() === quote)
}

export function matchesQuote(quote: string, text: string) {
  if (!validQuote(quote)) return false
  const min = /\P{ASCII}/u.test(quote) ? 4 : 8
  return text.trim() === quote || (quote.length >= min && text.includes(quote))
}

// Require provenance within this request's visible history. Do not use
// assistant assertions, invisible turns, task metadata or accepted intents.
function validPrior(prior: unknown, current: string, request?: DraftRequest) {
  if (prior === undefined) return true
  if (!Array.isArray(prior) || prior.length > 2) return false
  const seen = new Set([current])
  let supplemental = false
  for (const quote of prior) {
    if (!validQuote(quote) || seen.has(quote)) return false
    seen.add(quote)
    if (request) {
      const users = request.userFacts
      const latest = request.currentUserText
      if (users.length < 2 || !latest || users.at(-1) !== latest) return false
      if (users.slice(0, -1).some(text => matchesQuote(quote, text))) continue

      // Some providers include a second, distinct part of the current user
      // request in prior. Verify it against that user, then discard it. It
      // cannot satisfy current, supply old context, or authorize an action.
      if (supplemental || current.includes(quote) || quote.includes(current) ||
        !matchesQuote(quote, latest)) return false
      supplemental = true
    }
  }
  return true
}

// isSilent also detects contradictory frames so they can retract staged
// drafts. Only a valid abstention may be counted or reused. Its optional
// metadata is discarded and never provides evidence or permission.
export function isValidSilence(value: unknown): boolean {
  if (!isSilent(value)) return false
  if (!('decision' in value)) return value.silent === true
  if (value.decision !== 'silent' || Object.keys(value).some(key => !DECISION_KEYS.has(key))) return false
  if ('text' in value && value.text !== '') return false
  if ('confidence' in value && !validConfidence(value.confidence)) return false
  if ('current' in value && !validQuote(value.current)) return false
  return !('prior' in value) || (validQuote(value.current) && validPrior(value.prior, value.current))
}

/** Extract exact references from what a person will actually see. */
export function textRefs(text: string) {
  if (typeof text !== 'string') return []
  const refs = new Set<string>()
  for (const match of text.matchAll(/#\d{1,8}(?!\d)|(?<![A-Za-z0-9_.])@[A-Za-z0-9_-]{2,32}/gu)) refs.add(match[0])
  // File-like names and paths are also concrete references. Ordinary words,
  // slash commands and sentence punctuation are deliberately excluded.
  for (const match of text.matchAll(/(?<![\w./:-])(?:[A-Za-z0-9_.-]+\/)+(?:[A-Za-z0-9_.-]+\.[A-Za-z][A-Za-z0-9]{0,9}|[A-Za-z_][A-Za-z0-9_-]*)(?![\w/-]|\.[\w./-])|(?<![\w./:-])[A-Za-z0-9_-]+\.(?:tsx?|jsx?|mjs|cjs|json|ya?ml|toml|mdx?|py|rs|go|java|kt|css|scss|html|vue|svelte|txt|sh|sql|xml)(?![\w/-]|\.[\w./-])/gu)) refs.add(match[0])
  return [...refs]
}

export function uniqueRefs(values: readonly string[]) {
  return [...new Set(values.filter(value => typeof value === 'string' && value.length <= 160))].slice(0, 64)
}

// Carry framing state across deltas. Never treat an inner object from an
// incomplete array, wrapper, or quoted example as an independent candidate.
// A complete top-level value is ready before the provider reports usage.
export function jsonFrames(emit: (frame: string) => void) {
  let buffer = ''
  let depth = 0
  let quoted = false
  let escaped = false
  let received = 0
  const flush = () => {
    if (buffer) emit(buffer)
    buffer = ''
  }
  return {
    push(delta: string) {
      received += delta.length
      if (received > MAX_OUTPUT_CHARS) return false
      for (const char of delta) {
        if (depth === 0) {
          if (!buffer && /\s/u.test(char)) continue
          if (buffer || (char !== '{' && char !== '[')) {
            // Fences and malformed non-JSON lines are handled separately.
            if (char === '\n') flush()
            else buffer += char
            continue
          }
        }
        buffer += char
        if (quoted) {
          if (escaped) escaped = false
          else if (char === '\\') escaped = true
          else if (char === '"') quoted = false
        } else if (char === '"') quoted = true
        else if (char === '{' || char === '[') {
          if (++depth > 16) return false
        }
        else if (char === '}' || char === ']') {
          if (--depth === 0) flush()
        }
      }
      return true
    },
    finish: flush,
  }
}

// Accept only explicit, unambiguous containers. No recursive search for
// suggestions in arbitrary model responses, and no inherited metadata.
export function candidateRecords(value: unknown): unknown[] {
  if (Array.isArray(value)) return value
  if (!isRecord(value) || value.silent === true) return [value]
  const keys = Object.keys(value).filter(key => key !== 'silent' || value.silent !== false)
  if (keys.length !== 1) return [value]
  const key = keys[0]
  if ((key === 'suggestions' || key === 'candidates') && Array.isArray(value[key])) return value[key]
  if (key === 'candidate' || key === 'suggestion') return [value[key]]
  return [value]
}

/** Parse one strict NDJSON candidate and check its displayed references. */
export function parseCandidate(
  line: unknown, allowedRefs: readonly string[], language: Language,
  reject: Reject = () => null, requireConfidence = false,
): ParsedCandidate | null {
  if (typeof line !== 'string' || line.length > MAX_CANDIDATE_CHARS) return reject('format')
  let value: unknown
  try {
    value = JSON.parse(line.trim())
  } catch {
    return reject('format')
  }
  return validateCandidate(value, allowedRefs, language, reject, requireConfidence)
}

// A pair of control labels can look like a path in a design discussion.
// Only omit that particular occurrence from reference extraction if both
// labels and the control type are explicitly paired in the current turn.
// Keep the original draft byte-for-byte, including in all safety checks.
function draftRefs(body: string, current: DraftRequest['currentDialogue']) {
  if (!current.length || !body.includes('/')) return textRefs(body)
  const controls = /(?<![\w./:-])([A-Z][A-Za-z]{1,25})\/([A-Z][A-Za-z]{1,25}) (buttons|tabs|keys)\b/gu
  return textRefs(body.replace(controls, (match, left: string, right: string, kind: string) => {
    if (left === right) return match
    // Capture groups above contain only ASCII letters.
    const pair = new RegExp('\\b' + left + ' (?:and|&) ' + right + ' ' + kind + '\\b', 'u')
    return current.some(message => pair.test(message.text)) ? ' ' : match
  }))
}

function validateCandidate(
  value: unknown, allowedRefs: readonly string[], language: Language, reject: Reject, requireConfidence: boolean,
  request?: DraftRequest, checks?: SlotChecks,
): ParsedCandidate | null {
  const fail = (reason: Rejection, rule: CheckRule) => {
    if (checks) checks.rule = rule
    return reject(reason)
  }
  if (!isRecord(value)
    || (value.silent !== undefined && value.silent !== false)) return reject('format')
  const structured = value.decision !== undefined
  if (structured) {
    if (Object.keys(value).some(key => !DECISION_KEYS.has(key))) return reject('format')
    if (typeof value.decision !== 'string' || !DECISION_BASIS.has(value.decision)) return reject('intent')
    if (typeof value.confidence !== 'number') return reject('confidence')
    if (typeof value.current !== 'string' || (!validQuote(value.current) && !fullCurrent(value.current, request))
      || !validPrior(value.prior, value.current, request)) return reject('evidence')
  } else if ('prior' in value || 'current' in value || 'evidence' in value) {
    // A malformed decision must never fall through to the legacy decoder.
    return reject('format')
  }
  if (typeof value.text !== 'string' || value.text.trim() === '') return fail('format','blank')
  // Never "fix" a suggestion. Even internal whitespace can be significant.
  const body = value.text
  if (body !== body.trim()) return fail('format','spacing')
  if (!body.isWellFormed() || /[\u200b\u2028-\u202e\u2066-\u2069\ufeff]/u.test(body)) return fail('format','controls')
  for (const char of body) {
    const code = char.charCodeAt(0)
    if (code < 32 || code === 127) return fail('format','controls')
  }
  // The adaptive target guides generation only. Keep a separate wire cap,
  // never truncate the text before checking references and restricted actions.
  const maxLength = request?.protocol === 2 ? DRAFT_LIMIT[language] : (language === 'zh' ? 160 : 360)
  if (body.length > maxLength) return fail('format','length')
  const label = typeof value.label === 'string' ? value.label.replace(/\s+/gu, ' ').trim() : ''
  if (label.length > 40) return reject('format')
  const category = typeof value.decision === 'string' ? DECISION_BASIS.get(value.decision) : value.basis
  const basis = typeof category === 'string' && BASIS_INTENT.has(category) ? category : null
  const intent = value.intent ?? (basis ? BASIS_INTENT.get(basis) : undefined)
  if (intent !== undefined && (typeof intent !== 'string' || !INTENTS.has(intent))) return reject('intent')
  checks?.passed.push('shape')
  const refs = value.refs === undefined ? [] : value.refs
  if (!Array.isArray(refs) || !refs.every(ref => typeof ref === 'string')) return reject('reference')
  // A link in an ordinary follow-up is a concrete reference too, even
  // without an external-action verb. Do not add URLs to stored cue refs.
  if (request && /https?:\/\//iu.test(body.normalize('NFKC'))) {
    const links = (text: string) => [...text.normalize('NFKC').matchAll(/https?:\/\/[^\s，。；！、"'<>]+/giu)]
      .map(m => m[0].replace(/[,.!?;]+$/u, ''))
    const visible = new Set(request.currentDialogue.flatMap(item => links(item.text)))
    if (links(body).some(link => !visible.has(link))) return fail('reference','link')
  }
  const actual = draftRefs(body, request?.currentDialogue ?? [])
  const allowed = new Set(allowedRefs)
  if ([...refs, ...actual, ...textRefs(label)].some(ref => !allowed.has(ref))) return fail('reference','reference')
  // A candidate can omit metadata; the displayed references are authoritative.
  // When the model declares metadata it must correspond to the visible text.
  if (refs.some(ref => !actual.includes(ref))) return reject('reference')
  checks?.passed.push('references')
  if (language === 'zh' && !/[\u3400-\u9fff]/u.test(body)) return reject('language')
  if (language === 'en' && !/\p{L}/u.test(body)) return reject('language')
  checks?.passed.push('language')
  // A string such as "0.1" must not become a passing default score.
  const score = typeof value.confidence === 'string' && /^(?:0(?:\.\d+)?|1(?:\.0+)?)$/u.test(value.confidence.trim())
    ? Number(value.confidence) : value.confidence
  if (score !== undefined && !validConfidence(score)) return fail('confidence','range')
  if (requireConfidence && score === undefined) return reject('confidence')
  const confidence = score ?? 0.65
  if (confidence < MIN_CONFIDENCE) return fail('confidence','threshold')
  checks?.passed.push('score')
  const anchor = typeof value.current === 'string' ? value.current
    : typeof value.anchor === 'string' ? value.anchor.replace(/\s+/gu, ' ').trim() : ''
  if (request && !(structured && fullCurrent(anchor, request)) && !request.currentDialogue.some(({ text }) =>
    matchesQuote(anchor, structured ? text : text.replace(/\s+/gu, ' ')))) return reject('evidence')
  return { label, text: body, refs: actual, intent: intent ?? null, confidence, basis, anchor }
}

export function parseSuggestion(output: unknown, allowedRefs: readonly string[], language: Language) {
  return parseCandidate(output, allowedRefs, language)
}

// Check provenance and hard boundaries only. The model decides relevance,
// wording, intent, ordering and whether to suggest anything at all.
export function validatedCue(record: unknown, request: DraftRequest, index: number, reject: Reject, checks?: SlotChecks): NextCue | null {
  if (JSON.stringify(record).length > MAX_CANDIDATE_CHARS) return reject('format')
  const parsed = validateCandidate(record, request.allowedRefs, request.language, reject, true, request, checks)
  if (!parsed) return null
  const { text, basis } = parsed
  if (basis === null || parsed.intent === null) return reject('evidence')
  checks?.passed.push('anchor')
  const fingerprint = normalizedText(text)
  if (!fingerprint || request.currentDialogue.some(message => normalizedText(message.text) === fingerprint)) return reject('repeat')
  checks?.passed.push('repeat')
  if (!safeDraft(text, request, reject, checks)) return null

  // Only v2 distinguishes unfinished work from an open continuation.
  // Preserve that distinction when a verbatim send becomes a preference.
  let intent = parsed.intent
  if (request.protocol === 2) {
    if (request.assessment === 'partial') intent = 'complete-deliverable'
    else if (basis === 'application') intent = 'apply-result'
  }
  const source = 'model.followup'
  // Report provenance, never the quote itself. An identical excerpt on both
  // sides of the conversation cannot establish which one the model used.
  const matches = new Set(request.currentDialogue.filter(({ text }) =>
    matchesQuote(parsed.anchor, text) || parsed.anchor === text.trim()).map(m => m.role))
  const matchedRole = matches.has('user') ? matches.has('assistant') ? 'both' : 'user'
    : matches.has('assistant') ? 'assistant' : matches.has('task') ? 'task' : undefined
  return {
    id: 'model:' + request.id + ':' + index,
    turn: request.turn,
    kind: 'next',
    safety: 'fill',
    source,
    intent,
    carrier: 'draft',
    text: { zh: parsed.text, en: parsed.text },
    insert: { zh: parsed.text, en: parsed.text },
    label: { zh: parsed.text, en: parsed.text },
    refs: parsed.refs,
    confidence: parsed.confidence,
    ttlMs: 15 * 60 * 1000,
    createdAt: Date.now(),
    evidence: [{ posture: request.posture, signal: 'model.cue', source, ...(matchedRole ? { matchedRole } : {}) }],
  }
}

export function normalizedText(text: string) {
  return text.normalize('NFKC').toLowerCase().replace(/[\s\p{P}]/gu, '')
}
