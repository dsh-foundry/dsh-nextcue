import * as React from 'react'
import { readDecisionTrace } from '../host/decision-trace.js'
import { actionLabels, rankingLabels, routeLabels, signalLabels, traceBuild, variantLabels } from './trace-branch-labels.js'
import { traceInput } from './ledger.js'
import { contextMode, cost, fmt, hostTime, ms } from './trace-events.js'
import { isRecord, REJECTION_LABELS, rejectionCounts } from './store.js'
import { draftSize, intentLabel } from './trace-candidates.js'
import { caption, tone } from './trace-labels.js'
import { traceDetails, type TraceDetails, type TraceTurn } from './trace.js'
import { request as messages } from './catalogs.js'
import type { Language } from './messages.js'

type Props = { d: TraceDetails; language: Language }

export function rejectionSummary(d: TraceDetails, language: Language) {
  const counts = rejectionCounts(d.call?.rejections)
  return Object.entries(counts).map(([key,n]) =>
    REJECTION_LABELS[key as keyof typeof REJECTION_LABELS][language] + ' × ' + n).join(' · ')
}

// Each note refers to a check the host actually reported. Only the first
// failed evidence check has a subcategory. No rejected text reaches the UI.
function diagnostic({ d,language }: Props) {
  const tr = messages.t(language)
  const counts = rejectionCounts(d.call?.rejections)
  const issue = caption('issues', d.call?.evidenceIssue, language)
  if (counts.evidence && issue !== '—') return issue
  if (counts.evidence) return tr('checkCitation')
  if (counts.externalAction) return tr('checkDestination')
  if (counts.constraint) return tr('checkConstraints')
  if (counts.reference) return tr('checkReferences')
  if (counts.personalFact) return tr('checkPersonalFacts')
  if (counts.format) return tr('checkFormat')
  if (counts.intent) return tr('checkIntent')
  if (counts.confidence) return tr('checkScore')
  if (counts.repeat) return tr('checkForARepeatedRequestOrA')
  if (counts.language) return tr('checkLanguage')
  if (d.call?.error === 'incomplete-stream') return tr('incompleteStream')
  if (d.call?.error === 'route-unavailable') return tr('routeUnavailable')
  if (d.call?.billingUnknown) return tr('theRequestAndItsUsageCouldNot')
  if (d.outcome === 'timeout') return tr('timeoutHint')
  if (d.call?.selection === 'withheld') return caption('order','withheld',language)
  if (d.outcome === 'accepted' && !d.shown) return tr('missingImpression')
  return ''
}

export function Diagnosis({ d,language }: Props) {
  const tr = messages.t(language)
  const summary = rejectionSummary(d,language)
  const note = diagnostic({d,language})
  if (!note && !summary) return null
  const partial = d.outcome === 'accepted' && !!summary
  return <div className="nt-diagnosis" data-tone={partial ? 'gold' : tone(d.state)} role="note">
    {summary && <b>{partial ? tr('additionalFiltering') + ' · ' : ''}{summary}</b>}
    {note && <div>{note}</div>}
  </div>
}

// Use row identity within the original session. A second request in the same
// turn is a separate observation even if it cost no new tokens.
export function CompareAttempts({ turns,rows,d,language }: Props & { turns: TraceTurn[]; rows: TraceTurn['attempts'][number] }) {
  const tr = messages.t(language)
  const all = React.useMemo(() => turns.flatMap(({attempts,turn}) => attempts.map((items,i) => ({
    items, key: JSON.stringify([turn,items[0]?.opportunityId,items.find(row=>row.attemptId)?.attemptId ?? i]),
    label: tr('turnNumber', { turn }) + (attempts.length > 1 ? ' · #' + (i+1) : ''),
  }))), [turns,language])
  const here = all.findIndex(item => item.items === rows)
  const [diffOnly,filter] = React.useState(true)
  const [choice,choose] = React.useState<string>()
  const other = all.find(item => item.items !== rows && item.key === choice)
  const against = other ?? all[here-1] ?? all[here+1]
  if (!against || here < 0) return <p>{tr('thereIsOnlyOneAttemptInThis')}</p>
  const previous = traceDetails(against.items)
  type Read = (value:TraceDetails) => string
  const entries: { group:string; label:string; a:string; b:string; delta?:string }[] = []
  let group = tr('executionInput')
  function field(label:string, read:Read) {
    entries.push({ group,label,a:read(previous),b:read(d) })
  }
  function metric(label:string, read:(value:TraceDetails)=>number|null, unit = '') {
    const left = read(previous), right = read(d)
    const format = unit === 'ms' ? ms : fmt
    const change = left !== null && right !== null ? right-left : null
    entries.push({ group,label,a:format(left),b:format(right),
      ...(change ? { delta:(change>0?'+':'−') + format(Math.abs(change)) } : {}) })
  }
  field(tr('result'),v=>caption('outcomes',v.state,language))
  field(tr('trigger'),v=>v.manual ? tr('manual') : v.attempt?.trigger==='auto' || v.entry ? tr('auto') : '—')
  field(tr('context'),v=>v.localGate || v.cached ? '—' : contextMode(v.call,language))
  const snapshots = new Map([previous,d].map(v=>[v,readDecisionTrace(v.call?.decisionTrace)]))
  if ([...snapshots.values()].some(Boolean)) {
    field(tr('build'),v=>traceBuild(v.call?.build))
    field(tr('template'),v=>{
      const route = snapshots.get(v)?.prompt
      return route ? variantLabels[route.variant][language]+' · '+routeLabels[route.route][language] : '—'
    })
    field(tr('matchedSignals'),v=>snapshots.get(v)?.prompt.signals.map(key=>signalLabels[key][language]).join(' · ') || '—')
  }
  field(tr('userAssistant'),v=>{
    const input = traceInput(v.call?.inputSummary)
    return input ? input.userTurns+' / '+input.assistantTurns : '—'
  })
  field(tr('tasksTools'),v=>{
    const input = traceInput(v.call?.inputSummary)
    return input ? input.taskItems+' / '+input.toolResults : '—'
  })
  field(tr('dialogueClipped'),v=>{
    const input = traceInput(v.call?.inputSummary)
    return input ? input.truncated ? tr('yes') : tr('no') : '—'
  })
  group = tr('decisionDrafts')
  field(tr('assessment'),v=>caption('assessments',v.call?.assessment,language))
  field(tr('scope'),v=>caption('scopes',v.call?.actionScope,language))
  field(tr('lengthPolicy'),v=>caption('lengths',traceInput(v.call?.inputSummary)?.lengthPolicy,language))
  field(tr('signal'),v=>caption('signals',traceInput(v.call?.inputSummary)?.lengthSignal,language))
  if ([...snapshots.values()].some(Boolean)) {
    field(tr('directions'),v=>snapshots.get(v)?.frames.flatMap(f=>f.slots.map(s=>
      s.action ? actionLabels[s.action][language] : '—')).join(' / ') || '—')
    field(tr('ranking'),v=>{
      const key = snapshots.get(v)?.ranking
      return key ? rankingLabels[key][language] : '—'
    })
  }
  field(tr('firstAction'),v=>v.shown ? intentLabel(v.shown,language) : '—')
  field(tr('firstLength'),v=>draftSize(v.shown))
  field(tr('rejections'),v=>rejectionSummary(v,language) || (isRecord(v.call?.rejections) ? '0' : '—'))
  field(tr('evidence'),v=>caption('issues',v.call?.evidenceIssue,language))
  field(tr('order'),v=>caption('order',v.call?.selection,language))
  field(tr('validShown'),v=>(v.count ?? '—') + ' / ' + v.candidates.length)
  group = tr('hostTimingUsage')
  metric(tr('hostTime'),v=>hostTime(v),'ms')
  metric(tr('firstText'),v=>hostTime(v,'firstTextMs'),'ms')
  metric(tr('hostToFirstDraft'),v=>hostTime(v,'firstCandidateMs'),'ms')
  metric('Token',cost)
  metric(tr('uncachedInput'),v=>v.total!==null ? v.usage.inputTokens??null : null)
  metric(tr('cacheReads'),v=>v.total!==null ? v.usage.cacheReadTokens??null : null)
  metric(tr('output'),v=>v.total!==null ? v.usage.outputTokens??null : null)
  const changes = entries.filter(item=>item.a!==item.b)
  const shown = diffOnly ? changes : entries.filter(item=>item.a!=='—' || item.b!=='—')
  return <section className="nt-compare">
    <div className="nt-compare-options">
      <label>{tr('compareWith')}
        <select value={all.indexOf(against)} onChange={e=>choose(all[Number(e.currentTarget.value)]?.key)}>
          {all.map((item,i)=>i!==here && <option key={i} value={i}>{item.label}</option>)}
        </select>
      </label>
      <button type="button" data-diff-only="" aria-pressed={diffOnly} onClick={()=>filter(!diffOnly)}>
        {tr('differences')} · {changes.length}
      </button>
    </div>
    {!!shown.length && <table><thead><tr><th>{tr('metric')}</th><th>{against.label}</th><th>{tr('selected')}</th></tr></thead>
      <tbody>{shown.map(({group,label,a,b,delta},i)=><React.Fragment key={label}>
        {group!==shown[i-1]?.group && <tr><th className="nt-compare-group" colSpan={3}>{group}</th></tr>}
        <tr data-different={a!==b && ![a,b].includes('—')}>
          <th scope="row">{label}</th><td>{a}</td><td>{b}{delta && <small title={tr('selectedMinusBaseline')}>{delta}</small>}</td>
        </tr>
      </React.Fragment>)}</tbody>
    </table>}
    {!shown.length && <p>{tr('noDifferences')}</p>}
    {shown.some(item=>item.a==='—' || item.b==='—') && <p>{tr('meansUnavailable')}</p>}
  </section>
}
