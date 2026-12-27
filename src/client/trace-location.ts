import type { Outline, Passage } from './trace-context.js'
import type { Piece, Snapshot } from './trace-prompt.js'

// Both coordinates belong to the same recorded message. Never search the
// whole prompt for a match or retain text in the navigation state.
export type Target = {
  message:number; start:number
  quoteStart?:number; quoteEnd?:number
  from?:number; to?:number
}
export const identifies = (p:Piece, t:Target|undefined)=>p.message===t?.message && p.start===t.start
export const sameTarget = (a:Target,b:Target)=>a.message===b.message && a.start===b.start &&
  a.quoteStart===b.quoteStart && a.quoteEnd===b.quoteEnd

export function locate(snapshot:Snapshot,part:Piece,quote:string,from=(part.task ?? part.value).indexOf(quote)):Target {
  const {message,start,end}=part
  const original=part.task ?? part.value
  const raw=snapshot.messages[message]?.text.slice(start,end)
  if (!quote || from<0 || !original.startsWith(quote,from) || raw===undefined) return {message,start}
  const plain=message<snapshot.messages.length-1
  const base=plain ? 0 : raw.lastIndexOf(JSON.stringify(original))+1
  if (plain ? raw!==original : !base) return {message,start}
  const quoteStart=start+base+(plain ? from : JSON.stringify(original.slice(0,from)).length-2)
  const encoded=plain ? quote : JSON.stringify(quote).slice(1,-1)
  if (!raw.startsWith(encoded,quoteStart-start)) return {message,start}
  return {message,start,from,to:from+quote.length,quoteStart,quoteEnd:quoteStart+encoded.length}
}

// The main column and the prompt reader use the same bounded occurrence
// list, including repeated quotes in code and prose within one message.
export function passageMatches(row:Passage) {
  const text=row.part.task ?? row.part.value
  const points=row.quotes.map(value=>({value,kind:'quote'}))
  if (row.excerpt) points.push({value:row.excerpt,kind:row.role==='user'?'focus':'source'})
  else if (row.change) points.push(row.change)
  return points.flatMap(({value,kind})=>{
    const matches:{value:string;kind:string;from:number}[]=[]
    if (value) {
      let from=text.indexOf(value)
      while (from>=0 && matches.length<8) {
        matches.push({value,kind,from})
        from=text.indexOf(value,from+value.length)
      }
    }
    return matches
  })
}

export function passageChunks(row:Passage) {
  const text=row.part.task ?? row.part.value
  const matches=passageMatches(row).map(({from,value,kind},spot)=>({from,end:from+value.length,kind,spot}))
  // A plan clause can contain the quote used by the model. Preserve both
  // annotations without duplicating text or cutting away the surrounding lines.
  const bounds=[...new Set([0,text.length,...matches.flatMap(m=>[m.from,m.end])])].sort((a,b)=>a-b)
  return bounds.slice(1).map((end,i)=>{
    const from=bounds[i]!
    const hits=matches.filter(m=>m.from<=from && m.end>=end)
    const hit=hits[0]
    const signal=hit?.kind==='quote' ? hits.find(m=>m.kind!=='quote')?.kind : undefined
    return {value:text.slice(from,end),kind:hit?.kind,spot:hit?.spot,signal}
  })
}

export function passageTarget(snapshot:Snapshot,row:Passage,selected=0) {
  const matches=passageMatches(row)
  const point=matches[selected] ?? matches[0]
  return point ? locate(snapshot,row.part,point.value,point.from) : {message:row.part.message,start:row.part.start}
}

export function locations(snapshot:Snapshot,outline:Outline,initial?:Target) {
  const targets:Target[]=[]
  const add=(t:Target)=>{ if (!targets.some(a=>sameTarget(a,t))) targets.push(t) }
  if (initial) add(initial)
  for (const row of outline.rows) {
    for (const {value,from} of passageMatches(row)) {
      const t=locate(snapshot,row.part,value,from)
      if (t.from!==undefined) add(t)
    }
  }
  return targets.sort((a,b)=>a.message-b.message || (a.quoteStart ?? a.start)-(b.quoteStart ?? b.start))
}
