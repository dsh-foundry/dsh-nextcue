import * as React from 'react'
import { useTextAnchor } from './trace-scroll.js'
import type { DecisionTrace, OutputTrace, PromptRoute } from '../host/decision-trace.js'
import { outcomeMark, Mark, stopMark, ScoreKey } from './trace-visuals.js'
import { rawPreview, validationCounts } from './trace-output-view.js'
import { INTENT_LABELS, traceInput } from './ledger.js'
import { actionLabels, rankingLabels } from './trace-branch-labels.js'
import { draftSize, intentLabel, type CandidatePaths } from './trace-candidates.js'
import { contextMode, fmt, hostTime, ms, position, type TraceEvent } from './trace-events.js'
import type { Branch } from './trace-branches.js'
import { passageChunks } from './trace-location.js'
import type { Outline, Passage } from './trace-context.js'
import { LayerStrip } from './trace-layers.js'
import { caption } from './trace-labels.js'
import type { TraceDetails } from './trace.js'
import { timeline as messages } from './catalogs.js'
import type { Language } from './messages.js'

const labels = messages.group('labels')

// A section contains adjacent events only. A second picker or a new click
// after the response starts another section, even on a reused candidate.
const groups = {
  entry:'start',request:'start',input:'input',prompt:'prompt',model:'decision',
  checks:'filter',rank:'filter',display:'delivery',action:'delivery',
} as const
type Section = { kind:typeof groups[TraceEvent['stage']]; start:number; items:TraceEvent[] }
export function workflow(events:TraceEvent[]) {
  const result:Section[]=[]
  events.forEach((event,i)=>{
    const kind=groups[event.stage], last=result.at(-1)
    if (!last || last.kind!==kind || event.stage==='display' || event.stage==='model') {
      result.push({kind,start:i,items:[event]})
    } else last.items.push(event)
  })
  return result
}

type Facts = {
  selectedBranch:number|undefined
  output:OutputTrace|undefined
  d:TraceDetails
  data:CandidatePaths
  trace:DecisionTrace|undefined
  branches:Branch[]
  outline:Outline
  direct:boolean
  joined?:boolean
  narrow:boolean
  language: Language
  wait:number|null
}
type NodeProps = Facts & {item:TraceEvent; stamp:string; related:string|undefined}

function excerptName(row:Passage,language: Language) {
  return labels[row.role][language]
}

function PassageText({row,language}:{row:Passage;language: Language}) {
  const tr = messages.t(language)
  const parts=React.useMemo(()=>passageChunks(row),[row])
  const ref=useTextAnchor<HTMLElement>('[data-spot="0"]',row.part.task ?? row.part.value)
  return <bdi dir="auto" ref={ref}>{parts.map((chunk,i)=>chunk.kind
    ? <em key={i} data-evidence={chunk.kind} data-signal={chunk.signal} data-spot={chunk.spot}
      title={tr('locateInPrompt')}>{chunk.value}</em>
    : chunk.value)}</bdi>
}

export function Excerpts({outline,item,language,selectedSource}:Pick<NodeProps,'outline'|'item'|'language'> & {selectedSource:string|undefined}) {
  const facts=traceInput(item.row.inputSummary)
  const chart=outline.layers && <span className="nt-input-summary"><LayerStrip layers={outline.layers} language={language}/></span>
  const tr = messages.t(language)
  if (!outline.rows.length) {
    const hint=facts?.lengthSignal && facts.lengthSignal!=='default' && caption('signals',facts.lengthSignal,language)
    const goal=facts?.lengthPolicy && caption('lengths',facts.lengthPolicy,language)
    const context=[
      hint,goal && tr('length')+goal,
      facts?.toolResults && tr('countToolResults', { count: facts.toolResults }),
      facts?.taskItems && tr('countTasks', { count: facts.taskItems }),
      facts?.truncated && facts.lengthSignal!=='clipped' && tr('clipped'),
    ].filter(Boolean)
    return <>{chart}
      <span>{tr('noVerifiableExcerpts')}</span>{!!context.length && <b>{context.join(' · ')}</b>}</>
  }
  return <>
    {chart}
    {outline.rows.map(row=><span className="nt-passage" key={row.part.key} data-passage={row.part.key} data-role={row.role}
      data-active={selectedSource===row.part.key} title={tr('checkSource')}>
      <span>{row.role==='user' && outline.thread?.kind==='replace' ? tr('change') : excerptName(row,language)}</span>
      <PassageText row={row} language={language}/>
    </span>)}
    {!!facts?.truncated && <span className="nt-clipped">{tr('inputClipped')}</span>}
  </>
}

export function promptRule(p:PromptRoute,outline:Outline,assessment:unknown,language: Language) {
  const tr = messages.t(language)
  if (p.variant==='task') return tr('useOnlyTheGoalOrATask')
  if (p.variant==='user') return tr('noReplyYetUseTheLastRequest')
  // Show the relevant condition of the recorded prompt. A conditional
  // describes the rule, leaving its actual outcome to the response below.
  if (assessment==='conflict') return tr('ifTheReplyConflictsCorrectIt')
  if (assessment==='partial') return tr('completeMissingWork')
  const thread=outline.thread
  if (thread?.kind==='replace') {
    if (!thread.recorded) return tr('missingRevisionSignal')
    return p.sources?.aside?.includes(thread.current.part.key)
      ? tr('revisionAndAsideBothMatched')
      : tr('thisTurnMatchedARevision')
  }
  if (thread?.kind==='pause') return thread.mention
    ? tr('mentionsPausedItem')
    : tr('thisTurnPausesAnItem')
  if (thread?.mention) {
    const label=thread.kind==='aside' ? tr('afterAside') : thread.kind==='resume' ? tr('resumed') : tr('labels.plan')
    return label+tr('firstMention')+thread.mention+tr('closeQuote')
  }
  if (p.sources?.revision?.some(id=>outline.rows.some(row=>row.role==='user' && row.part.key===id)))
    return tr('applyTheChangeKeepOtherLimits')
  switch(p.route) {
    case 'stay':return tr('reviseThisStepBeforeAdvancing')
    case 'fixed':return tr('fixedOrderTakeOnlyTheNextStep')
    case 'resume':return tr('resumeAfterAside')
    case 'sequence':return p.signals.includes('series') ? tr('useTheLastIncrementOnce')
      : tr('nextIncompleteStep')
    case 'manual':
      if (p.signals.includes('revision') || outline.rows.some(row=>row.change?.kind==='after'))
        return tr('applyTheChangeKeepOtherLimits')
      if (p.signals.includes('aside')) return tr('resumeAfterAnswer')
      if (p.signals.includes('limit')) return tr('skipDoneOrPaused')
      if (p.signals.includes('series')) return tr('repeatIncrement')
      if (p.signals.includes('plan')) return tr('firstPendingStep')
      if (outline.failed) return tr('diagnoseFirst')
      if (outline.rows.some(row=>row.role==='earlier' && row.quotes.length))
        return tr('checkEarlierRequest')
      return tr('openQuestionUpTo3')
    case 'open':case 'flexible':
      if (p.signals.includes('code')) return tr('codingSignalUpTo2')
      if (p.signals.includes('explore')) return tr('explorationSignalUpTo2')
      if (p.signals.includes('quiz')) return tr('continueTheQuizWithoutAnswers')
      return tr('upTo2IndependentRequests')
    case 'conditional':return tr('separateGoal')
  }
}

function sourceLabel(outline:Outline,language: Language,narrow:boolean) {
  const tr = messages.t(language)
  if (outline.distinct) return narrow ? tr('distinctQuotes') : tr('differentExcerpts')
  const cited=outline.rows.filter(row=>row.quotes.length)
  if (!cited.length) return ''
  const earlier=cited.some(row=>row.role==='earlier' || row.role==='plan')
  const reply=cited.some(row=>row.role==='reply')
  if (earlier && reply) return tr('earlierRequestReply')
  if (reply && cited.some(row=>row.role==='user')) return tr('bothSidesMatch')
  const source=excerptName(cited[0]!,language)
  return (outline.shared ? tr('shared') : tr('cites'))+source
}

function ResponseLine({item,d,branches,outline,language,wait,output,narrow}:NodeProps) {
  const tr = messages.t(language)
  const count=branches.length
  const directions=new Set(branches.map(b=>b.slot.action).filter(Boolean)).size
  const assessment=caption('assessments',item.row.assessment,language)
  const scope=caption('scopes',item.row.actionScope,language)
  const host=hostTime(d)
  const reason=d.localGate==='collecting' ? tr('waitingForRemainingParts') : tr('waitingForMaterial')
  const outcome=d.outcome==='abstained' ? tr('abstained')
    : count && directions<count ? fmt(count)+tr('drafts')+(directions ? tr('directionCount', { directions }) : '')
    : count ? tr('generated')+fmt(count)+(count===1 ? tr('draftSuffix') : tr('draftsSuffix'))
    : d.count && !d.cached && d.usage.outputTokens!=null ? tr('output')+fmt(d.usage.outputTokens)+' Token'
    : d.count ? tr('valid')+fmt(d.count) : item.summary
  const answer = item.waiting ? ms(wait) : d.localGate ? reason : outcome
  const result = item.waiting || d.cached ? item.title : d.localGate ? tr('noModelCall')
    : assessment!=='—' && assessment!==answer ? assessment
    : d.outcome==='invalid' && count ? caption('outcomes',d.outcome,language) : item.title
  const phase=d.phases
  const timing=host!==null && [phase.length && tr('firstText')+ms(phase[1]!),tr('host')+ms(host)].filter(Boolean).join(' · ')
  const band=!!phase.length && <span className="nt-band" aria-hidden="true">{phase.map((n,i)=>
    <span key={i} style={{flexGrow:n}}/>)}</span>
  const evidence=sourceLabel(outline,language,narrow)
  const extra=d.cached ? tr('noNewUsage')
    : !d.localGate && scope!=='—' && scope!==caption('scopes','text',language) ? scope : ''
  return <>
    <span className="nt-verdict" title={timing || undefined}>
      <b>{result}</b>
      {extra && <span>{extra}</span>}
      {evidence && <span className="nt-cited" title={outline.rows.filter(r=>r.quotes.length).map(r=>excerptName(r,language)).join(' + ')}><Mark name="cite"/>{evidence}</span>}
      <strong>{answer}</strong>
    </span>
    {output && <span className="nt-model-notes">
    {output && <span className="nt-wire" data-raw-preview="" title={output.text ? rawPreview(output,branches) : undefined}>
      <span>{output.truncated ? tr('clippedLabel') : !output.complete ? tr('partial') : tr('rawReply')}</span>
      <code dir="ltr" className="nt-sr">{output.text ? rawPreview(output,branches) : tr('noText')}</code>
      <span aria-hidden="true">›</span>
    </span>}
    </span>}
    {!count && host!==null && !d.localGate && !d.cached && d.outcome!=='abstained' && <span className="nt-duration">
      {!!phase.length && <>
        <span><Mark name="time" size={13}/>{tr('firstTextLabel')} <time>{ms(phase[1]!)}</time></span>
        {band}
      </>}
      <span>{tr('hostLabel')} <time>{ms(host)}</time></span>
    </span>}
  </>
}

function CheckLine({item,d,trace,branches,language,selectedBranch,direct,joined}:NodeProps) {
  const tr = messages.t(language)
  const counts=validationCounts(branches,d.count,trace?.truncated)
  if (!counts) return <b>{item.summary}</b>
  const {passed,blocked,skipped,retracted}=counts
  const parts=[
    passed && tr('passed')+passed,
    blocked && (branches.every(b=>b.slot.stop==='frame' && b.frame===branches[0]?.frame)
      ? tr('groupBlocked') : tr('blocked'))+blocked,
    skipped && tr('skipped')+skipped,
    retracted && tr('retracted')+retracted,
  ].filter(Boolean)
  if (direct) return <b className="nt-step-label"><Mark name="pass"/>{tr('validLabel')}</b>
  return <>
    {!joined && <span className="nt-check-strip" aria-hidden="true">
      {branches.map(({slot,n})=><span key={n} data-checked-branch={n} data-selected={n===selectedBranch} data-tone={slot.rank?'mint':slot.stop==='retracted'?'red':
        slot.reject || slot.stop==='frame'?'gold':'dim'}><Mark name={slot.rank?'pass':stopMark(slot)}/></span>)}
    </span>}
    <b data-check-totals="">{parts.join(' · ')}</b>
  </>
}

function RankLine({item,trace,branches,language,direct,joined}:NodeProps) {
  const tr = messages.t(language)
  const order=branches.filter(b=>b.slot.final).sort((a,b)=>a.slot.final!-b.slot.final!)
  const first=order[0], reason=trace?.ranking
  const name=first?.slot.action && actionLabels[first.slot.action][language]
  const promoted=first?.slot.final===1 && first.slot.rank && first.slot.rank!==1
  const withheld=item.row.selection==='withheld'
  const headline=withheld ? tr('withheldByFeedback')
    : promoted ? (name ?? tr('moved'))+' #'+first.slot.rank+' → #1'
    : direct ? tr('single')
    : joined ? tr('original')
    : order.length===1 && name ? tr('only')+name
    : reason ? tr('unchanged') : item.summary
  return <>
    <b className="nt-step-label" title={reason ? rankingLabels[reason][language] : undefined}>
      {!direct && <Mark name={withheld?'hide':promoted?'swap':'order'} size={16}/>}{headline}
    </b>
  </>
}

function NodeValue(props:NodeProps) {
  const {item,d,language,stamp,trace,related,outline}=props
  const tr = messages.t(language)
  switch (item.stage) {
    case 'entry': {
      const gate=item.row.gateReason
      if (item.row.event==='manual-request') return <b>{item.row.clickState==='ready' ? tr('reopened')
        : item.row.clickState==='retry' || item.row.clickState==='inflight' ? item.summary : item.title}</b>
      if (!d.click && !d.attempt && gate==='blocked' && item.row.eligible===false)
        return <><b className="nt-step-label" data-local-stop=""><Mark name="pause"/>{tr('localPause')}</b>
          <span>{tr('noModelRequest')}</span></>
      if (d.reason || (!d.click && !d.attempt)) return <><b>{item.title}</b><span>{item.summary}</span></>
      return <span>{gate==='manual-only' ? tr('autoOff') : !gate && item.row.modelEligible===true
        ? tr('autoEligible') : gate ? item.summary : item.title}</span>
    }
    case 'request': {
      const actual=d.localGate ? '—' : contextMode(d.call,language)
      const changed=item.summary!=='—' && actual!=='—' && actual!==item.summary
      return <b>{changed ? <span data-mode-change="">{item.summary} → {actual}</span> : item.summary==='—' ? item.title : item.summary}</b>
    }
    case 'input': return null
    case 'prompt': {
      const prompt=trace?.prompt
      if (!prompt) return <b>{item.title}</b>
      const facts=traceInput(item.row.inputSummary)
      const length=facts?.lengthPolicy && caption('lengths',facts.lengthPolicy,language)
      return <>
        {!!outline.facts.length && <span className="nt-facts" data-brief={outline.facts.length===1 && outline.facts[0]!.length<=5}>{outline.facts.map(value=><span key={value}>{value}</span>)}</span>}
        <span className="nt-rule" data-thread={outline.thread?.kind}
          data-attention={outline.thread?.kind==='replace' && !outline.thread.recorded || outline.thread?.kind==='pause' && !!outline.thread.mention}>
          <span aria-hidden="true">↳</span>
          <b>{promptRule(prompt,outline,d.call?.assessment,language)}</b>{length && <span>{length}</span>}
        </span>
      </>
    }
    case 'model': return <ResponseLine {...props}/>
    case 'checks': return <CheckLine {...props}/>
    case 'rank': return <RankLine {...props}/>
    case 'display': {
      const first=item.batch?.find(view=>view.position===0)
      if (props.selectedBranch && props.branches.some(b=>b.n===props.selectedBranch && b.slot.final!==1)) {
        return <><b>{tr('actuallyShown')}</b><span>{first ? intentLabel(first,language) : item.title}</span>
          {!!item.batch?.length && item.batch.length>1 && <span>{item.batch.length+tr('draftsSuffix')}</span>}<time>{stamp}</time></>
      }
      const primary=first && typeof first.intent==='string' && Object.hasOwn(INTENT_LABELS,first.intent) ? intentLabel(first,language) : undefined
      const size=draftSize(first)
      const count=item.batch?.length ?? 0
      if (props.direct) return <>
        <b>{item.row.trigger==='manual' ? tr('picker') : tr('inline')}</b>
        {size!=='—' && <span>{size}</span>}<time>{stamp}</time>
      </>
      if (props.joined && !related) return <b>{item.row.trigger==='manual'
        ? tr('pickerCount', { count }) : tr('inlineDisplay')}</b>
      const picked=item.batch?.find(view=>props.data.exposures.get(view)?.actions.some(a=>a.event==='accept'))
      if (!related && first && primary && picked && picked!==first && position(picked)!=='—') return <>
        <b>{tr('top1')+primary}</b>
        <span className="nt-picked">{tr('inserted')+position(picked)}</span>
        <time>{stamp}</time>
      </>
      const shown=primary ? count>1 ? tr('firstShown', { count })+primary
        : primary+(size==='—' ? '' : ' · '+size) : item.summary
      return <><b>{item.title}</b><span>{related ?? shown}</span><time>{stamp}</time></>
    }
    case 'action': return <b className="nt-step-label"><Mark name={outcomeMark(String(item.row.event))}/>{item.title}</b>
  }
}

type SectionProps=Facts & {
  group:Section
  button:(index:number,render:(stamp:string,related:string|undefined)=>React.ReactNode)=>React.ReactNode
}
export function WorkflowSection({group,button,...facts}:SectionProps) {
  const {kind,start,items}=group
  const {data,language}=facts
  const actions=items.filter(item=>item.stage==='action')
  const main=items.filter(item=>item.stage!=='action')
  const merged=!!facts.joined && (kind==='delivery' || kind==='filter')
  const node=(item:TraceEvent,i:number)=>button(i,(stamp,related)=>
    <NodeValue {...facts} direct={facts.direct && merged} joined={merged} item={item} stamp={stamp} related={related}/>)
  const bundles:{start:number;view:TraceEvent['row']|undefined;items:TraceEvent[]}[]=[]
  actions.forEach((item,i)=>{
    const id=item.row.exposureId
    const match=typeof id==='string' ? data.owners.get(id) : undefined
    const view=match && data.exposures.get(match)?.actions.includes(item.row) ? match : undefined
    const last=bundles.at(-1)
    if (last && view && last.view===view) last.items.push(item)
    else bundles.push({start:start+main.length+i,view,items:[item]})
  })
  return <div className="nt-phase" data-workflow={kind} data-direct={!!merged}>
    <div className="nt-operation">
      {!!main.length && <div className="nt-phase-line">{main.map((item,i)=>node(item,start+i))}</div>}
      {bundles.map(batch=><div key={batch.start} className="nt-handling">
        <span title={batch.view ? intentLabel(batch.view,language) : undefined}>
          {batch.view ? <>{position(batch.view)}<span className="nt-sr"> {intentLabel(batch.view,language)}</span></> : messages.t(language)('unlinked')}</span>
        {batch.items.map((item,i)=>node(item,batch.start+i))}
      </div>)}
    </div>
  </div>
}

// Only the high-level choices belong on the spine. The separate request
// inspector and timeline retain every event in the order it was recorded.
export function Workflow({events,language,open,branches,input,lanes,result,output,active,waiting,local,previewDraft,turnLink}:{
  turnLink:React.ReactNode
  events:TraceEvent[]; language: Language; open:(index:number)=>void
  branches:Branch[]; input:React.ReactNode; lanes:React.ReactNode; result:React.ReactNode
  output:OutputTrace|undefined; active:number; waiting:boolean; local:string|undefined; previewDraft:(()=>void)|undefined
}) {
  const tr = messages.t(language)
  const step=(...stages:TraceEvent['stage'][])=>stages.map(stage=>events.findIndex(e=>e.stage===stage)).find(n=>n>=0)
  const context=step('input','request','entry')
  const decision=step('checks','model','prompt')
  const response=step('model')
  const delivery=step('display','action','rank','checks','model','entry')
  const threshold=branches.find(b=>b.generated)?.generated?.output.threshold
  const hasScores=branches.some(b=>b.generated?.score!==undefined || b.slot.confidence!==undefined)
  const head=(n:number,label:string,i:number|undefined,extra?:React.ReactNode)=>{
    const selected=active===n
    return <div className="nt-node-head">
      <h4><button type="button" data-phase-open={n} disabled={i===undefined} aria-expanded={selected}
        onClick={()=>{ if (n===3 && previewDraft) previewDraft(); else if (i!==undefined) open(i) }} aria-label={label+tr('detailsSuffix')}>
        <span>{'0'+n}</span><Mark name={n===1?'layers':n===2?'fork':'reply'} size={17}/>{label}{i!==undefined && <svg width="13" height="13" viewBox="0 0 14 14" aria-hidden="true">
          <path d="m5 3 4 4-4 4" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
        </svg>}
      </button></h4>
      {extra}
    </div>
  }
  if (turnLink && events.length===1 && events[0]?.row.gateReason==='manual-only') {
    return <section className="nt-flow-node" data-flow-node="context">
      {head(1,tr('noPredictionForThisTurn'),context,turnLink)}
      <p>{events[0].summary}</p>
    </section>
  }
  const status=local==='collecting' ? tr('waitingForRemainingParts')
    : local ? tr('waitingForMaterial')
    : waiting ? tr('waitingForTheModel')
    : response!==undefined ? events[response]!.summary : tr('noSelectionStep')
  return <>
    <section className="nt-flow-node" data-flow-node="context" aria-label={tr('context')}>
      {head(1,tr('context'),context)}
      {input ?? <p>{local ? tr('localWaitNoContextSent')
        : context===undefined ? tr('noRecordedInput') : events[context]!.summary}</p>}
    </section>
    <section className="nt-flow-node" data-flow-node="choice" aria-label={tr('decision')}>
      {head(2,tr('decision'),decision,<>
        {hasScores && <button type="button" data-open-checks="" onClick={()=>{ if (decision!==undefined) open(decision) }}>
          <ScoreKey compact language={language} threshold={threshold}/>
        </button>}
        {output && response!==undefined && <button type="button" data-open-raw="" onClick={()=>open(response)}
          aria-label={tr('viewRawReply')} title={tr('viewRawReply')}>
          <svg width="16" height="16" viewBox="0 0 18 18" aria-hidden="true">
            <path d="m5 5-4 4 4 4m8-8 4 4-4 4M11 2 7 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
          </svg><span>{output.truncated ? tr('clippedLabel') : !output.complete ? tr('partial') : tr('rawReply')}</span>
        </button>}
      </>)}
      {!branches.length && <p>{status}</p>}
      {lanes}
    </section>
    <section className="nt-flow-node" data-flow-node="output" aria-label={tr('outputLabel')}>
      {head(3,tr('outputLabel'),delivery,turnLink)}
      {result}
    </section>
  </>
}
