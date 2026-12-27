import * as React from 'react'
import { archiveStats, putEntry, readEntries, readPrompt, removeArchive, removePrompt,
  type ArchiveEntry } from './trace-archive-db.js'
import type { StoredRow } from './ledger-stats.js'
import { isRecord, writeJSON } from './store.js'

// Separate from the bounded, synchronous ledger used for scoring and budgets.
// Only history readers see archived rows. Never hydrate the live composer.
const PREF = 'dsh-nextcue.keep-traces.v1'
const BUS = 'dsh-nextcue.trace-changes.v1'
type Status = 'loading'|'ready'|'error'|'unavailable'
type Notice = {kind:'reset'; sessionId?:string} | {kind:'prompt'; sessionId:string; id:string}
  | {kind:'update';sessionId:string;entry?:ArchiveEntry} | {kind:'ready'|'settings'}
type Listener = (change:Notice)=>void
function available() {
  try { return !!window.indexedDB } catch { return false }
}
const supported = available()
let status: Status = supported ? 'loading' : 'unavailable'
type Preference = boolean | 'unreadable' | 'invalid'
// Only an explicit, stored true allows new traces. During write verification
// an absent key is a failed save, even when the user switched archiving off.
function readPreference(allowDefault = true): Preference {
  let raw: string | null
  try { raw = window.localStorage.getItem(PREF) } catch { return 'unreadable' }
  if (raw === null) return allowDefault ? false : 'unreadable'
  try {
    const value: unknown = JSON.parse(raw)
    if (typeof value === 'boolean') return value
  } catch { /* Invalid stored JSON. */ }
  return 'invalid'
}
let preference: Preference = supported && readPreference()
let channel:BroadcastChannel|undefined
let generation = 0
const cleared = new Map<string,number>()
const listeners = new Set<Listener>()
const attachments = new WeakMap<StoredRow,ArchiveEntry>()
let queue = Promise.resolve()

function subscribe(fn:Listener) {
  listeners.add(fn)
  return ()=>{ listeners.delete(fn) }
}
function notify(change:Notice) {
  for (const fn of listeners) fn(change)
}
function emit(change:Notice) {
  // Never send request bodies, drafts or entire records between windows.
  try {
    channel?.postMessage(change.kind==='update' ? {kind:'update',sessionId:change.sessionId} : change)
  } catch { /* the durable store remains authoritative */ }
  notify(change)
}
function fail() {
  if (status==='error') return
  status='error'
  notify({kind:'ready'})
}
function enqueue(run:()=>Promise<void>) {
  const task = queue.then(run)
  queue = task.catch(fail)
  return task.then(()=>true,()=>false)
}
function guard(sessionId:string) {
  const at = generation, local = cleared.get(sessionId)
  return ()=>generation===at && cleared.get(sessionId)===local && canWrite()
}
function invalidate(sessionId?:string) {
  if (sessionId) cleared.set(sessionId,(cleared.get(sessionId) ?? 0)+1)
  else { generation++; cleared.clear() }
}

function applyPreference(value:Preference) {
  if (preference===value) return
  // A quick off/on must not revive queued writes from before the pause.
  if (preference===true) invalidate()
  preference=value
  notify({kind:'settings'})
}
export function refreshArchivePreference() {
  if (supported) applyPreference(readPreference())
}
function canWrite() {
  // A peer can opt out before its storage event reaches this window.
  if (preference!==true) return false
  refreshArchivePreference()
  return preference===true
}
export function useArchivePreference() {
  return React.useSyncExternalStore(subscribe,()=>preference,()=>false)
}
export function useArchiveStatus() {
  return React.useSyncExternalStore(subscribe,()=>status,()=>'unavailable' as const)
}
export function setArchiveEnabled(value:boolean) {
  if (!supported) return false
  const saved=writeJSON(PREF,value) && readPreference(false)===value
  applyPreference(saved ? value : 'unreadable')
  return saved
}

export function useArchiveStats(sessionId?:string) {
  const state=useArchiveStatus()
  const [counts,update] = React.useState<Awaited<ReturnType<typeof archiveStats>>>()
  React.useEffect(()=>{
    if (!supported) return
    let seq=0
    function refresh(change?:Notice) {
      if (sessionId && change && 'sessionId' in change && change.sessionId && change.sessionId!==sessionId) return
      const request=++seq
      void archiveStats(sessionId).then(value=>{ if (request===seq) update(value) },fail)
    }
    const off=subscribe(refresh)
    refresh()
    return ()=>{seq++;off()}
  },[sessionId])
  return {...(counts ?? {bytes:0,events:0,prompts:0}),status:!counts && state==='ready' ? 'loading' as const : state}
}

// Same turn, cue, and exposure may be reused across attempts. Keep a stable
// per-event identity without storing any prompt text in a key or notification.
export function eventKey(row:StoredRow) {
  return JSON.stringify([row.sessionId,row.turnKey,row.turn,row.opportunityId,row.attemptId,row.requestId,
    row.trigger,row.contextMode,row.build,row.ts,row.event,row.cached,row.slateId,row.exposureId,
    row.candidateId,row.cueId,row.position])
}

function entryFor(row:StoredRow):ArchiveEntry|undefined {
  if (typeof row.sessionId!=='string' || !row.sessionId || !Number.isSafeInteger(row.ts) || typeof row.event!=='string') return
  return {id:eventKey(row),sessionId:row.sessionId,row}
}

export function mountArchive(reset:(sessionId?:string)=>void, forget:(id:string)=>void) {
  function storage(event:StorageEvent) {
    if (event.key===PREF || event.key===null) refreshArchivePreference()
  }
  if (supported) window.addEventListener('storage',storage)
  try {
    channel = new window.BroadcastChannel(BUS)
    channel.onmessage = ({data})=>{
      if (!isRecord(data)) return
      const sessionId = data.sessionId
      if (sessionId!==undefined && (typeof sessionId!=='string'||!sessionId)) return
      if (data.kind==='reset') {
        invalidate(sessionId)
        reset(sessionId)
        notify(sessionId ? {kind:'reset',sessionId} : {kind:'reset'})
      } else if (sessionId && data.kind==='prompt' && typeof data.id==='string') {
        forget(data.id)
        notify({kind:'prompt',sessionId,id:data.id})
      } else if (sessionId && data.kind==='update') notify({kind:'update',sessionId})
    }
  } catch { /* Cross-window messaging is optional. */ }
  if (supported) void enqueue(async ()=>{
    // Read only. The ledger may include events recorded while saving was paused.
    await archiveStats()
    status='ready'
    notify({kind:'ready'})
  })
  return ()=>{
    if (supported) window.removeEventListener('storage',storage)
    channel?.close()
    channel=undefined
  }
}

export function archiveEvent(row:StoredRow, prompt?:unknown, example?:unknown) {
  if (preference!==true) return
  const entry=entryFor(row)
  if (!entry) return
  if (example) entry.example=example
  const valid=guard(entry.sessionId)
  void enqueue(async ()=>{
    if (!valid()) return
    await putEntry(entry,prompt,valid)
    if (valid()) emit({kind:'update',sessionId:entry.sessionId,entry})
  })
}

export function deleteTrace(sessionId?:string):boolean|Promise<boolean> {
  invalidate(sessionId)
  // Unavailable storage cannot prove absence. Re-probe on each explicit
  // retry, including when the interface was missing at window startup.
  if (!available()) {
    if (supported) fail()
    return false
  }
  const change:Notice=sessionId ? {kind:'reset',sessionId} : {kind:'reset'}
  return enqueue(async ()=>{
    await removeArchive(sessionId)
    if (supported) status='ready'
    emit(change)
  })
}

export function deletePrompt(row:StoredRow) {
  if (!supported || typeof row.sessionId!=='string') return
  const id=eventKey(row), sessionId=row.sessionId
  const change:Notice={kind:'prompt',sessionId,id}
  return enqueue(async ()=>{
    await removePrompt(id)
    status='ready'
    emit(change)
  })
}

export function archivedExample(row:StoredRow) {
  return attachments.get(row)?.example
}

// Fetch the prompt only for the selected attempt. A reply to a previous
// selection or to a request that has since been deleted cannot restore it.
export function usePromptRecord(row:StoredRow|undefined) {
  const entry=row && attachments.get(row)
  const [record,set] = React.useState<{entry:ArchiveEntry;value:unknown}>()
  React.useLayoutEffect(()=>{
    set(undefined)
    if (!entry) return
    let active=true
    const off=subscribe(change=>{
      if ((change.kind==='reset' && (!change.sessionId || change.sessionId===entry.sessionId)) ||
          (change.kind==='prompt' && change.id===entry.id)) {
        active=false
        set(undefined)
      }
    })
    void readPrompt(entry.id).then(value=>{
      if (active && value!==undefined) set({entry,value})
    },fail)
    return ()=>{active=false;off()}
  },[entry])
  return record && record.entry===entry ? record.value : undefined
}

function bind(entry:ArchiveEntry,sessionId:string) {
  if (!isRecord(entry.row) || entry.sessionId!==sessionId || entry.row.sessionId!==sessionId ||
      !Number.isSafeInteger(entry.row.ts) || entry.id!==eventKey(entry.row)) return false
  attachments.set(entry.row,entry)
  return true
}

// One session at a time. Keep the archive out of the model input, usage
// statistics, exports, and the synchronous path producing the suggestion.
export function useArchivedRows(sessionId:string, recent:StoredRow[]) {
  const [entries,set]=React.useState<Map<string,StoredRow>>(()=>new Map())
  React.useLayoutEffect(()=>{
    if (!supported || !sessionId) return
    let seq=0, loaded=false
    function load() {
      loaded=false
      const request=++seq
      void readEntries(sessionId).then(rows=>{
        if (seq!==request) return
        loaded=true
        const map=new Map<string,StoredRow>()
        for (const entry of rows) if (bind(entry,sessionId)) map.set(entry.id,entry.row)
        set(map)
      },fail)
    }
    const off=subscribe(change=>{
      if ('sessionId' in change && change.sessionId && change.sessionId!==sessionId) return
      if (change.kind==='reset') {
        seq++
        loaded=true
        set(new Map())
      } else if (change.kind==='ready' && status==='ready') load()
      else if (change.kind==='update') {
        const entry=change.entry
        if (!entry || !loaded) load()
        else if (bind(entry,sessionId)) {
          seq++
          set(map=>new Map(map).set(entry.id,entry.row))
        }
      }
    })
    load()
    return ()=>{seq++;off()}
  },[sessionId])
  return React.useMemo(()=>{
    if (!entries.size) return recent
    // Evicted rows precede the ledger's rolling window. Preserve append order
    // within it even across clock adjustments or a pause in archiving.
    const older=new Map(entries)
    const current:StoredRow[]=[]
    for (const row of recent) {
      if (row.sessionId!==sessionId) continue
      const id=eventKey(row)
      current.push(entries.get(id) ?? row)
      older.delete(id)
    }
    return [...older.values(),...current]
  },[recent,sessionId,entries])
}
