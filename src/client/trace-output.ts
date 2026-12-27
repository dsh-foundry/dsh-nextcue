import { checkRules, frameChecks, MAX_OUTPUT_CHARS, observeFrame, slotChecks,
  type CheckRule, type DecisionFrame, type DecisionTrace, type OutputFrame, type OutputTrace, type SlotChecks,
} from '../host/decision-trace.js'
import { isRecord } from './store.js'

// Both RPC and disk documents are untrusted. Accept only checked enum
// values in execution order. Never merge an output object into a receipt.
function passed<T extends string>(input:unknown, order:readonly T[], silent=false):T[]|undefined {
  if (!Array.isArray(input) || input.length>order.length) return
  const result:T[]=[]
  for (const code of input) {
    if (code!==order[result.length] && !(silent && code==='batch' && result.length===input.length-1 &&
      (result.length===3 || result.length===4))) return
    result.push(code)
  }
  return result
}
function knownRule(rule:unknown):rule is CheckRule {
  return typeof rule==='string' && checkRules.includes(rule as CheckRule)
}

export function readOutput(raw:unknown):OutputTrace|undefined {
  if (!isRecord(raw) || typeof raw.text!=='string' || raw.text.length>MAX_OUTPUT_CHARS ||
      typeof raw.complete!=='boolean' || typeof raw.threshold!=='number' ||
      !(raw.threshold>=0 && raw.threshold<=1) || !Array.isArray(raw.frames) || raw.frames.length>4) return
  const frames:OutputFrame[]=[]
  let offset=0
  for (const row of raw.frames) {
    if (!isRecord(row) || typeof row.start!=='number' || typeof row.end!=='number' ||
        !Number.isSafeInteger(row.start) || !Number.isSafeInteger(row.end) ||
        row.start<offset || row.end<=row.start || row.end>raw.text.length ||
        raw.text.slice(offset,row.start).trim() || !Array.isArray(row.slots) || row.slots.length>3) return
    const shared=passed(row.passed,frameChecks,!row.slots.length)
    if (!shared || (row.rule!==undefined && row.rule!=='syntax' && row.rule!=='keys')) return
    const slots:SlotChecks[]=[]
    for (const item of row.slots) {
      if (!isRecord(item)) return
      const checks=passed(item.passed,slotChecks)
      if (!checks || (item.rule!==undefined && !knownRule(item.rule))) return
      const slot:SlotChecks={passed:checks}
      if (knownRule(item.rule)) slot.rule=item.rule
      if (typeof item.instruction==='string' && item.instruction.length>0 && item.instruction.length<=96)
        slot.instruction=item.instruction
      if (item.duplicateOf===1 || item.duplicateOf===2 || item.duplicateOf===3) slot.duplicateOf=item.duplicateOf
      if (slot.rule && Array.isArray(item.hit) && item.hit.length===2 &&
        item.hit.every(n=>Number.isSafeInteger(n) && n>=0 && n<=MAX_OUTPUT_CHARS) && item.hit[1]>item.hit[0])
        slot.hit=[item.hit[0],item.hit[1]]
      slots.push(slot)
    }
    frames.push({start:row.start,end:row.end,passed:shared,slots,...(row.rule && {rule:row.rule})})
    offset=row.end
  }
  return {text:raw.text,complete:raw.complete && !raw.truncated,threshold:raw.threshold,frames,
    ...(raw.truncated===true && {truncated:true})}
}

export type Generated = {
  text:string | undefined
  score:number | undefined
  field:string
  span:[number,number] | undefined
  current:string | undefined
  prior:string | undefined
  shared:OutputFrame
  checks:SlotChecks
  output:OutputTrace
}

// The host accepts a flat object with primitive arrays. Walk its JSON
// tokens for source positions, never a search by candidate text. Identical
// strings, escaped field names, escaped quotes and repeated frames work.
function strings(raw:string,offset:number) {
  const spans=new Map<string,[number,number]>()
  const indices:number[]=[]
  let key=''
  for (const m of raw.matchAll(/"(?:[^"\\]|\\.)*"|[[\],{}:]/gu)) {
    const token=m[0]
    if (token==='[') indices.push(0)
    else if (token===']') indices.pop()
    else if (token===',' && indices.length) indices[indices.length-1]!++
    else if (token.startsWith('"')) {
      const end=m.index+token.length
      if (!indices.length && /^\s*:/u.test(raw.slice(end))) key=JSON.parse(token)
      else if (indices.length<=2) spans.set(key+indices.map(i=>'['+i+']').join(''),[offset+m.index,offset+end])
    }
  }
  return spans
}

// Each record is paired by *original* frame and slot, before filtering,
// deduplication, client reranking or exposure. No text ever supplies a cue.
export function generatedSlots(trace:DecisionTrace, frame:DecisionFrame, batch:number, output?:OutputTrace) {
  const shared=output?.frames[batch]
  if (!output || !shared || !shared.passed.includes('json') || !frame.slots.length ||
      shared.slots.length!==frame.slots.length || trace.frames.length!==output.frames.length) return
  const raw=output.text.slice(shared.start,shared.end)
  try {
    const obj:unknown=JSON.parse(raw)
    if (!isRecord(obj)) return
    const seen=observeFrame({version:1,prompt:trace.prompt,frames:[]},obj,0)
    if (!seen || seen.form!==frame.form || seen.state!==frame.state || seen.scope!==frame.scope ||
        seen.need!==frame.need || seen.slots.length!==frame.slots.length ||
        seen.slots.some((s,i)=>s.action!==frame.slots[i]?.action || s.confidence!==frame.slots[i]?.confidence)) return
    const spans=strings(raw,shared.start)
    const current=typeof obj.current==='string' ? obj.current : undefined
    const prior=Array.isArray(obj.prior) && typeof obj.prior[0]==='string' ? obj.prior[0] : undefined
    return shared.slots.map((checks,i):Generated=>{
      const ranked=frame.form==='ranked'
      const field=ranked ? (i?'alt':'first')+'[2]' : i ? 'alternatives['+(i-1)+'][2]' : 'text'
      const tuple=ranked ? (i?obj.alt:obj.first) : i && Array.isArray(obj.alternatives) ? obj.alternatives[i-1] : undefined
      const body=!ranked && !i ? obj.text : Array.isArray(tuple) ? tuple[2] : undefined
      const value=!ranked && !i ? obj.confidence : Array.isArray(tuple) ? tuple[1] : undefined
      const score=typeof value==='number' && Number.isFinite(value) ? value : undefined
      const text=typeof body==='string' ? body : undefined
      const span=spans.get(field)
      const exact=span && JSON.parse(output.text.slice(...span))===text ? span : undefined
      return {text,score,field,span:exact,current,prior,shared,checks,output}
    })
  } catch { return }
}
