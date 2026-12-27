import * as React from 'react'
import { usePlacement } from './composer-placement.js'
import {
  type ComposerProps, composerEditor, focusEditor, insertDraft, manualEligible,
  pageVisible, pickText, startManual, useCueVisibility, useInsertionSpan,
} from './composer.js'
import {
  beginAccepted, closeOpportunity, expose, exposureOf, manualTargets, recordLedger, togglePicker,
} from './ledger.js'
import { withdrawn } from './model.js'
import { useTraceOpener } from './trace-mount.js'
export { PICKER_CSS } from './picker-styles.js'

// Keep navigation inside the picker. scrollIntoView can also move the page
// behind it, and cannot page through a single option taller than the list.
function readOption(panel: HTMLDivElement | null, index: number, page = 0) {
  const list = panel?.querySelector<HTMLElement>('[role=listbox]')
  const row = list?.querySelectorAll<HTMLElement>('[role=option]')[index]
  if (!list || !row) return false
  const box = list.getBoundingClientRect()
  const option = row.getBoundingClientRect()
  const start = option.top - box.top
  const end = option.bottom - box.bottom
  if (!page) {
    list.scrollTop += start < 0 || option.height > box.height ? start : Math.max(0, end)
    return true
  }
  if (option.height <= box.height) return false
  list.scrollTop += Math.max(start, Math.min(end, page * Math.max(21, box.height - 21)))
  return true
}

export function NextCuePicker(props: ComposerProps) {
  const state = useCueVisibility(props)
  const openTrace = useTraceOpener()
  const { sessionId, inputActions } = props
  const { manualTarget: target, view, opportunityId, turnKey, result, choices, draftLanguage, language, copy } = state
  const open = state.manual && manualEligible(state) && !!target && !!opportunityId && !!result
  const root = React.useRef<HTMLDivElement>(null)
  const span = useInsertionSpan(inputActions, open ? choices.at(0) ?? null : null)
  const [failed, setFailed] = React.useState(false)
  const [selected, setSelected] = React.useState(0)
  const current = React.useRef(0)
  usePlacement(root, open ? target.anchorId : null)

  React.useLayoutEffect(() => {
    current.current = 0
    setSelected(0)
    setFailed(false)
  }, [target, open, result])
  const optionIds = choices.map(item => item.id).join('|')
  React.useEffect(() => {
    if (!open || !pageVisible() || manualTargets.get(sessionId) !== target) return
    choices.forEach((cue, index) => {
      expose(cue, sessionId, 'manual', exposureOf(opportunityId, target, cue, index, turnKey), pickText(cue.text, draftLanguage))
    })
  }, [sessionId, open, opportunityId, turnKey, target, optionIds, draftLanguage])

  function close(restoreFocus: boolean) {
    if (!target || manualTargets.get(sessionId) !== target) return
    if (restoreFocus) focusEditor(root.current?.closest('[data-composer-card]') ?? null)
    togglePicker(sessionId, target, false)
  }

  function select(index: number, scroll = false) {
    if (scroll) readOption(root.current, index)
    current.current = index
    setSelected(index)
  }

  function insert(index: number): boolean {
    const cue = choices[index]
    if (!open || !cue || !inputActions || manualTargets.get(sessionId) !== target
      || withdrawn(sessionId, opportunityId, cue, true)) return false
    const text = pickText(cue.text, draftLanguage)
    if (!text) return false
    const card = root.current?.closest('[data-composer-card]') ?? null
    const inserted = insertDraft(inputActions, text, card, span.current)
    if (inserted === null) return false
    const exposure = exposureOf(opportunityId, target, cue, index, turnKey)
    expose(cue, sessionId, 'manual', exposure, text)
    if (!inserted) {
      recordLedger('insert-failed', cue, sessionId, index === 0 ? 'ghost' : 'chip', 'manual', exposure)
      setFailed(true)
      return true
    }
    beginAccepted(cue, text, sessionId, 'manual', exposure, view)
    closeOpportunity(sessionId, view)
    return true
  }

  React.useLayoutEffect(() => {
    const node = root.current
    const card = node?.closest('[data-composer-card]')
    if (!open || !node || !card || !node.isConnected) return
    const anchor = document.getElementById(target.anchorId)
    const editor = composerEditor(card)
    const outside = (event: Event) => {
      const hit = event.target
      if (!(hit instanceof Node) || node.contains(hit) || anchor?.contains(hit)) return
      if (event.type === 'focusin' && editor?.contains(hit)) return
      close(false)
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || event.keyCode === 229 || event.shiftKey
        || event.altKey || event.metaKey || event.ctrlKey || !pageVisible()
        || manualTargets.get(sessionId) !== target) return
      const active = document.activeElement
      if (active !== editor && active !== document.body && active !== anchor && !node.contains(active)) return
      if (event.target && event.target !== active && event.target !== window && event.target !== document) return
      if (card.querySelector('[aria-haspopup][aria-expanded="true"]:not([data-nextcue-trigger])')) return
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        close(true)
        return
      }
      if (!choices.length || (active !== editor && !node.contains(active)) || active?.closest('[data-nextcue-close],[data-nextcue-trace-open]')) return
      if (event.key === 'PageDown' || event.key === 'PageUp') {
        if (readOption(node, current.current, event.key === 'PageDown' ? 1 : -1)) {
          event.preventDefault()
          event.stopPropagation()
        }
        return
      }
      const delta = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0
      if (!delta && event.key !== 'Tab' && event.key !== 'Enter') return
      // Let a stale Tab resume ordinary navigation. Enter belongs to the
      // picker until it closes, never to the host's send action.
      if (!delta && !event.repeat && !insert(current.current) && event.key === 'Tab') return
      event.preventDefault()
      event.stopPropagation()
      if (delta) select((current.current + delta + choices.length) % choices.length, true)
    }
    window.addEventListener('keydown', onKey, true)
    window.addEventListener('pointerdown', outside, true)
    window.addEventListener('focusin', outside, true)
    return () => {
      window.removeEventListener('keydown', onKey, true)
      window.removeEventListener('pointerdown', outside, true)
      window.removeEventListener('focusin', outside, true)
    }
  })

  if (!open) return null
  const id = target.anchorId + '-picker'
  const message = !result.done ? copy['trigger.loading'] : result.notice ? copy[`manual.${result.notice}`] : copy['trigger.none']
  return (
    <div ref={root} role="dialog" id={id} lang={language} aria-label={copy['picker.title']} data-nextcue-picker=""
      onMouseDown={e => e.preventDefault()}>
      <div className="nc-heading">
        <strong>{copy['picker.title']}</strong>
        {openTrace ? <button type="button" data-nextcue-trace-open="" onClick={() => {
          if (manualTargets.get(sessionId) === target && openTrace(sessionId)) close(false)
        }}>{copy['picker.trace']}</button> : null}
        <button type="button" data-nextcue-close="" aria-label={copy['picker.close']} onClick={() => close(true)}>
          <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <path d="m4 4 8 8m0-8-8 8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/>
          </svg>
        </button>
      </div>
      {choices.length ? (
        <div role="listbox" aria-label={copy['picker.title']} aria-activedescendant={id + '-' + selected}>
          {choices.map((item, index) => {
            const text = pickText(item.text, draftLanguage)
            return (
              <button type="button" role="option" key={item.id} id={id + '-' + index} lang={draftLanguage} aria-label={text}
                aria-selected={selected === index} aria-posinset={index+1} aria-setsize={choices.length} tabIndex={-1} onMouseMove={() => select(index)}
                onClick={() => insert(index)}>
                <span className="nc-number" aria-hidden="true">{index + 1}</span>
                <span dir="auto">{text}</span>
                <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                  <path d="M13 3v6H3m4-4-4 4 4 4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
                </svg>
              </button>
            )
          })}
        </div>
      ) : (
        <div className="nc-message">
          {!result.done ? <span className="nc-spinner" aria-hidden="true" /> : null}
          <span role="status">{message}</span>
          {result.retryable ? (
            <button type="button" data-nextcue-retry="" title={copy['trigger.retry']} onClick={() => {
              focusEditor(root.current?.closest('[data-composer-card]') ?? null)
              startManual(sessionId, state, target.anchorId)
            }}>{copy['trigger.tryAgain']}</button>
          ) : null}
        </div>
      )}
      {failed ? <div className="nc-message" role="alert">{copy['picker.insertFailed']}</div> : null}
      {choices.length ? (
        <div className="nc-keys">
          {choices.length > 1 && <span><kbd>↑</kbd><kbd>↓</kbd>{copy['picker.select']}</span>}
          <span><kbd>Tab</kbd>{copy['picker.insert']}</span>
          <span><kbd>Esc</kbd>{copy['picker.dismiss']}</span>
        </div>
      ) : null}
    </div>
  )
}
