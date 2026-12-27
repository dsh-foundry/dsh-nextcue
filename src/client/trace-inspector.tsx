import * as React from 'react'
import { useTextAnchor } from './trace-scroll.js'
import { measuredInput, tokenLabel } from './trace-tokens.js'
import { MODEL_ERRORS, traceInput } from './ledger.js'
import { stageTime, type StoredRow } from './ledger-stats.js'
import { CandidateEvidence, locate, sourceName, type Inspection } from './prompt-inspector.js'
import { branchAnchor, type Outline, type Passage } from './trace-context.js'
import { isRecord, rejectionCounts } from './store.js'
import { draftSize, intentLabel, Preview, type CandidatePaths } from './trace-candidates.js'
import { Diagnosis } from './trace-diagnosis.js'
import { PromptRouteView } from './trace-branch-route.js'
import { actionLabels, stopLabel } from './trace-branch-labels.js'
import { branchTitle, Ranking, type Branch } from './trace-branches.js'
import type { DecisionTrace, Direction } from '../host/decision-trace.js'
import {
  clickState, clock, contextMode, eventFields, fmt, gateLabel, matchedRole, ms, position, rankOf, type TraceEvent,
} from './trace-events.js'
import { getExample } from './trace-examples.js'
import { citations } from './trace-prompt.js'
import { OmittedInputs } from './trace-fields.js'
import { ContextSources } from './trace-sources.js'
import { Mark, stopMark } from './trace-visuals.js'
import { RawReturn, validationCounts, verdict } from './trace-output-view.js'
import { caption, tone } from './trace-labels.js'
import { elapsed, feedbackState, type TraceDetails } from './trace.js'
import { inspector as messages } from './catalogs.js'
import type { Language } from './messages.js'

type Props = {
  outline:Outline
  passage:Passage|undefined
  sourceKey:string|undefined
  event: TraceEvent
  d: TraceDetails
  language: Language
  data: CandidatePaths
  inspection: Inspection
  inspect: (view: StoredRow) => void
  trace: DecisionTrace | undefined
  branches: Branch[]
  choose: (n:number) => void
  follow: (row:StoredRow) => void
  wait: number | null
  replay: boolean
}
const colors = ['dim','blue','violet','mint'] as const

function Conditions({ row, language }: { row: StoredRow; language: Language }) {
  const tr = messages.t(language)
  if (row.event === 'manual-request') {
    return <dl>
      <dt>{tr('origin')}</dt><dd>{tr('nextcueClicked')}</dd>
      <dt>{tr('beforeClick')}</dt><dd>{clickState(row,language)}</dd>
      <dt>{tr('clickTime')}</dt><dd>{clock(row.ts)}</dd>
    </dl>
  }
  const state = isRecord(row.conditions) ? row.conditions : {}
  const flags = [
    [tr('auto'),state.automatic,tr('on'),tr('off'),'manual-only'],
    [tr('firstOnly'),state.firstOnly,tr('yes'),tr('no'),'first-turn'],
    [tr('window'),state.foreground,tr('foreground'),tr('background'),'background'],
    [tr('input'),state.inputBusy,tr('busy'),tr('idle'),'draft'],
    [tr('session'),state.running,tr('running'),tr('idle'),'running'],
    [tr('dismissalPause'),state.fatigued,tr('active'),tr('offLabel'),'fatigue'],
    [tr('service'),state.ready,tr('ready'),tr('unavailable'),'unavailable'],
    [tr('eligible'),row.modelEligible,tr('yesLabel'),tr('noLabel'),'ineligible'],
  ] as const
  return <>
    <div className="nt-result"><b>{gateLabel(row,language)}</b>
      {caption('postures',row.posture,language)!=='—' && <span>{caption('postures',row.posture,language)}</span>}</div>
    {row.endedAt != null && <div className="nt-row"><span>{tr('turnEnded')} {clock(row.endedAt)}</span>
      <span>{tr('toCheck')} {ms(elapsed(row.ts,row.endedAt))}</span></div>}
    <dl className="nt-flags">{flags.map(([label,flag,yes,no,reason]) => typeof flag === 'boolean' &&
      <div key={label} data-gate={reason===row.gateReason}><dt>{label}</dt><dd>{flag ? yes : no}</dd></div>)}</dl>
    {row.gateReason==='blocked' && row.eligible===false && <p data-local-detail="">
      {tr('localStopReason')}</p>}
    {!isRecord(row.conditions) && <p>{tr('missingSnapshot')}</p>}
  </>
}

function Dispatch({ d, event, language }: Props) {
  const tr = messages.t(language)
  const row = event.row
  return <>
    <div className="nt-route"><b>{row.trigger === 'auto' ? tr('auto') : row.trigger === 'manual' ? tr('manual') : '—'}</b>
      <span aria-hidden="true">→</span><b>{d.localGate ? tr('localCheck') : contextMode(row,language)}</b><span aria-hidden="true">→</span><b>Harness</b></div>
    <dl>
      <dt>{tr('startedAt')}</dt><dd>{clock(row.ts)}</dd>
      <dt>{d.manual ? tr('clickToRequest') : tr('turnToRequest')}</dt>
      <dd>{ms(elapsed(row.ts,d.source))}</dd>
      {!d.localGate && <><dt>{tr('tokenEstimate')}</dt><dd>{fmt(stageTime(row.estimatedTokens))} Token</dd></>}
    </dl>
  </>
}

function Policy({ d,language }: Pick<Props,'d'|'language'>) {
  const tr = messages.t(language)
  const facts = traceInput(d.call?.inputSummary)
  if (!facts?.lengthPolicy || d.cached) return null
  return <div className="nt-policy" data-length-policy={facts.lengthPolicy}>
    <span>{tr('length')}</span>
    <b>{caption('lengths',facts.lengthPolicy,language)}</b>
    {facts.lengthSignal && <span>{caption('signals',facts.lengthSignal,language)}</span>}
  </div>
}

function Context({ d,language,inspection,passage,outline,trace,choose,replay,sourceKey }: Props) {
  const tr = messages.t(language)
  const facts = traceInput(d.call?.inputSummary)
  if (!facts) return null
  const { snapshot,open } = inspection
  const measured = measuredInput(d)
  const point=passage?.quotes[0] || passage?.excerpt || passage?.change?.value
  const selected=passage?.part
  const map=<ContextSources {...{facts,outline,inspection,language,trace,choose,replay,sourceKey}}
    cacheReadTokens={measured ? d.usage.cacheReadTokens : undefined}/>
  return <>
    {!outline.layers && measured && <div className="nt-row"><b>{tr('inputLabel')}</b>{tokenLabel(measured,false)}</div>}
    {snapshot && selected && <div className="nt-selected-source" data-selected-source={selected.key}>
      <div className="nt-row">
        <b>{selected.task ? tr('task') : selected.role==='user'
          ? tr('userMessage') : tr('assistantReply')}</b>
        <button className="nt-link" type="button" data-source-locate=""
          onClick={()=>open(point ? locate(snapshot,selected,point) : {message:selected.message,start:selected.start})}>
          {tr('locateInPrompt')} ↗</button>
      </div>
      {point && <div className="nt-points">
        {(passage.quotes.length ? passage.quotes : [point]).map((value,i)=>
          <button key={i} type="button" data-quote-locate={i} onClick={()=>open(locate(snapshot,selected,value))}>
            <span>{passage.quotes.length ? tr('cited') : tr('excerpt')}</span><bdi dir="auto">{value}</bdi>
          </button>)}
      </div>}
      {(selected.task ?? selected.value)!==point && <bdi dir="auto">{selected.task ?? selected.value}</bdi>}
    </div>}
    {facts.truncated && <div className="nt-row nt-clipped" data-tone="gold">{tr('clippedDialogue')}</div>}
    {snapshot && selected ? <details className="nt-more-sources">
      <summary>{tr('allInputs')}</summary>
      {map}
    </details> : map}
    {!outline.layers && <Policy d={d} language={language}/>}
    {snapshot && (!outline.layers || selected) && <div className="nt-row nt-inspect-links">
      <button type="button" className="nt-link" data-request-prompt="" onClick={()=>open()}>{tr('fullPrompt')} ↗</button>
    </div>}
  </>
}

function Waterfall({ d, language }: Pick<Props,'d'|'language'>) {
  const [focus, setFocus] = React.useState(-1)
  const tr = messages.t(language)
  if (d.cached || d.call?.event !== 'model-call' || d.call.billingUnknown) return null
  const total = stageTime(d.call.modelLatencyMs)
  if (total === null) return null
  const phases = d.phases
  const labels = [tr('prepare'),tr('firstText'),
    phases.length === 3 ? tr('remaining') : tr('firstDraft'),tr('finish')]
  const notes = [tr('hostStartToDispatch'),
    tr('dispatchToFirstNonEmptyText'),
    phases.length === 3 ? tr('firstTextToCompletion')
      : tr('firstCandidateDelay'),
    tr('firstCandidateToCompletion')]
  return <div className="nt-flow">
    <div className="nt-row"><b>{tr('hostDuration')}</b><b>{ms(total)}</b></div>
    {phases.map((n,i) => {
      const start = phases.slice(0,i).reduce((sum,v)=>sum+v,0)
      const pct = 100 * n / total
      const pctLabel = pct > 0 && pct < 1 ? '<1%' : Math.round(pct) + '%'
      return <button key={i} type="button" data-trace-phase={i} data-tone={colors[i]} aria-pressed={focus===i}
        onClick={()=>setFocus(focus===i ? -1 : i)} title={notes[i]}>
        <span>{labels[i]}</span>
        <span className="nt-track" aria-hidden="true">{n>0 && <i style={{left:100*start/total+'%',width:pct+'%'}}/>}</span>
        <b>{ms(n)}</b><small>{pctLabel}</small>
        {focus === i && <span className="nt-phase-tip">{ms(start)} → {ms(start+n)} · {notes[i]}</span>}
      </button>
    })}
    {!phases.length && <p>{tr('noReliableBreakdownRecorded')}</p>}
  </div>
}

function Response({ d,event,language,inspection,wait,replay,branches,choose }: Props) {
  const tr = messages.t(language)
  const row = event.row
  if (event.waiting) return <div className="nt-result"><b>{tr('waitingForAResponse')}</b>
    <span>{ms(wait)}</span></div>
  const {inputTokens,cacheReadTokens,cacheWriteTokens,outputTokens} = d.usage
  const usage = [
    [tr('uncached'),inputTokens,'blue'],
    [tr('cacheRead'),cacheReadTokens,'violet'],
    [tr('cacheWrite'),cacheWriteTokens,'gold'],
    [tr('output'),outputTokens,'mint'],
  ] as const
  const assessment = caption('assessments',row.assessment,language)
  const scope = caption('scopes',row.actionScope,language)
  const modelError = typeof row.error === 'string' && MODEL_ERRORS.has(row.error) ? row.error : ''
  return <>
    <div className="nt-response-values">
      <div><span>{tr('outcome')}</span><b>{caption('outcomes',d.localGate ? 'local-wait' : d.outcome,language)}</b></div>
      {assessment !== '—' && <div><span>{tr('assessment')}</span><b>{assessment}</b></div>}
      {scope !== '—' && <div><span>{tr('scope')}</span><b>{scope}</b></div>}
      {modelError && <div><span>{tr('error')}</span><code>{modelError}</code></div>}
    </div>
    {d.localGate || d.cached ? null
      : <>
        {!replay && inspection.snapshot?.output && <RawReturn output={inspection.snapshot.output} language={language} branches={branches} choose={choose}/>}
        {d.outcome !== 'invalid' && d.outcome !== 'accepted' && <Diagnosis d={d} language={language}/>}
        <Waterfall d={d} language={language}/>
        {d.total !== null ? <div className="nt-token-use">
          <div className="nt-row"><b>{tr('tokenUsage')}</b><b>{fmt(d.total)}</b></div>
          <div aria-hidden="true">{usage.map(([name,n,color])=>!!n &&
            <i key={name} data-tone={color} style={{flexGrow:n}}/>)}</div>
          <div>{usage.map(([name,n,color])=>!!n && <span key={name}><i data-tone={color}/>{name} <b>{fmt(n)}</b></span>)}</div>
        </div> : <p>{tr('usageUnavailable')}</p>}
      </>}
    {inspection.snapshot && <button type="button" className="nt-link" data-request-prompt="" onClick={()=>inspection.open()}>
      {tr('inspectRecordedInput')} ↗</button>}
  </>
}

function Checks({ d,language,inspection,branches,replay,choose,trace }: Props) {
  const tr = messages.t(language)
  const [index,setIndex] = React.useState(-1)
  const totals=validationCounts(branches,d.count,trace?.truncated)
  const shared=totals && totals.blocked>1 && branches.every(b=>b.slot.stop==='frame' && b.frame===branches[0]?.frame)
    ? branches[0] : undefined
  const counts = rejectionCounts(d.call?.rejections)
  const rejected = isRecord(d.call?.rejections) ? Object.values(counts).reduce((n,v) => n+v,0) : null
  const { snapshot,parts,open } = inspection
  const order = !replay && caption('order',d.call?.selection,language)
  const evidence = snapshot?.evidence ?? []
  // Evidence is recorded for validated candidates only. Return positions can
  // have gaps; associate each citation by validated rank and receipt fields.
  const paired = new Set<number>()
  function checkRow(b:Branch|undefined, i:number) {
    const anchor = evidence[i]
    const need = anchor?.need ?? b?.frame.need
    const sources = anchor && citations(parts,anchor).map(({part})=>sourceName(part,language)).join(' · ')
    const target = need && parts.find(part=>part.key===need)
    const decision = anchor?.decision
    const title = b ? branchTitle(b,language) : decision && Object.hasOwn(actionLabels,decision)
      ? actionLabels[decision as Direction][language] : '—'
    const failed = b && (b.generated ? verdict(b,language) : stopLabel(b.frame,b.slot,language))
    const mark = b && failed ? stopMark(b.slot) : undefined
    const rank = b?.slot.rank ?? anchor?.rank
    const display=b?.shown && !replay && position(b.shown.row)
    const endpoint=!b || replay || !rank ? undefined : display && display!=='—' ? tr('shown')+display : tr('unshown')
    const content = <>
      <b>{b && branches.length>1 && <code data-raw-index={b.n}>{b.n}</code>}{title}</b>
      <span>{b && shared ? tr('notCheckedSeparately')
        : failed || sources || (need==='latest' ? tr('latest') : target && sourceName(target,language))}</span>
      {mark ? <span className="nt-check-state" data-tone={mark==='back'?'red':mark==='skip'?'dim':'gold'}>
        <Mark name={mark}/>{mark==='back' ? tr('retracted') : mark==='block' ? tr('blocked') : tr('skipped')}
      </span> : anchor || rank ? <span className="nt-check-state" data-tone="mint">
        <Mark name="pass"/>{endpoint ?? tr('valid')+(rank ? ' #'+rank : '')}</span> : <span>—</span>}
    </>
    if (anchor) paired.add(i)
    return <div key={b ? 'slot'+b.n : 'anchor'+i} className="nt-validation" data-failed={!!failed}>
      {anchor && snapshot ? <>
        <button type="button" data-check-entry={i} aria-expanded={i===index} onClick={()=>setIndex(i===index ? -1 : i)}>
          {content}<span aria-hidden="true">{i===index ? '−' : '+'}</span>
        </button>
        {i===index && <CandidateEvidence snapshot={snapshot} parts={parts} cueId={anchor.cueId} open={open} language={language}/>}
      </> : b && !replay ? <button type="button" data-check-branch={b.n} onClick={()=>choose(b.n)}>
        {content}<span aria-hidden="true">↗</span>
      </button> : <div>{content}</div>}
    </div>
  }
  const rows = branches.map(b=>{
    const anchor=branchAnchor(b,snapshot)
    return checkRow(b,anchor ? evidence.indexOf(anchor) : -1)
  })
  return <>
    <div className="nt-check-numbers">
      <span>{tr('validated')} <b>{fmt(d.count)}</b></span>
      {totals ? <>
        {!!totals.blocked && <span>{tr('blocked')} <b data-blocked="">{totals.blocked}</b></span>}
        {!!totals.skipped && <span>{tr('skipped')} <b data-skipped="">{totals.skipped}</b></span>}
        {!!totals.retracted && <span>{tr('retracted')} <b>{totals.retracted}</b></span>}
      </> : rejected!==0 && <span>{tr('rejections')} <b>{fmt(rejected)}</b></span>}
      {order && order !== '—' && <span>{order}</span>}
    </div>
    {shared && <div data-group-block="" className="nt-group-block">
      <b>{tr('sameRecord')} · {stopLabel(shared.frame,undefined,language)}</b>
      {shared.frame.issue==='unexpected-prior' && shared.generated?.prior && <code>
        need = {shared.frame.need} · prior = {JSON.stringify(shared.generated.prior)}</code>}
    </div>}
    {rows}
    {evidence.map((_,i)=>!paired.has(i) && checkRow(undefined,i))}
    {totals && branches.every(b=>b.generated) && rejected ? <details className="nt-rule-summary">
      <summary>{tr('rejectionRecords')} {fmt(rejected)}</summary><Diagnosis d={d} language={language}/></details>
      : (!replay || rejected || d.outcome==='invalid') ? <Diagnosis d={d} language={language}/> : null}
  </>
}

function Origin({row,branches,choose,language}:Pick<Props,'branches'|'choose'|'language'> & {row:StoredRow}) {
  const tr = messages.t(language)
  const origin = branches.find(b=>b.shown?.views.includes(row))
  return origin ? <button type="button" data-return-path={origin.n} onClick={()=>choose(origin.n)}>
    ↰ {tr('branch')} {origin.n}</button> : null
}

function Display({ event,d,language,inspect,branches,choose }: Props) {
  const tr = messages.t(language)
  const { row,batch } = event
  const delivery = caption('deliveries',row.delivery,language)
  const click = typeof row.slateId === 'string' && row.slateId ? d.clicks.find(item=>item.slateId===row.slateId) : null
  const latency = row.trigger === 'manual' ? elapsed(row.ts,click?.ts)
    : row.delivery === 'live' ? stageTime(row.firstDisplayMs) : null
  return <>
    <div className="nt-row">
      <b>{delivery === '—' ? event.title : delivery}</b>
      {latency !== null && <span>{row.trigger === 'manual' ? tr('fromClick') : tr('fromRequest')}{ms(latency)}</span>}
    </div>
    <div className="nt-batch" data-presentation={row.trigger === 'manual' ? 'picker' : 'inline'}>
      {batch?.map((view,i) => {
        const role = matchedRole(view,language), rank = rankOf(view)
        const saved = !!getExample(view)
        const hint = [saved ? intentLabel(view,language) : '', draftSize(view), role,
          rank === '—' || (saved && rank===position(view)) ? '' : tr('original') + rank]
          .filter(x => x && x !== '—').join(' · ')
        return <div key={i}><Preview row={view} language={language} open={()=>inspect(view)}/>
          <div className="nt-view-meta">{hint}<Origin row={view} language={language} branches={branches} choose={choose}/></div></div>
      })}
    </div>
    <Policy d={d} language={language}/>
  </>
}

function Action({ event,data,language,inspect,branches,choose,follow }: Props) {
  const log=useTextAnchor<HTMLDivElement>('[data-current=true]',event.row)
  const tr = messages.t(language)
  const row = event.row
  const view = typeof row.exposureId === 'string' ? data.owners.get(row.exposureId) : undefined
  const actions = view && data.exposures.get(view)?.actions
  const linked = actions?.includes(row) ? view : undefined
  const history = actions && linked ? actions.slice(0,actions.indexOf(row)+1) : []
  return <>
    {!linked ? <p>{tr('unlinkedImpression')}</p>
      : <>
        <div className="nt-row"><b>{intentLabel(linked,language)} · {position(linked)}</b>
          {branches.length ? <Origin row={linked} language={language} branches={branches} choose={choose}/>
            : <button type="button" className="nt-link" data-return-view="" onClick={()=>follow(linked)}>↰ {tr('display')}</button>}
          <span>{tr('afterDisplay')}{ms(elapsed(row.ts,linked.ts))}</span></div>
        <div className="nt-batch"><Preview row={linked} language={language} open={()=>inspect(linked)}/></div>
        <div className="nt-action-log" ref={log}>{[linked,...history].map((item,i) => {
          const state = feedbackState(item)
          const delta = elapsed(item.ts,history[i-2]?.ts ?? linked.ts)
          return <div key={i} data-tone={tone(state)} data-current={item===row}>
            <i/><span>{caption('outcomes',state,language)}</span><time>{clock(item.ts)}</time>
            <small>{i && delta !== null ? '+' + ms(delta) : ''}</small>
          </div>
        })}</div>
      </>}
    {(row.event === 'edit' || row.edited === true) && <p>{tr('editNotRetained')}</p>}
  </>
}

function Scene(props: Props) {
  const { event, language, trace, branches, d, inspection, choose, replay } = props
  switch (event.stage) {
    case 'entry': return <Conditions row={event.row} language={language}/>
    case 'request': return <Dispatch {...props}/>
    case 'input': return <Context {...props}/>
    case 'prompt': return trace && <PromptRouteView outline={props.outline} branches={branches} choose={choose} trace={trace} d={d} language={language} inspection={inspection} replay={replay}/>
    case 'rank': return trace && <Ranking trace={trace} branches={branches} language={language} choose={choose}/>
    case 'model': return <Response {...props}/>
    case 'checks': return <Checks {...props}/>
    case 'display': return <Display {...props}/>
    case 'action': return <Action {...props}/>
  }
}

export function TraceInspector(props: Props) {
  const { event,language,replay,trace } = props
  const input = event.stage==='input' && props.outline.inputs.known && props.inspection.snapshot
  const fields = eventFields(event).filter(([name])=>!replay || event.stage!=='checks' || name!=='selection')
  if (event.stage==='prompt' && trace) {
    fields.push(['variant',trace.prompt.variant],['route',trace.prompt.route])
  }
  return <>
    <div className="nt-scene" data-scene={event.stage}>
      <Scene {...props}/>
    </div>
    {(!!fields.length || !!input) && <details className="nt-fields" data-input-details={input?'':undefined}>
      <summary>{input ? (messages.t(language)('requestDetails')) : <>{messages.t(language)('eventFields')} <span>{fields.length}</span></>}</summary>
      {input && <OmittedInputs snapshot={input} language={language}/>}
      <dl>{fields.map(([key,value]) => <React.Fragment key={key}>
        <dt>{key}</dt><dd>{value}</dd></React.Fragment>)}</dl>
    </details>}
  </>
}
