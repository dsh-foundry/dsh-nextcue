import * as React from 'react'
import type { InputSummary } from '../types.js'
import type { DecisionTrace } from '../host/decision-trace.js'
import { INTENT_LABELS } from './ledger.js'
import { locate, type Inspection } from './prompt-inspector.js'
import { actionLabels, signalLabels } from './trace-branch-labels.js'
import type { Outline } from './trace-context.js'
import type { Piece } from './trace-prompt.js'
import { CompactLabel, Mark } from './trace-visuals.js'
import { LayerChart, type Layer } from './trace-layers.js'
import { FragmentRow, snippet } from './trace-fragment.js'
import { ContextFields, taskStatus, toneOf } from './trace-fields.js'
import { context as messages } from './catalogs.js'
import type { Language } from './messages.js'

type Sources = { outline:Outline; facts:InputSummary; language: Language }
type MapProps = Sources & {
  cacheReadTokens:number|undefined
  sourceKey:string|undefined
  trace:DecisionTrace | undefined
  inspection:Inspection
  choose:(n:number)=>void
  replay:boolean
}
function intentName(code:string,language: Language) {
  return INTENT_LABELS[code]?.[language] ?? code
}

function counts({outline,facts}:Sources) {
  const {known,history,turns,intents}=outline.inputs
  // On older records the summary counts user messages. Without source
  // offsets it cannot establish which specific text or tags were included.
  return {
    earlier:known ? turns : facts.userTurns>1 ? facts.userTurns-1 : undefined,
    replies:known && history[0]?.role==='assistant',
    memory:known ? intents?.length : facts.preferences,
    cited:history.filter(part=>outline.uses.has(part)).length,
  }
}

function labels(props:Sources,compact=false) {
  const {language}=props
  const {known,profiles}=props.outline.inputs
  const {earlier,replies,memory,cited}=counts(props)
  const tr = messages.t(language)
  const unknown=compact ? tr('unknownCompact') : tr('unknown')
  const prior=earlier ? earlier+(earlier===1 ? tr('turn') : tr('turns'))
    : replies ? tr('replies') : earlier===0 ? tr('none') : unknown
  const tags=memory===undefined ? unknown : memory ? tr('memoryCount', { memory }) : tr('noneLabel')
  const profile=!known ? unknown : toneOf(profiles,language) ?? (profiles.length ? tr('field') : tr('noneLabel'))
  return {prior,tags,profile,hasPast:!!earlier || replies,hasMemory:!!memory,cited}
}

export function timelineSources(props:Sources) {
  const {prior,tags,profile}=labels(props)
  const clipped=props.facts.truncated
  const {language}=props
  const tr = messages.t(language)
  return tr('timelineSummary', { prior, tags, profile }) + (clipped ? tr('clippedSuffix') : '')
}

// The entire strip shares the existing input button and one inspector.
export function InputStrip(props:Sources) {
  const {outline,language}=props
  const {known,profiles,preferences}=outline.inputs
  const {prior,tags,profile,hasPast,hasMemory,cited}=labels(props,true)
  const tr = messages.t(language)
  const lead=preferences[0]
  const first=lead && intentName(lead[0],language)
  const neither=known && !profiles.length && counts(props).memory===0
  const quoteLabel=cited===1 ? tr('verifiedQuote', { cited })
    : tr('verifiedQuotes', { cited })
  return <span className="nt-input-summary">
    <span className="nt-input-strip" data-input-overview={known?'prompt':'summary'} data-language={language} data-neither={neither}
    title={known ? tr('inspectSources')
      : timelineSources(props)}>
    <span data-source-status="history" data-tone={hasPast?'blue':'dim'}>
      <Mark name="history"/>{tr('past')} <strong>{prior}</strong>
      {cited>0 && <span className="nt-input-cite" role="img" aria-label={quoteLabel} title={quoteLabel}>
        <Mark name="cite" size={13}/><span>{tr('cited')}</span>{cited}
      </span>}
    </span>
    <span data-source-status="memory" data-tone={hasMemory?'mint':'dim'}>
      <Mark name="memory"/>{tr('memory')} <strong className={neither?'nt-sr':undefined}>{tags}</strong>
      {first && <span className="nt-memory-hint" title={first}>· {first}{lead[1]>1 && ' ×'+lead[1]}</span>}
    </span>
    <span data-source-status="profile" data-tone={profiles.length?'blue':'dim'}>
      <Mark name="profile"/><span><CompactLabel full={tr('profileLabel')} short={tr('profile')} className="nt-profile-user"/></span> <strong>{profile}</strong>
    </span>
  </span></span>
}

function PersonalSources(props:MapProps) {
  const {outline,inspection:{open,snapshot},language}=props
  const {known,profiles,preferences,memory}=outline.inputs
  const {memory:total}=counts(props)
  const tr = messages.t(language)
  const unknown=tr('unknown')
  const receipt=known ? snapshot?.preferences : undefined
  const tone=toneOf(profiles,language)
  const profileReason=receipt?.profile==='off' ? tr('matchChat')
    : receipt?.profile==='unavailable' ? tr('settingsUnavailable')
    : tr('notSent')
  const emptyReason=!receipt ? tr('readStatusUnknown')
    : receipt.read==='invalid' ? tr('invalidStoredData')
    : receipt.read==='unavailable' ? tr('storageUnavailable')
    : receipt.total===0 ? tr('noUnchangedSendsOnFile')
    : receipt.valid===0 ? tr('noValidTags') : tr('notInThePrompt')
  return <div className="nt-personal">
    <div data-context-memory={total ?? 'unknown'}>
      <div className="nt-row">
        <b><Mark name="memory"/>{tr('memoryLabel')}</b>
        {memory ? <button type="button" className="nt-link" data-memory-locate=""
          onClick={()=>open({message:memory.message,start:memory.start})}>
          {total===undefined?tr('inspectField'):tr('totalSent', { total })} ↗
        </button> : <span>{total===undefined ? unknown : total ? total+tr('countOnly') : tr('notSent')}</span>}
      </div>
      {!!preferences.length && <>
        <div className="nt-intents">{preferences.map(([intent,n])=>
          <span key={intent} data-intent-count={n} title={intent}>
            {intentName(intent,language)}{n>1 && <strong>×{n}</strong>}
          </span>)}</div>
        {memory && <FragmentRow role="memory" part={memory} open={open} language={language}
          preview={snippet(memory.value)} body={memory.value}/>}
      </>}
      {known && total===0 && <p data-memory-reason={receipt?.read ?? 'unknown'}>{emptyReason}</p>}
      {receipt && receipt.total>receipt.valid && <p data-memory-filtered="">
        {tr('storedAndValid', { total: receipt.total, valid: receipt.valid })}
      </p>}
      {receipt?.writeFailed && <p data-tone="gold">{tr('lastWriteFailed')}</p>}
      {memory && total===undefined && <p>{tr('unknownMemoryFormat')}</p>}
    </div>
    <details data-context-profile={!known?'unknown':profiles.length?'field':'absent'}>
      <summary><b><Mark name="profile"/>{tr('userProfile')}</b>
        <span>{!known?unknown:tone ? tr('tone')+tone : profiles.length ? tr('fieldPresent') : profileReason}</span>
      </summary>
      <p>{!known ? tr('noRecordedPrompt')
        : receipt ? tr('onlyTheSelectedToneIsUsed')
        : tr('earlierSettingsUnknown')}</p>
      {tone && profiles.map(p=><FragmentRow key={p.start} role="profile" part={p} open={open}
        language={language} preview={tone} body={p.value}/>)}
      {profiles.map(part=><button key={part.key} type="button" className="nt-link" data-profile-locate={part.key}
        onClick={()=>open({message:part.message,start:part.start})}>{part.key} ↗</button>)}
    </details>
  </div>
}

// The source is a single expandable row even when several branches cite it.
// Exact quote jumps and branch links are independent of the text disclosure.
function SourceLine({part,outline,language,inspection,trace,choose,replay,active}:MapProps & {part:Piece;active:boolean}) {
  const {snapshot,open}=inspection
  if (!snapshot) return null
  const tr = messages.t(language)
  const links=outline.uses.get(part) ?? []
  const quotes=[...new Set(links.map(link=>link.quote))]
  const signals=trace?.prompt.signals.filter(key=>trace.prompt.sources?.[key]?.includes(part.key)) ?? []
  const role=part.role ?? part.taskKind ?? 'task'
  const text=part.task ?? part.value
  return <div data-origin={part.key}>
    <FragmentRow {...{role,part,open,language,active}} preview={snippet(text)}
      body={part.task ? part.value : text} links={<div className="nt-origin-links">
        {part.task && <span data-task-state="">{taskStatus(part,language)}</span>}
        {signals.map(key=><span key={key} data-input-signal={key} title={tr('matchedSignal')}>{signalLabels[key][language]}</span>)}
        {quotes.map((quote,i)=><React.Fragment key={i}>
          <button type="button" data-input-quote={i} title={tr('checkQuote')+' · '+quote}
            onClick={()=>open(locate(snapshot,part,quote))}><Mark name="cite" size={12}/><em>{snippet(quote)}</em></button>
          {!replay && links.filter(link=>link.quote===quote).map(({branch,ambiguous})=>{
            const name=branch.slot.action ? actionLabels[branch.slot.action][language] : tr('draft')
            return <button type="button" key={branch.n} data-ref-branch={branch.n} data-ambiguous={ambiguous}
              title={tr('inspectBranch')+branch.n+' · '+name+' · “'+quote+'”'}
              onClick={()=>choose(branch.n)}>{ambiguous?tr('bothMatch')+' → ':'#'+branch.n+' '}{name}</button>
          })}
        </React.Fragment>)}
      </div>}/>
  </div>
}

export function ContextSources(props:MapProps) {
  const {inspection:{open,snapshot},outline,language,facts}=props
  const tr = messages.t(language)
  const {history,known}=outline.inputs
  const {layers}=outline
  const initial=props.sourceKey==='memory'||props.sourceKey==='profile'?'personal'
    : layers?.rows.find(row=>row.key===props.sourceKey)?.key
  const [active,setActive]=React.useState<Layer|null|undefined>(initial)
  const fallback=layers?.rows.find(r=>r.key==='current' && r.parts.length) ?? layers?.rows.find(r=>r.parts.length)
  const focused=active===undefined ? fallback?.key : active ?? undefined
  const {cited}=counts(props)
  function panel(key:Layer,parts:Piece[]) {
    if (key==='personal') return <PersonalSources {...props}/>
    if (!parts.length && !(key==='plan' && (snapshot?.context?.todoSource==='skipped' || snapshot?.context?.relaxed?.length))) {
      return <p>{key==='execution'?tr('noExecutionFactsOrToolResults')
        : key==='history'?tr('noPastMessagesIncluded')
        : key==='plan'?tr('noTasksOrLimits')
        : tr('notSent')}</p>
    }
    return <div data-context-group={key==='plan'?'tasks':key}>
      {key==='history' && <div data-history-sent={history.length} hidden={!cited}>
        <span>{tr('messages')} {history.length}</span>
        {!props.replay && <span className="nt-cite-total" data-history-cited={cited}>
          <Mark name="cite" size={12}/>{cited}</span>}
      </div>}
      {key!=='current' && key!=='history' && <ContextFields layer={key} active={focused===key} parts={parts} language={language} inspection={props.inspection}/>}
      {parts.map(part=>(part.role || part.task) && <SourceLine {...props} active={focused===key} part={part} key={part.key}/>)}
    </div>
  }
  return <div className="nt-context-map" data-context-map={known?'prompt':'summary'} data-language={language}>
    {layers ? <LayerChart layers={layers} cacheReadTokens={props.cacheReadTokens} language={language} active={focused} select={k=>setActive(k===focused?null:k)}
      open={()=>open()}>{panel}</LayerChart> : <>
      <div className="nt-input-facts">
        <span>{tr('userMessages')} <b>{facts.userTurns}</b></span>
        <span>{tr('repliesLabel')} <b>{facts.assistantTurns}</b></span>
        {!!facts.taskItems && <span>{tr('tasks')} <b>{facts.taskItems}</b></span>}
      </div>
      <PersonalSources {...props}/>
      <p>{snapshot ? tr('unknownPromptFormat')
        : tr('summaryOnly')}</p>
    </>}
  </div>
}
