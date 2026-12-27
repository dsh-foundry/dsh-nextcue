import * as React from 'react'
import { PLUGIN_NAME } from './store.js'
import { type DecisionTrace, type Direction } from '../host/decision-trace.js'
import { locate, type Inspection } from './prompt-inspector.js'
import { snippet } from './trace-fragment.js'
import type { Outline } from './trace-context.js'
import type { Branch } from './trace-branches.js'
import type { TraceDetails } from './trace.js'
import { caption } from './trace-labels.js'
import { actionLabels, routeLabels, signalLabels, traceBuild, variantLabels } from './trace-branch-labels.js'
import { contextMode } from './trace-events.js'
import { traceInput } from './ledger.js'
import { decision as messages } from './catalogs.js'
import type { Language } from './messages.js'

const paths = {
  fork:'M5 5v14M5 6h5q3 0 3 3v6q0 3 3 3h3M5 12h11m-2-3 3 3-3 3M16 3l3 3-3 3m-3-3h6',
  continue:'M3 12h17m-7-7 7 7-7 7',
  correct:'M4 8h10a6 6 0 0 1 0 12H9M9 3 4 8l5 5',
  clarify:'M8 8a4 4 0 1 1 6 3.5q-2 1-2 3M12 19h.1',
  deepen:'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0ZM15 15l6 6M7 10h6M10 7v6',
  apply:'M9 4H4v16h16v-5M10 14 20 4m-7 0h7v7',
  verify:'M12 2 4 5v6q0 6 8 11 8-5 8-11V5zM8 11l3 3 5-6',
  refine:'M3 21l5-1L21 7l-4-4L4 16zM14 6l4 4',
  stop:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM9 9v6m6-6v6',
  prompt:'M8 6H5L2 12l3 6h3M16 6h3l3 6-3 6h-3M14 4l-4 16',
}
export function BranchIcon({ name }: { name:keyof typeof paths }) {
  return <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[name]}/></svg>
}

// These are literal words in the submitted messages. Only the signals in
// the table below are host decisions. A jump always opens the same request.
function SourcePair({thread,inspection,language}:{thread:NonNullable<Outline['thread']>; inspection:Inspection; language: Language}) {
  const {snapshot,open}=inspection
  if (!snapshot) return null
  const tr = messages.t(language)
  const {kind,earlier,current}=thread
  const change=kind==='replace'
  const now=change ? tr('change') : kind==='pause' ? tr('paused')
    : kind==='aside' ? tr('aside') : kind==='resume' ? tr('resumed') : tr('now')
  const source=(row:typeof current,label:string)=>
    <button type="button" data-thread-source={row.part.key} onClick={()=>open(locate(snapshot,row.part,row.value))}>
      <span>{label}</span><bdi dir="auto">{row.value}</bdi><code>↗</code>
    </button>
  return <div className="nt-source-pair" data-source-pair={kind}>
    <b>{tr('userExcerpts')}</b>
    {earlier && source(earlier,change ? tr('earlier') : tr('plan'))}
    {source(current,now)}
    {change && !thread.recorded && <span data-unmatched="revision">{tr('noRevisionSignalForThisTurn')}</span>}
  </div>
}

export function PromptRouteView({ trace,d,language,inspection,replay,outline,branches,choose }: {
  outline:Outline; branches:Branch[]; choose:(n:number)=>void
  trace:DecisionTrace; d:TraceDetails; language: Language; inspection:Inspection; replay:boolean
}) {
  const { variant,route,signals } = trace.prompt
  const tr = messages.t(language)
  const { parts,open,snapshot } = inspection
  const policy = traceInput(d.call?.inputSummary)
  // The response isn't visible when stepping through the prompt in replay.
  const state = replay ? undefined : d.call?.assessment
  const assessment = caption('assessments',state,language)
  const trajectory = parts.find(piece => piece.source === 'trajectory')
  // The vocabulary describes the accepted protocol, not model internals.
  const allowed: Direction[] = state==='open' ? ['continue','clarify','deepen','apply','verify','refine']
    : state==='partial' ? ['continue'] : state==='conflict' ? ['correct'] : []
  const emitted = new Set(trace.frames.flatMap(frame=>frame.slots.flatMap(s=>s.action ?? [])))
  const scope = caption('scopes',d.call?.actionScope,language)
  const config = [contextMode(d.call,language),caption('lengths',policy?.lengthPolicy,language)].filter(s=>s!=='—')
  return <div className="nt-prompt-map" data-branch-rules="">
    {outline.thread && <SourcePair thread={outline.thread} inspection={inspection} language={language}/>}
    <dl>
      <dt>{tr('template')}</dt>
      <dd><b title={variant}>{variantLabels[variant][language]}</b><span>{config.join(' · ')}</span></dd>
      <dt>{tr('rule')}</dt>
      <dd><b title={route}>{routeLabels[route][language]}</b></dd>
      <dt>{tr('signals')}</dt>
      <dd className="nt-tags">{signals.map(key=><span key={key} data-hit="true">{signalLabels[key][language]}
        {trace.prompt.sources?.[key]?.map(id=>{
          const piece = parts.find(p=>p.role && p.key===id)
          return piece && <button key={id} type="button" data-signal-source={id} title={snippet(piece.value)}
            onClick={()=>open({message:piece.message,start:piece.start})}>
            {piece.source==='current' ? tr('current') : tr('earlier')} ↗</button>
        })}</span>)}
        {!signals.length && <span>{tr('noExtraSignals')}</span>}
      </dd>
      {!replay && assessment!=='—' && <>
        <dt>{tr('state')}</dt><dd><b>{assessment}</b>{scope!=='—' && <span>{scope}</span>}</dd>
      </>}
      {!replay && !!branches.length && <>
        <dt>{tr('returned')}</dt>
        <dd className="nt-tags" data-emitted-actions="">
          {branches.map(({n,slot})=><button type="button" key={n} data-emitted-branch={n} data-hit="true"
            onClick={()=>choose(n)}>{n} {slot.action ? actionLabels[slot.action][language] : tr('unknown')} ↗</button>)}
        </dd>
      </>}
    </dl>
    {allowed.length>0 && <details className="nt-more-actions">
        <summary>{tr('allowedActions')} · {allowed.length}</summary>
        <div className="nt-tags" data-allowed-actions="">
          {allowed.map(key=><span key={key} title={key} data-hit={emitted.has(key)}>
            {emitted.has(key) && <span aria-hidden="true">● </span>}{actionLabels[key][language]}</span>)}
        </div>
        <div className="nt-route-key">{tr('returnedDirectionsLegend')}</div>
      </details>}
    <div className="nt-row"><code>{PLUGIN_NAME} {traceBuild(d.call?.build)}</code>
      {trajectory && <button type="button" className="nt-link" onClick={()=>open({message:trajectory.message,start:trajectory.start})}>
        {tr('trajectory')} ↗</button>}
      {snapshot && <button type="button" className="nt-link" data-request-prompt="" onClick={()=>open()}>{tr('thisPrompt')} ↗</button>}
    </div>
  </div>
}
