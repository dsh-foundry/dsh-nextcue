import { LIMIT_KEYS } from '../host/preferences.js'
import type { DecisionFrame, DecisionTrace } from '../host/decision-trace.js'
import { isRecord } from './store.js'
import type { Branch } from './trace-branches.js'
import { citations, memoryIntents, type Piece, type Snapshot } from './trace-prompt.js'
import { turnContext } from './trace-turn.js'
import { layerBreakdown } from './trace-layers.js'
import { context as messages } from './catalogs.js'
import type { Language } from './messages.js'

const checks = messages.group('checks')
// The summary shows only three facts. Keep their priority independent of translation order.
export const CHECK_ORDER = ['tests', 'build', 'lint', 'typecheck'] as const
const limits = messages.group('activeLimits')

// Project only the selected request's already decoded prompt. No fresh read
// from a conversation, no reconstruction of older or cleared requests.
export type Passage = {
  part: Piece
  role: 'earlier'|'plan'|'previous'|'user'|'reply'|'goal'|'task'
  quotes: string[]
  excerpt?:string
  change?: { value:string; kind:'before'|'after'|'sequence' }
}
export type Quote = ReturnType<typeof citations>[number]
export type Outline = ReturnType<typeof requestOutline>

// Count exchanges within the submitted window, not absolute conversation
// turns. A clipped window may begin with an orphan reply. Attach it to
// neither the next request nor an invented U number.
export function sourceInventory(parts:Piece[]) {
  const history=parts.filter(p=>p.source==='history')
  const memory=parts.find(p=>p.source==='memory')
  const profiles=parts.filter(p=>p.source==='profile')
  const turns=history.filter(p=>p.role==='user').length
  const intents=memory ? memoryIntents(memory) : parts.length ? [] : undefined
  const counts=new Map<string,number>()
  for (const intent of intents ?? []) counts.set(intent,(counts.get(intent) ?? 0)+1)
  return {known:!!parts.length,history,turns,memory,profiles,intents,
    preferences:[...counts].sort((a,b)=>b[1]-a[1])}
}

// A receipt uses validated ranks, not slot positions or the later display
// order. Ambiguous or mismatched evidence must never decorate a direction.
export function branchAnchor(b:Branch, snapshot:Snapshot|undefined) {
  const {slot,frame,shown}=b
  if (!slot.rank || !snapshot) return
  const matches=snapshot.evidence.filter(a=>a.rank===slot.rank)
  const anchor=matches[0]
  if (matches.length===1 && anchor && anchor.decision===slot.action && anchor.scope===frame.scope &&
      anchor.need===frame.need && (!shown || anchor.cueId===shown.row.cueId)) return anchor
  return undefined
}

// splitPrompt constructs JSON for these structured fields. Ignore everything
// except supported terminal facts, constraints and literal source pointers.
function read(parts:Piece[],key:string) {
  const p=parts.find(part=>!part.role && part.key===key && !part.task)
  if (!p) return
  try { return JSON.parse(p.value) as unknown } catch { return }
}

function activeFacts(parts:Piece[],language: Language) {
  const tr = messages.t(language)
  const selected=read(parts,'restrictions')
  const failed=read(parts,'testFailures')
  const results:string[]=[], passed:string[]=[]
  const stale=read(parts,'needsRecheck')
  for (const key of CHECK_ORDER) {
    const value=read(parts,key)
    const name=checks[key][language]
    if (value==='failed') results.push(key==='tests' && typeof failed==='number' && Number.isSafeInteger(failed) && failed>0
      ? tr('failedTestCount', { failed }) : name+tr('failedSuffix'))
    if (value==='passed') passed.push(name+tr('passedSuffix'))
  }
  const hasFailures=results.length>0
  if (Array.isArray(stale)) for (const key of CHECK_ORDER) {
    if (stale.includes(key)) results.push(checks[key][language]+tr('toRecheck'))
  }
  if (Array.isArray(selected)) for (const key of LIMIT_KEYS) {
    if (selected.includes(key)) results.push(limits[key][language])
  }
  if (read(parts,'workspaceChanged')===true) results.push(tr('workspaceChanged'))
  return {facts:[...results,...passed].slice(0,3),failed:hasFailures}
}

function literalChange(parts:Piece[],trace:DecisionTrace|undefined,user:Piece|undefined) {
  if (!user || !trace) return
  const trail=read(parts,'trajectory')
  const refs=trace.prompt.sources?.edit
  if (!refs || !isRecord(trail) || !Array.isArray(trail.literalEdits)) return
  const edit:unknown=trail.literalEdits.findLast((raw:unknown)=>isRecord(raw) && raw.to===user.key)
  if (!isRecord(edit) || typeof edit.from!=='string' || typeof edit.removed!=='string' || typeof edit.added!=='string'
      || !refs.includes(edit.from) || !refs.includes(user.key)) return
  const previous=parts.findLast(p=>p.source==='history' && p.role==='user')
  const {removed,added}=edit
  if (!previous || previous.key!==edit.from || !removed || !added || removed===added ||
      removed.length>40 || added.length>40 || !user.value.includes(added) || !previous.value.includes(removed)) return
  // The host reports a literal replacement. Verify the same prefix and
  // suffix at the actual occurrence before showing the change in context.
  const at=previous.value.indexOf(removed)
  if (at!==previous.value.lastIndexOf(removed) || user.value.indexOf(added)!==at ||
      previous.value.slice(0,at)+added+previous.value.slice(at+removed.length)!==user.value) return
  return {previous,removed,added}
}

export function requestOutline(parts:Piece[],snapshot:Snapshot|undefined,trace:DecisionTrace|undefined,
  branches:Branch[],language: Language,measured?:number) {
  const quotes=new Map<DecisionFrame,Quote[]>()
  const sources=new Map<Piece,Set<string>>()
  const uses=new Map<Piece,{branch:Branch;quote:string;ambiguous:boolean}[]>()
  for (const b of branches) {
    const anchor=branchAnchor(b,snapshot)
    if (!anchor) continue
    const links=citations(parts,anchor)
    for (const {part,quote} of links) {
      if (!sources.has(part)) sources.set(part,new Set())
      sources.get(part)!.add(quote)
      if (!uses.has(part)) uses.set(part,[])
      const ambiguous=links.some(link=>link.part!==part && link.part.source===part.source && link.quote===quote)
      uses.get(part)!.push({branch:b,quote,ambiguous})
    }
    if (links.length && !quotes.has(b.frame)) quotes.set(b.frame,links)
  }

  const current=parts.filter(p=>p.source==='current')
  const user=current.findLast(p=>p.role==='user')
  const reply=current.findLast(p=>p.role==='assistant')
  const earlier=parts.filter(p=>p.source==='history' && p.role==='user')
  const tasks=parts.filter(p=>typeof p.task==='string' && p.task.trim() && /^T[1-9]\d?$/u.test(p.key))
  const refs=trace?.prompt.sources
  const edit=literalChange(parts,trace,user)
  const thread=edit ? undefined : turnContext(trace?.prompt,user,earlier,branches[0]?.generated?.text)
  // A bare “continue” conveys very little on its own. Preserve the nearest
  // substantive request and the reply immediately before this continuation.
  const brief=(p:Piece)=>/^(?:继续|照旧|下一个|下一步|接着|再来|go on|next|continue|same again)[。！.!\s]*$/iu.test(p.value.trim())
  const continuation=user && brief(user)
  const plan=earlier.findLast(p=>refs?.sequence?.includes(p.key)) ?? earlier.findLast(p=>refs?.plan?.includes(p.key))
  const prior=earlier.findLast(p=>sources.has(p)) ?? edit?.previous ?? thread?.earlier?.part ?? plan
    ?? (continuation ? earlier.findLast(p=>!brief(p)) : undefined)
    ?? earlier.findLast(p=>refs?.revision?.includes(p.key) || refs?.limit?.includes(p.key) || refs?.series?.includes(p.key))
    ?? (user && !continuation && (refs?.aside?.includes(user.key) || refs?.revision?.includes(user.key)) ? earlier.at(-1) : undefined)
  const rows:Passage[]=[]
  function add(part:Piece|undefined,role:Passage['role'],change?:Passage['change']) {
    if (!part || !(part.task??part.value).trim() || rows.some(row=>row.part===part)) return
    const cited=[...sources.get(part) ?? []]
    const excerpt=thread?.earlier?.part===part ? thread.earlier.value
      : thread?.current.part===part && (thread.kind==='replace' || thread.kind==='pause') ? thread.current.value : undefined
    rows.push({part,role,quotes:cited,...(change && {change}),...(excerpt && {excerpt})})
  }
  const trajectory=read(parts,'trajectory')
  const sequence=isRecord(trajectory) && isRecord(trajectory.sequence) && trajectory.sequence
  const clause=prior && sequence && sequence.from===prior.key && refs?.sequence?.includes(prior.key) &&
    typeof sequence.clause==='string' && sequence.clause.length<=96 && prior.value.includes(sequence.clause)
    ? sequence.clause : ''
  add(prior,prior && (prior===plan || (thread?.earlier?.part===prior && thread.kind!=='replace'))?'plan':'earlier',edit && edit.previous===prior
    ? {kind:'before',value:edit.removed} : clause ? {kind:'sequence',value:clause} : undefined)
  // For a detour, show what had actually been delivered immediately before
  // the first question. Multiple assistant messages can precede one user.
  if (user && thread?.kind!=='replace' && (continuation || refs?.aside?.includes(user.key) || trace?.prompt.route==='resume' || trace?.prompt.route==='stay')) {
    const before=refs?.aside?.includes(user.key) ? refs.aside[0] : user.key
    const timeline=parts.filter(p=>p.role)
    const last=timeline[timeline.findIndex(p=>p.key===before)-1]
    if (last?.role==='assistant' && last.source==='history') add(last,'previous')
  }
  add(user,'user',edit && edit.previous===prior ? {kind:'after',value:edit.added} : undefined)
  add(reply,'reply')
  const referenced=tasks.find(t=>sources.has(t))
  if (!user && !reply) add(tasks[0],tasks[0]?.taskKind ?? 'task')
  if (referenced) add(referenced,referenced.taskKind ?? 'task')
  const sets=[...quotes.values()]
  const distinct=sets.length>1 && sets.some(entries=>entries.length!==sets[0]?.length ||
    entries.some((link,i)=>link.part!==sets[0]?.[i]?.part || link.quote!==sets[0]?.[i]?.quote))
  const shared=sets.length>1 && !distinct && sets.length===trace?.frames.length
  return {rows,thread,quotes,distinct,shared,uses,inputs:sourceInventory(parts),layers:layerBreakdown(parts,snapshot,measured),...activeFacts(parts,language)}
}
