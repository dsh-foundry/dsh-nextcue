import * as React from 'react'
import { useTextAnchor } from './trace-scroll.js'
import type { CheckRule, OutputTrace, frameChecks, slotChecks } from '../host/decision-trace.js'
import { stopLabel } from './trace-branch-labels.js'
import type { Branch } from './trace-branches.js'
import { Mark, scorePoints, scoreText, stopMark } from './trace-visuals.js'
import type { Generated } from './trace-output.js'
import { estimatedSize } from './trace-tokens.js'
import { decision as messages } from './catalogs.js'
import type { Language, Localized } from './messages.js'

// Preserve the source separately. Make invisible layout commands explicit
// in previews, where they could otherwise reorder or hide adjacent labels.
export function readableText(text:string) {
  return text.replace(/[\u200b\u2028-\u202e\u2066-\u2069\ufeff]/gu,
    char=>'\\u'+char.charCodeAt(0).toString(16).padStart(4,'0'))
}

const checks = messages.group('checks') satisfies Record<typeof frameChecks[number]|typeof slotChecks[number], Localized>
const rules = messages.group('rules') satisfies Record<CheckRule, Localized>

// A frame rejection can affect several drafts. Skipped alternatives have
// never failed a score check. A passed rank is independent of exposure.
export function validationCounts(branches:Branch[],count:number|null,truncated?:boolean) {
  if (!branches.length || truncated) return
  const totals={passed:0,blocked:0,skipped:0,retracted:0}
  for (const {slot} of branches) {
    if (slot.rank) totals.passed++
    else if (slot.stop==='retracted') totals.retracted++
    else if (slot.stop==='frame' || slot.reject) totals.blocked++
    else if (slot.stop) totals.skipped++
    else return
  }
  return totals.passed===count ? totals : undefined
}

function ruleHit(info:Generated) {
  const {hit}=info.checks
  return hit && info.text && hit[1]<=info.text.length ? hit : undefined
}

export function verdict(b:Branch,language: Language,compact=false) {
  const tr = messages.t(language)
  const info=b.generated
  const rule=info?.checks.rule ?? info?.shared.rule
  if (info && rule==='threshold' && info.score!==undefined)
    return scorePoints(info.score)+' < '+scorePoints(info.output.threshold)
  if (info && rule && (b.slot.reject==='constraint' || b.slot.reject==='externalAction')) {
    const hit=ruleHit(info)
    const word=hit && info.text?.slice(...hit)
    const name=rules[rule][language]
    const prefix=compact ? tr('openQuote') : tr('matched')
    return word && word.length<=(compact?6:12) ? name+prefix+readableText(word)+tr('closeQuote') : name
  }
  if (info?.checks.duplicateOf) return tr('duplicateOfValid')+info.checks.duplicateOf
  return rule ? rules[rule][language] : stopLabel(b.frame,b.slot,language)
}

// Prefer the raw fragment that explains the current stop. It is a slice of
// the returned string, never re-encoded JSON or a discarded draft as a cue.
export function rawPreview(output:OutputTrace,branches:Branch[]) {
  const fault=branches.find(b=>b.generated?.span && (b.slot.reject || b.slot.stop==='frame'))
  const bad=output.frames.find(frame=>frame.rule)
  const info=fault?.generated
  const span=info?.span
  const source=output.text
  let start=bad?.start ?? 0, end=source.length
  if (!bad && span && info) {
    const prefix=source.slice(Math.max(info.shared.start,span[0]-50),span[0])
    const key=info.field==='text' ? prefix.lastIndexOf('"text"') : prefix.lastIndexOf('[')
    start=key<0 ? span[0] : span[0]-prefix.length+key
    end=span[1]+(info.field==='text' ? 0 : /^\s*\]/u.exec(source.slice(span[1]))?.[0].length ?? 0)
  } else if (!bad && branches.length) {
    const at=source.search(/"current"\s*:/u)
    if (at>0) {
      start=at
      const field=/^"current"\s*:\s*"(?:[^"\\]|\\.)*"/u.exec(source.slice(start))
      if (field) end=start+field[0].length
    }
  }
  const excerpt=source.slice(start,Math.min(end,start+150))
  return (start?'…':'')+readableText(excerpt)+(source.length>start+excerpt.length?'…':'')
}

// Render only verified offsets. Repeated draft strings, escaped JSON and
// rejected alternates must still point to the original, not an equal string.
function linkedOutput(output:OutputTrace,branches:Branch[],choose:(n:number)=>void,language: Language) {
  const tr = messages.t(language)
  const parts:React.ReactNode[]=[]
  let start=0
  for (const b of branches) {
    const info=b.generated
    if (info?.output!==output || !info.span || info.text===undefined) continue
    const [from,to]=info.span
    if (from<start || to<=from || to>output.text.length) continue
    const mark=stopMark(b.slot)
    const tone=b.slot.rank ? 'mint' : mark==='block' ? 'gold' : mark==='back' ? 'red' : 'dim'
    const label=tr('inspectBranchPrefix')+b.n+' · '+(b.slot.rank ? tr('passed') : verdict(b,language))
    parts.push(output.text.slice(start,from),
      <button type="button" key={b.n} data-raw-branch={b.n} data-tone={tone}
        title={label} aria-label={label} onClick={()=>choose(b.n)}>{output.text.slice(from,to)}</button>)
    start=to
  }
  return start ? [...parts,output.text.slice(start)] : null
}

export function RawReturn({output,language,info,branches,choose}:{
  output:OutputTrace;language: Language;info?:Generated;branches?:Branch[];choose?:(n:number)=>void
}) {
  const tr = messages.t(language)
  const {text,truncated,complete}=output
  const span=info?.span
  const linked=branches && choose && !info && linkedOutput(output,branches,choose,language)
  const error=output.frames.find(frame=>frame.rule)?.rule
  const ref=React.useRef<HTMLPreElement>(null)
  const [open,setOpen]=React.useState(!info)
  React.useLayoutEffect(()=>{
    const box=ref.current
    const mark=box?.querySelector('mark')
    if (!box || !mark || !open) return
    box.scrollTop=mark.getBoundingClientRect().top-box.getBoundingClientRect().top+box.scrollTop-box.clientHeight/3
  },[open,info])
  return <details className="nt-raw-return" open={open}>
    <summary onClick={event=>{event.preventDefault();setOpen(!open)}}>
      <b>{tr('rawModelReply')}</b>
      {info && open && <code>{info.field}</code>}
      {linked && <small>{tr('selectADraftToInspect')}</small>}
      {text && open && <span title={tr('retainedEstimate')}>{estimatedSize(text)}</span>}
    </summary>
    {open && <>
      {(!complete || truncated) && <p data-partial-output="">{truncated
        ? tr('receiveLimitHint')
        : tr('truncatedStream')}</p>}
      {error && <p>{rules[error][language]}</p>}
      {text ? <pre tabIndex={0} ref={ref} data-raw-output="" dir="ltr">{span ? <>
        {text.slice(0,span[0])}<mark>{text.slice(...span)}</mark>{text.slice(span[1])}
      </> : linked ?? text}</pre> : <p>{tr('noTextReceived')}</p>}
    </>}
  </details>
}

export function OriginalDraft({n,info,language}:{n:number;info:Generated;language: Language}) {
  const tr = messages.t(language)
  const text=info.text
  const hit=ruleHit(info)
  const ref=useTextAnchor<HTMLElement>('[data-hit-word]',text)
  return <bdi dir="auto" ref={ref} data-original={n}>{text===undefined ? tr('missingTextField')
    : hit ? <>{text.slice(0,hit[0])}<mark data-hit-word="">{text.slice(...hit)}</mark>{text.slice(hit[1])}</>
      : text.trim() ? text : JSON.stringify(text)}</bdi>
}

export function PassedChecks({info,language}:{info:Generated;language: Language}) {
  const tr = messages.t(language)
  const {shared,checks:local}=info
  const groups=[
    [tr('record'),shared.passed],
    [tr('draft'),local.passed],
  ] as const
  return <>
    {groups.map(([title,items],i)=>{
      if (!items.length) return null
      const type=i?'slot':'frame'
      const steps=<span className="nt-passed-steps">{items.map(key=>
        <span key={key} data-check={key}><Mark name="pass" size={12}/>{checks[key][language]}</span>)}</span>
      // Show short paths in place. One segment per *recorded pass*, never
      // fill in checks after a rejection or fabricate a denominator.
      if (items.length<=3) return <div className="nt-check-run" data-passed={type} key={type}>
        <span>{title}</span>{steps}
      </div>
      return <details className="nt-check-group" key={type} data-passed={type}>
        <summary className="nt-check-run">
          <span>{title}</span>
          <span className="nt-pass-marks" aria-hidden="true">{items.map(key=>
            <span key={key} title={checks[key][language]}/>)}</span>
          <span>{items.length}{tr('passedSuffix')}</span>
        </summary>
        {steps}
      </details>
    })}
  </>
}

export function Validation({b,info,language,withdrawal}:{b:Branch;info:Generated;language: Language;withdrawal:string|undefined}) {
  const tr = messages.t(language)
  const {checks:local,score}=info
  const reason=verdict(b,language)
  const rule=local.rule
  const scored=score!==undefined && score>=0 && score<=1 && (rule==='threshold' || local.passed.includes('score'))
  const cutoff=info.output.threshold
  const untested=b.slot.stop && !['client','retracted','duplicate'].includes(b.slot.stop)
  const summary=b.slot.stop==='frame' ? tr('recordBlocked')
    : untested ? tr('draftChecksSkipped')
    : b.slot.stop==='retracted' ? tr('retractedAfterValidation')
    : b.slot.stop==='client' ? tr('clientDeclined')
    : b.slot.rank ? tr('branchPassed') : rule==='threshold' ? tr('scoreBelowCutoff')
    : tr('draftBlocked')
  return <div className="nt-review" data-review={b.n}>
    <div className="nt-checkpoint" data-verdict={rule ?? b.slot.stop ?? b.slot.reject ?? 'pass'}
      data-tone={b.slot.rank?'mint':b.slot.stop==='retracted'?'red':stopMark(b.slot)==='skip'?'dim':'gold'}>
      <b><Mark name={b.slot.rank?'pass':stopMark(b.slot)}/>{summary}</b>
      {reason && rule!=='threshold' && <span>{withdrawal || reason}</span>}
      {rule==='controls' && info.text && <code>{readableText(JSON.stringify(info.text))}</code>}
      {scored && <span className="nt-score-scale" data-below={rule==='threshold'}
        title={scoreText(score)+(rule==='threshold'?' < ':' ≥ ')+scoreText(cutoff)}>
        <span>{tr('score')} <code>{scorePoints(score)}</code></span>
        <span className="nt-score-bar" aria-hidden="true">
          <span style={{width:scorePoints(score)+'%'}}/><span style={{left:scorePoints(cutoff)+'%'}}/>
        </span>
        <span>{tr('cutoff')} <code>{scorePoints(cutoff)}</code></span>
      </span>}
    </div>
    <PassedChecks info={info} language={language}/>
  </div>
}
