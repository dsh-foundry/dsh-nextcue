import * as React from 'react'
import type { DecisionTrace } from '../host/decision-trace.js'
import { Journey, Preview } from './trace-candidates.js'
import { PromptInspector, type Inspection, type OpenPrompt } from './prompt-inspector.js'
import { BranchDetail, NoBranches, type Branch, type BranchProps } from './trace-branches.js'
import { TraceInspector } from './trace-inspector.js'
import type { TraceEvent } from './trace-events.js'
import type { StoredRow } from './ledger-stats.js'
import type { Outline, Passage } from './trace-context.js'
import type { Piece } from './trace-prompt.js'
import { passageTarget } from './trace-location.js'
import { inspector as messages } from './catalogs.js'

export type SceneData = Omit<BranchProps,'inspect'|'inspection'> & Omit<Inspection,'open'> & {
  wait:number|null
  feedback:(inspection:Inspection,initial:number|null)=>React.ReactNode
}
type Props = SceneData & {
  outline:Outline
  passage:Passage|undefined
  sourceKey:string|undefined
  spot:number|undefined
  revealSource:(part:Piece)=>void
  event:TraceEvent
  exposure:StoredRow|undefined
  trace:DecisionTrace|undefined
  branches:Branch[]
  branch:Branch|undefined
  choose:(n:number)=>void
  follow:(row:StoredRow)=>void
  replay:boolean
  expanded:boolean
}
type PromptTarget = Parameters<OpenPrompt>[0]

// Only the active node owns the extra documents. Keep its source and controls
// mounted while following a citation, and retain offsets rather than text.
export function SceneBody(props:Props) {
  const {d,language,event,branch,branches,trace,snapshot,parts,feedback,pending,replay} = props
  const tr = messages.t(language)
  const [prompt,setPrompt] = React.useState<{target:PromptTarget} | undefined>(()=>
    props.passage && snapshot && !replay ? {target:passageTarget(snapshot,props.passage,props.spot)} : undefined)
  const [path,setPath] = React.useState<{index:number|null}>()
  const origin = React.useRef<HTMLElement|null>(null)
  const draftOrigin = React.useRef<HTMLElement|null>(null)
  const restore = React.useRef<HTMLElement|null>(null)
  const source = React.useRef<HTMLElement>(null)
  const trail = React.useRef<HTMLElement>(null)
  const open:OpenPrompt = target=>{
    origin.current = document.activeElement as HTMLElement
    setPrompt({target})
  }
  const inspect = (view?:StoredRow)=>{
    draftOrigin.current = document.activeElement as HTMLElement
    setPrompt(undefined)
    setPath({index:view ? props.data.byRow.get(view) ?? null : null})
  }
  const inspection = {snapshot,parts,open}
  const hooks = {...props,inspection,inspect}
  function back() {
    restore.current = (prompt ? origin : draftOrigin).current
    if (prompt) setPrompt(undefined)
    else setPath(undefined)
  }
  React.useLayoutEffect(()=>{
    if (restore.current) {
      const button=restore.current
      restore.current=null
      button.focus({preventScroll:true})
      button.scrollIntoView?.({block:'nearest'})
      return
    }
    if (!prompt && !path) return
    if (prompt?.target || (!prompt && path?.index!=null && !replay)) return
    const el = (prompt ? source : trail).current
    el?.focus({preventScroll:true})
    el?.scrollIntoView?.({block:'nearest'})
  },[prompt,path,replay])
  const view = props.exposure
  const recorded = view && props.data.exposures.get(view)
  const allViews = view && props.data.paths[props.data.byRow.get(view) ?? -1]?.views.length
  const noSlots = !branches.length && event.stage==='model' && !event.waiting && !replay
  const canCheck = (event.stage==='prompt' && !snapshot) || (event.stage==='checks' && !!snapshot)
  const related = !!d.shown && ['display','action','checks','model'].includes(event.stage)
  // The full feedback panel closes over the entire attempt. In replay only
  // the subset built from events up to the playhead may be inspected.
  const seen = path?.index!=null && props.data.paths[path.index]
  return <div className="nt-scene-body" onKeyDown={e=>{
    if (e.key==='Escape' && !e.nativeEvent.isComposing && (prompt || path)) {
      e.stopPropagation()
      back()
    }
  }}>
    <div className="nt-scene-root" hidden={!!(prompt || path)}>
    {view && recorded ? <div className="nt-legacy-branch">
      <div className="nt-batch"><Preview row={view} language={language} open={()=>inspect(view)}/></div>
      <Journey path={recorded} source={d.source} language={language} inspection={inspection} follow={props.follow}/>
      {allViews && allViews>1 && <button type="button" className="nt-link" data-all-views="" onClick={()=>inspect(view)}>
        {tr('allDisplaysOfThisDraft')} · {allViews} ›</button>}
    </div> : branch && trace ? <BranchDetail {...hooks} trace={trace} branch={branch}/> : <>
      {noSlots && <NoBranches d={d} language={language} trace={trace}/>}
      <TraceInspector {...hooks}/>
      <div className="nt-scene-actions">
        {canCheck && !d.localGate && !d.reason && !d.cached && <button type="button" data-request-prompt="" className="nt-link"
          onClick={()=>open()}>{tr('inspectPrompt')} ›</button>}
        {related && !replay && <button type="button" className="nt-link" data-open-feedback="" onClick={()=>inspect()}>
          {tr('impressionsFeedback')} · {d.views.length} ›</button>}
      </div>
    </>}
    </div>
    {path && <section className="nt-linked" hidden={!!prompt} data-linked="feedback" tabIndex={-1} ref={trail}>
      <div className="nt-row"><b>{tr('impressionsFeedback')}</b>
        <button type="button" data-close-feedback="" onClick={back}>‹ {tr('back')}</button></div>
      {replay ? seen && <Journey path={seen} inspection={inspection} source={d.source} language={language}/>
        : <React.Fragment key={path.index}>{feedback(inspection,path.index)}</React.Fragment>}
    </section>}
    {prompt && <section className="nt-linked" data-linked="prompt" tabIndex={-1} ref={source}>
      <PromptInspector d={d} language={language} pending={pending} snapshot={snapshot} parts={parts} initial={prompt.target} expanded={props.expanded}
        outline={props.outline} revealSource={props.revealSource} back={back}/>
    </section>}
  </div>
}
