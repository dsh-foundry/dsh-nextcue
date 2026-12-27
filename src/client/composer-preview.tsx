import * as React from 'react'
import type { composer } from './catalogs.js'
import type { Language } from './messages.js'
import { usePlacement } from './composer-placement.js'

// Measure the actual two-line layout. Character counts cannot predict the
// width of code, CJK text or a mix of both. The reveal control is absolutely
// positioned below the Tab hint, so adding it cannot change the measurement.
export function useClipping(text: string, inline: boolean) {
  const label = React.useRef<HTMLSpanElement>(null)
  const [clipped, setClipped] = React.useState(false)
  React.useLayoutEffect(() => {
    const node = label.current
    if (!node || !inline) return
    const measure = () => setClipped(node.clientHeight > 0 && node.scrollHeight > node.clientHeight + 1)
    measure()
    if (typeof ResizeObserver !== 'function') {
      window.addEventListener('resize', measure)
      return () => window.removeEventListener('resize', measure)
    }
    const observer = new ResizeObserver(measure)
    observer.observe(node)
    return () => observer.disconnect()
  }, [text, inline])
  return { label, clipped }
}

type Props = {
  button: React.RefObject<HTMLButtonElement>
  text: string
  draftLanguage: Language
  copy: typeof composer[Language]
  accept: () => boolean
}

// Read the same draft without requesting another slate or recording a second
// impression. A click pins the preview so mobile users can scroll before filling.
export function DraftPreview({ button, text, draftLanguage, copy, accept }: Props) {
  const id = React.useId()
  const panel = React.useRef<HTMLDivElement>(null)
  const [mode, setMode] = React.useState<'closed' | 'hover' | 'pinned'>('closed')
  const open = mode !== 'closed'
  const closeTimer = React.useRef<ReturnType<typeof setTimeout>>()
  const enter = () => {
    clearTimeout(closeTimer.current)
    setMode(state => state === 'closed' ? 'hover' : state)
  }
  const leave = () => {
    clearTimeout(closeTimer.current)
    closeTimer.current = setTimeout(() => setMode(state => state === 'hover' ? 'closed' : state), 250)
  }
  const close = () => {
    if (panel.current?.contains(document.activeElement)) button.current?.focus({ preventScroll: true })
    setMode('closed')
  }
  usePlacement(panel, open ? id : null)
  React.useEffect(() => () => clearTimeout(closeTimer.current), [])
  React.useLayoutEffect(() => {
    const node = panel.current
    if (!open || !node) return
    const outside = (event: Event) => {
      const target = event.target
      if (target instanceof Node && !node.contains(target) && !button.current?.contains(target)) setMode('closed')
    }
    const keydown = (event: KeyboardEvent) => {
      const card = node.closest('[data-composer-card]')
      const active = document.activeElement
      if (event.defaultPrevented || event.isComposing || event.keyCode === 229 || event.shiftKey
        || event.altKey || event.ctrlKey || event.metaKey || !card
        || card.querySelector('[aria-haspopup][aria-expanded="true"]')) return
      const editor = card.querySelector('[data-composer-input]') ?? card.querySelector('[contenteditable="true"]')
      if (active !== document.body && active !== button.current && !node.contains(active) && active !== editor) return
      if (event.key === 'Escape') close()
      else if ((event.key === 'PageDown' || event.key === 'PageUp') && node.scrollHeight > node.clientHeight) {
        // Keep a line of overlap beneath the sticky controls.
        const header = node.querySelector<HTMLElement>('.nc-preview-bar')?.offsetHeight ?? 0
        node.scrollTop += (event.key === 'PageDown' ? 1 : -1) * Math.max(1, node.clientHeight - header - 23)
      } else return
      event.preventDefault()
      event.stopPropagation()
    }
    window.addEventListener('pointerdown', outside, true)
    window.addEventListener('focusin', outside, true)
    window.addEventListener('keydown', keydown, true)
    return () => {
      window.removeEventListener('pointerdown', outside, true)
      window.removeEventListener('focusin', outside, true)
      window.removeEventListener('keydown', keydown, true)
    }
  }, [open, button])
  const title = copy['preview.title']
  return <>
    <button type="button" data-nextcue-expand="" ref={button} id={id} aria-expanded={open}
      aria-controls={open ? id + '-full' : undefined} aria-label={title}
      onMouseEnter={enter} onMouseLeave={leave} onPointerDown={e => e.stopPropagation()}
      onMouseDown={e => { e.stopPropagation(); e.preventDefault() }}
      onClick={() => setMode(state => state === 'pinned' ? 'closed' : 'pinned')}>
      {copy['preview.open']}
      <svg aria-hidden="true" width="12" height="12" viewBox="0 0 12 12" fill="none">
        <path d={open ? 'm3 4.5 3 3 3-3' : 'm3 7.5 3-3 3 3'} stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/>
      </svg>
    </button>
    {open && <div role="region" aria-label={title} ref={panel} id={id + '-full'} data-nextcue-preview=""
      onMouseEnter={enter} onMouseLeave={leave} onFocus={() => setMode('pinned')}
      onPointerDown={e => e.stopPropagation()} onMouseDown={e => e.stopPropagation()}>
      <div className="nc-preview-bar">
        <strong>{title}</strong>
        <button type="button" onClick={close}>{copy['preview.close']}</button>
        <button type="button" data-nextcue-fill="" onClick={accept}>{copy['preview.insert']}</button>
      </div>
      <div className="nc-preview-body" lang={draftLanguage} dir="auto">{text}</div>
    </div>}
  </>
}
