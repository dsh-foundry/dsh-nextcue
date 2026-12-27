import * as React from 'react'
import { INTENT_LABELS } from './ledger.js'
import { stageTime, type StoredRow } from './ledger-stats.js'
import { clock, matchedRole, position, rankOf } from './trace-events.js'
import { CandidateEvidence, type Inspection } from './prompt-inspector.js'
import { getExample } from './trace-examples.js'
import { estimatedSize } from './trace-tokens.js'
import { scorePoints } from './trace-visuals.js'
import { caption, tone } from './trace-labels.js'
import { elapsed, feedbackState, type TraceDetails } from './trace.js'
import { decision as messages } from './catalogs.js'
import type { Language } from './messages.js'

// A candidate can first appear inline, then in a manual picker. Each action
// belongs to a specific exposure. Never infer its owner from screen position.
export function candidatePaths(d: TraceDetails) {
  const owners = new Map<string, StoredRow>()
  const first = new Map<string, StoredRow>()
  const byRow = new Map<StoredRow, number>()
  const paths = d.candidates.map((row, i) => {
    byRow.set(row, i)
    if (typeof row.candidateId === 'string' && row.candidateId) first.set(row.candidateId, row)
    return { row, views: [] as StoredRow[], actions: [] as StoredRow[] }
  })
  // The same candidate can appear inline and later in a picker. Only the
  // candidate history spans both. A display branch owns one impression.
  const exposures = new Map<StoredRow,typeof paths[number]>()
  for (const view of d.views) {
    const row = typeof view.candidateId === 'string' && first.get(view.candidateId) || view
    const index = byRow.get(row)
    if (index === undefined) continue
    paths[index]!.views.push(view)
    exposures.set(view,{row:view,views:[view],actions:[]})
    byRow.set(view, index)
    if (typeof view.exposureId === 'string' && view.exposureId) owners.set(view.exposureId, view)
  }
  for (const [action,view] of d.matchedViews) {
    const index = byRow.get(view)
    if (index !== undefined) {
      paths[index]!.actions.push(action)
      if (typeof action.exposureId === 'string' && action.exposureId) exposures.get(view)?.actions.push(action)
    }
  }
  return { paths, byRow, owners, exposures }
}

export type CandidatePaths = ReturnType<typeof candidatePaths>
type Path = CandidatePaths['paths'][number]

export function intentLabel(row: StoredRow, language: Language) {
  const tr = messages.t(language)
  const intent = typeof row.intent === 'string' && Object.hasOwn(INTENT_LABELS, row.intent)
    ? INTENT_LABELS[row.intent]?.[language] : null
  return intent || tr('suggestion')
}

// A legacy character count is insufficient to price the original text.
export function draftSize(row: StoredRow | undefined) {
  const example = row && getExample(row)
  return example ? estimatedSize(example.text) : '—'
}

// Read transient text at render time only. Never render a string taken
// from storage, a rejected response, the user's draft or another exposure.
export function Preview({ row, language, open }: { row: StoredRow; language: Language; open: () => void }) {
  const tr = messages.t(language)
  const example = getExample(row)
  return <button className="nt-preview" type="button" onClick={open}>
    <span>{position(row)}</span>
    <bdi dir="auto">{example?.text ?? (intentLabel(row,language) + tr('textUnavailableSuffix'))}</bdi>
    <span aria-hidden="true">›</span>
  </button>
}

export function Journey({ path, language, source, inspection, follow }: {
  path: Path; language: Language; source: unknown; inspection: Inspection; follow?:(row:StoredRow)=>void
}) {
  const example = getExample(path.row)
  const role = matchedRole(path.row, language), rank = rankOf(path.row)
  const labels = messages.t(language)
  const rows = [...path.views, ...path.actions].sort((a,b) => (stageTime(a.ts) ?? 0) - (stageTime(b.ts) ?? 0))
  return <div className="nt-journey">
    {(example || role !== '—' || rank !== '—') && <dl>
      {example && <><dt>{labels('displayedLength')}</dt><dd>{estimatedSize(example.text)}</dd></>}
      {role !== '—' && <><dt>{labels('matchedText')}</dt><dd>{role}</dd></>}
      {example?.confidence !== undefined && <><dt>{labels('candidateScore')}</dt>
        <dd title={String(example.confidence)}>{scorePoints(example.confidence)} / 100</dd></>}
      {rank !== '—' && rank!==position(path.row) && <><dt>{follow ? labels('validatedThisDisplay')
        : labels('validatedFirstShown')}</dt>
        <dd>{rank} → {position(path.row)}</dd></>}
    </dl>}
    {example && inspection.snapshot && <CandidateEvidence snapshot={inspection.snapshot} parts={inspection.parts}
      cueId={path.row.cueId} language={language} open={inspection.open}/>}
    <div className="nt-log" title={labels('timesRelativeToRequestStart')}>
      {rows.map((row, i) => {
        const display = row.event === 'impression'
        const state = feedbackState(row)
        const place = row.trigger === 'manual' ? labels('picker') : row.trigger === 'auto'
          ? labels('inline') : labels('shown')
        const delivery = caption('deliveries', row.delivery, language)
        const name = display ? place + ' ' + position(row) + (delivery === '—' ? '' : ' · ' + delivery)
          : caption('outcomes', state, language)
        const offset = elapsed(row.ts, source)
        return <div key={i} data-tone={tone(state)}><i/><time>{clock(row.ts)}</time>
          {follow ? <button type="button" data-follow-event={i} onClick={()=>follow(row)}>{name} ↗</button> : <span>{name}</span>}{offset !== null && <small>+{offset.toLocaleString('en-US')} ms</small>}</div>
      })}
    </div>
  </div>
}

// Older sessions can have several displayed choices but no response receipt.
// Branch only at the recorded display, without inferring missing directions.
export function ExposureFork({ batch,data,selected,choose,language,highlight }: {
  batch:StoredRow[]; data:CandidatePaths; selected:StoredRow|undefined; choose:(view:StoredRow)=>void
  language: Language; highlight:StoredRow|undefined
}) {
  const tr = messages.t(language)
  return <div className="nt-exposures" role="group" aria-label={tr('recordedDisplay')}>
    {batch.map((view,i)=>{
      const actions = data.exposures.get(view)?.actions
      const last = actions?.at(-1)
      const state = last ? feedbackState(last) : 'shown'
      const rank = rankOf(view)
      const label = rank==='—' ? '' : tr('valid')+rank+' → '
      const example = getExample(view)
      const role = matchedRole(view,language)
      return <React.Fragment key={i}>
        <div className="nt-exposure-row" data-tone={tone(state)}>
          <button type="button" data-exposure={i} aria-expanded={selected===view} data-related={!!highlight && !!actions?.includes(highlight)}
            onClick={()=>choose(view)}>
            <b>{intentLabel(view,language)}</b>
            <span>{label}{tr('shownPrefix')}{position(view)}</span>
            <span>{last ? caption('outcomes',state,language) : tr('noFeedback')}</span>
            {example ? <bdi dir="auto">{example.text}</bdi>
              : role !== '—' && <small>{role}</small>}
          </button>
        </div>
      </React.Fragment>
    })}
    {batch[0]===data.exposures.keys().next().value &&
      <p>{tr('missingBranches')}</p>}
  </div>
}

export function CandidateList({ data, language, selected, select, source, inspection }: {
  inspection: Inspection
  data: CandidatePaths; language: Language; selected: number | null; select: (n: number) => void; source: unknown
}) {
  const tr = messages.t(language)
  const acted = data.paths.findIndex(p => p.actions.length)
  const expanded = selected ?? Math.max(0, acted)
  const ref = React.useRef<HTMLButtonElement>(null)
  React.useLayoutEffect(() => {
    if (selected !== null && selected >= 0) {
      ref.current?.focus({ preventScroll:true })
      ref.current?.parentElement?.scrollIntoView?.({ block:'nearest' })
    }
  }, [selected])
  return <section className="nt-unit">
    <h4>{tr('displayedCandidates')}</h4>
    {data.paths.map((path, i) => {
      const { row, actions } = path
      const example = getExample(row)
      const last = actions.at(-1)
      const state = last ? feedbackState(last) : 'shown'
      const active = i === expanded
      return <div className="nt-option" key={i} data-open={active}>
        <button type="button" aria-expanded={active} ref={active ? ref : null}
          onClick={() => select(active ? -1 : i)}>
          <span className="nt-option-title"><span>{position(row)}</span><b>{intentLabel(row,language)}</b>
            <small data-tone={last ? tone(state) : 'dim'}>{last ? caption('outcomes',state,language) : tr('noFeedback')}</small>
            <span aria-hidden="true">{active ? '⌃' : '⌄'}</span></span>
          {example ? <bdi dir="auto">{example.text}</bdi>
            : <span className="nt-missing">{tr('textUnavailable')}</span>}
        </button>
        {active && <Journey path={path} language={language} source={source} inspection={inspection}/>}
      </div>
    })}
  </section>
}
