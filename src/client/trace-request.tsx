import * as React from 'react'
import type { DecisionTrace } from '../host/decision-trace.js'
import { traceInput } from './ledger.js'
import { actionLabels, rankingLabels } from './trace-branch-labels.js'
import { branchStatus, branchTitle, useBranchDraft, type Branch, type DraftContext } from './trace-branches.js'
import type { CandidatePaths } from './trace-candidates.js'
import type { Outline } from './trace-context.js'
import { contextMode, ms } from './trace-events.js'
import { getExample } from './trace-examples.js'
import { caption } from './trace-labels.js'
import { rejectionSummary } from './trace-diagnosis.js'
import { DraftText } from './trace-result.js'
import { PassedChecks, verdict } from './trace-output-view.js'
import { RequestMeters } from './trace-request-meters.js'
import { elapsed, feedbackState } from './trace.js'
import { Mark, outcomeMark, points, scorePoints } from './trace-visuals.js'
import { promptRule } from './trace-workflow.js'
import { request as messages } from './catalogs.js'
import type { Language } from './messages.js'

type Props=DraftContext & {
  trace:DecisionTrace|undefined; outline:Outline; branches:Branch[]; primary:Branch|undefined
  sideBySide:boolean; preview:Branch|undefined; inspected:number
  data:CandidatePaths; pending:boolean; wait:number|null
}

// Only list sources actually included in this request. Older receipts do
// not identify the specific messages. The full inventory stays in Diagnostics.
function RequestContext({language,d,outline,trace}:Props) {
  const tr = messages.t(language)
  const {known,turns,history,memory,profiles}=outline.inputs
  const facts=traceInput(d.call?.inputSummary)
  const mode=contextMode(d.call,language)
  const prior=known ? turns : facts && Math.max(0,facts.userTurns-1)
  const sources=[
    mode!=='—' && (d.call?.contextMode==='compact'?tr('compact'):tr('cached')),
    prior ? (prior===1 ? tr('priorPastTurn', { prior }) : tr('priorPastTurns', { prior })) : history.length && tr('pastReplies'),
    (known ? memory : facts?.preferences) && tr('memory'),
    profiles.length && tr('profile'),
    facts?.toolResults && tr('tools'),
    facts?.truncated && tr('clipped'),
  ].filter(Boolean)
  const strategy=trace && promptRule(trace.prompt,outline,d.call?.assessment,language)
  if (d.cached || (!sources.length && !strategy)) return null
  return <div data-request-block="context">
    {!!sources.length && <div><h4>{tr('context')}</h4><span>{sources.join(' · ')}</span></div>}
    {strategy && <div><h4>{tr('strategy')}</h4><span>{strategy}</span></div>}
  </div>
}

function RequestChart({branches,language,primary,active,select}:Pick<Props,'branches'|'language'|'primary'> & {
  active:Branch|undefined; select:(n:number)=>void
}) {
  const tr = messages.t(language)
  const cutoff=branches.find(b=>b.generated)?.generated?.output.threshold
  return <section data-request-block="decision">
    <h4>{tr('drafts')}<small>{cutoff!==undefined
      ? tr('cutoff')+scorePoints(cutoff) : tr('modelScore')}</small></h4>
    <div className="nt-request-branches" role="group" aria-label={tr('compareDraftScores')}>
      {branches.map(b=>{
        const {slot,generated}=b
        const status=branchStatus(b,language)
        const label=slot.action ? actionLabels[slot.action][language] : branchTitle(b,language)
        const score=generated?.score ?? slot.confidence
        const valid=score!==undefined && score>=0 && score<=1
        const measured=generated?.checks.rule==='threshold' || generated?.checks.passed.includes('score')
        const threshold=measured ? generated?.output.threshold : undefined
        const reason=slot.rank ? '' : verdict(b,language,true)
        const top=b===primary
        const title=[tr('branch')+b.n,label,valid && tr('modelScorePrefix')+scorePoints(score),
          top && tr('topChoice'),status.text,reason].filter(Boolean).join(' · ')
        const low=generated?.checks.rule==='threshold' || (!generated && slot.reject==='confidence' && valid && score<0.6)
        const winner=top && b.shown && !b.shown.actions.length
        const result=winner ? tr('topChoice') : low ? tr('lowScore') : status.text
        return <button type="button" key={b.n} data-request-branch={b.n} data-tone={slot.rank && b.shown && !winner && !b.shown.actions.length?'blue':status.color}
          title={title} aria-label={title} aria-pressed={active===b} onClick={()=>select(b.n)}>
          <b>{label}</b>
          <span className="nt-request-bar" aria-hidden="true">
            {valid && <span style={{width:score*100+'%'}}/>}
            {threshold!==undefined && <i style={{left:threshold*100+'%'}}/>}
          </span>
          <strong>{valid ? points(score,threshold) : '—'}</strong>
          <span className="nt-request-outcome"><Mark name={winner?'pass':status.mark} size={13}/><span>{result}</span></span>
        </button>
      })}
    </div>
  </section>
}

// When the workflow is visible its gauges control this inspector. Show
// only checks actually recorded for this branch, including partial runs.
function RequestReview({branch,trace,language}:{branch:Branch;trace:DecisionTrace|undefined;language: Language}) {
  const tr = messages.t(language)
  const {slot,generated,n}=branch
  const status=branchStatus(branch,language)
  const reason=!slot.rank && verdict(branch,language,true)
  const ranking=slot.final && trace?.ranking && rankingLabels[trace.ranking][language]
  return <section data-request-block="review" data-request-review={n}>
    <h4><span>#{n} · {branchTitle(branch,language)}</span>
      <small data-tone={slot.rank?'mint':status.color}>
        <Mark name={slot.rank?'pass':status.mark}/>{slot.rank ? tr('passed') : status.text}
      </small>
    </h4>
    {generated && <PassedChecks key={n} info={generated} language={language}/>}
    {reason && <div className="nt-rule-stop">{reason}</div>}
    {!!ranking && <div className="nt-request-order"><Mark name="order"/>{ranking}</div>}
  </section>
}

function RequestDraft({branch,view,source,reason,language,...props}:DraftContext & {
  branch:Branch|undefined; view:Props['d']['shown']; source:string; reason:string
}) {
  const tr = messages.t(language)
  const original=useBranchDraft(branch,{...props,language})
  const text=(view && getExample(view)?.text) ?? original
  return <section data-request-block="delivery" aria-live="polite">
    <h4>{source}</h4>
    <div className="nt-request-example" key={branch?.n} data-request-preview={branch?.n}>
      {text===undefined ? tr('textUnavailable') : <DraftText original={text} branch={branch}/>}
      {reason && <small>{reason}</small>}
    </div>
  </section>
}

// Keep the recorded insertion separate from the branch currently being
// inspected. A later send does not contain the user's final message.
function RequestActions({data,language,view,picked}:Pick<Props,'data'|'language'> & {
  view:NonNullable<Props['d']['shown']>; picked:Branch|undefined
}) {
  const tr = messages.t(language)
  const actions=data.exposures.get(view)?.actions ?? []
  if (!actions.length) return null
  const start=actions.findLastIndex(a=>a.event==='accept')
  const path=[view,...actions.slice(Math.max(0,start))]
  const delay=start>=0 ? elapsed(actions[start]?.ts,view.ts) : null
  return <section data-request-block="actions" data-request-picked={picked?.n}>
    <h4><span>{tr('activity')}{picked && ' · #'+picked.n}</span>
      {delay!==null && <small>{tr('shownToInsert')+ms(delay)}</small>}
    </h4>
    <ol>{path.map((row,i)=>{
      const state=row.event==='send' && row.edited && path[i-1]?.event==='edit' ? 'send' : feedbackState(row)
      return <li key={i} data-action={state}>
        <Mark name={outcomeMark(state)}/>{caption('outcomes',state,language)}
      </li>
    })}</ol>
  </section>
}

function emptyReason({d,language}:Props) {
  const tr = messages.t(language)
  if (d.call?.selection==='withheld') return caption('order','withheld',language)
  if (d.outcome==='invalid') {
    const issue=caption('issues',d.call?.evidenceIssue,language)
    return issue!=='—' ? issue : rejectionSummary(d,language) || tr('noDraftPassedValidation')
  }
  const assessment=caption('assessments',d.call?.assessment,language)
  return d.outcome==='abstained' && assessment!=='—' ? assessment : ''
}

export function RequestSummary(props:Props) {
  const {branches,primary,preview,inspected,sideBySide,d,language,pending,wait}=props
  const tr = messages.t(language)
  const [selected,select]=React.useState<number>()
  const gate=caption('gates',d.reason,language)
  if (d.localGate || gate!=='—') {
    const reason=d.localGate==='collecting' ? tr('waitingForRemainingParts')
      : d.localGate ? tr('waitingForMaterial') : gate
    return <div className="nt-request-summary">
      <div data-request-local="">
        <div data-request-time=""><b>{tr('noModelCall')}</b><span>{reason}</span></div>
        <span data-request-tokens=""><strong>0</strong> Token</span>
      </div>
    </div>
  }
  const accepted=d.linkedActions.findLast(a=>a.event==='accept' && d.matchedViews.has(a))
  const inserted=accepted && d.matchedViews.get(accepted)
  const last=d.linkedActions.at(-1)
  const actionView=inserted ?? (last && d.matchedViews.get(last))
  const actionBranch=actionView && branches.find(b=>b.shown?.views.includes(actionView))
  const picked=inserted && actionBranch
  // Narrow layouts keep a local picker. Opening a draft there must never
  // rewrite the winner, the workflow selection, or the saved feedback.
  const local=branches.find(b=>b.n===(selected ?? inspected))
  const active=(sideBySide ? preview : local ?? picked ?? primary) ?? branches[0]
  const shown=active ? undefined : inserted ?? d.shown
  const showDraft=sideBySide ? active && active!==preview : active || shown
  const insertionOnPage=picked ? picked===preview || picked===active : !active && inserted===d.shown
  const showInserted=sideBySide && inserted && !insertionOnPage
  const matched=inserted && (active ? active===picked : shown===inserted)
  const source=matched ? tr('insertedDraft') : active?.shown || shown ? tr('shownDraft') : tr('draftText')
  const empty=!pending && !active && !shown && emptyReason(props)
  return <div className="nt-request-summary">
    <RequestMeters d={d} language={language} pending={pending} wait={wait}/>
    <RequestContext {...props}/>
    {sideBySide ? active && <RequestReview branch={active} trace={props.trace} language={language}/>
      : !!branches.length && <RequestChart branches={branches} language={language} primary={primary} active={active} select={select}/>}
    {showDraft && <RequestDraft {...props} branch={active} view={matched ? inserted : shown}
      source={source} reason={!sideBySide && active && !active.slot.rank ? verdict(active,language,true) : ''}/>}
    {actionView && <RequestActions {...props} view={actionView} picked={actionBranch}/>}
    {showInserted && <RequestDraft {...props} branch={picked} view={inserted} reason=""
      source={tr('insertedDraft')+(picked?' · #'+picked.n:'')}/>}
    {empty && <p className="nt-request-reason">{empty}</p>}
  </div>
}
