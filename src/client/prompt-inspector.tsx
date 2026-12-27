import { measuredInput, promptTokens, tokenLabel, type PromptTokens } from './trace-tokens.js'
import * as React from 'react'
import { INTENT_LABELS, traceInput } from './ledger.js'
import { caption } from './trace-labels.js'
import { citations, clearPrompts, instructionText, memoryIntents, sourceFor, type Piece, type Snapshot, type Source } from './trace-prompt.js'
import type { TraceDetails } from './trace.js'
import { locate, type Target } from './trace-location.js'
import type { Outline } from './trace-context.js'
import { PromptReader } from './trace-reader.js'
import { inspector as messages } from './catalogs.js'
import type { Language } from './messages.js'

const kinds = messages.group('kinds')
const sourceTones = {
  rules: 'dim',
  history: 'violet',
  current: 'blue',
  memory: 'mint',
  profile: 'dim',
  trajectory: 'gold',
  tasks: 'blue',
  limits: 'red',
  refs: 'violet',
  facts: 'gold',
  policy: 'dim',
} as const satisfies Record<keyof typeof kinds, string>
const categories = Object.keys(sourceTones) as Source[]
const count = (n: number) => n.toLocaleString('en-US')
export { locate }
export type OpenPrompt = (target?:Target)=>void

// Keep message keys in the trace and navigation targets, not in reading labels.
export function sourceName(part:Piece,language: Language) {
  const tr = messages.t(language)
  if (part.role==='user') return tr('user')
  if (part.role==='assistant') return tr('assistant')
  if (part.taskKind==='goal') return tr('goal')
  if (part.taskKind==='task') return tr('task')
  return part.key
}


function groupSources(parts: Piece[], tokens: PromptTokens) {
  const system=parts[0]?.key==='System'
  return categories.flatMap(source => {
    const items = parts.filter(p => sourceFor(p,system)===source)
    if (!items.length && source !== 'memory' && source !== 'profile') return []
    const size = items.reduce((sum,p) => sum + (tokens.sizes.get(p) ?? 0),0)
    return [{source,items,size}]
  })
}

function SourceBody({ items, source, language, jump }: {
  items: Piece[]; source: Source; language: Language; jump: (part: Piece) => void
}) {
  const tr = messages.t(language)
  if (source==='rules' || source==='policy') {
    const part=items.find(p=>instructionText(p))
    return part && <button type="button" className="nt-link" onClick={()=>jump(part)}>
      {source==='rules' ? tr('locateInstructions') : tr('locateTurnPolicy')} ↗</button>
  }
  return <>
    {items.map((part,i) => {
      const label = sourceName(part,language)
      const intents = source === 'memory' ? memoryIntents(part) : undefined
      return <div key={i} className="nt-piece">
        <button type="button" className="nt-link" onClick={() => jump(part)}>
          <span>{label}</span><span>{tr('raw')} #{part.message+1} ↗</span>
        </button>
        {source==='profile' ? <span>{tr('openTheRawFieldToInspectIt')}</span>
          : source==='memory' && !intents ? <span>{tr('unrecognizedIntentList')}</span>
          : intents ? intents.map((intent,index) =>
          <div key={index}><b>{Object.hasOwn(INTENT_LABELS,intent) ?
            INTENT_LABELS[intent]?.[language] : ''}</b> <code>{intent}</code></div>)
          : <bdi dir="auto">{part.value === '[]' && source === 'limits' ? tr('noActiveConstraint') : part.value}</bdi>}
      </div>
    })}
  </>
}

function Sources({ tokens, parts, language, jump }: { tokens: PromptTokens; parts: Piece[]; language: Language; jump:(part:Piece) => void }) {
  const tr = messages.t(language)
  const [onlyContext, setOnlyContext] = React.useState(false)
  const all = React.useMemo(() => groupSources(parts,tokens),[parts,tokens])
  const groups = onlyContext ? all.filter(g=>g.source!=='rules' && g.source!=='policy') : all
  const total = groups.reduce((n,g) => n+g.size,0)
  const missing=groups.filter(group=>!group.items.length)
  if (!parts.length || tokens.sizes.size!==parts.length) return <p>{tr('unknownFormat')}</p>
  const renderGroup=({source,items,size}:typeof groups[number])=>{
    const label = source==='rules' && items[0]?.key==='System' ? tr('system') : kinds[source][language]
    const pct = total ? size * 100 / total : 0
    const share = pct < 1 ? '<1%' : Math.round(pct) + '%'
    return <details key={source} data-tone={sourceTones[source]} data-prompt-source={source}>
      <summary><i/><b>{label}</b><span>{items.length ? '≈'+count(size) : tr('notSent')}</span>
        <small>{size ? share : '—'}</small></summary>
      <div className="nt-source-body"><SourceBody source={source} items={items} language={language} jump={jump}/></div>
    </details>
  }
  return <>
    <div className="nt-row nt-scope">
      <b>{onlyContext ? tr('context') : tr('fullInput')} · {tokenLabel(total,onlyContext || tokens.estimated)}</b>
      <button type="button" className="nt-link" data-prompt-context="" aria-pressed={onlyContext}
        onClick={()=>setOnlyContext(value=>!value)}>{onlyContext
          ? tr('includeInstructions') : tr('contextOnly')}</button>
    </div>
    <div className="nt-mix" aria-hidden="true">{groups.filter(g=>g.size>0).map(({source,size}) =>
      <span key={source} data-kind={source} data-tone={sourceTones[source]} style={{ flexGrow:size }}/>)}</div>
    <div className="nt-row nt-key"><span>{tr('contextSource')}</span>
      <span>{tr('tokensShare')}</span></div>
    {groups.filter(group=>group.items.length).map(renderGroup)}
    {!!missing.length && <details className="nt-not-sent">
      <summary>{tr('sourcesNotSent')} · {missing.length}</summary>
      {missing.map(renderGroup)}
    </details>}
  </>
}

export function PromptInspector({ d,language,pending,snapshot,parts,initial,expanded,outline,revealSource,back }: {
  expanded:boolean; outline:Outline; revealSource:(p:Piece)=>void; back:()=>void
  d:TraceDetails; language: Language; pending:boolean; snapshot:Snapshot|undefined; parts:Piece[]; initial:Target|undefined
}) {
  const tr = messages.t(language)
  const [removal,setRemoval]=React.useState<'idle'|'pending'|'failed'>('idle')
  function clear() {
    if (!d.call) return
    const result=clearPrompts(d.call)
    if (!result) return
    setRemoval('pending')
    void result.then(ok=>setRemoval(ok?'idle':'failed'))
  }
  const warning=removal==='failed' && <span role="alert">
    {tr('promptRemovalFailed')}
  </span>
  const origin=<button type="button" className="nt-link" data-close-prompt="" onClick={back}
    title={tr('backToSource')}>‹ {tr('sourceDetails')}</button>
  if (!snapshot && d.call && warning) return <>{origin}<div className="nt-row nt-privacy">{warning}
    <button type="button" data-prompt-clear="" onClick={clear}>{tr('retryRemoval')}</button></div></>
  if (!snapshot || !d.call) return <>{origin}<p className="nt-unavailable">{pending
    ? tr('promptPending')
    : d.reason || d.localGate ? tr('noModelRequestThisTurn')
      : d.cached ? tr('aReusedResultHasNoNewPrompt')
        : tr('missingPrompt')}</p></>
  const tokens=promptTokens(snapshot,parts,measuredInput(d))
  const call=d.call
  return <PromptReader key={[initial?.message,initial?.start,initial?.quoteStart,initial?.quoteEnd].join('-')}
    {...{snapshot,parts,tokens,outline,language,expanded,initial,revealSource,origin}}>
    {jump=><>
      {traceInput(call.inputSummary)?.truncated && <p>{tr('clippedDialogue')}</p>}
      <details className="nt-source-details">
        <summary>{tr('sources')}</summary>
        <Sources {...{tokens,parts,language,jump}}/>
      </details>
      <div className="nt-row nt-privacy"><span>{snapshot.expires===Infinity
        ? tr('localArchiveUntilCleared')
        : tr('thisWindowUpTo15Min')}</span>
        <button type="button" data-prompt-clear="" disabled={removal==='pending'} onClick={clear}>{snapshot.output
          ? tr('clearInputAndReply') : tr('clearPrompt')}</button>
        {warning}</div>
    </>}
  </PromptReader>
}

export function CandidateEvidence({ snapshot, cueId, parts, language, open }: {
  snapshot:Snapshot; cueId:unknown; parts:Piece[]; language: Language; open:OpenPrompt
}) {
  const anchor = snapshot.evidence.find(item => item.cueId === cueId)
  if (!anchor) return null
  const matches = citations(parts,anchor)
  const tr = messages.t(language)
  return <div className="nt-evidence">
    <div className="nt-row"><b>{tr('promptValidated')} · {anchor.decision} · {caption('scopes',anchor.scope,language)}</b>
      <span>{tr('host')} {count(anchor.elapsedMs)} ms</span></div>
    {matches.map(({part,quote},i) => <button key={i} type="button" data-candidate-source={part.key}
      onClick={() => open(locate(snapshot,part,quote))}>
      <span>{sourceName(part,language)} · {kinds[part.source][language]}</span>
      <bdi dir="auto">{quote}</bdi><span aria-hidden="true">↗</span></button>)}
    {matches.filter(m=>m.quote===anchor.current).length>1 && <p>{tr('ambiguousQuote')}</p>}
    <button className="nt-link" data-candidate-prompt="" type="button" onClick={()=>open()}>{tr('inspectThisPrompt')} →</button>
  </div>
}

export type Inspection = { snapshot:Snapshot|undefined; parts:Piece[]; open:OpenPrompt }

// Keep unexposed alternatives out of the display and adoption counts. Only
// describe their validated direction and timing, never an unshown draft.
export function Unshown({ d, inspection, language }: { d:TraceDetails; inspection:Inspection; language: Language }) {
  const tr = messages.t(language)
  const hidden = inspection.snapshot?.evidence.filter(item => !d.views.some(row=>row.cueId===item.cueId))
  if (!hidden?.length) return null
  return <section className="nt-unit">
    <h4>{tr('validatedNoRecordedDisplay')}</h4>
    {hidden.map(item => <div className="nt-row" key={item.cueId}>
      <b>{item.decision} · {item.scope}</b><span>+{count(item.elapsedMs)} ms</span>
    </div>)}
    <p>{tr('unshownTimingHint')}</p>
  </section>
}
