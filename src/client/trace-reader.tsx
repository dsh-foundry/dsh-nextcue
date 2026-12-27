import * as React from 'react'
import { describeField, toneOf } from './trace-fields.js'
import { identifies, locations, passageMatches, sameTarget, type Target } from './trace-location.js'
import { centerText } from './trace-scroll.js'
import { TraceMarkdown, type MarkdownRange } from './trace-markdown.js'
import { instructionText, memoryIntents, type Piece, type Snapshot } from './trace-prompt.js'
import type { Outline } from './trace-context.js'
import { tokenLabel, type PromptTokens } from './trace-tokens.js'
import { inspector as messages } from './catalogs.js'
import type { Language } from './messages.js'

type Props = {
  snapshot: Snapshot; parts:Piece[]; tokens:PromptTokens; outline:Outline
  language: Language; expanded:boolean; initial:Target|undefined
  origin:React.ReactNode
  revealSource:(p:Piece)=>void
  children:(jump:(p:Piece)=>void)=>React.ReactNode
}

function Raw({snapshot,parts,focus,tokens}:{snapshot:Snapshot;parts:Piece[];focus:Target|undefined;tokens:PromptTokens}) {
  return <>{snapshot.messages.map(({role,text},i)=>{
    const active=focus?.message===i && parts.find(p=>identifies(p,focus))
    return <section key={i} className="nt-message">
      <div className="nt-row"><b>#{i+1} · {role}</b><span>{tokenLabel(tokens.messages[i]!,tokens.estimated || tokens.messages.length>1)}</span></div>
      <pre data-prompt-message={i} dir="auto">{active ? <>{text.slice(0,active.start)}<mark tabIndex={-1} data-reader-target="">
        {focus.quoteStart!==undefined && focus.quoteEnd!==undefined
          ? <>{text.slice(active.start,focus.quoteStart)}<strong data-source-hit="">{text.slice(focus.quoteStart,focus.quoteEnd)}</strong>{text.slice(focus.quoteEnd,active.end)}</>
          : text.slice(active.start,active.end)}</mark>{text.slice(active.end)}</> : text}</pre>
    </section>
  })}</>
}

// Strip the transport delimiters only on host-owned spans. Raw mode always
// retains the complete request, including its envelopes and JSON escaping.
function instructions(p:Piece) {
  return instructionText(p).split('\n').filter(line=>
    !/^(?:One JSON|Else JSON|Draft keys required|Example only\.|Return one |If stopped,|NDJSON only\.|Only for open discussion add|For open give up to)/u.test(line)).join('\n\n')
}
function cards(parts:Piece[],language: Language,snapshot:Snapshot) {
  const tr = messages.t(language)
  let turn=0
  return parts.flatMap((part,index)=>{
    if (part.role==='user') turn++
    const dialogue=!!part.role
    const system=snapshot.messages[part.message]?.role==='system'
    const custom=system && part.key==='GenerationRules'
    const role=part.role ?? (custom?'custom':system?'system':part.source==='rules'?'instructions':part.source==='policy'?'policy':part.taskKind ?? 'data')
    const label=dialogue ? (turn ? tr('turnNumber', { turn }) : tr('earlier'))
      : custom ? tr('customGenerationRules')
      : system ? tr('fixedInstructions')
      : part.source==='rules' ? tr('embeddedInstructions')
      : part.source==='policy' ? tr('turnPolicy')
      : part.task ? (part.taskKind==='goal' ? tr('goal') : tr('todo'))
      : part.source==='trajectory' ? tr('trajectory')
      : part.source==='limits' ? tr('limits')
      : part.source==='profile' ? tr('profile')
      : part.source==='memory' ? tr('memory') : part.key
    const content=dialogue || custom ? part.value : part.task ?? (part.source==='rules' || part.source==='policy' ? instructions(part)
      : part.source==='profile' ? toneOf([part],language)
      : part.source==='memory' ? memoryIntents(part)?.join(' · ')
      : describeField(part,language,snapshot) || (part.source==='limits' && part.value==='[]' ? '' : part.value))
    if (!content?.trim() && !dialogue && !part.task) return []
    return [{part,index,role,label,text:content ?? '',group:dialogue ? turn : -1-index}]
  })
}

function readerTarget(paper:HTMLElement) {
  const anchor=paper.querySelector<HTMLElement>('[data-reader-target]')
  if (!anchor) return
  const target=anchor.querySelector<HTMLElement>('[data-source-hit]') ?? anchor
  const table=target.closest<HTMLElement>('.nt-md-table')
  const body=target.closest<HTMLElement>('.nt-md,pre[data-prompt-message]') ??
    anchor.querySelector<HTMLElement>(':scope > .nt-md,:scope > bdi')
  return {target,body,table}
}

function center(paper:HTMLDivElement) {
  const current=readerTarget(paper)
  if (!current) return
  const {target,body,table}=current
  if (table) {
    const rect=target.getBoundingClientRect()
    const frame=table.getBoundingClientRect()
    if (rect.left<frame.left || rect.right>frame.right)
      table.scrollLeft+=rect.left-frame.left-Math.max(0,(frame.width-rect.width)/2)
  }
  // Resolve the local offset before measuring the card in the outer paper.
  // Prefer the whole card when it fits so its role and turn stay in view.
  if (body) {
    if (body.contains(target)) centerText(body,target)
    else body.scrollTop=0
  }
  const card=target.closest<HTMLElement>('[data-reader-role],.nt-message')
  centerText(paper,card && card.offsetHeight<=paper.clientHeight-12 ? card : target)
}

function outsidePaper(paper:HTMLDivElement) {
  const current=readerTarget(paper)
  if (!current) return false
  const {target,body,table}=current
  const rect=target.getBoundingClientRect()
  let {top,bottom,left,right}=paper.getBoundingClientRect()
  if (body?.contains(target)) {
    const bounds=body.getBoundingClientRect()
    top=Math.max(top,bounds.top)
    bottom=Math.min(bottom,bounds.bottom)
  }
  if (table) {
    const bounds=table.getBoundingClientRect()
    left=Math.max(left,bounds.left)
    right=Math.min(right,bounds.right)
  }
  return rect.bottom<=top || rect.top>=bottom || rect.right<=left || rect.left>=right
}

export function PromptReader({snapshot,parts,tokens,outline,language,initial,expanded,revealSource,origin,children}:Props) {
  const tr = messages.t(language)
  const [selection,select]=React.useState(initial)
  const [raw,setRaw]=React.useState(false)
  const [away,setAway]=React.useState(false)
  const paper=React.useRef<HTMLDivElement>(null)
  const entries=React.useMemo(()=>cards(parts,language,snapshot),[parts,language,snapshot])
  const targets=React.useMemo(()=>locations(snapshot,outline,initial),[snapshot,outline,initial])
  const active=entries.find(row=>identifies(row.part,selection))
  const source=active?.part ?? parts.find(p=>identifies(p,selection))
  const excerpt=source && selection?.from!==undefined ? (source.task ?? source.value).slice(selection.from,selection.to) : ''
  const passage=outline.rows.find(row=>identifies(row.part,selection))
  const spot=passage ? passageMatches(passage).findIndex(m=>m.from===selection?.from && m.value===excerpt) : -1
  const at=selection ? targets.findIndex(t=>sameTarget(t,selection)) : -1
  const sourceLine=source && selection && snapshot.messages[source.message]!.text.slice(0,selection.quoteStart ?? source.start).split('\n').length
  const where=active ? [active.label,active.part.role].filter(Boolean).join(' · ') : source?.key
  const checkPosition=()=>{
    const area=paper.current
    if (!area) return
    setAway(outsidePaper(area))
  }
  React.useLayoutEffect(()=>{
    const el=paper.current
    if (!el) return
    const hit=el.querySelector<HTMLElement>('[data-reader-target]')
    if (hit) hit.focus({preventScroll:true})
    else el.scrollTop=0
    const scope=el.closest('.nt-timeline')
    const left=Array.from(scope?.querySelectorAll<HTMLElement>('.nt-events [data-passage]') ?? [])
      .find(line=>line.dataset.passage===source?.key)
    left?.setAttribute('data-reader-focus','')
    const hits=left?.querySelectorAll('[data-spot="'+spot+'"]')
    hits?.forEach(hit=>hit.setAttribute('data-reader-match',''))
    const align=()=>{
      center(el)
      const box=left?.querySelector('bdi')
      if (box && hits?.[0]) centerText(box,hits[0])
      checkPosition()
    }
    align()
    const observer=typeof ResizeObserver!=='undefined' ? new ResizeObserver(align) : null
    observer?.observe(el)
    const body=readerTarget(el)?.body
    if (body) observer?.observe(body)
    return ()=>{
      observer?.disconnect()
      left?.removeAttribute('data-reader-focus')
      hits?.forEach(hit=>hit.removeAttribute('data-reader-match'))
    }
  },[selection,raw,expanded,source,language,spot])
  const jump=(p:Piece)=>{
    setRaw(false)
    select({message:p.message,start:p.start})
  }
  const map=entries.filter((entry,i,all)=>entry.group>=0 && all.findIndex(row=>row.group===entry.group)===i)
  const head=entries.find(entry=>entry.part.source==='rules')
  const rules=entries.find(entry=>entry.role==='custom')
  const policy=entries.find(entry=>entry.part.source==='policy')
  if (rules) map.unshift(rules)
  if (head && head!==rules) map.unshift(head)
  if (policy) map.push(policy)
  const locate=(prev:boolean)=>select(targets[(at+(prev?-1:1)+targets.length)%targets.length])
  return <div className="nt-prompt" data-reader={raw?'raw':'markdown'}>
    <div className="nt-reader-top">
      {origin}
      <span>{tr('prompt')} · {raw?tr('source'):'Markdown'}</span>
      <small>{tokenLabel(tokens.total,tokens.estimated)}</small>
      <div data-prompt-raw="">
        <button type="button" data-reader-mode="" onClick={()=>setRaw(!raw)}
          aria-label={raw ? tr('showMarkdown') : tr('showPromptSource')}>
          {raw?'Markdown':tr('source')}</button>
      </div>
    </div>
    {source && <div className="nt-locator" aria-live="polite">
      <button type="button" data-recenter="" onClick={()=>{if(paper.current) center(paper.current)}} title={where+' · L'+sourceLine}>
        <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" aria-hidden="true">
          <circle cx="8" cy="8" r="5"/><path d="M8 0v5m0 6v5M0 8h5m6 0h5"/><circle cx="8" cy="8" r="1"/>
        </svg>
        <b>{away ? tr('return') : tr('locate')}</b>
        <span>{where} · L{sourceLine}</span>
      </button>
      {at>=0 && targets.length>1 && <div className="nt-reader-arrows">
        <button type="button" data-reader-prev="" aria-label={tr('previousPassage')} onClick={()=>locate(true)}>‹</button>
        <span>{at+1} / {targets.length}</span>
        <button type="button" data-reader-next="" aria-label={tr('nextPassage')} onClick={()=>locate(false)}>›</button>
      </div>}
    </div>}
    <div className="nt-reader-paper" ref={paper} onScrollCapture={checkPosition} onKeyDown={event=>{
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.nativeEvent.isComposing) return
      if (event.key!=='PageUp' && event.key!=='PageDown') return
      const item=event.target as HTMLElement
      const body=item.matches('[data-reader-role]')
        ? item.querySelector<HTMLElement>(':scope > .nt-md,:scope > bdi')
        : item.closest<HTMLElement>('.nt-md,pre[data-prompt-message]')
      if (!body) return
      const before=body.scrollTop
      body.scrollTop+=(event.key==='PageUp'?-1:1)*Math.max(1,body.clientHeight-24)
      if (body.scrollTop!==before) event.preventDefault()
    }}>
      {raw ? <Raw {...{snapshot,parts,tokens}} focus={selection}/> : <>
        {entries.length ? entries.map(({part,index,role,label,text})=>{
          const selected=source===part
          const ranges:MarkdownRange[]=targets.flatMap(t=>{
            if (!identifies(part,t) || t.from===undefined || t.to===undefined) return []
            const hit=!!selection && sameTarget(t,selection)
            return [{start:t.from,end:t.to,active:hit,
              label:(hit?tr('backToFlow'):tr('locate'))+' · '+text.slice(t.from,t.to),
              onSelect:()=>hit ? revealSource(part) : select(t)}]
          })
          return <article key={index} data-reader-block={index} data-reader-role={role} data-reader-target={selected?'':undefined}
            tabIndex={selected?-1:undefined}>
            <header><code>{role}</code><span>{label}</span>
              {selected && <button type="button" data-reader-back="" onClick={()=>revealSource(part)}
                title={tr('backToFlow')}>← {tr('flow')}</button>}
            </header>
            {part.role || part.task || part.source==='rules' || part.source==='policy' ? <TraceMarkdown text={text} ranges={ranges}/>
              : <bdi dir="auto">{text}</bdi>}
          </article>
        }) : snapshot.messages.map((m,i)=><article key={i} data-reader-role={m.role}>
          <header><code>{m.role}</code></header><TraceMarkdown text={m.text}/>
        </article>)}
        {source && !active && <button type="button" className="nt-link" onClick={()=>setRaw(true)}>
          {tr('locateFieldInSource')}</button>}
      </>}
      {children(jump)}
    </div>
    {!raw && map.length>1 && <nav className="nt-reader-map" aria-label={tr('promptSections')}>
      {map.map(item=><button key={item.index} type="button" aria-current={active?.group===item.group?'location':undefined} onClick={()=>{
        const el=paper.current
        const block=el?.querySelector('[data-reader-block="'+item.index+'"]')
        if (el && block) {
          const body=block.querySelector<HTMLElement>(':scope > .nt-md,:scope > bdi')
          if (body) body.scrollTop=0
          el.scrollTop+=block.getBoundingClientRect().top-el.getBoundingClientRect().top-8
        }
      }}>{item.label}</button>)}
    </nav>}
  </div>
}
