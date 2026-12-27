import * as React from 'react'
import { cost, fmt, hostTime } from './trace-events.js'
import type { TraceDetails } from './trace.js'
import { Mark } from './trace-visuals.js'
import { request as messages } from './catalogs.js'
import type { Language } from './messages.js'

type Part = [label:string, value:number|undefined, tone:'dim'|'blue'|'violet'|'gold'|'mint']
type MeterProps = {
  timing?:boolean; label:string; total:number|null; parts:Part[]; note:string
}

function Meter({timing,label,total,parts,note}:MeterProps) {
  const segmented=total!==null && total>0 && parts.length>0
  return <div className="nt-request-meter" data-request-time={timing?'':undefined}
    data-request-tokens={timing?undefined:''} role="group" aria-label={label}>
    <div className="nt-meter-heading"><Mark name={timing?'time':'layers'}/>{label}</div>
    <strong>{fmt(total)}{timing && total!==null && <small> ms</small>}</strong>
    {segmented && <div className="nt-meter-strip" aria-hidden="true">
      {parts.map(([key,n,tone])=>n!==undefined && n>0 &&
        <span key={key} data-tone={tone} style={{flexGrow:n}}/>)}
    </div>}
    {note && <small>{note}</small>}
    {!!parts.length && <dl>
      {parts.map(([key,n,tone])=><div key={key}>
        <dt><i aria-hidden="true" data-tone={n===undefined?'dim':tone}/>{key}</dt>
        <dd>{fmt(n ?? null)}{timing && <span className="nt-sr"> ms</span>}</dd>
      </div>)}
    </dl>}
  </div>
}

export function RequestMeters({d,language,wait,pending}:{
  d:TraceDetails; language: Language; wait:number|null; pending:boolean
}) {
  const tr = messages.t(language)
  const time=hostTime(d)
  const tokens=cost(d)
  const inactive=d.cached ? tr('reusedResult') : tr('noModelCall')
  const missing=tr('notRecorded')
  const pendingText=tr('awaitingResponse')
  // Only hostPhases has validated the timing boundaries against the same
  // clock. The client timer while waiting is never part of this stack.
  const p=d.phases
  const phases:Part[]=p.length ? [
    [tr('prepare'),p[0],'dim'],
    [tr('firstText'),p[1],'blue'],
    [p.length===4 ? tr('firstDraft') : tr('remaining'),p[2],'violet'],
  ] : []
  if (p.length===4) phases.push([tr('finish'),p[3],'mint'])
  const timeNote=pending ? pendingText : tokens===0 ? inactive : time===null ? missing
    : phases.length ? '' : tr('noBreakdown')

  // All-zero legacy usage means missing data. A partial receipt can still
  // show its individual counts, but has no reliable total or proportions.
  const usage=d.usage
  const known=d.call?.event==='model-call' && !d.cached && !d.call.billingUnknown &&
    Object.values(usage).some(n=>n>0)
  const counts:Part[]=known ? [
    [tr('uncached'),usage.inputTokens,'blue'],
    [tr('cacheRead'),usage.cacheReadTokens,'violet'],
    [tr('cacheWrite'),usage.cacheWriteTokens,'gold'],
    [tr('output'),usage.outputTokens,'mint'],
  ] : []
  const usageNote=pending ? tr('pending') : tokens===0 ? tr('noNewUsage')
    : tokens!==null ? '' : d.call?.billingUnknown ? tr('billingUnknown')
    : known ? tr('partialUsage') : missing
  return <div data-request-meters="">
    <Meter timing label={pending ? tr('elapsed') : tr('hostTime')}
      total={pending ? wait : time} parts={phases} note={timeNote}/>
    <Meter label={tr('totalTokens')} total={tokens} parts={counts} note={usageNote}/>
  </div>
}
