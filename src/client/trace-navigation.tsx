import * as React from 'react'
import { clock } from './trace-events.js'
import { caption, tone } from './trace-labels.js'
import { requestTime, traceDetails, type TraceDetails, type TraceTurn } from './trace.js'
import { Mark } from './trace-visuals.js'
import { session as messages } from './catalogs.js'
import type { Language } from './messages.js'

export type PickAttempt = (index:number, attempt?:number)=>void

const TAB_COUNT=25
const PAGE_SIZE=20

export function triggerLabel(d:TraceDetails,language: Language) {
  const tr = messages.t(language)
  const trigger=(d.attempt ?? d.call ?? d.click ?? d.shown ?? d.entry)?.trigger
  if (trigger==='manual') return tr('manual')
  if (trigger==='auto') return tr('auto')
  return ''
}

export function turnLabel(turn:number,language: Language) {
  const tr = messages.t(language)
  return tr('turnNumber', { turn })
}

// Only index the whole session while the user is actively looking up a turn.
// The number is a stable ID, not the position in a potentially sparse session.
function TurnJump({turns,active,attempt,language,pick}:{
  turns:TraceTurn[]; active:number; attempt:number; language: Language; pick:(index:number)=>void
}) {
  const tr = messages.t(language)
  const [open,setOpen]=React.useState(false)
  const [query,setQuery]=React.useState('')
  const [page,setPage]=React.useState(0)
  const root=React.useRef<HTMLDivElement>(null)
  const trigger=React.useRef<HTMLButtonElement>(null)
  const input=React.useRef<HTMLInputElement>(null)
  const label=tr('jumpToTurn')
  const matches=React.useMemo(()=>{
    if (!open) return []
    const ids:number[]=[]
    for (let i=turns.length-1;i>=0;i--) {
      if (!query || String(turns[i]!.turn).startsWith(query)) ids.push(i)
    }
    return ids
  },[turns,open,query])
  const pages=Math.ceil(matches.length/PAGE_SIZE)
  const current=Math.min(page,Math.max(0,pages-1))
  const first=current*PAGE_SIZE
  const jump=(index:number)=>{
    setOpen(false)
    pick(index)
  }
  React.useEffect(()=>{
    if (!open) return
    const dismiss=(event:PointerEvent)=>{
      if (!root.current?.contains(event.target as Node)) setOpen(false)
    }
    document.addEventListener('pointerdown',dismiss)
    return ()=>document.removeEventListener('pointerdown',dismiss)
  },[open])
  return <div ref={root} className="nt-jump"
    onBlur={e=>{ if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) setOpen(false) }}
    onKeyDown={e=>{
      if (e.key==='Escape' && open) {
        e.stopPropagation()
        setOpen(false)
        trigger.current?.focus()
      }
    }}>
    <button ref={trigger} type="button" data-turn-jump="" title={label} aria-label={label}
      aria-expanded={open} aria-haspopup="dialog" onClick={()=>{
        setQuery('')
        setPage(0)
        setOpen(!open)
      }}><Mark name="down" size={14}/></button>
    {open && <div className="nt-turn-lookup" role="dialog" aria-label={label}>
      <input ref={input} data-turn-search="" autoFocus inputMode="numeric" autoComplete="off"
        aria-label={label} placeholder={tr('enterTurnNumber')} value={query}
        onChange={e=>{
          setQuery(e.currentTarget.value.trim().replace(/^0+(?=\d)/,''))
          setPage(0)
        }}
        onKeyDown={e=>{
          if (e.nativeEvent.isComposing) return
          if (e.key==='Enter') {
            e.preventDefault()
            const index=matches.find(i=>String(turns[i]!.turn)===query)
            if (index!==undefined) jump(index)
          } else if (e.key==='ArrowDown') {
            e.preventDefault()
            root.current?.querySelector<HTMLButtonElement>('[data-turn-option]')?.focus()
          }
        }}/>
      <div className="nt-turn-options" key={first+'-'+query}>
        {!matches.length && <p role="status">{tr('noMatchingTurns')}</p>}
        {matches.slice(first,first+PAGE_SIZE).map(i=>{
          const {turn,attempts}=turns[i]!
          const rows=(i===active ? attempts[attempt] : attempts.at(-1))!
          const d=traceDetails(rows)
          return <button type="button" key={turn} data-turn-option={turn} aria-current={i===active}
            data-tone={tone(d.state)} onClick={()=>jump(i)}>
            <i/>{turnLabel(turn,language)}<span>{caption('outcomes',d.state,language)}</span>
            <time>{clock(requestTime(rows),false)}</time>
          </button>
        })}
      </div>
      {pages>1 && <div className="nt-row">
        <button type="button" disabled={!current} onClick={()=>{setPage(current-1);input.current?.focus()}}>
          {tr('previous')}</button>
        <span>{current+1} / {pages}</span>
        <button type="button" disabled={current===pages-1} onClick={()=>{setPage(current+1);input.current?.focus()}}>
          {tr('next')}</button>
      </div>}
    </div>}
  </div>
}

// Reverse a small slice for display. All callbacks keep the original indices,
// including Home/End jumps far outside the rendered window.
export function TraceNavigation({turns,active,attempt,pick,language,pinned,tools,panelId,live}:{
  turns:TraceTurn[]; active:number; attempt:number; pick:PickAttempt; language: Language; pinned:boolean
  tools:React.ReactNode; panelId:string; live:number
}) {
  const tr = messages.t(language)
  const first=Math.max(0,Math.min(active-Math.floor(TAB_COUNT/2),turns.length-TAB_COUNT))
  const end=Math.min(first+TAB_COUNT,turns.length)
  const visible=turns.slice(first,end).reverse()
  const digits=visible.reduce((width,t)=>Math.max(width,String(t.turn).length),2)
  const sizing={'--slots':Math.min(visible.length,10),'--extra':(digits-2)*8+'px'} as React.CSSProperties
  const list=React.useRef<HTMLDivElement>(null)
  const focusTab=React.useRef(false)
  const [overflow,setOverflow]=React.useState(false)
  const jump=turns.length>4 || (turns.length>1 && overflow)
  const selectTurn=(i:number)=>{
    if (i===active) {
      list.current?.querySelector<HTMLButtonElement>('[aria-selected=true]')?.focus()
      return
    }
    focusTab.current=true
    pick(i)
  }
  React.useLayoutEffect(()=>{
    const strip=list.current!
    const frame=strip.parentElement!
    const selected=strip.querySelector<HTMLButtonElement>('[aria-selected=true]')!
    if (focusTab.current) {
      selected.focus({preventScroll:true})
      focusTab.current=false
    }
    const reveal=()=>{
      const bounds=strip.getBoundingClientRect()
      const tab=selected.getBoundingClientRect()
      if (tab.left<bounds.left) strip.scrollLeft+=tab.left-bounds.left
      else if (tab.right>bounds.right) strip.scrollLeft+=tab.right-bounds.right
      // The frame includes space for the jump button, even between tab widths.
      if (turns.length<=4) setOverflow(strip.scrollWidth>frame.clientWidth)
    }
    reveal()
    if (typeof ResizeObserver==='undefined') return
    const observer=new ResizeObserver(reveal)
    observer.observe(strip)
    observer.observe(frame)
    return ()=>observer.disconnect()
  },[turns,active,jump,pinned])
  const last=turns.length-1
  const label=tr('turns')
  const latest=tr('followLatestAttempt')
  const buttons=<div className="nt-turns" ref={list} role="tablist" aria-label={label}
    onKeyDown={event=>{
      if (event.altKey || event.metaKey || event.ctrlKey || event.nativeEvent.isComposing) return
      const i=event.key==='ArrowLeft' ? Math.min(last,active+1) : event.key==='ArrowRight' ? Math.max(0,active-1)
        : event.key==='Home' ? last : event.key==='End' ? 0 : -1
      if (i<0) return
      event.preventDefault()
      selectTurn(i)
    }}>
    {visible.map(({turn,attempts},position)=>{
      const i=end-1-position
      const selected=i===active
      const d=traceDetails((selected ? attempts[attempt] : attempts.at(-1))!)
      const hint=turnLabel(turn,language)+' · '+caption('outcomes',d.state,language)
      return <button type="button" key={turn} data-trace-turn={turn} data-tone={tone(d.state)}
        id={panelId+'-turn-'+turn} role="tab" aria-controls={panelId} aria-selected={selected}
        aria-posinset={turns.length-i} aria-setsize={turns.length}
        aria-label={hint} title={hint} tabIndex={selected?0:-1}
        onClick={()=>selectTurn(i)}><i/>{String(turn).padStart(2,'0')}</button>
    })}
  </div>
  return <div className="nt-ribbon" data-count={turns.length} data-current-attempt={attempt}>
    <div className="nt-turn-track">
      <div className="nt-turn-frame" style={sizing}>
        {buttons}
        {jump && <TurnJump turns={turns} active={active} attempt={attempt} language={language} pick={selectTurn}/>}
      </div>
    </div>
    {pinned && <button type="button" className="nt-latest" aria-label={latest} title={latest}
      onClick={()=>{focusTab.current=true; pick(live)}}><Mark name="skip" size={14}/></button>}
    {tools}
  </div>
}
