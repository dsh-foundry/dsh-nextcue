import { CHECK_ORDER } from './trace-context.js'
import * as React from 'react'
import { isRecord } from './store.js'
import { LIMIT_KEYS, phrasingOf } from '../host/preferences.js'
import { FragmentRow, snippet } from './trace-fragment.js'
import { instructionText, type Piece, type Snapshot } from './trace-prompt.js'
import type { Inspection } from './prompt-inspector.js'
import type { Layer } from './trace-layers.js'
import { context as messages } from './catalogs.js'
import type { Language, Localized } from './messages.js'

const limits = messages.group('limits')
const checks = messages.group('checks')
const names: Record<string, Localized> = { ...checks, ...messages.group('fields') }
function parsed(p:Piece):unknown {
  try { return JSON.parse(p.value) } catch { return undefined }
}

// Only the two explicitly supported tone codes can appear outside the
// original field. Do not preview arbitrary profile attributes.
export function toneOf(parts:Piece[],language: Language) {
  const tr = messages.t(language)
  const p=parts.length===1 && parts[0]
  if (!p || p.key!=='userProfile') return
  const data=parsed(p)
  if (!isRecord(data) || Object.keys(data).length!==1) return
  const tone=phrasingOf(data.phrasing)
  return tone==='direct' ? tr('direct') : tone==='polite' ? tr('polite') : undefined
}

const labels: Record<string, Localized> = messages.group('taskStatus')

export function taskStatus(part:Piece,language: Language) {
  const data=parsed(part)
  if (!isRecord(data)) return
  const code=part.taskKind==='goal' ? data.phase==='blocked' && data.blockedBy || data.phase : data.status
  return typeof code==='string' && Object.hasOwn(labels,code) ? labels[code]![language] : undefined
}

export function describeField(p:Piece,language: Language,snapshot:Snapshot) {
  const data=parsed(p)
  const tr = messages.t(language)
  if (p.source==='limits' && Array.isArray(data)) {
    return LIMIT_KEYS.filter(key=>data.includes(key)).map(key=>{
      const turn=snapshot.context?.inherited[key]
      return limits[key][language]+(turn ? tr('turnSuffix', { turn }) : '')
    }).join(' / ')
  }
  if (p.key==='trajectory' && isRecord(data)) {
    const keys={planTurns:tr('plan'),questionTurns:tr('aside'),revisionCues:tr('revision'),
      limitCues:tr('limit'),equalStepTurns:tr('step')}
    const signals=new Map<number,string[]>()
    const mark=(id:unknown,label:string)=>{
      if (typeof id!=='string' || !/^U[1-9]\d?$/u.test(id)) return
      const turn=Number(id.slice(1))
      const labels=signals.get(turn) ?? []
      if (!labels.includes(label)) labels.push(label)
      signals.set(turn,labels)
    }
    for (const [key,label] of Object.entries(keys)) {
      const entries=data[key]
      if (Array.isArray(entries)) entries.forEach(id=>mark(id,label))
    }
    if (Array.isArray(data.literalEdits)) {
      for (const edit of data.literalEdits) if (isRecord(edit)) mark(edit.to,tr('textEdit'))
    }
    if (signals.size && Array.isArray(data.turns)) {
      const last=data.turns.at(-1)
      if (typeof last==='string' && !signals.has(Number(last.slice(1)))) mark(last,tr('current'))
    }
    const labels=[...signals].sort(([a],[b])=>a-b)
      .map(([n,hits])=>tr('turnNumber', { turn: n })+' · '+hits.join(' / '))
    if (isRecord(data.sequence) && typeof data.sequence.clause==='string') labels.push(snippet(data.sequence.clause))
    return labels.join(' → ') || (Array.isArray(data.turns) ? data.turns.length+tr('turns') : tr('viewTrajectory'))
  }
  if (p.key==='needsRecheck' && Array.isArray(data))
    return CHECK_ORDER.filter(key=>data.includes(key)).map(key=>checks[key][language]).join(' · ')
  if (p.key==='editedFiles' && isRecord(data))
    return Object.entries({code:tr('code'),tests:tr('tests'),docs:tr('docs'),config:tr('config')})
      .filter(([key])=>Number.isSafeInteger(data[key]) && data[key]).map(([key,label])=>label+' '+String(data[key])).join(' · ')
  if (p.key==='allowedRefs' && Array.isArray(data)) return data.length+tr('refs')
  if (typeof data==='number' && Number.isSafeInteger(data)) return String(data)
  if (data===true) return tr('yes')
  if (data==='passed') return tr('passed')
  if (data==='failed') return tr('failed')
  return ''
}

type FieldProps={layer:Layer; active:boolean; parts:Piece[]; language: Language; inspection:Inspection}
export function ContextFields({layer,active,parts,language,inspection:{snapshot,open}}:FieldProps) {
  if (!snapshot) return null
  const tr = messages.t(language)
  const fields=parts.filter(p=>!p.task)
  const {todoSource,todoCount,todoTurn,skippedBecause,relaxed}=snapshot.context ?? {}
  const kept=parts.filter(p=>p.taskKind==='task').length
  const origin=todoTurn ? tr('turnNumber', { turn: todoTurn }) : ''
  const carried=todoSource==='carried'
  const skipped=todoSource==='skipped'
  const reason={
    topic:tr('topicChanged'),aside:tr('pausedForAside'),
    unlinked:tr('noContinuation'),completed:tr('allDone'),
    replaced:tr('goalChangedOrCleared'),
  }
  const todoStatus=layer==='plan' && todoCount && (kept || skipped)
    ? (skipped ? skippedBecause ? reason[skippedBecause] : tr('excluded') : carried ? tr('carried') : tr('current'))+
      (carried || skipped ? ' · '+origin : '')+' · '+tr('taskCount')+kept+'/'+todoCount : ''
  const released=layer==='plan' && relaxed?.map(key=>limits[key][language]).join(' · ')
  if (!fields.length && !todoStatus && !released) return null
  if (layer==='rules' || layer==='policy') {
    const instructions=fields.filter(p=>p.source===layer).map(p=>({p,
      text:snapshot.messages[p.message]?.role==='system' ? p.value : instructionText(p),
    })).filter(item=>item.text)
    if (!instructions.length) return <button type="button" className="nt-link" onClick={()=>open()}>
      {tr('viewFullPrompt')} ↗</button>
    return instructions.map(({p,text})=>{
      const system=snapshot.messages[p.message]?.role==='system'
      const custom=p.key==='GenerationRules'
      const role=custom?'custom':system?'system':layer==='policy'?'policy':'instructions'
      return <FragmentRow key={p.message+'-'+p.start} role={role} active={active} part={p} language={language} open={open}
        label={custom ? tr('customGenerationRules') : system ? tr('fixedPrefix') : ''}
        preview={snippet(text)} body={text}/>
    })
  }
  return <>
    {todoStatus && <div className="nt-task-origin" data-todo-origin={todoSource}>{todoStatus}</div>}
    {released && <div className="nt-task-origin" data-relaxed="">{tr('lifted')} · {released}</div>}
    {fields.map(p=><div key={p.message+'-'+p.start} data-layer-field={p.key} data-extra-source={p.source}>
      <FragmentRow role={layer==='execution'?'state':p.source} active={active} part={p} language={language} open={open}
        label={p.source==='trajectory' ? '' : Object.hasOwn(names,p.key)?names[p.key]![language]:p.key}
        preview={describeField(p,language,snapshot) || snippet(p.value)}
        body={snapshot.messages[p.message]!.text.slice(p.start,p.end)}/>
    </div>)}
  </>
}

export function OmittedInputs({snapshot,language}:{snapshot:Snapshot;language: Language}) {
  const tr = messages.t(language)
  const ctx=snapshot.context
  const reasons={
    prefix:tr('textOnlyPrefix'),compact:tr('compactRequested'),
    cold:tr('noWarmPrefix'),budget:tr('prefixBudgetExceeded'),
    mixed:tr('mixedMessagesOrBlocks'),window:tr('outsideThePrefixWindow'),
  }
  const omitted=ctx?.omitted
  if (!ctx || !omitted) return null
  const excluded=omitted.system+omitted.runtime+omitted.tools+omitted.other+omitted.dialogue
  const items=[
    [tr('systemRulesSkills'),omitted.system],
    [tr('runtimeTime'),omitted.runtime],
    [tr('rawToolMessages'),omitted.tools],
    [tr('otherHostMessages'),omitted.other],
    [tr('omittedDialogue'),omitted.dialogue],
  ] as const
  return <details className="nt-omissions" data-omitted={excluded}>
    <summary><span>{tr('selection')}</span><b>{excluded ? tr('excludedCount', { excluded }) : tr('noMessagesExcluded')}</b></summary>
    <div className="nt-row"><span>{tr('assembly')}</span><b>{reasons[ctx.mode]}</b></div>
    {items.map(([label,n])=>n>0 && <div className="nt-row" key={label}><span>{label}</span><b>{n}</b></div>)}
    {!!omitted.mixed && <p>{tr('mixedMessagesHint', { count: omitted.mixed })}</p>}
    {(ctx.clippedUser || ctx.clippedReply) && <p>{tr('clipped')} · {[
      ctx.clippedUser && tr('user'),ctx.clippedReply && tr('latestReply')].filter(Boolean).join(' / ')}</p>}
  </details>
}
