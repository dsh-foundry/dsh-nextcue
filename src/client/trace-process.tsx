import { measuredInput } from './trace-tokens.js'
import * as React from 'react'
import { centerText } from './trace-scroll.js'
import { readDecisionTrace } from '../host/decision-trace.js'
import type { StoredRow } from './ledger-stats.js'
import { BranchIcon } from './trace-branch-route.js'
import { branchTitle, Fork, traceBranches, type Branch } from './trace-branches.js'
import { candidatePaths, ExposureFork, intentLabel } from './trace-candidates.js'
import { clientSpans, clock, eventTime, ms, position, stageIcons, traceEvents, type TraceEvent } from './trace-events.js'
import { SceneBody, type SceneData } from './trace-scene.js'
import { primaryBranch, TraceResult } from './trace-result.js'
import { RequestSummary } from './trace-request.js'
import { REQUEST_SPLIT_WIDTH } from './trace-process-styles.js'
import { Excerpts, workflow, Workflow, WorkflowSection } from './trace-workflow.js'
import { requestOutline } from './trace-context.js'
import { InputStrip, timelineSources } from './trace-sources.js'
import { traceInput } from './ledger.js'
import { traceDetails } from './trace.js'
import { timeline as messages } from './catalogs.js'
import type { Language } from './messages.js'

export type ToolPanel = {
  open:boolean; requestLabel:string; launcher:React.RefObject<HTMLButtonElement>; hide:()=>void
  attempt:number; requestCount:number; selectAttempt:(next:number)=>void
}
type Props = SceneData & {
  tools:ToolPanel
  turnLink:React.ReactNode
  rows:StoredRow[]
  compare:React.ReactNode
  status:React.ReactNode
  suspended:boolean
  canCompare:boolean
}
type Focus = { key:string; branch:number; open:boolean; exposure?:number; passage?:string; spot?:number }
const displayKey = (step:number,view:number)=> '[data-exposures="'+step+'"] [data-exposure="'+view+'"]'
function Glyph({ path }: {path:string}) {
  return <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.8"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={path}/></svg>
}

function recordName(event:TraceEvent) {
  if (event.waiting) return 'pending'
  switch (event.stage) {
    case 'input': return 'inputSummary'
    case 'prompt': return 'prompt'
    case 'checks': return 'validation'
    case 'rank': return 'ranking'
    default: return String(event.row.event)
  }
}

// A display may contain several paths. A feedback event only belongs to the
// path carrying its exposure key. Screen position cannot establish either.
function connected(b:Branch,item:TraceEvent) {
  if (item.stage==='checks') return true
  if (item.stage==='rank') return !!b.slot.final
  if (item.stage==='display') return !!b.shown?.views.some(view=>item.batch?.includes(view))
  if (item.stage==='action') return !!b.shown?.actions.includes(item.row)
  return false
}

function pathSummary(b:Branch,item:TraceEvent,language: Language) {
  const tr = messages.t(language)
  const {rank,final} = b.slot
  const title = branchTitle(b,language)
  if (item.stage==='checks') return title+' · '+(rank ? tr('valid')+'#'+rank : tr('stopped'))
  if (item.stage==='rank') return title+' · #'+rank+(rank===final?'':' → #'+final)
  if (item.stage==='display') {
    const view = item.batch?.find(row=>b.shown?.views.includes(row))
    if (view) return title+' · '+position(view)
  }
  return title
}

function usePaneWidth(root:React.RefObject<HTMLDivElement>) {
  const [width,setWidth] = React.useState(0)
  React.useLayoutEffect(()=>{
    const el = root.current
    if (!el) return
    // A session page hides the flow temporarily. A zero width must not
    // move the inspector to a different parent and discard its open links.
    const sync = ()=>{ if (el.clientWidth) setWidth(el.clientWidth) }
    sync()
    if (typeof ResizeObserver==='undefined') return
    const observer = new ResizeObserver(sync)
    observer.observe(el)
    return ()=>observer.disconnect()
  },[root])
  return width
}

// Ratios belong to the current trace view. Clamp against the live sidebar
// width, so a narrow host resize doesn't overwrite the user's chosen split.
const dividerWidth = 9
function paneSplit(width:number,ratio:number|undefined) {
  const space=Math.max(1,width-dividerWidth)
  const min=Math.min(260,Math.floor(space*.32))
  const max=Math.max(min,space-Math.min(300,Math.max(172,Math.floor(space*.46))))
  const preferred=ratio ?? (width<450 ? .39 : width<700 ? .45 : .51)
  const left=Math.min(max,Math.max(min,Math.round(space*preferred)))
  return {space,min,max,left}
}

function Divider({sizes,control,resize,language}:{
  sizes:ReturnType<typeof paneSplit>; control:string; resize:(value:number|undefined)=>void; language: Language
}) {
  const tr = messages.t(language)
  const {space,min,max,left}=sizes
  const drag=React.useRef<{id:number;x:number;start:number}>()
  const change=(pixels:number)=>resize(Math.max(min,Math.min(max,pixels))/space)
  const label=tr('resizeWorkflow')
  return <div className="nt-splitter" data-trace-divider="" role="separator" tabIndex={0}
    aria-orientation="vertical" aria-controls={control} aria-label={label}
    aria-valuenow={left} aria-valuemin={min} aria-valuemax={max} aria-valuetext={left+' px'}
    title={label+tr('doubleClickToReset')}
    style={{width:dividerWidth}}
    onDoubleClick={()=>resize(undefined)}
    onPointerDown={e=>{
      if (!e.isPrimary || e.button!==0) return
      e.currentTarget.setPointerCapture(e.pointerId)
      drag.current={id:e.pointerId,x:e.clientX,start:left}
      e.preventDefault()
    }}
    onPointerMove={e=>{
      const start=drag.current
      if (start?.id===e.pointerId) change(start.start+e.clientX-start.x)
    }}
    onLostPointerCapture={()=>{drag.current=undefined}}
    onKeyDown={e=>{
      const step=e.shiftKey ? 32 : 12
      if (e.key==='ArrowLeft') change(left-step)
      else if (e.key==='ArrowRight') change(left+step)
      else if (e.key==='Home') change(min)
      else if (e.key==='End') change(max)
      else if (e.key==='Enter') resize(undefined)
      else return
      e.preventDefault()
      e.stopPropagation()
    }}/>
}

// Keep focus within the trace pane, even in a conversation embedded inside
// another scrollable surface. The inspector has its own scroll position.
function reveal(el:HTMLDivElement,node:HTMLElement) {
  const bounds = el.getBoundingClientRect(), row = node.getBoundingClientRect()
  if (!bounds.height || !row.height) return
  if (row.top<bounds.top) el.scrollTop-=Math.ceil(bounds.top-row.top)
  else if (row.bottom>bounds.bottom) {
    el.scrollTop+=Math.ceil(Math.min(row.top-bounds.top,row.bottom-bounds.bottom))
  }
}

export function TraceProcess(props:Props) {
  const {rows,d,language,data,pending} = props
  const tr = messages.t(language)
  const trace = React.useMemo(()=>readDecisionTrace(d.call?.decisionTrace),[d])
  const events = React.useMemo(()=>traceEvents(rows,d,language,pending,trace),[rows,d,language,pending,trace])
  // Inserting captured input before a pending response must not retarget
  // the user's selection. Same-stage events retain their ledger order.
  const keys = React.useMemo(()=>{
    const counts = new Map<string,number>()
    return events.map(({stage})=>{
      const n = counts.get(stage) ?? 0
      counts.set(stage,n+1)
      return stage+n
    })
  },[events])
  const [expanded,expand] = React.useState(false)
  const [spans,showSpans] = React.useState(false)
  const [timed,showTime] = React.useState(false)
  const [absolute,setAbsolute] = React.useState(false)
  const [comparing,compare] = React.useState(false)
  const [mode,play] = React.useState<'off'|'playing'|'paused'>('off')
  const [selection,select] = React.useState<Focus>()
  // Scoped to this execution by TraceView's turn/attempt key. Opening
  // evidence elsewhere must not change the output under comparison.
  const [inspected,previewDraft]=React.useState(0)
  const replay = mode!=='off'
  const root = React.useRef<HTMLDivElement>(null)
  const list = React.useRef<HTMLDivElement>(null)
  const pendingFocus = React.useRef<string|null>(null)
  const width = usePaneWidth(root)
  const [ratio,resize]=React.useState<number>()
  const sizes=paneSplit(width,ratio)
  const workflowId=React.useId()
  const overviewTop=React.useRef(0)
  const menu = React.useRef<HTMLElement>(null)
  const {tools}=props
  const latest = events.length-1
  const response = events.findIndex(item=>item.stage==='model')
  const forked = !!trace?.frames.some(f=>f.slots.length)
  const chosen = selection ? keys.indexOf(selection.key) : -1
  const focus = selection && chosen>=0 ? {...selection,index:chosen}
    : {index:0,branch:0,open:false}
  const index = Math.min(latest,focus.index)
  const event = events[index]
  const visible = replay ? events.slice(0,index+1) : events
  const source = d.source ?? d.attempt?.ts ?? events[0]?.row.ts
  const timing = React.useMemo(()=>clientSpans(events,source),[events,source])
  const detailed = timed || replay
  const waterfall = !!(timed && spans && timing && !replay)
  const baseline = d.source!=null ? d.manual ? tr('click') : tr('turnEnd')
    : d.attempt ? tr('request') : tr('firstEvent')

  // Rebuild the visible exposure set during playback. A later send or picker
  // must never leak into an earlier response's branch labels.
  const partial = React.useMemo(()=>{
    if (!replay) return
    const recorded = new Set(events.slice(0,index+1).flatMap(item=>item.batch ?? [item.row]))
    const seen = traceDetails(rows.filter(row=>recorded.has(row)))
    return {d:seen,data:candidatePaths(seen)}
  },[replay,events,index,rows])
  const output = !replay && !d.cached ? props.snapshot?.output : undefined
  const branches = React.useMemo(()=>traceBranches(trace,partial?.data ?? data,d,output),[trace,partial,data,d,output])
  // Never attach a completed request's quotations to a replay or a cache hit.
  const outline = React.useMemo(()=>requestOutline(d.cached ? [] : props.parts,
    props.snapshot,trace,replay ? [] : branches,language,measuredInput(partial?.d ?? d)),[partial,d,replay,props.parts,props.snapshot,trace,branches,language])
  const direct=branches.length===1 && trace?.frames.length===1 && !trace.truncated && d.count===1 &&
    d.call?.selection==='original' && branches[0]!.slot.final===1 && branches[0]!.shown?.row===d.shown && !!d.shown
  // A pass-through run can use compact validation, ranking and delivery
  // labels. Each still opens its own event.
  const linear=!!branches.length && !trace?.truncated && !!d.shown && branches.length===d.count &&
    d.call?.selection==='original' && branches.every(b=>!!b.slot.rank && b.slot.rank===b.slot.final)
  const phase = !replay || visible.some(item=>item.stage==='display') ? 3
    : visible.some(item=>item.stage==='rank') ? 2 : visible.some(item=>item.stage==='checks') ? 1 : 0
  const branch = focus.open && index===response ? branches.find(b=>b.n===focus.branch) : undefined
  const primary=primaryBranch(d,branches)
  const preview=branches.find(b=>b.n===inspected) ?? primary
  const replayInPanel=tools.open && replay
  const related = new Set(branches.filter(b=>focus.open && event && connected(b,event)).map(b=>b.n))
  const exposureIndex = focus.open && 'exposure' in focus ? focus.exposure ?? -1 : -1
  const exposure = event?.batch?.[exposureIndex]
  const display = exposure && data.exposures.get(exposure)
  const passage = !detailed && focus.open && event?.stage==='input' && 'passage' in focus
    ? outline.rows.find(row=>row.part.key===focus.passage) : undefined
  const sourceKey = event?.stage==='input' && 'passage' in focus ? focus.passage : undefined
  const spot=passage && 'spot' in focus ? focus.spot : undefined
  const focusKey = branch ? '[data-branch="'+branch.n+'"]' : exposure
    ? displayKey(index,exposureIndex) : '[data-step="'+index+'"]'

  React.useEffect(()=>{
    if (mode!=='playing') return
    if (props.suspended) { play('paused'); return }
    const timer = setTimeout(()=>{
      if (index<latest) select({key:keys[index+1]!,branch:0,open:true})
      else play('off')
    },1600)
    return ()=>clearTimeout(timer)
  },[index,latest,mode,keys,props.suspended])
  const split=focus.open && !expanded && !props.suspended && !tools.open
  const inputIndex=events.findIndex(e=>e.stage==='input')
  const section=event && (['entry','request','input'].includes(event.stage) ? 1
    : ['display','action'].includes(event.stage) ? 3 : 2)
  const target=(key:string)=>list.current?.querySelector<HTMLElement>(key) ??
    list.current?.querySelector<HTMLElement>('[data-phase-open="'+section+'"]')
  React.useLayoutEffect(()=>{
    if (!focus.open && list.current) list.current.scrollTop=overviewTop.current
  },[focus.open])
  // Reopening a request returns to the workflow. During playback only
  // show the current event, even when the main column is hidden.
  React.useLayoutEffect(()=>{
    if (!tools.open || replay) return
    showTime(false)
    compare(false)
  },[tools.open,replay])
  React.useLayoutEffect(()=>{
    if (props.suspended) return
    if (tools.open) {
      const panel=menu.current
      if (panel && !panel.contains(panel.ownerDocument.activeElement)) {
        panel.scrollTop=0
        const target=panel.querySelector<HTMLSelectElement>('[data-request-attempt]') ?? panel
        target.focus({preventScroll:true})
      }
      return
    }
    if (comparing || expanded) return
    const el=list.current
    const toFocus=pendingFocus.current
    pendingFocus.current=null
    if (toFocus) target(toFocus)?.focus({preventScroll:true})
    if (!el || !focus.open || (!detailed && !branch && !exposure && index!==inputIndex)) return
    const node=target(focusKey)
    const active=node?.querySelector<HTMLElement>('[data-passage][data-active=true]') ?? node
    if (!active) return
    const sync=()=>reveal(el,active)
    sync()
    if (typeof ResizeObserver==='undefined') return
    const observer=new ResizeObserver(sync)
    observer.observe(el)
    observer.observe(active)
    const context=el.querySelector('[data-flow-node="context"]')
    if (context) observer.observe(context)
    return ()=>observer.disconnect()
  },[focusKey,events.length,width,expanded,selection,focus.open,comparing,detailed,props.suspended,props.snapshot,tools.open])
  function dismissTools() {
    tools.hide()
    tools.launcher.current?.focus({preventScroll:true})
  }
  function move(next:number,n=0,toggle=false,keyboard=false,sourceKey?:string,hit?:number) {
    if (next<0 || next>latest) return
    if (tools.open && !replay) {
      tools.hide()
      expand(false)
      compare(false)
      toggle=false
    }
    if (n) previewDraft(n)
    const same = index===next && (branch?.n ?? 0)===n && !exposure && sourceKey===('passage' in focus ? focus.passage : undefined) && hit===spot
    select({key:keys[next]!,branch:n,open:props.suspended || !(toggle && same && focus.open && !replay),...(sourceKey && {passage:sourceKey}),...(hit!=null && {spot:hit})})
    if (replay && !n) play('paused')
    if (keyboard) pendingFocus.current=n ? '[data-branch="'+n+'"]' : '[data-step="'+next+'"]'
  }
  function choose(n:number) {
    expand(false)
    if (replay) play('off')
    move(response,n,true,true)
  }
  function selectDisplay(destination:number,view:number) {
    if (!events[destination]?.batch?.[view] || replay || forked) return
    if (tools.open) tools.hide()
    select({key:keys[destination]!,exposure:view,branch:0,open:true})
    pendingFocus.current=displayKey(destination,view)
  }
  function toggleDisplay(step:number,view:number) {
    if (step===index && view===exposureIndex) close()
    else selectDisplay(step,view)
  }
  function follow(row:StoredRow) {
    expand(false)
    const destination = events.findIndex(item=>item.batch?.includes(row) || item.row===row)
    const view = events[destination]?.batch?.indexOf(row)
    if (!forked && view!==undefined && view>=0 && !replay && row!==exposure) selectDisplay(destination,view)
    else move(destination,0,false,true)
  }
  function restore() {
    expand(false)
    pendingFocus.current=focusKey
  }
  function close() {
    restore()
    if (replay) play('off')
    select({key:keys[index]!,branch:0,open:false})
  }
  if (!event) return <p className="nt-unavailable">{tr('noRecognizedEvents')}</p>
  const title = branch ? branchTitle(branch,language) : exposure ? intentLabel(exposure,language) : event.title
  const comparisonTitle = props.canCompare ? tr('compare') : tr('details')
  const comparisonAction = comparing ? tr('back') : comparisonTitle
  const inFork = !!(branch || exposure)
  const part = branch ? branch.n-1 : exposure ? exposureIndex : index
  const parts = branch ? branches.length : exposure ? event.batch?.length ?? 1 : events.length
  function step(delta:number) {
    if (branch) move(response,branch.n+delta)
    else if (exposure) selectDisplay(index,exposureIndex+delta)
    else move(index+delta)
  }
  const inspector = focus.open && <section tabIndex={-1} className="nt-inspector" onKeyDown={e=>{
    if (e.target!==e.currentTarget || e.altKey || e.ctrlKey || e.metaKey || e.nativeEvent.isComposing) return
    const delta=e.key==='ArrowDown' || e.key==='ArrowRight' ? 1 : e.key==='ArrowUp' || e.key==='ArrowLeft' ? -1 : 0
    if (!delta) return
    if (!inFork && e.key==='ArrowRight' && !replay && index===response && forked) choose(1)
    else if (!inFork && e.key==='ArrowRight' && !replay && event.batch && !forked) selectDisplay(index,0)
    else if (!inFork && !detailed && event.stage==='input' && (e.key==='ArrowRight' || e.key==='ArrowLeft')) {
      const at=outline.rows.findIndex(row=>row.part.key===passage?.part.key)
      move(index,0,false,true,outline.rows[Math.min(at+delta,outline.rows.length-1)]?.part.key)
    } else if (inFork && e.key==='ArrowLeft') move(index,0,false,true)
    else if (part+delta>=0 && part+delta<parts) step(delta)
    else return
    e.preventDefault()
    e.stopPropagation()
  }} data-tone={event.color} aria-label={tr('eventInspector')}>
    <div className="nt-inspector-head">
      <span aria-live="polite">{branch ? <BranchIcon name={branch.slot.action ?? 'fork'}/>
        : <Glyph path={stageIcons[event.stage]}/>}<b>{title}</b></span>
      {detailed && !inFork && !replayInPanel && <code>{recordName(event)}</code>}
      <div>
        {parts>1 && <><button type="button" aria-label={inFork ? tr('previousBranch') : tr('previousEvent')} disabled={part===0}
          onClick={()=>step(-1)}><Glyph path="m15 5-7 7 7 7"/></button>
        {(inFork || detailed) && !replayInPanel && <span>{part+1} / {parts}</span>}
        <button type="button" aria-label={inFork ? tr('nextBranch') : tr('nextEvent')} disabled={part===parts-1}
          onClick={()=>step(1)}><Glyph path="m9 5 7 7-7 7"/></button></>}
        {!replayInPanel && <><button type="button" data-expand-scene="" aria-pressed={expanded}
          title={expanded ? tr('restoreInspector') : tr('expandInspector')}
          aria-label={expanded ? tr('restoreInspector') : tr('expandInspector')}
          onClick={()=>{ expand(!expanded); if (replay) play('paused') }}>
          <Glyph path={expanded ? 'M9 3v6H3 M15 3v6h6 M3 15h6v6 M21 15h-6v6' : 'M3 9V3h6 M15 3h6v6 M3 15v6h6 M21 15v6h-6'}/>
        </button>
        <button type="button" data-close-scene="" aria-label={tr('closeInspector')}
          onClick={close}><Glyph path="m6 6 12 12M6 18 18 6"/></button></>}
      </div>
    </div>
    <SceneBody key={focusKey+'-'+recordName(event)+(sourceKey ?? '')+'-'+spot} {...props} {...partial} passage={passage} sourceKey={sourceKey} outline={outline} spot={spot}
      revealSource={part=>{
        if (expanded) expand(false)
        const area=list.current
        if (!area) return
        const line=Array.from(area.querySelectorAll<HTMLElement>('[data-passage]')).find(el=>el.dataset.passage===part.key)
        const match=line?.querySelector('[data-reader-match]')
        const box=line?.querySelector('bdi')
        if (box && match) centerText(box,match)
        const item=line?.closest<HTMLElement>('button') ?? target(focusKey)
        if (!item) return
        item.focus({preventScroll:true})
        const destination=line ?? item
        reveal(area,destination)
        destination.animate?.([{backgroundColor:'var(--edge)'},{backgroundColor:'transparent'}],{duration:750})
      }}
      event={event} branch={branch} exposure={exposure} trace={trace} branches={branches} choose={choose} follow={follow} replay={replay} expanded={expanded}/>
  </section>
  // These buttons are shared between the request details and the full timeline.
  // Only the context chart remains a step button on the three-node canvas.
  function button(i:number,render?:(stamp:string,related:string|undefined)=>React.ReactNode) {
    const item=visible[i]!
    const span=waterfall && timing ? timing.spans.get(item) : null
    const stamp=span ? ms(span.duration) : eventTime(item,source,!waterfall && absolute,language)
    const hint=item.derived ? tr('derivedTime')
      : item.waiting ? item.summary : span ? ms(span.start)+' → '+ms(span.start+span.duration) : clock(item.row.ts)
    const selected=index===i && !branch && !exposure && focus.open
    const tied=branch ? connected(branch,item) : !!display && (index===i || display.actions.includes(item.row))
    const related=!tied ? undefined : branch ? pathSummary(branch,item,language)
      : exposure ? intentLabel(exposure,language)+' · '+position(exposure) : undefined
    const facts=!render && item.stage==='input' && traceInput(item.row.inputSummary)
    const value=related ?? (facts ? timelineSources({facts,outline,language}) : item.summary)
    const input=render && item.stage==='input' && outline.rows.length
    return <button type="button" key={keys[i]} className="nt-event" data-step={i} data-stage={item.stage} data-jump={item.stage}
      data-tone={item.color} data-related={tied} data-last={i===visible.length-1 && !(i===response && trace?.frames.length) && (forked || !item.batch || replay)}
      data-branch-route={item.stage==='prompt'?'':undefined}
      aria-label={render && (item.stage==='request' || item.stage==='entry') ? item.title+' · '+value : undefined} aria-expanded={selected} tabIndex={render || index===i ? 0 : -1}
      onClick={e=>{
        const el=e.target as Element
        if (input && el.closest('[data-passage]')) {
          const range=window.getSelection()
          if (range && !range.isCollapsed && range.containsNode(e.currentTarget,true)) return
        }
        const source=item.stage==='input' ? el.closest<HTMLElement>('[data-passage]')?.dataset.passage
          ?? el.closest<HTMLElement>('[data-source-status]')?.dataset.sourceStatus
          ?? el.closest<HTMLElement>('[data-input-layer]')?.dataset.inputLayer
          ?? el.closest<HTMLElement>('[data-layer-bar]')?.dataset.layerBar : undefined
        const hit=el.closest<HTMLElement>('[data-spot]')?.dataset.spot
        move(i,0,true,true,source,hit===undefined ? undefined : Number(hit))
      }}
      title={input ? tr('excerptNavigation') : item.title+' · '+value+' · '+hint}>
      {render ? render(stamp,related) : <>
        <span><Glyph path={stageIcons[item.stage]}/></span><b>{item.title}</b>
        {span && timing ? <span className="nt-track" aria-label={hint}>{span.duration>0 &&
          <i style={{left:100*span.start/timing.total+'%',width:100*span.duration/timing.total+'%'}}/>}</span>
          : <span className="nt-event-value">{value}</span>}
        <time data-derived={!!item.derived}>{stamp}</time>
        <span className="nt-chevron" aria-hidden="true">›</span>
      </>}
    </button>
  }
  function detail(i:number) {
    const item=visible[i]!
    const hasFork=i===response && trace && trace.frames.length>0
    return <>
      {!forked && item.batch && !replay && <div data-exposures={i}>
        <ExposureFork batch={item.batch} data={data} selected={exposure} choose={row=>toggleDisplay(i,item.batch!.indexOf(row))}
          language={language} highlight={focus.open && event?.stage==='action' ? event.row : undefined}/>
      </div>}
      {hasFork && <Fork trace={trace} branches={branches} language={language} active={branch?.n ?? 0}
        phase={phase} legend={detailed} related={related} choose={detailed || (branch && !tools.open) ? choose : previewDraft} outline={outline}
        primary={detailed ? undefined : primary} preview={detailed ? undefined : preview}/>}
    </>
  }
  const rich=timed || replay || comparing
  const facts=traceInput(d.call?.inputSummary)
  const toolsTitle=tr('requestDetails')
  const groups=workflow(visible)
  const groupNames={
    start:tr('triggerRequest'),input:tr('contextSources'),
    prompt:tr('promptStrategy'),decision:tr('modelResponse'),
    filter:tr('validationRanking'),delivery:tr('displayFeedback'),
  }
  const toolbar=<div className="nt-event-tools nt-tools-main" role="group" aria-label={tr('trace')}>
      {replay ? <b>{tr('replay')+(index+1)+' / '+events.length}</b> : (!tools.open || detailed) && props.status}
      {!replay && <>
        <button type="button" data-timed="" title={tr('timeline')} aria-label={tr('timeline')} aria-pressed={timed} onClick={()=>{tools.hide();expand(false);compare(false);showTime(!timed);showSpans(false);setAbsolute(false)}}>
          <Glyph path="M12 2a10 10 0 1 0 .01 0 M12 6v6l4 2"/><span>{tr('timeline')}</span></button>
        <button type="button" data-compare="" title={comparisonAction} aria-label={comparisonAction} aria-expanded={comparing} onClick={()=>{tools.hide();expand(false);compare(!comparing)}}>
          <Glyph path={comparing?'M15 6l-6 6 6 6':props.canCompare?'M12 3v18M8 6H3v12h5M16 6h5v12h-5':'M4 4h16v16H4zM8 9h8M8 14h5'}/>
          <span>{comparisonAction}</span></button>
      </>}
      <button type="button" data-trace-replay="" data-playing={replay} title={mode==='playing' ? tr('pause') : replay ? tr('resume') : tr('replayLabel')}
        aria-label={mode==='playing' ? tr('pause') : replay ? tr('resume') : tr('replayLabel')} disabled={latest<1 || pending}
        onClick={()=>{
          if (!replay) tools.hide()
          expand(false)
          if (!replay) { move(0); showSpans(false); compare(false) }
          play(mode==='playing' ? 'paused' : 'playing')
        }}>
        <Glyph path={mode==='playing' ? 'M8 5v14 M16 5v14' : 'M6 4v16l13-8z'}/>
        <span>{mode==='playing' ? tr('pause') : replay ? tr('resume') : tr('replayLabel')}</span>
      </button>
      {replay && <button type="button" data-stop-replay="" onClick={()=>play('off')}>{tr('exit')}</button>}
    </div>
  return <div ref={root} className="nt-workbench" data-tools={tools.open}
    data-expanded={expanded && focus.open && !props.suspended && !tools.open} data-split={split} onKeyDown={e=>{
    if (props.suspended || e.key!=='Escape' || e.nativeEvent.isComposing) return
    if (tools.open) dismissTools()
    else if (comparing) {
      compare(false)
      root.current?.querySelector<HTMLButtonElement>('[data-compare]')?.focus({preventScroll:true})
    }
    else if (expanded) restore()
    else if (replay) play('off')
    else if (focus.open) close()
    else if (timed) showTime(false)
    else return
    e.stopPropagation()
  }}>
    <section className="nt-run-tools" ref={menu} aria-label={toolsTitle} tabIndex={-1}
      hidden={!tools.open && !rich} data-open={tools.open}>
    {tools.open && <div className="nt-inspector-head"><b>{toolsTitle}</b><small data-request-label="">{tools.requestLabel}</small><div>
      {tools.requestCount>1 && <select data-request-attempt="" aria-label={tr('selectRequestInThisTurn')}
        value={tools.attempt} onChange={e=>tools.selectAttempt(Number(e.currentTarget.value))}>
        {Array.from({length:tools.requestCount},(_,i)=>
          <option key={i} value={i}>{tr('requestPrefix')}{i+1}</option>)}
      </select>}
      <button type="button" data-close-tools="" aria-label={tr('closeRequestDetails')} onClick={dismissTools}>
        <Glyph path="m6 6 12 12M6 18 18 6"/>
      </button></div></div>}
    {(!tools.open || replay) && toolbar}
    {replayInPanel && inspector}
    {!replay && (!timed || tools.open) && <>
      {tools.open && <>
        {props.status}
        <RequestSummary key={inspected} d={d} data={data} language={language} pending={pending} wait={props.wait}
          snapshot={props.snapshot} model={props.model} trace={trace} outline={outline}
          branches={branches} primary={primary} preview={preview} inspected={inspected} sideBySide={width>=REQUEST_SPLIT_WIDTH}/>
      </>}
      <details hidden={!tools.open} key={String(tools.open)} data-request-diagnostics="" onToggle={e=>{
        const panel=menu.current
        if (!tools.open || !panel) return
        const log=e.currentTarget
        const head=panel.querySelector('.nt-inspector-head')
        panel.scrollTop=log.open ? panel.scrollTop+log.getBoundingClientRect().top-panel.getBoundingClientRect().top-(head?.clientHeight ?? 0) : 0
      }}>
        <summary><Glyph path="M4 6h9m4 0h3M4 12h3m4 0h9M4 18h9m4 0h3M13 4v4M7 10v4M13 16v4"/>
          {tr('diagnostics')}<Glyph path="m6 9 6 6 6-6"/></summary>
        {tools.open && toolbar}
        <div className="nt-run-log">
          {groups.map(group=><section key={keys[group.start]} data-group={group.kind} aria-label={groupNames[group.kind]}>
            <h4>{groupNames[group.kind]}</h4>
            {group.kind==='input' && facts
              ? <div className="nt-operation"><button type="button" data-source-summary="" className="nt-event"
                onClick={e=>move(group.start,0,false,true,(e.target as Element).closest<HTMLElement>('[data-source-status]')?.dataset.sourceStatus)}>
                <InputStrip outline={outline} facts={facts} language={language}/>
              </button></div>
              : <WorkflowSection group={group} button={button} language={language} d={d} wait={props.wait} data={data}
                  trace={trace} branches={branches} outline={outline} output={output} selectedBranch={preview?.n}
                  direct={direct} joined={linear || direct} narrow/>}
          </section>)}
        </div>
      </details>
    </>}
    </section>
    {timed && !replay && <div className="nt-event-tools nt-timers">
      {waterfall && timing ? <span>{tr('client')}{ms(timing.total)}</span>
        : <button type="button" data-time-mode="" aria-pressed={absolute}
          title={tr('toggleOffsetsAndLocalTime')} onClick={()=>setAbsolute(!absolute)}>
          {absolute ? tr('localTime') : tr('from')+baseline}</button>}
      <button type="button" data-timeline="spans" aria-pressed={waterfall} disabled={!timing}
        title={timing ? tr('clientTimingTitle') :
          tr('clientTimestampsUnavailable')} onClick={()=>showSpans(!spans)}>
        <Glyph path="M3 6h7m2 6h8M7 18h7"/>{tr('intervals')}</button>
    </div>}
    {comparing && <section className="nt-comparison" aria-label={comparisonTitle}>{props.compare}</section>}
    <section className="nt-timeline" aria-label={tr('executionTimeline')}>
      <div ref={list} className="nt-events" id={workflowId} data-sequence={detailed} role="group" aria-label={tr('inspectAnEventOrBranch')}
        style={split && width ? {flexBasis:sizes.left} : undefined}
        onScroll={e=>{ if (!focus.open) overviewTop.current=e.currentTarget.scrollTop }}
        onKeyDown={e=>{
          if (e.altKey || e.metaKey || e.ctrlKey || e.nativeEvent.isComposing) return
          const target = e.target as HTMLElement
          const lane = Number(target.closest<HTMLElement>('[data-branch]')?.dataset.branch)
          const step = Number(target.closest<HTMLElement>('[data-step]')?.dataset.step)
          const view = Number(target.closest<HTMLElement>('[data-exposure]')?.dataset.exposure)
          const group = Number(target.closest<HTMLElement>('[data-exposures]')?.dataset.exposures)
          if (!lane && !Number.isInteger(step) && !Number.isInteger(view)) return
          const up = e.key==='ArrowUp', down = e.key==='ArrowDown'
          if (!detailed && events[step]?.stage==='input' && outline.rows.length && (e.key==='ArrowRight' || e.key==='ArrowLeft')) {
            const at=outline.rows.findIndex(row=>row.part.key===passage?.part.key)
            const n=e.key==='ArrowRight' ? Math.min(at+1,outline.rows.length-1) : at-1
            move(step,0,false,true,outline.rows[n]?.part.key)
          } else if (Number.isInteger(view) && (up || down || e.key==='ArrowLeft')) {
            const n = view + (up ? -1 : 1)
            if (e.key==='ArrowLeft' || n<0) move(group,0,false,true)
            else if (events[group]?.batch?.[n]) selectDisplay(group,n)
            else move(group+1,0,false,true)
          } else if (lane && !detailed && e.key==='ArrowRight') {
            if (lane<branches.length) move(response,lane+1,false,true)
          } else if (lane && (up || down || e.key==='ArrowLeft')) {
            const n = lane + (up ? -1 : 1)
            if (e.key==='ArrowLeft' || n===0) move(response,0,false,true)
            else if (n<=branches.length) move(response,n,false,true)
            else move(response+1,0,false,true)
          } else if (e.key==='ArrowRight' && step===response && forked && !replay) choose(1)
          else if (e.key==='ArrowRight' && events[step]?.batch?.length && !forked && !replay) selectDisplay(step,0)
          else if (up || down || e.key==='Home' || e.key==='End') {
            const next = up ? step-1 : down ? step+1 : e.key==='Home' ? 0 : visible.length-1
            move(Math.max(0,Math.min(visible.length-1,next)),0,false,true)
          } else return
          e.preventDefault()
          e.stopPropagation()
        }}>
        {detailed ? visible.map((_,i)=><React.Fragment key={keys[i]}>{button(i)}{detail(i)}</React.Fragment>)
          : <Workflow events={visible} language={language} waiting={pending} local={d.localGate} branches={branches} output={output}
            turnLink={props.turnLink}
            open={i=>move(i,0,true,true)} active={focus.open && section ? section : -1}
            previewDraft={preview ? ()=>choose(preview.n) : undefined}
            input={inputIndex<0 ? null : <div className="nt-operation" data-workflow="input">
              {button(inputIndex,()=><Excerpts item={events[inputIndex]!} outline={outline} language={language}
                selectedSource={passage?.part.key}/>)}
            </div>}
            lanes={visible.map((item,i)=>item.stage==='model' || !!item.batch
              ? <React.Fragment key={keys[i]}>{detail(i)}</React.Fragment> : null)}
            result={<TraceResult d={d} branches={branches} primary={primary} preview={preview} language={language} waiting={pending} choose={choose} inspecting={branch?.n}
              snapshot={props.snapshot} model={props.model}
              reset={()=>{
                // The reset button disappears with the preview. Keep keyboard
                // events (including Escape) inside the currently open pane.
                const n=primary?.n ?? preview?.n
                if (n) list.current?.querySelector<HTMLButtonElement>('[data-branch="'+n+'"]')?.focus({preventScroll:true})
                previewDraft(0)
                if (branch) close()
              }}/>}/>}
        {waterfall && <p className="nt-timing-key">{tr('clientTimingHint')}</p>}
      </div>
      {split && <Divider sizes={sizes} control={workflowId} resize={resize} language={language}/>}
      {!replayInPanel && inspector}
    </section>
  </div>
}
