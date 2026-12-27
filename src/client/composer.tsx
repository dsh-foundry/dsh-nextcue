import * as React from 'react'
import type { GateReason, NextCue, NextCueInsert, NextCueView, Trigger } from '../types.js'
import { noteDismiss, refreshSettings, updateSettings, useFatigue, useInterfaceLanguage, useSettings } from './store.js'
import { composer } from './catalogs.js'
import { hostLanguage, type Translate } from './locale.js'
import type { Language } from './messages.js'
import {
  acceptedPending, beginAccepted, clearAccepted, clearManual, closeOpportunity, dismissedIds, expose,
  exposureOf, INTENT_LABELS, ledgerRows, manualTargets, modelEligible, normalizedHash, opportunityOf,
  recordLedger, recordOutcome, requestManual, togglePicker, type ShownCue, turnKeyOf, useDismissed, useManualTarget, wasRecorded,
} from './ledger.js'
import {
  automaticExpiry, automaticModelAllowed, EMPTY_MODEL_CUES, freshModelCue, rememberSuggestion, requestModelCue,
  useModelResult, useModelStatus, withdrawn,
} from './model.js'
import { clearModelCue, historyGeneration, modelCues, modelInflight } from './model-state.js'
import { ghostStyles, popoverStyles, triggerStyle } from './composer-styles.js'
import { matchedRole } from './trace-events.js'
import { caption } from './trace-labels.js'
import { scorePoints } from './trace-visuals.js'
import { DraftPreview, useClipping } from './composer-preview.js'

/** Only the session and input fields read by the conversation slots. */
interface ComposerInput {
  readonly draft: string
  readonly phase: 'plain' | 'adjudicating' | 'claimed' | 'submitting'
  readonly attachmentIds: readonly string[]
  readonly queue: readonly unknown[]
}

interface PendingSubmission {
  readonly requestId: string
  readonly time: number
  readonly text: string
}

interface ComposerSession {
  readonly running: boolean
  readonly pendingSubmissions: readonly PendingSubmission[]
  readonly promptError: { readonly op: 'send' | 'stop' } | null
}

interface TokenSpan {
  readonly start: number
  readonly end: number
  readonly draftRev: number
}

/** Restrict this plugin to a revision-guarded draft insertion. */
interface DraftActions {
  captureInsertion(): TokenSpan
  insertText(text: string, span: TokenSpan): boolean
}

export interface ComposerProps {
  readonly sessionId: string
  readonly t: Translate
  readonly inputActions?: DraftActions
  useInput<T>(select: (state: ComposerInput) => T): T
  useSession<T>(select: (state: ComposerSession) => T): T
  useProjection(key: 'nextcue'): NextCueView | undefined
  useProjection(key: 'modelSelection'): { next?: { provider: string, model: string } | null } | undefined
}

export function pickText(value: NextCueInsert, language: keyof NextCueInsert) {
  if (value === null || typeof value !== 'object') return ''
  return String(value[language] ?? '')
}

// Use the same selector for both admission and the disabled-button hint.
// A message in the queue or an attachment can block an empty editor.
type TriggerHint = Extract<keyof typeof composer[Language], `trigger.${string}`>
function inputBlock(state: ComposerInput): TriggerHint | null {
  if (state.queue.length !== 0) return 'trigger.queue'
  if (state.phase !== 'plain') return 'trigger.busy'
  if (state.attachmentIds.length !== 0) return 'trigger.attachments'
  return state.draft !== '' ? 'trigger.draft' : null
}

export function pageVisible() {
  return document.visibilityState !== 'hidden'
}

function watchVisibility(listener: () => void) {
  document.addEventListener('visibilitychange', listener)
  return () => document.removeEventListener('visibilitychange', listener)
}

function usePageVisible() {
  return React.useSyncExternalStore(watchVisibility, pageVisible, pageVisible)
}

// Prefer the host's editor over any editable widget supplied by another slot.
export function composerEditor(card: Element) {
  const input = card.querySelector<HTMLElement>('[data-composer-input]')
  if (input === null) return card.querySelector<HTMLElement>('[contenteditable="true"]')
  return input.matches('[contenteditable="true"]') ? input : null
}

// Give typing and undo back to the editor before capturing the insertion range.
export function focusEditor(card: Element | null) {
  const editor = card && composerEditor(card)
  if (editor && editor !== document.activeElement) editor.focus({ preventScroll: true })
}

// A keystroke can change the host draft before React withdraws the old
// suggestion. Copy the span on presentation, even if the host reuses it.
export function useInsertionSpan(actions: DraftActions | undefined, cue: NextCue | null) {
  const span = React.useRef<TokenSpan | null>(null)
  React.useLayoutEffect(() => {
    span.current = null
    if (!cue || !actions) return
    try {
      const { start, end, draftRev } = actions.captureInsertion()
      if ([start, end, draftRev].every(Number.isSafeInteger)) span.current = { start, end, draftRev }
    } catch { /* Read-only renderers have no insertion capability. */ }
  }, [actions, cue])
  return span
}

export function insertDraft(actions: DraftActions, text: string, card: Element | null, shown: TokenSpan | null) {
  if (!shown || !pageVisible()) return null
  try {
    focusEditor(card)
    const current = actions.captureInsertion()
    if (current.draftRev !== shown.draftRev || current.start !== shown.start || current.end !== shown.end) return null
    return actions.insertText(text, current) === true
  } catch {
    return false
  }
}

/** Hide while an IME composes, even if the draft has not updated yet. */
function useComposing() {
  const [composing, setComposing] = React.useState(false)
  React.useEffect(() => {
    const start = () => setComposing(true)
    const end = () => setComposing(false)
    window.addEventListener('compositionstart', start, true)
    window.addEventListener('compositionend', end, true)
    return () => {
      window.removeEventListener('compositionstart', start, true)
      window.removeEventListener('compositionend', end, true)
    }
  }, [])
  return composing
}

/**
 * Shared admission rule for the draft, alternatives and keyboard hint.
 * `useInput` values must all hold; the Host must have ended a turn and
 * allowed inference. Dismissal and TTL are client-side because they describe
 * this browser, not the session log.
 */
export function useCueVisibility(props: ComposerProps) {
  const view = props.useProjection('nextcue')
  const sessionId = props.sessionId
  const opportunityId = opportunityOf(sessionId, view)
  const draftActive = props.useInput(state => state.draft !== '')
  const blockedInput = props.useInput(inputBlock)
  const gated = blockedInput === null
  const running = props.useSession(state => state.running)
  const composing = useComposing()
  const foreground = usePageVisible()
  const settings = useSettings()
  const fatigue = useFatigue()
  const fatigued = Boolean(settings.fatigue && fatigue.until > Date.now())
  const turnKey = turnKeyOf(sessionId, view)
  const opportunityDismissed = useDismissed(turnKey)
  const manualTarget = useManualTarget(sessionId)
  const manualActive = opportunityId !== null && manualTarget?.opportunityId === opportunityId
  const result = useModelResult(sessionId, opportunityId)
  const modelReady = useModelStatus() === 'ready'
  const canShow = foreground && opportunityId !== null && modelEligible(view) && modelReady && settings.enabled
    && settings.modelSuggestions && !composing && gated && !running && result?.done && !result.invalidated
  const manual = manualActive && manualTarget.open && settings.showTrigger
  const auto = !manualActive && !opportunityDismissed && !fatigued && result?.trigger === 'auto'
    && !result.withholdAuto && automaticModelAllowed(view, settings)
  const choices = canShow && (manual || auto) ? result.cues.filter(freshModelCue) : EMPTY_MODEL_CUES
  const cue: NextCue | null = choices.at(0) ?? null
  const visible = cue !== null
  const trigger: Trigger = manual ? 'manual' : 'auto'
  // Keep the original draft stable across language changes, including its
  // impression and the exact text that the editor will receive.
  const draftLanguage = hostLanguage(props.t, view?.lang)
  const preference = useInterfaceLanguage()
  const language = preference === 'auto' ? draftLanguage : preference
  const copy = composer[language]
  return {
    view, cue, result, visible, foreground, settings, draftActive, blockedInput, gated, running, composing, fatigued,
    opportunityDismissed, opportunityId, turnKey, manualActive, manualTarget: manualActive ? manualTarget : null,
    manual, modelReady, trigger, draftLanguage, language, copy, choices,
  }
}

type NextCueVisibility = ReturnType<typeof useCueVisibility>

function Star({ size }: { size: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true"
      style={{ flex: '0 0 auto', opacity: 0.85 }}>
      <path d="M8 1.4l1.65 4.95L14.6 8l-4.95 1.65L8 14.6 6.35 9.65 1.4 8l4.95-1.65L8 1.4z" fill="currentColor" />
    </svg>
  )
}

function WhyRow({ label, value }: { label: string, value: string }) {
  return (
    <div style={popoverStyles.row}>
      <span style={popoverStyles.label}>{label}</span>
      <span style={popoverStyles.value}>{value}</span>
    </div>
  )
}

interface WhyPanelProps {
  cue: NextCue
  language: Language
  onClose: () => void
  onDisable: () => void
}

function WhyPanel({ cue, language, onClose, onDisable }: WhyPanelProps) {
  React.useEffect(() => {
    const close = () => { onClose() }
    window.addEventListener('pointerdown', close)
    return () => { window.removeEventListener('pointerdown', close) }
  }, [onClose])

  const evidence = cue.evidence?.[0]
  const copy = composer[language]
  const posture = caption('postures', evidence?.posture, language)
  const role = matchedRole({ matchedRole: evidence?.matchedRole }, language)
  const intent = Object.hasOwn(INTENT_LABELS, cue.intent) ? INTENT_LABELS[cue.intent]?.[language] : undefined
  return (
    <div role="dialog" aria-label={copy['why.title']} style={popoverStyles.panel}
      onPointerDown={event => event.stopPropagation()} onMouseDown={event => event.stopPropagation()}>
      <div style={popoverStyles.title}>{copy['why.title']}</div>
      {intent && <WhyRow label={copy['why.intent']} value={intent} />}
      {posture!=='—' && <WhyRow label={copy['why.posture']} value={posture} />}
      {role!=='—' && <WhyRow label={copy['why.source']} value={role} />}
      {Number.isFinite(cue.confidence) && <WhyRow label={copy['why.confidence']} value={scorePoints(cue.confidence)+' / 100'} />}
      <div style={popoverStyles.actions}>
        <button type="button" style={popoverStyles.button} onClick={onDisable}>{copy['why.disable']}</button>
        <button type="button" style={popoverStyles.button} onClick={onClose}>{copy['why.close']}</button>
      </div>
    </div>
  )
}

function useAcceptedOutcome(props: ComposerProps, { view, running }: NextCueVisibility) {
  const { sessionId } = props
  const inputDraft = props.useInput(state => state.draft)
  const inputPhase = props.useInput(state => state.phase)
  const pendingSubmissions = props.useSession(state => state.pendingSubmissions)
  const promptError = props.useSession(state => state.promptError)
  const lastUserMessage = view?.lastUserMessage

  // Durable user/message admission, rather than an optimistic draft clear,
  // is the success signal. The composer can also restore a failed send.
  React.useEffect(() => {
    const pending = acceptedPending.get(sessionId)
    if (pending === undefined) return
    const submissions: readonly PendingSubmission[] = Array.isArray(pendingSubmissions) ? pendingSubmissions : []
    const echo = submissions.find(item => item.time >= pending.acceptedAt && item.text === pending.lastDraft)
    if (echo !== undefined && pending.rpcId === null) {
      pending.rpcId = echo.requestId
      pending.submittedText = echo.text
    }
    const submitted = pending.submittedText ?? pending.lastDraft
    const isNewUserMessage = lastUserMessage?.seq != null && Number.isSafeInteger(lastUserMessage.seq)
      && lastUserMessage.seq > pending.userSeq
    const acknowledged = isNewUserMessage && (pending.rpcId !== null
      ? lastUserMessage.rpcId === pending.rpcId
      : lastUserMessage.textHash === normalizedHash(submitted) && lastUserMessage.rpcId != null)
    if (acknowledged) {
      const edited = normalizedHash(pending.text) !== (lastUserMessage.textHash ?? normalizedHash(submitted))
      recordOutcome('send', pending, sessionId, { edited })
      if (!edited) rememberSuggestion(pending.cue)
      clearAccepted(sessionId)
      return
    }
    if (isNewUserMessage) {
      clearAccepted(sessionId)
      return
    }
    if (promptError?.op === 'send' && pending.rpcId !== null && inputDraft !== '') {
      recordOutcome('submit-failed', pending, sessionId)
      pending.rpcId = null
      pending.submittedText = null
    }
    if (inputDraft !== '' && pending.rpcId === null) {
      if (inputDraft !== pending.text && !pending.edited) {
        pending.edited = true
        recordOutcome('edit', pending, sessionId)
      }
      pending.lastDraft = inputDraft
    }
    if (inputDraft === '' && pending.rpcId === null && inputPhase === 'plain' && !running) {
      if (pending.undoTimer === undefined) {
        // A delayed or failed submission can briefly clear the composer.
        pending.undoTimer = setTimeout(() => {
          if (acceptedPending.get(sessionId) !== pending || pending.rpcId !== null) return
          recordOutcome('undo', pending, sessionId)
          clearAccepted(sessionId)
        }, 4000)
      }
    } else if (pending.undoTimer !== undefined) {
      clearTimeout(pending.undoTimer)
      pending.undoTimer = undefined
    }
  }, [inputDraft, inputPhase, sessionId, pendingSubmissions, promptError, lastUserMessage, running])
}

// Describe only the initial automatic check. These are observed conditions,
// not additional dispatch guards. The same turn may later become eligible.
function initialGate(state: NextCueVisibility): GateReason | null {
  const { view, settings } = state
  if (view?.hardSilence) return 'blocked'
  if (!modelEligible(view)) return 'ineligible'
  if (!settings.modelSuggestions) return 'disabled'
  if (!settings.modelAuto) return 'manual-only'
  if (settings.modelFirstOnly && view.turn !== 1) return 'first-turn'
  if (Date.now() >= automaticExpiry(view.endedAt)) return 'ineligible'
  if (!state.foreground || !pageVisible()) return 'background'
  if (state.draftActive || state.composing) return 'draft'
  if (!state.gated || state.manualActive || state.opportunityDismissed) return 'blocked'
  if (state.running) return 'running'
  if (state.fatigued) return 'fatigue'
  return state.modelReady ? null : 'unavailable'
}

function useOpportunityLifecycle(sessionId: string, state: NextCueVisibility) {
  const { view, result, settings, opportunityId, turnKey, modelReady, running, gated, composing,
    foreground, fatigued, manualActive, opportunityDismissed } = state
  const previousOpportunityRef = React.useRef<string | null>(null)
  // Clearing records also resets dismissal and manual state. That must not
  // restart unattended work, even if this turn's projection gets revised.
  const turnHistory = React.useRef({ turnKey, generation: historyGeneration(sessionId) })
  const cleared = () => turnHistory.current.generation !== historyGeneration(sessionId)

  React.useEffect(() => () => {
    clearManual(sessionId)
    clearModelCue(sessionId)
  }, [sessionId])

  React.useEffect(() => {
    const previous = previousOpportunityRef.current
    if (previous !== null && previous !== opportunityId) {
      if (manualTargets.get(sessionId)?.opportunityId === previous) clearManual(sessionId)
      if (modelInflight.get(sessionId)?.opportunityId === previous
        || modelCues.get(sessionId)?.opportunityId === previous) clearModelCue(sessionId)
    }
    previousOpportunityRef.current = opportunityId
    if (turnKey !== null && turnHistory.current.turnKey !== turnKey) {
      turnHistory.current = { turnKey, generation: historyGeneration(sessionId) }
    }
    if (cleared()) return
    if (!settings.enabled || opportunityId === null || !view || view.turn < 1) return
    if (!ledgerRows().some(row => row?.event === 'opportunity'
      && row.opportunityId === opportunityId && typeof row.modelEligible === 'boolean')) {
      const gateReason = initialGate(state)
      recordLedger('opportunity', null, sessionId, 'ghost', 'auto', {
        opportunityId, turnKey, turn: view.turn, eligible: view.hardSilence !== true,
        posture: view.posture,
        ...(view.endedAt !== null && Number.isSafeInteger(view.endedAt) && view.endedAt > 0 ? { endedAt: view.endedAt } : {}),
        ...(gateReason ? { gateReason } : {}),
        modelEligible: modelEligible(view),
        conditions: {
          automatic: !!(settings.modelSuggestions && settings.modelAuto),
          firstOnly: !!settings.modelFirstOnly, foreground: !!foreground && pageVisible(),
          inputBusy: !!(state.draftActive || composing), running: !!running,
          fatigued: !!fatigued, ready: !!modelReady,
        },
      })
    }
  }, [sessionId, opportunityId, turnKey, view?.turn, view?.hardSilence, view?.modelEligible, settings.enabled])

  React.useEffect(() => {
    // Do not start unattended work in a background tab. Already dispatched
    // calls still settle and retain their original timestamps and usage.
    if (!foreground || !pageVisible()) return
    if (cleared() || !settings.enabled || !modelReady || !view || !automaticModelAllowed(view, settings)) return
    if (!gated || running || composing || fatigued || manualActive || opportunityDismissed) return
    void requestModelCue(sessionId, view, 'auto')
  }, [settings, modelReady, opportunityId, turnKey, gated, running, composing, foreground, fatigued, manualActive,
    opportunityDismissed, view?.modelEligible, view?.hardSilence, view?.cacheReadTokens, sessionId])

  React.useEffect(() => {
    const result = modelCues.get(sessionId)
    // A manual join changes presentation only. Removing the trigger must
    // not leave the original automatic result hidden behind a stale target.
    if (!settings.showTrigger) clearManual(sessionId)
    if (!settings.enabled || !settings.modelSuggestions || !modelReady || !modelEligible(view)
      || (!settings.modelAuto && result?.trigger === 'auto')
      || (!settings.showTrigger && result?.trigger === 'manual')) {
      clearManual(sessionId)
      clearModelCue(sessionId)
    }
  }, [settings.enabled, settings.modelSuggestions, settings.modelAuto, settings.showTrigger,
    modelReady, view?.hardSilence, view?.modelEligible, view?.open, sessionId])

  // A hidden tab may settle without ever displaying its result. Recheck
  // on return in case background timers were suspended past the expiry.
  React.useEffect(() => {
    if (!result?.cues.length) return
    const expires = Math.min(...result.cues.map(item => item.createdAt + item.ttlMs),
      !manualActive && result.trigger === 'auto' ? automaticExpiry(view?.endedAt) : Infinity)
    const retire = () => {
      if (modelCues.get(sessionId) !== result) return
      clearManual(sessionId)
      clearModelCue(sessionId)
    }
    const remaining = expires - Date.now()
    if (remaining <= 0) return retire()
    const timer = setTimeout(retire, remaining)
    return () => clearTimeout(timer)
  }, [foreground, sessionId, result, manualActive, view?.endedAt])
  return cleared
}

function useExposures(sessionId: string, state: NextCueVisibility, cleared: () => boolean, text: string) {
  const { view, visible, cue, opportunityId, turnKey, manualTarget, trigger, draftActive, gated, composing,
    running, opportunityDismissed, manualActive } = state
  const cueId = cue?.id ?? null

  React.useEffect(() => {
    if (trigger !== 'auto' || !visible || cue === null || opportunityId === null || !pageVisible()) return
    expose(cue, sessionId, trigger, exposureOf(opportunityId, manualTarget, cue, 0, turnKey), text)
  }, [visible, cueId, sessionId, trigger, opportunityId, manualTarget?.id, text])

  // Remember the last actual candidate even after admission sets cue to
  // null; starting to type also cancels pending model-only predictions.
  const shownRef = React.useRef<ShownCue | null>(null)
  React.useEffect(() => {
    if (visible && cue !== null && opportunityId !== null) {
      shownRef.current = { cue, trigger, exposure: exposureOf(opportunityId, manualTarget, cue, 0, turnKey) }
      return
    }
    const shown = shownRef.current
    shownRef.current = null
    if (cleared() && !manualActive) return
    if (opportunityId === null || (gated && !composing && !running)) return
    // The closed turn can arrive before the session clears its running flag.
    // Wait for idle if this opportunity has no suggestion or request to withdraw.
    if (running && gated && !composing && !manualActive && shown?.exposure.opportunityId !== opportunityId
      && modelCues.get(sessionId)?.opportunityId !== opportunityId
      && modelInflight.get(sessionId)?.opportunityId !== opportunityId) return
    if ((draftActive || composing) && shown !== null && shown.exposure.turnKey === turnKey
      && !wasRecorded('accept', 'slateId', shown.exposure.slateId)
      && !wasRecorded('dismiss', 'slateId', shown.exposure.slateId)
      && !wasRecorded('type-through', 'exposureId', shown.exposure.exposureId)) {
      recordOutcome('type-through', shown, sessionId)
    }
    if (!opportunityDismissed || manualActive) closeOpportunity(sessionId, view)
  }, [visible, cueId, sessionId, draftActive, composing, opportunityId, opportunityDismissed, manualActive, manualTarget?.id, gated, running])
}

// Reject a stale manual result or a second Tab before React has re-rendered.
function alreadyHandled(sessionId: string, { manual, manualTarget, turnKey }: NextCueVisibility) {
  return manual
    ? manualTargets.get(sessionId)?.id !== manualTarget?.id
    : turnKey !== null && dismissedIds.has(turnKey)
}

function useComposerKeys(
  sessionId: string, rootRef: React.RefObject<HTMLDivElement>, state: NextCueVisibility,
  accept: () => boolean, dismiss: () => void,
) {
  const { visible, opportunityId, cue, manual } = state
  React.useEffect(() => {
    if (manual || !visible || opportunityId === null || !cue) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Tab' && event.key !== 'Escape') return
      if (event.defaultPrevented || event.isComposing || event.keyCode === 229 || event.repeat
        || withdrawn(sessionId, opportunityId, cue, manual)) return
      if (event.shiftKey || event.altKey || event.ctrlKey || event.metaKey) return
      const root = rootRef.current
      if (root === null) return
      if (event.key === 'Escape' && root.querySelector?.('[data-nextcue-preview]')) return
      const card = root.closest('[data-composer-card]')
      if (card === null) return
      // Toolbar controls, chips and links own their keys, even within the card.
      // Keep the idle-body shortcut when the composer has not taken focus yet.
      const active = document.activeElement
      const editor = composerEditor(card)
      if (!editor || (active !== editor && active !== document.body)) return
      if (event.target && event.target !== active && event.target !== window && event.target !== document) return
      // An open host popup (command menu, model selector) owns Tab and
      // Escape while it is open.
      if (card.querySelector('[aria-haspopup][aria-expanded="true"]') !== null) return
      // A rapid second press before React commits belongs to the host.
      if (alreadyHandled(sessionId, state)) return
      if (event.key === 'Tab' && !accept()) return
      event.preventDefault()
      event.stopPropagation()
      if (event.key === 'Escape') dismiss()
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => { window.removeEventListener('keydown', onKeyDown, true) }
  }, [visible, accept, dismiss])
}

export function NextCueGhost(props: ComposerProps) {
  const state = useCueVisibility(props)
  const { view, cue, visible, manual, draftLanguage, language, copy, opportunityId, manualTarget, trigger, turnKey } = state
  const { inputActions, sessionId } = props
  const rootRef = React.useRef<HTMLDivElement>(null)
  const [whyOpen, setWhyOpen] = React.useState(false)
  const coarse = React.useMemo(() => typeof window.matchMedia === 'function'
    && window.matchMedia('(pointer: coarse)').matches, [])
  const cueId = cue?.id ?? null
  // A local result can outlive its host request. The selection projection
  // changes immediately, even before the next request header is committed.
  const next = props.useProjection('modelSelection')?.next
  const route = next ? JSON.stringify([next.provider, next.model]) : null
  const previous = React.useRef({ sessionId, route })
  React.useLayoutEffect(() => {
    const last = previous.current
    previous.current = { sessionId, route }
    if (last.sessionId === sessionId && last.route !== route) {
      clearManual(sessionId)
      clearModelCue(sessionId)
    }
  }, [sessionId, route])
  useAcceptedOutcome(props, state)
  const cleared = useOpportunityLifecycle(sessionId, state)
  React.useEffect(() => { setWhyOpen(false) }, [cueId, visible])

  // The platform has no ghost-text API, so the native placeholder would
  // sit under this line. Mark the hosting card and hide only its
  // placeholder through the stylesheet installed by `apply`.
  React.useEffect(() => {
    if (!visible || manual) return undefined
    const root = rootRef.current
    const card = root === null ? null : root.closest('[data-composer-card]')
    if (card === null) return undefined
    card.setAttribute('data-dsh-nextcue-host', '')
    return () => { card.removeAttribute('data-dsh-nextcue-host') }
  }, [visible, manual])

  const text = cue === null ? '' : pickText(cue.text, draftLanguage)
  const span = useInsertionSpan(inputActions, cue)
  const { label, clipped } = useClipping(text, visible && !manual)
  const preview = React.useRef<HTMLButtonElement>(null)

  const accept = React.useCallback(() => {
    if (cue === null || cue.safety !== 'fill' || inputActions === undefined || opportunityId === null
      || withdrawn(sessionId, opportunityId, cue, manual)) return false
    if (alreadyHandled(sessionId, state) || text === '') return false
    const root = rootRef.current
    const card = root === null ? null : root.closest('[data-composer-card]')
    const inserted = insertDraft(inputActions, text, card, span.current)
    if (inserted === null) return false
    const exposure = exposureOf(opportunityId, manualTarget, cue, 0, turnKey)
    expose(cue, sessionId, trigger, exposure, text)
    if (inserted) beginAccepted(cue, text, sessionId, trigger, exposure, view)
    else recordLedger('insert-failed', cue, sessionId, 'ghost', trigger, exposure)
    closeOpportunity(sessionId, view)
    setWhyOpen(false)
    return true
  }, [cue, inputActions, text, sessionId, manual, view, manualTarget, trigger, opportunityId, turnKey, span])

  const dismiss = React.useCallback(() => {
    if (cue === null || opportunityId === null) return
    if (alreadyHandled(sessionId, state)) return
    const exposure = exposureOf(opportunityId, manualTarget, cue, 0, turnKey)
    expose(cue, sessionId, trigger, exposure, text)
    recordLedger('dismiss', cue, sessionId, 'ghost', trigger, exposure)
    closeOpportunity(sessionId, view)
    if (!manual) noteDismiss()
    setWhyOpen(false)
  }, [cue, sessionId, manual, view, manualTarget, trigger, opportunityId, turnKey, text])

  useExposures(sessionId, state, cleared, text)
  useComposerKeys(sessionId, rootRef, state, accept, dismiss)

  if (!visible || manual || cue === null) return null

  const a11yText = /[。.!?！？]$/u.test(text) ? text : text + (draftLanguage === 'zh' ? '。' : '.')
  const a11y = composer.t(language)('a11y.nextcue', { text: a11yText })
  const [beforeKey, afterKey] = copy['ghost.insert'].split('{key}')

  return (
    <div ref={rootRef} data-dsh-nextcue="1" lang={language} style={ghostStyles.root}>
      <span ref={label} lang={draftLanguage} style={coarse ? { ...ghostStyles.text, pointerEvents: 'auto', cursor: 'pointer' } : ghostStyles.text}
        title={text} aria-hidden="true" onClick={coarse ? clipped ? () => preview.current?.click() : accept : undefined}>{text}</span>
      <span style={ghostStyles.shortcut} aria-hidden="true">
        {beforeKey}<kbd style={ghostStyles.kbd}>Tab</kbd>{afterKey}
      </span>
      <button type="button" style={ghostStyles.why} title={copy['ghost.why']}
        aria-label={copy['ghost.why']} aria-haspopup="dialog" aria-expanded={whyOpen ? 'true' : undefined}
        onPointerDown={event => event.stopPropagation()} onMouseDown={event => event.stopPropagation()}
        onClick={() => setWhyOpen(value => !value)}>?</button>
      <span style={ghostStyles.sr}>{a11y}</span>
      {clipped && !whyOpen && <DraftPreview key={cue.id} button={preview} text={text} draftLanguage={draftLanguage} copy={copy} accept={accept}/>}
      {whyOpen ? (
        <WhyPanel cue={cue} language={language}
          onClose={() => setWhyOpen(false)}
          onDisable={() => { updateSettings({ enabled: false }); setWhyOpen(false) }} />
      ) : null}
    </div>
  )
}

export function manualEligible(state: NextCueVisibility) {
  const { settings, foreground, opportunityId, modelReady, view, gated, running, composing } = state
  return settings.enabled && settings.showTrigger && settings.modelSuggestions && modelReady
    && foreground && opportunityId !== null && modelEligible(view) && gated && !running && !composing
}

export function startManual(sessionId: string, state: NextCueVisibility, anchorId: string) {
  const { view, opportunityId, manualTarget, result } = state
  if (!view || !opportunityId || !manualEligible(state) || !pageVisible() || result?.invalidated) return
  if (manualTargets.get(sessionId) !== (manualTarget ?? undefined)) return
  // Only the explicit Retry action rotates a failed slate. Reopening is free.
  if (manualTarget && (!manualTarget.open || !result?.retryable || !result.done
    || modelCues.get(sessionId) !== result || modelInflight.has(sessionId))) return
  const current = refreshSettings()
  if (!current.enabled || !current.modelSuggestions || !current.showTrigger) return
  requestManual(sessionId, opportunityId, anchorId)
  const slateId = manualTargets.get(sessionId)?.id
  recordLedger('manual-request', null, sessionId, 'ghost', 'manual', {
    turn: view.turn, turnKey: turnKeyOf(sessionId, view), opportunityId,
    clickState: manualTarget ? 'retry' : result?.done ? 'ready' : result ? 'inflight' : 'new',
    ...(slateId === undefined ? {} : { slateId }),
  })
  void requestModelCue(sessionId, view, 'manual')
}

function disabledHint({ settings, modelReady, composing, blockedInput, running, view, result }: NextCueVisibility): TriggerHint {
  if (!settings.modelSuggestions) return 'trigger.modelOff'
  if (!modelReady) return 'trigger.disconnected'
  if (composing) return 'trigger.composing'
  if (blockedInput) return blockedInput
  if (view?.hardSilence && view.posture === 'waiting-approval') return 'trigger.approval'
  if (running || view?.open) return 'trigger.running'
  if (view?.hardSilence && view.posture === 'waiting-answer') return 'trigger.answer'
  if (view?.turn === 0) return 'trigger.firstTurn'
  if (result?.invalidated) return 'trigger.stale'
  return 'trigger.none'
}

export function NextCueTrigger(props: ComposerProps) {
  const state = useCueVisibility(props)
  const { language, copy, settings, result, manualTarget: target } = state
  const [hover, setHover] = React.useState(false)
  const anchorId = React.useId()
  if (!settings.enabled || !settings.showTrigger) return null
  const eligible = manualEligible(state)
  const open = eligible && !!target?.open
  const available = eligible && (!result?.invalidated || open)
  const hint = !available ? copy[disabledHint(state)] : open ? copy['picker.close'] : copy['trigger.label']

  function generate(event: React.MouseEvent<HTMLButtonElement>) {
    if (!available || !pageVisible()) return
    if (event?.currentTarget) focusEditor(event.currentTarget.closest('[data-composer-card]'))
    if (target) togglePicker(props.sessionId, target, !open)
    else startManual(props.sessionId, state, anchorId)
  }

  return (
    <button type="button" id={anchorId} data-nextcue-trigger="" lang={language} aria-haspopup="dialog"
      aria-expanded={open} aria-controls={open ? anchorId + '-picker' : undefined}
      aria-label={hint} title={hint} disabled={!available} aria-busy={open && result?.done === false}
      onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)}
      onClick={generate}
      style={{
        ...triggerStyle,
        background: open || (hover && available) ? 'var(--dsw-alias-bg-layer-2)' : 'transparent',
        color: open ? 'var(--dsw-alias-state-business-primary)' : 'var(--dsw-alias-label-secondary)',
        opacity: available ? 1 : 0.5,
        cursor: available ? 'pointer' : 'default',
        whiteSpace: 'nowrap',
      }}>
      <Star size={13} />
      <span>{copy['trigger.name']}</span>
    </button>
  )
}

export function formatTokens(value: number) {
  const number = Number(value) || 0
  if (number >= 1000000) return `${Math.round(number / 100000) / 10}M`
  if (number >= 1000) return `${Math.round(number / 100) / 10}k`
  return String(Math.round(number))
}

export function NextCueSettingsIcon({ size }: { size?: number }) {
  return <Star size={typeof size === 'number' ? size : 16} />
}

export function NextCueHint(props: ComposerProps) {
  const { visible, language, copy, manual } = useCueVisibility(props)
  if (!visible || manual) return null
  return (
    <div role="status" lang={language} style={{
      whiteSpace: 'nowrap', paddingTop: 2, fontSize: 11, lineHeight: '16px',
      color: 'var(--dsw-alias-label-secondary)', opacity: 0.75, userSelect: 'none',
    }}>
      {copy['hint.text']}
    </div>
  )
}
