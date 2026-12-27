import * as React from 'react'
import { type DecisionFrame, type DecisionTrace, type DirectionSlot, type OutputTrace } from '../host/decision-trace.js'
import { freshModelCue } from './model.js'
import type { useModelResult } from './model-state.js'
import { locate, sourceName, type Inspection } from './prompt-inspector.js'
import type { StoredRow } from './ledger-stats.js'
import { MODEL_ERRORS } from './ledger.js'
import { actionLabels, rankingLabels, stopLabel } from './trace-branch-labels.js'
import { BranchIcon } from './trace-branch-route.js'
import { intentLabel, type CandidatePaths } from './trace-candidates.js'
import { ms, position } from './trace-events.js'
import { getExample } from './trace-examples.js'
import { estimatedSize } from './trace-tokens.js'
import { branchAnchor, type Outline, type Quote } from './trace-context.js'
import { caption, tone } from './trace-labels.js'
import { citations } from './trace-prompt.js'
import { generatedSlots, type Generated } from './trace-output.js'
import { outcomeMark, Mark, ScoreKey, scorePoints, ScoreRing, stopMark } from './trace-visuals.js'
import { OriginalDraft, RawReturn, readableText, Validation, validationCounts, verdict } from './trace-output-view.js'
import { stageTime } from './ledger-stats.js'
import { feedbackState, type TraceDetails } from './trace.js'
import { decision as messages } from './catalogs.js'
import type { Language } from './messages.js'

export type BranchProps = {
  d:TraceDetails
  language: Language
  inspection:Inspection
  inspect:(row: StoredRow)=>void
  data:CandidatePaths
  pending:boolean
  model:ReturnType<typeof useModelResult>
}
export type Branch = {
  n:number
  batch:number
  index:number
  frame:DecisionFrame
  slot:DirectionSlot
  generated?:Generated | undefined
  shown?:CandidatePaths['paths'][number] | undefined
}
const hues = {continue:'blue', verify:'mint', deepen:'violet', apply:'cyan', refine:'gold', clarify:'cyan', correct:'red'} as const

export function traceBranches(trace:DecisionTrace | undefined, data:CandidatePaths, d:TraceDetails, output?:OutputTrace) {
  const all: Branch[] = []
  if (!trace) return all
  for (const [batch,frame] of trace.frames.entries()) {
    const generated=generatedSlots(trace,frame,batch,output)
    for (const [index,slot] of frame.slots.entries()) {
      // Never infer a match from array order or the final display position.
      const matches = slot.rank && typeof d.call?.attemptId==='string' && d.call.attemptId ? data.paths.filter(({row}) =>
        row.attemptId===d.call?.attemptId && row.validatedRank===slot.rank && row.intent===slot.intent) : []
      const shown=matches.length===1 ? matches[0] : undefined
      const example=shown && getExample(shown.row)
      const original=generated?.[index]
      all.push({n:all.length+1,batch:batch+1,index,frame,slot,shown,
        generated:example && example.text!==original?.text ? undefined : original})
    }
  }
  return all
}

export function branchStatus(b:Branch,language: Language) {
  const tr = messages.t(language)
  const slot = b.slot
  if (b.shown) {
    const last = b.shown.actions.at(-1)
    const state = last && feedbackState(last)
    return { text:state ? caption('outcomes',state,language) : tr('branchShown'), color:state ? tone(state) : 'mint', mark:outcomeMark(state ?? 'shown') }
  }
  if (slot.rank) return { text:tr('unshown'), color:'dim', mark:'hide' as const }
  if (slot.stop==='retracted') return { text:tr('retracted'), color:'red',mark:stopMark(slot) }
  if (slot.stop==='frame' || slot.reject) return { text:tr('blocked'), color:'gold',mark:stopMark(slot) }
  return { text:tr('skipped'), color:'dim',mark:stopMark(slot) }
}

export function branchTitle(b:Branch, language: Language) {
  const tr = messages.t(language)
  return b.slot.intent ? intentLabel({intent:b.slot.intent},language)
    : b.slot.action ? actionLabels[b.slot.action][language] : tr('unknownAction')
}

function Lane({branch:b,language,active,related,choose,phase,mention,compare,primary,current}:{
  compare:boolean; primary:boolean; current:boolean
  mention:string | undefined
  branch:Branch; language: Language; active:boolean; related:boolean; choose:(n:number)=>void; phase:number
}) {
  const {slot,shown,frame,generated} = b
  const tr = messages.t(language)
  const {text,color,mark} = phase<1 ? {text:tr('branchReturned'),color:'violet',mark:'fork' as const}
    : phase<3 && slot.rank ? {text:tr('branchValid'),color:'mint',mark:'pass' as const} : branchStatus(b,language)
  const label=branchTitle(b,language)
  const action=compare && slot.action ? actionLabels[slot.action][language] : label
  const original=generated?.text
  const preview=shown && phase>=3 ? getExample(shown.row) : undefined
  const reason=phase>=1 ? stopLabel(frame,slot,language) : ''
  const why=reason && generated ? verdict(b,language) : reason
  const target=phase>=3 && shown ? position(shown.row) : null
  const simple=target && target!=='—' && mark==='show'
  const score=generated?.score ?? slot.confidence
  const threshold=generated?.output.threshold
  const unchecked=phase>=1 && generated && (slot.stop==='frame' || stopMark(slot)==='skip' && !slot.rank)
  const low=!!reason && (generated ? generated.checks.rule==='threshold' :
    slot.reject==='confidence' && score!==undefined && score<0.6)
  const hit=phase>=1 ? generated?.checks.hit : undefined
  const brief=low ? generated ? tr('lowScore') : tr('below60') : reason && slot.stop==='primary' ? tr('primaryFailed')
    : reason && slot.stop==='retracted' ? ''
    : reason && slot.stop==='frame' ? ''
    : reason && generated && (slot.reject==='constraint' || slot.reject==='externalAction') ? verdict(b,language,true)
    : phase>=3 && slot.rank && !shown ? tr('branchPassed') : why
  const title=[label,text,why,score!==undefined && !low && score>=0 && score<=1 ?
    tr('modelScore')+scorePoints(score):''].filter(Boolean).join(' · ')
  const hue=slot.action && (slot.rank || phase<1) ? hues[slot.action] : color
  const fallback=phase<3 ? slot.action : generated ? tr('missingTextField')
    : preview?.text ?? (slot.rank && !shown ? tr('inspectBranch') : tr('textUnavailable'))
  const at=mention && original ? original.indexOf(mention) : -1
  const body=original===undefined ? fallback : !original.trim() ? JSON.stringify(original)
    : hit && hit[1]<=original.length ? <>{readableText(original.slice(0,hit[0]))}
      <mark className="nt-lane-hit">{readableText(original.slice(...hit))}</mark>{readableText(original.slice(hit[1]))}</>
    : mention && at>=0 ? <>{readableText(original.slice(0,at))}
      <mark data-mention="">{readableText(mention)}</mark>{readableText(original.slice(at+mention.length))}</>
    : readableText(original)
  const badge=low ? tr('lowScore') : brief?.split(tr('openQuote'))[0]
  const measured=generated?.checks.rule==='threshold' || generated?.checks.passed.includes('score')===true
  return <li data-tone={hue} data-primary={primary} data-preview={current} data-pass={phase<1 ? 'pending' : !!slot.rank} data-related={related}>
    <div className="nt-lane-row"><button type="button" data-branch={b.n} data-generated={original!==undefined || undefined}
      aria-pressed={compare ? current : undefined} aria-expanded={active} onClick={()=>choose(b.n)} title={title}>
      <ScoreRing gauge={compare} measured={measured} score={score} threshold={unchecked ? undefined : threshold} low={low} language={language} unchecked={!!unchecked}/>
      <span className="nt-direction" data-recommendation={original!==undefined || !!preview?.text}>
        <span>{frame.slots.length>1 && <code data-raw-index={b.n} title={tr('rawBranch')}>{b.n}</code>}
          <b>{action}</b>{action!==label && <span className="nt-sr">{label}</span>}{brief && <span className="nt-lane-verdict" data-valid={!!slot.rank}>{brief}</span>}</span>
        <bdi className={compare?'nt-sr':undefined} dir="auto">{body}</bdi>
      </span>
      <span className="nt-branch-state" data-tone={simple && !compare?'dim':color} data-symbol={mark}>
        <Mark name={primary?'pass':mark}/>
        {primary && <span>{tr('top')}</span>}
        {compare && mark==='block' && badge && <span>{badge}</span>}
        <span className={primary || (simple && !compare) || (compare && mark==='block' && brief) ? 'nt-sr':undefined}>{text}</span>{target && target!=='—' && <code>{target}</code>}
      </span>
    </button></div>
  </li>
}

export type DraftContext = Pick<BranchProps,'d'|'model'|'language'> & Pick<Inspection,'snapshot'>

// Old responses predate the raw output. Only the validated receipt can
// connect a retained automatic draft to a branch, including after reranking.
function legacyAlternative({d,model,snapshot,language}:DraftContext,b:Branch) {
  const {slot} = b
  if (!snapshot || b.generated || b.shown || !slot.final || !slot.rank || d.call?.trigger!=='auto'
    || d.cached || d.outcome!=='accepted' || d.call.selection==='withheld') return
  const anchor=branchAnchor(b,snapshot)
  if (!anchor) return
  if (snapshot.expires===Infinity) {
    const saved=snapshot.alternatives?.filter(item=>item.rank===slot.rank && item.final===slot.final &&
      item.intent===slot.intent && item.cueId===anchor.cueId)
    if (saved?.length===1) return {text:saved[0]!.text,expires:Infinity}
  }
  if (!model?.done || !model.attemptId || model.attemptId!==d.call.attemptId ||
      model.invalidated || model.withholdAuto || model.trigger!=='auto') return
  const cue = model.cues[slot.final-1]
  // Inspect only a currently active, validated alternative in the initiating
  // renderer. No new text cache, no ghost/picker side effects, no impressions.
  if (!cue || cue.id!==anchor.cueId || cue.intent!==slot.intent || cue.turn!==d.call.turn || !freshModelCue(cue)) return
  return {text:cue.text[language],expires:cue.createdAt+cue.ttlMs}
}

export function useBranchDraft(b:Branch|undefined,context:DraftContext) {
  const alternate=b && legacyAlternative(context,b)
  const expires=alternate?.expires
  const [,refresh]=React.useReducer(n=>n+1,0)
  React.useEffect(()=>{
    if (expires===undefined || expires===Infinity) return
    const id=setTimeout(refresh,Math.max(0,expires-Date.now())+1)
    return ()=>clearTimeout(id)
  },[expires])
  if (b?.generated) return b.generated.text
  return b?.shown ? getExample(b.shown.row)?.text : alternate?.text
}

// Keep the unrounded return and its captured cutoff separate from the
// rounded receipt. Never infer these from a displayed cue or a new build.
function BranchFields({branch,trace,language,checked}: {branch:Branch;trace:DecisionTrace;language: Language;checked:number|undefined}) {
  const tr = messages.t(language)
  const {slot,frame,shown} = branch
  const first = branch.index===0
  const origin = frame.form==='ranked' ? first ? 'first' : 'alt' : first ? 'decision' : 'alternatives['+(branch.index-1)+']'
  const fields = Object.entries({
    source:origin,
    form:frame.form, state:frame.state, need:frame.need, scope:frame.scope,
    decision:slot.action, confidence:slot.confidence, elapsedMs:frame.elapsedMs,
    modelConfidence:branch.generated?.score, threshold:branch.generated?.output.threshold,
    fault:frame.fault, evidenceIssue:frame.issue, stop:slot.stop, rejection:slot.reject,
    rule:branch.generated?.checks.rule ?? branch.generated?.shared.rule,
    intent:slot.intent, matchedRole:slot.role, validatedRank:slot.rank, localScore:slot.score,
    ranking:slot.rank ? trace.ranking : undefined, finalRank:slot.final,
    impressions:shown?.views.length ?? 0,
  }).filter(([,value])=>value!==undefined)
  return <details className="nt-fields" data-branch-fields="">
    <summary>{tr('technicalDetails')}</summary>
    <div className="nt-record-timing">
      <span>{tr('parsed')} <time>+{ms(frame.elapsedMs)}</time></span>
      {checked!==undefined && <span>{tr('checked')} <time>+{ms(checked)}</time></span>}
    </div>
    <dl>{fields.map(([key,value])=><React.Fragment key={key}><dt>{key}</dt><dd>{value}</dd></React.Fragment>)}</dl>
  </details>
}

export function BranchDetail({ branch:b, trace, follow, branches, choose, ...props }: BranchProps & {
  branch:Branch; trace:DecisionTrace; follow:(row:StoredRow)=>void
  branches:Branch[]; choose:(n:number)=>void
}) {
  const { language,inspection:{snapshot,parts,open},d,inspect } = props
  const { frame,slot,shown,generated } = b
  const text=useBranchDraft(b,{d,snapshot,language,model:props.model})
  const tr = messages.t(language)
  const anchor = branchAnchor(b,snapshot)
  // A failed draft can still have passed the shared citation check. A
  // claimed quotation that failed that check must not gain a source link.
  const validated=generated?.shared.passed.includes('citation') && generated.current && frame.need
    ? {need:frame.need,current:generated.current,...(generated.prior && {prior:generated.prior})} : undefined
  const sharedAnchor=anchor ?? validated
  const quoteLinks = sharedAnchor ? citations(parts,sharedAnchor) : []
  const instruction=generated?.checks.instruction
  const latestUser=parts.findLast(p=>p.role==='user')
  const linkedInstruction=instruction && (slot.stop==='fixed'||slot.stop==='stay') &&
    latestUser?.value.includes(instruction) && latestUser
  const rule=generated?.checks.rule
  const limit=rule && parts.find(p=>p.key==='restrictions' && p.source==='limits' && p.value.includes('"'+rule+'"'))
  const cause=slot.stop==='primary' ? branches.find(row=>row.batch===b.batch && row.index===0)
    : slot.stop==='duplicate' && generated?.checks.duplicateOf
      ? branches.find(row=>row.n<b.n && row.slot.rank===generated.checks.duplicateOf)
      : slot.stop==='same' || slot.stop==='anchors'
        ? branches.find(row=>row.n<b.n && row.batch===b.batch && row.slot.action===slot.action) : undefined
  const {color} = branchStatus(b,language)
  const autoAlternate=slot.final && slot.final>1 && !shown && d.call?.trigger==='auto' && d.outcome==='accepted' &&
    !d.cached && d.call.selection!=='withheld' && branches.some(row=>row.slot.final===1 && row.shown?.row.trigger==='auto')
  const origin=slot.stop==='primary' && cause && verdict(cause,language)
  const reason = stopLabel(frame,slot,language)
  const need = frame.need==='latest' ? latestUser : parts.find(part=>part.key===frame.need)
  const goal = sharedAnchor && need?.role==='user' && need!==linkedInstruction && !quoteLinks.some(link=>link.part===need) ? need : undefined
  const confidence=generated?.score ?? slot.confidence
  const measured=generated && (generated.checks.rule==='threshold' || generated.checks.passed.includes('score'))
  const declared=generated && !anchor && !quoteLinks.length && (generated.current || generated.prior)
  const hasSources=goal || quoteLinks.length>0 || linkedInstruction || limit
  const locateTitle=tr('locateInPrompt')
  const counts=validationCounts(branches,d.count,trace.truncated)
  const sole=slot.rank && branches.length>1 && counts?.passed===1
  const ranking = trace.ranking
  const sorted = d.call?.selection==='reordered'
  const hidden = d.call?.selection==='withheld'
  const failed=slot.stop==='retracted' ? trace.frames.find(f=>f.fault) : undefined
  const withdrawal=failed ? 'R'+(trace.frames.indexOf(failed)+1)+' · '+stopLabel(failed,undefined,language)
    : slot.stop==='retracted' && typeof d.call?.error==='string' && MODEL_ERRORS.has(d.call.error) ? d.call.error : undefined
  const trail = shown && [...shown.views,...shown.actions].sort((a,b)=>(stageTime(a.ts) ?? 0)-(stageTime(b.ts) ?? 0))
  return <section className="nt-branch-detail" data-branch-detail={b.n} data-tone={color}>
    <section data-branch-section="draft">
      <h4><Mark name="reply"/>{tr('originalDraft')}
        {trace.frames.length>1 && <code>R{b.batch}</code>}
        {text!==undefined && <small>{estimatedSize(text)}</small>}
      </h4>
      {generated ? <OriginalDraft n={b.n} info={generated} language={language}/>
        : text!==undefined ? <bdi dir="auto" data-retained-draft="">{text}</bdi>
        : <p data-missing-draft="">{tr('noOriginalDraftRetained')}</p>}
    </section>
    {(hasSources || declared || (snapshot && !slot.rank)) && <section data-branch-section="evidence">
      <h4><Mark name="cite"/>{tr('sources')}
        {snapshot && !slot.rank && <button type="button" className="nt-link" onClick={()=>open()}>
          {tr('fullPrompt')} ↗</button>}
      </h4>
      {!hasSources && !declared && <p>{tr('noSourcePassageRecorded')}</p>}
      {snapshot && instruction && linkedInstruction && <button type="button" data-branch-source={linkedInstruction.key} data-speaker="user" title={locateTitle}
        onClick={()=>open(locate(snapshot,linkedInstruction,instruction))}>
        <code>{sourceName(linkedInstruction,language)}</code><bdi dir="auto">{instruction}</bdi><span>↗</span>
      </button>}
      {limit && rule && <button type="button" data-branch-source="restrictions" data-speaker="limit" title={locateTitle}
        onClick={()=>open({message:limit.message,start:limit.start})}>
        <code>{tr('limit')}</code><bdi>{rule}</bdi><span>↗</span>
      </button>}
      {goal && <button type="button" data-branch-source={goal.key} data-speaker="user" title={locateTitle}
        data-limit-source={!!limit || slot.reject==='externalAction'}
        onClick={()=>open({message:goal.message,start:goal.start})}>
        <code>{sourceName(goal,language)}</code><bdi dir="auto">{goal.value}</bdi><span>↗</span>
      </button>}
      {snapshot && quoteLinks.map(({part,quote},index)=>
        <button key={index} type="button" data-branch-source={part.key} data-speaker={part.role} title={locateTitle}
          onClick={()=>open(locate(snapshot,part,quote))}>
          <code>{sourceName(part,language)}</code><bdi dir="auto">{quote}</bdi><span>↗</span>
        </button>)}
      {generated && declared &&
        <div className="nt-declared">
          <span>{validated ? tr('validatedQuote') : tr('modelClaimUnverified')}</span>
          {generated.prior && <bdi dir="auto">{readableText(generated.prior)}</bdi>}
          {generated.current && <bdi dir="auto">{readableText(generated.current)}</bdi>}
        </div>}
    </section>}
    <section data-branch-section="validation">
      <h4><Mark name="filter"/>{tr('validation')}
        {confidence!==undefined && !measured && <span className="nt-recorded-score">
          {tr('modelScoreLabel')}
          <ScoreRing language={language} score={confidence} threshold={undefined} low={slot.reject==='confidence'}
            unchecked={!!slot.stop && !slot.rank && stopMark(slot)==='skip'}/>
        </span>}
      </h4>
      {generated ? <Validation b={b} info={generated} language={language} withdrawal={withdrawal}/>
        : <div className="nt-legacy-check">
          <b data-tone={slot.rank?'mint':color}><Mark name={slot.rank?'pass':stopMark(slot)}/>
            {slot.rank ? tr('branchPassed') : reason || tr('noResultRecorded')}</b>
          <span>{tr('individualChecksUnavailable')}</span>
        </div>}
      {cause && <button type="button" className="nt-link" data-stop-origin={cause.n} onClick={()=>choose(cause.n)}>
        {slot.stop==='primary' ? tr('inspectPrimary') : tr('compareEarlierDraft')}
        {' #'+cause.n+' · '+(origin || branchTitle(cause,language))} ↗</button>}
    </section>
    <section data-branch-section="result">
      <h4><Mark name="display"/>{tr('outcome')}
        {sole && <small>{tr('onlyOnePassed', { count: branches.length })}</small>}
      </h4>
      {slot.rank && (slot.rank!==b.n || slot.final!==slot.rank || (shown && position(shown.row)!=='#'+slot.final)) &&
      <div className="nt-evolution">
        <span>{tr('raw')} <b>#{b.n}</b></span>
        <span>{tr('branchValid')} <b>#{slot.rank}</b></span>
        <span>{tr('rank')} <b data-moved={slot.rank!==slot.final}>{slot.final ? '#'+slot.final : '—'}</b></span>
        <span>{tr('view')} <b>{shown ? position(shown.row) : '—'}</b></span>
      </div>}
      {slot.rank && ranking && (hidden || sorted || slot.score!==undefined) && <div className="nt-why">
        {hidden && <b>{caption('order','withheld',language)}</b>}
        {sorted && <b>{caption('order','reordered',language)}</b>}
        <span>{rankingLabels[ranking][language]}</span>
        {slot.score!==undefined && <code title={String(slot.score)}>{tr('weighted')} {scorePoints(slot.score)}</code>}
      </div>}
      {!shown && <div className="nt-unshown" data-tone={color}>
        <Mark name="hide"/>{autoAlternate ? tr('inlineTopOnly')
          : hidden && slot.rank ? tr('suggestionsWithheld')
          : tr('notShown')}
      </div>}
      {shown && trail && <div className="nt-follow">
        {trail.slice(0,4).map((row,i)=>{
          const impression = row.event==='impression'
          const outcome = feedbackState(row)
          const label = impression ? row.trigger==='auto' ? tr('shownInline')
            : tr('shownInList')+(position(row)==='—' ? '' : ' '+position(row)) : caption('outcomes',outcome,language)
          return <React.Fragment key={i}>{i>0 && <span>›</span>}
            <button type="button" data-follow-event={i} data-tone={tone(outcome)} onClick={()=>follow(row)}>
              <Mark name={outcomeMark(outcome)} size={13}/>{label}</button>
          </React.Fragment>
        })}
        {trail.length>4 && <span>+{trail.length-4}</span>}
        <button type="button" className="nt-link" data-branch-feedback="" onClick={()=>inspect(shown.row)}>
          {tr('displayDetails')} ›</button>
      </div>}
    </section>
    <BranchFields branch={b} trace={trace} language={language} checked={anchor?.elapsedMs}/>
    {generated && <RawReturn output={generated.output} info={generated} language={language}/>}
  </section>
}

export function NoBranches({d,language,trace}:Pick<BranchProps,'d'|'language'> & {trace:DecisionTrace|undefined}) {
  const tr = messages.t(language)
  const gate = d.localGate
  const summary = gate ? gate==='collecting' ? tr('waitingForRemainingParts') : tr('waitingForMaterial')
    : d.cached ? tr('resultReused')
    : trace ? d.outcome==='abstained' ? tr('noDirections')
      : tr('noCompleteDraftRecordReceived')
    : tr('branchDetailsUnavailable')
  return <section className="nt-branch-end" data-tone={tone(d.outcome ?? '')}>
    <div><BranchIcon name={d.shown?'fork':'stop'}/><b>{summary}</b>
      {gate && <code>{tr('local')}</code>}</div>
    {gate && <p>{tr('stoppedLocallyBeforeInference')}</p>}
    {d.cached && <p>{tr('cachedRequestHint')}</p>}
  </section>
}

function FrameHeader({frame,index,language,quotes}: {frame:DecisionFrame;index:number;language: Language;quotes:Quote[]|undefined}) {
  const tr = messages.t(language)
  const label = frame.form==='ranked' ? tr('ranked') : frame.form==='full' ? tr('full')
    : frame.form==='silent' ? tr('silent') : tr('invalid')
  return <div className="nt-frame" data-branch-frame={index}>
    <code>R{index}</code>
    {quotes?.length ? <span className="nt-frame-quote">{quotes.map(({part,quote})=>
      <span key={part.key} data-frame-source={part.key}><code>{sourceName(part,language)}</code><bdi dir="auto">{quote}</bdi></span>)}</span>
      : <b title={label}>{frame.state ? caption('assessments',frame.state,language) : label}</b>}
    <time title={tr('host')}>+{ms(frame.elapsedMs)}</time>
    {frame.fault && <span className="nt-fault">{stopLabel(frame,undefined,language)}</span>}
  </div>
}

// Labels summarize the returned slots without replacing one snapshot with
// another. A blocked slot ends here. Only verified slots connect to the join.
export function Fork({trace,branches,language,active,related,choose,phase,legend,outline,primary,preview}:{
  primary:Branch|undefined; preview:Branch|undefined
  trace:DecisionTrace; branches:Branch[]; language: Language; active:number; related: Set<number>
  choose:(n:number)=>void; phase:number; legend:boolean; outline:Outline
}) {
  const tr = messages.t(language)
  const firstPass = branches.find(b=>b.slot.rank)
  const scores=branches.some(b=>b.generated?.score!==undefined || b.slot.confidence!==undefined)
  const threshold=branches.find(b=>b.generated)?.generated?.output.threshold
  return <div className="nt-branches" data-compare-branches={!legend} role="group" aria-label={tr('returnedDirections')}
    data-single={trace.frames.length===1} data-joined={phase>=1 && !!firstPass}>
    {scores && legend && <ScoreKey language={language} threshold={threshold}/>}
    {trace.frames.map((frame,i)=>{
      const items = branches.filter(b=>b.frame===frame)
      return <div className="nt-return" key={i}
        data-has-merge={!!firstPass && phase>=1 && i+1>=firstPass.batch}>
        <FrameHeader frame={frame} index={i+1} language={language}
          quotes={outline.distinct ? outline.quotes.get(frame) : undefined}/>
        {!!items.length && <ol className="nt-lanes" data-options={items.length}>
          {items.map(b=><Lane key={b.n} branch={b} language={language} phase={phase} active={b.n===active}
            mention={b.n===1 ? outline.thread?.mention : undefined} compare={!legend} primary={primary===b} current={preview===b}
            related={related.has(b.n)} choose={choose}/>)}
        </ol>}
      </div>
    })}
    {trace.truncated && <p>{tr('showingCapturedRecordsOnly')}</p>}
  </div>
}

function RankScore({value,weighted=false}:{value:number | undefined;weighted?:boolean}) {
  if (value===undefined) return <code>—</code>
  return <code className="nt-rank-score" title={String(value)} data-tone={weighted?'violet':'blue'}>
    {scorePoints(value)}
    <span aria-hidden="true"><span style={{width:100*value+'%'}}/></span>
  </code>
}

export function Ranking({trace,branches,language,choose}:{
  trace:DecisionTrace; branches:Branch[]; language: Language; choose:(n:number)=>void
}) {
  const tr = messages.t(language)
  const ordered = branches.filter(b=>b.slot.final).sort((a,b)=>a.slot.final!-b.slot.final!)
  const moved = ordered.some(b=>b.slot.rank!==b.slot.final)
  const weighted = ordered.some(b=>b.slot.score!==undefined)
  return <div className="nt-ranking" data-weighted={weighted}>
    {weighted && <div className="nt-rank-origin" data-local-feedback=""><Mark name="order"/>
      {tr('afterGenerationLocalFeedback')}</div>}
    {trace.ranking && <b>{rankingLabels[trace.ranking][language]}</b>}
    <div className="nt-rank-row"><span>{tr('direction')}</span><span>{tr('self')}</span>
      {weighted && <span>{tr('local')}</span>}<span>{moved ? tr('validRank') : tr('rankLabel')}</span></div>
    {ordered.map(b=><button type="button" key={b.n} className="nt-rank-row" data-rank-path={b.n} onClick={()=>choose(b.n)}>
      <span>{branchTitle(b,language)}</span>
      <RankScore value={b.generated?.score ?? b.slot.confidence}/>
      {weighted && <RankScore value={b.slot.score} weighted/>}
      <code data-moved={b.slot.rank===b.slot.final?'same':b.slot.rank!>b.slot.final!?'up':'down'}>{b.slot.rank!==b.slot.final && '#'+b.slot.rank+' → '}#{b.slot.final}</code>
    </button>)}

  </div>
}
