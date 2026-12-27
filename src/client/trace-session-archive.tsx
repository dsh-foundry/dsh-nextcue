import * as React from 'react'
import { clearSessionRecords } from './ledger.js'
import { archiveSize } from './locale.js'
import { useArchivePreference, useArchiveStats } from './trace-archive.js'
import { fmt } from './trace-events.js'
import { session as messages } from './catalogs.js'
import type { Language } from './messages.js'

type ClearState = 'idle'|'clearing'|'failed'

// The recent ledger can empty before the IndexedDB transaction completes.
// Keep the result across settings page changes so a failure still has a retry.
export function useSessionArchive(sessionId:string,language: Language) {
  const [state,setState]=React.useState<ClearState>('idle')
  async function remove() {
    setState('clearing')
    try {
      setState(await clearSessionRecords(sessionId) ? 'idle' : 'failed')
    } catch {
      setState('failed')
    }
  }
  return sessionId ? <SessionArchive {...{sessionId,language,state,remove}}/> : null
}

function SessionArchive({ sessionId, language, state, remove }: {
  sessionId:string; language: Language; state:ClearState; remove:()=>Promise<void>
}) {
  const tr = messages.t(language)
  const preference = useArchivePreference()
  const { status, bytes, events, prompts } = useArchiveStats(sessionId)
  const [confirming,setConfirming] = React.useState(false)
  const cancel = React.useRef<HTMLButtonElement>(null)
  const clear = React.useRef<HTMLButtonElement>(null)
  const restore = React.useRef(false)
  const progress = state==='clearing'
  const stats = tr('archiveCounts', { events: fmt(events), prompts: fmt(prompts) })
  const label = status==='error' ? tr('someTracesMayBeMissing')
    : status==='unavailable' ? tr('archiveUnavailable')
    : status==='loading' ? tr('loadingArchive')
    : typeof preference!=='boolean' ? tr('savingPausedCheckSettings')
    : !preference ? tr('savingPaused')
    : events ? tr('sessionArchive') : tr('noSavedTraces')
  React.useLayoutEffect(()=>{
    if (confirming) cancel.current?.focus()
    else if (restore.current) {
      restore.current=false
      clear.current?.focus({preventScroll:true})
    }
  },[confirming])
  function dismiss() {
    restore.current=true
    setConfirming(false)
  }
  return <div className="nt-archive nextcue-box" data-archive-status={status} onKeyDown={e=>{
    if (e.key==='Escape' && !e.nativeEvent.isComposing && confirming) {
      e.stopPropagation()
      dismiss()
    }
  }}>
    {confirming ? <>
      <p>{tr('clearSessionWarning')}</p>
      <div className="nt-archive-actions">
        <button type="button" className="nextcue-action" ref={cancel} data-cancel-clear-session="" onClick={dismiss}>{tr('cancel')}</button>
        <button type="button" className="nextcue-action nextcue-danger" data-confirm-clear-session="" onClick={()=>{setConfirming(false);void remove()}}>{tr('confirmClear')}</button>
      </div>
    </> : progress ? <span role="status">{tr('clearingSessionRecords')}</span> : <>
      <span data-archive-usage="" data-tone={status==='ready' ? preference===true ? 'mint' : 'dim' : status==='loading' ? 'dim' : 'gold'}>
        <i aria-hidden="true"/>{label}
        {status==='ready' && <code title={stats} aria-label={stats+' · '+archiveSize(bytes)}>{archiveSize(bytes)}</code>}
      </span>
      <button type="button" className="nextcue-action nextcue-danger" data-clear-session="" onClick={()=>setConfirming(true)} ref={clear}>
        {tr('clearSessionRecords')}</button>
      {state==='failed' && <p role="alert">{tr('clearSessionFailed')}</p>}
    </>}
  </div>
}
