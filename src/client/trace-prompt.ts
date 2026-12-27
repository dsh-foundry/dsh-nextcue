import type { NextCue, NextCueEvent, PreferenceReceipt, PromptTrace } from '../types.js'
import * as React from 'react'
import { deletePrompt, eventKey, usePromptRecord } from './trace-archive.js'
import { PLUGIN_NAME, isRecord } from './store.js'
import {
  DRAFT_LIMIT, INTENTS, MAX_MEMORY, NATIVE_HISTORY_HEADER, PROMPT_FIELDS, RULES_HEADER, SYSTEM_HEADER,
  readContextReceipt, readPreferenceReceipt,
} from '../host/preferences.js'
import type { StoredRow } from './ledger-stats.js'
import { impressionFacts } from './trace-examples.js'
import { readOutput } from './trace-output.js'

// Immediate and fallback window cache. The persistent copy is read separately
// for the selected request, including requests that produced no suggestion.
const LIMIT = 24
const TTL = 15 * 60_000
type DialogueRole = 'user' | 'assistant'
type Message = { role: DialogueRole | 'system'; text: string }
type Anchor = PromptTrace['evidence'][number] & { rank?:number }
type Alternative = { cueId:string; rank:number; final:number; intent:string; text:string }
export type Snapshot = { messages: Message[]; evidence: Anchor[]; expires: number; alternatives?:Alternative[]; output?:PromptTrace['output']
  context?:PromptTrace['context']; preferences?:PreferenceReceipt }
const snapshots = new Map<string,Snapshot>()
const listeners = new Set<() => void>()
let expiry: ReturnType<typeof setTimeout> | undefined

export function subscribePrompts(refresh: () => void) {
  listeners.add(refresh)
  return () => { listeners.delete(refresh) }
}

function keyOf(row?: StoredRow) {
  if (!row || (row.event !== 'model-call' && row.event !== 'model-result') || row.billingUnknown || !Number.isSafeInteger(row.ts)) return
  const { sessionId, turnKey, opportunityId, attemptId, requestId, build } = row
  if (![sessionId,turnKey,opportunityId,attemptId,requestId,build].every(v => typeof v === 'string' && v)) return
  return eventKey(row)
}

function refreshPrompts() {
  if (expiry !== undefined) clearTimeout(expiry)
  const now = Date.now()
  let next = Infinity
  for (const [key, value] of snapshots) {
    if (value.expires <= now || snapshots.size > LIMIT) snapshots.delete(key)
    else next = Math.min(next, value.expires)
  }
  expiry = Number.isFinite(next) ? setTimeout(refreshPrompts, next - now) : undefined
  for (const listener of listeners) listener()
}

export function clearPrompts(row?: StoredRow) {
  let result:Promise<boolean>|undefined
  if (!row) snapshots.clear()
  else if (keyOf(row)) {
    snapshots.delete(eventKey(row))
    result=deletePrompt(row)
  }
  refreshPrompts()
  return result
}

export function forgetPrompt(key:string) {
  snapshots.delete(key)
  refreshPrompts()
}

export function forgetSessionPrompts(sessionId:string) {
  for (const key of snapshots.keys()) if (JSON.parse(key)[0]===sessionId) snapshots.delete(key)
  refreshPrompts()
}

export function getPrompt(row?: StoredRow) {
  const snapshot = snapshots.get(keyOf(row) ?? '')
  return snapshot && snapshot.expires > Date.now() ? snapshot : undefined
}

function isAnchor(a:unknown):a is Anchor {
  return !(!isRecord(a) || typeof a.cueId!=='string' || !a.cueId || typeof a.need!=='string' ||
      !/^(?:latest|[UT]\d{1,2})$/u.test(a.need) || typeof a.current!=='string' || !a.current || a.current.length>512 ||
      (a.prior!==undefined && (typeof a.prior!=='string' || a.prior.length>180)) ||
      typeof a.elapsedMs!=='number' || !Number.isSafeInteger(a.elapsedMs) || a.elapsedMs<0 ||
      (a.rank!==undefined && a.rank!==1 && a.rank!==2 && a.rank!==3) ||
      typeof a.decision!=='string' || !['continue','correct','clarify','deepen','apply','verify','refine'].includes(a.decision) ||
      typeof a.scope!=='string' || !['text','data','workspace','external'].includes(a.scope))
}

// Only a recognized dsh-nextcue envelope may prepend a system message. Allow up
// to twelve native dialogue messages, including when custom rules are set.
function validRoles(messages:Message[],compact?:boolean) {
  if (messages.at(-1)?.role!=='user') return false
  const first=messages[0]
  if (first?.role!=='system') return messages.length<=13 && messages.every(m=>m.role==='user' || m.role==='assistant')
  if (messages.length===2) return compact!==false && !!first.text.trim() && messages[1]!.text.startsWith(PROMPT_FIELDS.dialogue)
  return compact!==true && first.text.startsWith(SYSTEM_HEADER+'\n') && first.text.includes(RULES_HEADER)
    && messages.at(-1)!.text.startsWith(NATIVE_HISTORY_HEADER+'\n'+PROMPT_FIELDS.facts)
    && messages.slice(1).every(m=>m.role==='user' || m.role==='assistant')
}

export function rememberPrompt(row: NextCueEvent, trace: PromptTrace, cues: readonly NextCue[], lang:'zh'|'en', receipt?:PreferenceReceipt) {
  const key = keyOf(row)
  if (!key || snapshots.has(key) || !Array.isArray(trace.messages) ||
      !trace.messages.length || trace.messages.length > 14) return
  const messages: Message[] = []
  let size = 0
  for (const m of trace.messages) {
    if (!Array.isArray(m?.content) || m.content.length !== 1) return
    const block = m.content[0]
    if (block?.type !== 'text' || typeof block.text !== 'string') return
    size += block.text.length
    if (size > 160_000) return
    messages.push({ role:m.role, text:block.text })
  }
  if (!validRoles(messages,row.contextMode==='compact')) return
  const evidence: Anchor[] = []
  // Only accepted cues can establish a trusted anchor. References in the
  // separate model response may have failed validation.
  for (const item of Array.isArray(trace.evidence) ? trace.evidence.slice(0,3) : []) {
    const cue = cues.find(cue => cue.id === item?.cueId)
    if (!cue || !isAnchor(item)) continue
    const { cueId,need,current,prior,decision,scope,elapsedMs } = item
    const rank = impressionFacts(cue).validatedRank
    evidence.push({ cueId,need,current,...(prior ? { prior } : {}),decision,scope,elapsedMs,...(rank && { rank }) })
  }
  const output=readOutput(trace.output)
  // Older hosts did not provide a raw response. Keep their validated
  // alternatives available, without duplicating the new response data.
  const alternatives:Alternative[]=[]
  if (!output && row.trigger==='auto' && row.modelOutcome==='accepted' && !row.cached && row.selection!=='withheld') {
    for (const frame of row.decisionTrace?.frames ?? []) for (const slot of frame.slots) {
      if (!slot.rank || !slot.final || slot.final<=1 || slot.stop || slot.reject || !slot.intent) continue
      const cue=cues[slot.final-1]
      if (!cue || cue.intent!==slot.intent || cue.turn!==row.turn ||
          !evidence.some(a=>a.cueId===cue.id && a.rank===slot.rank && a.decision===slot.action &&
            a.need===frame.need && a.scope===frame.scope)) continue
      const text=cue.text[lang]
      if (text && text.length<=DRAFT_LIMIT.en)
        alternatives.push({cueId:cue.id,rank:slot.rank,final:slot.final,intent:slot.intent,text})
    }
  }
  const context=readContextReceipt(trace.context)
  const preferences=readPreferenceReceipt(receipt)
  snapshots.set(key,{ messages,evidence,expires:row.ts + TTL,alternatives,...(output && {output}),
    ...(context && {context}),...(preferences && {preferences}) })
  refreshPrompts()
}

export function promptRecord(row:StoredRow) {
  const snapshot=getPrompt(row)
  if (!snapshot) return
  const {messages,evidence,alternatives,output,context,preferences}=snapshot
  return {key:eventKey(row),messages,evidence,alternatives,...(output && {output}),
    ...(context && {context}),...(preferences && {preferences})}
}

// A disk record is untrusted. A malformed or mismatched document must not
// supply text to a different session, request or action.
function restorePrompt(raw:unknown,key:string|undefined,compact:boolean): Snapshot|undefined {
  if (!key || !isRecord(raw) || raw.key!==key || !Array.isArray(raw.messages) ||
      !raw.messages.length || raw.messages.length>14 ||
      !Array.isArray(raw.evidence) || raw.evidence.length>3) return
  let total=0
  const messages:Message[]=[]
  for (const m of raw.messages) {
    if (!isRecord(m) || (m.role!=='assistant' && m.role!=='user' && m.role!=='system') || typeof m.text!=='string') return
    total+=m.text.length
    if (total>160_000) return
    messages.push({role:m.role,text:m.text})
  }
  if (!validRoles(messages,compact)) return
  const evidence:Anchor[]=[]
  for (const a of raw.evidence) {
    if (!isAnchor(a)) return
    evidence.push(a)
  }
  const alternatives:Alternative[]=[]
  if (Array.isArray(raw.alternatives)) for (const a of raw.alternatives.slice(0,2)) {
    if (isRecord(a) && typeof a.cueId==='string' && typeof a.intent==='string' &&
        (a.final===2||a.final===3) && (a.rank===1||a.rank===2||a.rank===3) &&
        typeof a.text==='string' && a.text && a.text.length<=DRAFT_LIMIT.en &&
        evidence.some(e=>e.cueId===a.cueId && e.rank===a.rank)) alternatives.push(a as Alternative)
  }
  const context=readContextReceipt(raw.context)
  const preferences=readPreferenceReceipt(raw.preferences)
  return {messages,evidence,alternatives,expires:Infinity,output:readOutput(raw.output),
    ...(context && {context}),...(preferences && {preferences})}
}

export function useTracePrompt(row:StoredRow|undefined) {
  const live=React.useSyncExternalStore(subscribePrompts,()=>getPrompt(row),()=>undefined)
  const key=keyOf(row)
  const saved=usePromptRecord(key ? row : undefined)
  const compact=row?.contextMode==='compact'
  return React.useMemo(()=>restorePrompt(saved,key,compact),[saved,key,compact]) ?? live
}

export type Source = 'current' | 'history' | 'memory' | 'profile' | 'trajectory' | 'tasks' | 'limits' | 'refs' | 'facts' | 'rules' | 'policy'

export type Piece = {
  source: Source
  key: string
  message: number
  start: number
  end: number
  value: string
  role?: DialogueRole
  task?: string
  taskKind?: 'goal' | 'task'
}

// Keep envelope bytes accounted for without attributing them to the fixed
// prefix or presenting an empty array as an active user restriction.
export function sourceFor(part:Piece,system:boolean):Source {
  return part.source==='limits' && part.value==='[]' ? system?'policy':'rules' : part.source
}

const headers=[...Object.values(PROMPT_FIELDS), NATIVE_HISTORY_HEADER]
export function instructionText(part:Piece) {
  if (part.source!=='rules' && part.source!=='policy') return ''
  return part.value.split('\n').filter(line=>/\p{L}/u.test(line) &&
    !headers.some(prefix=>line.startsWith(prefix)) && !/^[,[{]*"\w+":/u.test(line)).join('\n')
}

function factSource(key: string): Source {
  switch (key) {
    case 'priorAcceptedIntents': return 'memory'
    case 'profile': case 'userProfile': return 'profile'
    case 'goal': case 'todos': case 'planActive': return 'tasks'
    case 'restrictions': return 'limits'
    case 'allowedRefs': return 'refs'
    default: return 'facts'
  }
}

// A user can write a JSON example in an ordinary message. Only the structured
// facts of this saved prompt can establish that a preference was transmitted.
// Never reload today's preferences to reconstruct an earlier attempt.
export function memoryIntents(part:Piece):string[]|undefined {
  if (part.source!=='memory' || part.key!=='priorAcceptedIntents') return
  try {
    const list:unknown=JSON.parse(part.value)
    if (Array.isArray(list) && list.length<=MAX_MEMORY && list.every(v=>typeof v==='string' && INTENTS.has(v))) return list
  } catch { /* The field remains available through the exact raw prompt. */ }
  return undefined
}

// Offsets refer to the exact request body. JSON escaping, punctuation and
// newlines stay in the raw view. Never scan untrusted dialogue for headers.
export function splitPrompt(messages: Message[]) {
  if (!validRoles(messages)) return []
  const last = messages.length - 1
  const prompt = messages[last]!.text
  const pieces: Piece[] = []
  const system=messages[0]!.role==='system'
  let user = 0, assistant = 0, task = 0
  const addMessage = (message: number, start: number, raw: string, role: DialogueRole, value: string, id?: string) => {
    const key = role === 'user' ? 'U' + ++user : 'A' + ++assistant
    if (key !== (id ?? key) || typeof value !== 'string' || (role !== 'user' && role !== 'assistant')) throw Error()
    pieces.push({ message,start,end:start+raw.length,key,source:'history',role,value })
  }
  for (let i=0; i<last; i++) {
    const { role,text } = messages[i]!
    if (role!=='system') { addMessage(i,0,text,role,text); continue }
    // Read only the captured system message. User content and today's
    // settings cannot change the rules attributed to an earlier request.
    const at=text.indexOf(RULES_HEADER)
    const end=at<0 ? text.length : at+RULES_HEADER.length
    pieces.push({message:i,start:0,end,key:'System',source:'rules',value:at<0 ? text : text.slice(0,at)})
    if (end<text.length) pieces.push({message:i,start:end,end:text.length,key:'GenerationRules',source:'rules',value:text.slice(end)})
  }
  let cursor = 0, lineStart = 0, dataEnd = 0, facts = false, packed = false, trajectory = false
  function instructions(end: number) {
    if (end > cursor) pieces.push({ message:last, start:cursor,end,key:system?'Policy':PLUGIN_NAME,
      source:system?'policy':'rules',value:prompt.slice(cursor,end) })
  }
  // Only accept a recognized layout. A new host format can still be viewed
  // verbatim without guessing where one input type ends and another starts.
  try {
    for (const [index,line] of prompt.split('\n').entries()) {
      const field = (Object.keys(PROMPT_FIELDS) as (keyof typeof PROMPT_FIELDS)[]).find(k => line.startsWith(PROMPT_FIELDS[k]))
      const start = lineStart
      lineStart += line.length + 1
      if (system) {
        if (index===0 && (last===1 ? field!=='dialogue' : line!==NATIVE_HISTORY_HEADER)) return []
        if (index===1 && field!=='facts') return []
        if (index>=2 && field && (index!==2 || field!=='trajectory')) return []
      }
      if (!field) continue
      dataEnd=Math.min(lineStart,prompt.length)
      const prefix = PROMPT_FIELDS[field]
      const payload = line.slice(prefix.length)
      const data = JSON.parse(payload)
      if (JSON.stringify(data) !== payload) return []
      let offset = start + prefix.length
      const add = (raw: string, source: Source, key: string, value: string, taskText?: string, taskKind?: Piece['taskKind']) => {
        if (prompt.slice(offset,offset+raw.length) !== raw) throw Error()
        instructions(offset)
        cursor = offset + raw.length
        if (taskKind && typeof taskText!=='string') throw Error()
        pieces.push({ message:last,start:offset,end:cursor,key,source,value,...(taskText && taskKind ? {task:taskText,taskKind} : {}) })
        offset = cursor + 1
      }
      if (field === 'facts') {
        if (facts || !Array.isArray(data.restrictions)) return []
        facts = true
        offset++
        for (const [key,value] of Object.entries(data)) {
          const name = JSON.stringify(key) + ':'
          if (key === 'todos' && Array.isArray(value)) {
            offset += name.length + 1
            for (const todo of value) add(JSON.stringify(todo),'tasks','T' + ++task, JSON.stringify(todo,null,2),todo.content,'task')
            offset++
          } else if (key === 'goal' && data.goal?.objective) {
            add(name+JSON.stringify(value),'tasks','T' + ++task,JSON.stringify(value,null,2),data.goal.objective,'goal')
          } else {
            add(name+JSON.stringify(value),factSource(key),key,JSON.stringify(value))
          }
        }
      } else if (field === 'dialogue') {
        if ((!system && last) || packed || !Array.isArray(data)) return []
        packed = true
        offset++
        for (const row of data) {
          const raw = JSON.stringify(row)
          if (prompt.slice(offset,offset+raw.length) !== raw) return []
          instructions(offset)
          if (Array.isArray(row)) {
            if (row.length !== 2 || typeof row[0] !== 'string') return []
            addMessage(last,offset,raw,row[0].startsWith('U') ? 'user' : 'assistant',row[1],row[0])
          } else addMessage(last,offset,raw,row.role,row.text,row.id)
          cursor = offset+raw.length
          offset = cursor+1
        }
      } else {
        if (trajectory || !isRecord(data)) return []
        trajectory=true
        add(payload,'trajectory','trajectory',JSON.stringify(data,null,2))
      }
    }
    if (!facts || (!last && !packed && !prompt.includes('\nPreceding visible messages are in chronological order.\n'))) return []
    if (system) {
      // Give the dynamic policy its own exact line range. The final JSON
      // delimiter is protocol overhead and must not appear in its excerpt.
      instructions(dataEnd)
      cursor=dataEnd
    }
    instructions(prompt.length)
    const boundary = pieces.findLastIndex(p => p.role === 'user')
    for (const part of pieces.slice(boundary < 0 ? Math.max(0,pieces.findLastIndex(p => p.role)) : boundary)) {
      if (part.role) part.source = 'current'
    }
    return pieces
  } catch { return [] }
}

export function citations(parts: Piece[], evidence: Pick<Anchor,'need'|'current'|'prior'>) {
  const matches: { part: Piece; quote: string }[] = []
  const { need, prior, current } = evidence
  const older = parts.find(p => p.source === 'history' && p.key === need)
  if (older && prior && older.value.includes(prior)) matches.push({ part:older,quote:prior })
  const target = parts.find(p => p.task && p.key === need)
  if (target?.task?.includes(current)) matches.push({ part:target,quote:current })
  if (!target) {
    const dialogue = parts.filter(p => p.source === 'current')
    const latest = dialogue.at(-1)
    for (const part of dialogue) {
      if (part !== latest && !(need === 'latest' && part.role === 'user')) continue
      if (part.value.includes(current)) matches.push({ part,quote:current })
    }
  }
  return matches
}
