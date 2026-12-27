import * as React from 'react'
import { useTextAnchor } from './trace-scroll.js'
import { branchStatus, branchTitle, useBranchDraft, type Branch, type DraftContext } from './trace-branches.js'
import { getExample } from './trace-examples.js'
import { readableText, verdict } from './trace-output-view.js'
import { Mark } from './trace-visuals.js'
import type { TraceDetails } from './trace.js'
import { decision as messages } from './catalogs.js'

// The winning branch is a recorded ranking decision. A display position,
// a confidence score or an inspection click cannot promote a draft.
export function primaryBranch(d:TraceDetails,branches:Branch[]) {
  if (d.call?.selection==='withheld' || d.cached || d.outcome!=='accepted') return
  return branches.find(b=>b.slot.final===1 && b.slot.rank)
}

type Props=DraftContext & {
  branches:Branch[]
  primary:Branch|undefined
  preview:Branch|undefined
  choose:(n:number)=>void
  inspecting:number|undefined
  reset:()=>void
  waiting:boolean
}

export function DraftText({original,branch}:{original:string;branch:Branch|undefined}) {
  const hit=branch?.generated?.checks.hit
  const ref=useTextAnchor<HTMLElement>('mark',original)
  return <bdi ref={ref} dir="auto">{!original.trim()?JSON.stringify(original)
      : hit && hit[1]<=original.length ? <>{readableText(original.slice(0,hit[0]))}
        <mark>{readableText(original.slice(...hit))}</mark>{readableText(original.slice(hit[1]))}</>
      : readableText(original)}</bdi>
}

export function TraceResult(props:Props) {
  const {d,branches,primary,preview,choose,inspecting,reset,language,waiting}=props
  const tr = messages.t(language)
  const winner=preview && preview===primary
  const shown=!branches.length ? d.shown : undefined
  const draft=useBranchDraft(preview,props)
  const original=shown ? getExample(shown)?.text : draft
  const status=preview && branchStatus(preview,language)
  const reason=preview && !preview.slot.rank ? verdict(preview,language,true) : ''
  const none=waiting ? tr('waitingForTheModel')
    : d.localGate || (!d.attempt && !d.call && !d.shown) ? tr('noPredictionRequested')
    : d.call?.selection==='withheld' ? tr('suggestionsWithheld')
    : d.outcome==='abstained' ? tr('theModelAbstained')
    : branches.length && branches.every(b=>!b.slot.rank) && d.count===0 ? tr('noDraftPassedValidation')
    : branches.length ? tr('finalChoiceUnavailable')
    : tr('noOutputToShow')
  const text=original!==undefined ? <DraftText original={original} branch={preview}/>
      : <span className="nt-flow-result-empty">{preview || shown ? tr('textUnavailable') : none}</span>
  return <div className="nt-flow-result" data-output-branch={preview?.n} data-tone={winner?'mint':status?.color ?? 'dim'}
    data-result-kind={winner?'primary':preview?'preview':shown?'shown':'empty'} aria-live="polite">
    {preview && status ? <>
      <button type="button" data-output-inspect={preview.n} aria-expanded={inspecting===preview.n} onClick={e=>{
        const selection=window.getSelection()
        if (selection && !selection.isCollapsed && selection.containsNode(e.currentTarget,true)) return
        choose(preview.n)
      }}>
        <span className="nt-flow-result-label">
          <Mark name={winner?'pass':status.mark}/>
          <b>{winner?tr('topChoice'):tr('preview')}</b>
          {!winner && <span>{branchTitle(preview,language)}</span>}
          {!winner && <span>{status.text}</span>}
          {!!reason && <span className="nt-flow-result-reason">{reason}</span>}
          <span aria-hidden="true">›</span>
        </span>
        {text}
      </button>
      {!winner && <button type="button" data-restore-primary="" onClick={reset}>
        <Mark name="back"/>{primary ? tr('topChoiceLabel') : tr('exitPreview')}</button>}
    </> : text}
  </div>
}
