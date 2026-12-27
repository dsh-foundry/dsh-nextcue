import * as React from 'react'
import { CompactLabel, Mark, outcomeMark } from './trace-visuals.js'
import { TraceProcess, type ToolPanel } from './trace-process.js'
import { clock, contextMode, cost, fmt, localDateTime } from './trace-events.js'
import { ledgerListeners, ledgerRows, traceInput } from './ledger.js'
import type { StoredRow } from './ledger-stats.js'
import { CandidateList, candidatePaths, draftSize, intentLabel, type CandidatePaths } from './trace-candidates.js'
import { CompareAttempts, rejectionSummary } from './trace-diagnosis.js'
import { Unshown, type Inspection } from './prompt-inspector.js'
import { useArchivedRows } from './trace-archive.js'
import { splitPrompt, useTracePrompt } from './trace-prompt.js'
import { TraceOverview, type SessionView } from './trace-overview.js'
import { TraceNavigation, turnLabel } from './trace-navigation.js'
import { useSessionArchive } from './trace-session-archive.js'
import { getExample } from './trace-examples.js'
import { useModelResult } from './model-state.js'
import { BUILD, LEDGER_KEY, useInterfaceLanguage, type Translate } from './store.js'
import { NextCueSettings } from './settings.js'
import { hostLanguage, interfaceCopy } from './locale.js'
import { elapsed, liveTurn, manualOnly, sentTurnLink, sessionTrace, traceDetails, type TraceDetails, type TraceTurn } from './trace.js'
import { caption, tone } from './trace-labels.js'
import { session as messages } from './catalogs.js'
import type { Language } from './messages.js'

type Props = { sessionId: string; t?: Translate; visible?: boolean; focusRevision?: number; lang?: Language | null }
const ms = (n: number | null) => n === null ? '—' : fmt(n) + ' ms'

function useTraceRows(sessionId: string) {
  const [revision, refresh] = React.useReducer((n: number) => n + 1, 0)
  React.useLayoutEffect(() => {
    const sync = (e: StorageEvent) => { if (e.key === LEDGER_KEY || e.key === null) refresh() }
    ledgerListeners.add(refresh)
    window.addEventListener('storage', sync)
    return () => {
      ledgerListeners.delete(refresh)
      window.removeEventListener('storage', sync)
    }
  }, [])
  const recent = React.useMemo(() => ledgerRows(),[revision])
  const rows = useArchivedRows(sessionId,recent)
  return React.useMemo(() => sessionTrace(rows, sessionId), [sessionId, rows])
}

function Detail({ title, data }: { title: string; data: [string, React.ReactNode][] }) {
  const known = data.filter(([,value])=>value!=='—' && value!=='— / —' && value!=null)
  if (!known.length) return null
  return <section className="nt-unit"><h4>{title}</h4><dl>{known.map(([name, value]) =>
    <React.Fragment key={name}><dt>{name}</dt><dd>{value}</dd></React.Fragment>)}</dl></section>
}

function explanation(d: TraceDetails, state: string, language: Language) {
  const tr = messages.t(language)
  const assessment = caption('assessments', d.call?.assessment, language)
  const decision = assessment === '—' ? '' : assessment + ' · '
  if (state === 'skipped') return caption('gates', d.reason, language)
  if (state === 'unresolved') return tr('unlinkedAction')
  if (state === 'unknown') return tr('partialRecord')
  if (state === 'pending') return tr('waitingForTheModel')
  if (state === 'local-wait') return tr('waitingLocallyNoModelCall')
  if (state === 'abstained') return decision ? assessment : tr('theModelAbstained')
  if (state === 'timeout') return tr('noResultWithinTheTimeLimit')
  if (state === 'accepted') return decision + tr('draftReadyNoDisplayRecorded')
  if (state === 'invalid') {
    const issue = caption('issues',d.call?.evidenceIssue,language)
    return issue !== '—' ? issue : rejectionSummary(d,language) || tr('noCandidatePassedValidation')
  }
  if (state === 'withheld') return caption('order', state, language)
  if (d.shown) return decision ? assessment : intentLabel(d.shown,language)
  return decision + tr('noCandidateDisplayRecorded')
}

function Reasoning({ d, language }: { d: TraceDetails; language: Language }) {
  const tr = messages.t(language), row = d.call
  const facts = traceInput(row?.inputSummary)
  const mode = d.localGate || d.cached ? '—' : contextMode(row,language)
  const use = d.usage
  return <>
    <Detail title={tr('inputSignals')} data={[
      [tr('turnState'), caption('postures', d.entry?.posture || row?.posture || d.shown?.posture, language)],
      [tr('initialAutoCheck'),d.entry?.gateReason ? caption('gates', d.entry.gateReason, language)
        : d.entry?.modelEligible === true ? tr('eligibleForInference') : '—'],
      [tr('contextMode'),mode],
      [tr('userAssistantMessages'),facts ? facts.userTurns + ' / ' + facts.assistantTurns : '—'],
      [tr('tasksToolResults'),facts ? facts.taskItems + ' / ' + facts.toolResults : '—'],
      [tr('constraintsPreferences'),(facts?.restrictions ?? '—') + ' / ' + (facts?.preferences ?? '—')],
      [tr('clippedDialogue'),facts ? (facts.truncated ? tr('yes') : tr('notDetected')) : '—'],
    ]}/>
    {row && <>
      <Detail title={tr('modelDecision')} data={[
        [tr('lengthPolicy'),caption('lengths',facts?.lengthPolicy,language)],
        [tr('lengthSignal'),caption('signals',facts?.lengthSignal,language)],
        [tr('assessment'),caption('assessments', row.assessment, language)],
        [tr('scope'),caption('scopes',row.actionScope,language)],
        [tr('firstShownAction'),d.shown ? intentLabel(d.shown,language) : '—'],
        [tr('firstShownLength'),draftSize(d.shown)],
        [tr('outcome'),caption('outcomes', d.outcome, language)],
      ]}/>
      <Detail title={tr('validationDisplay')} data={[
        [tr('validated'),fmt(d.count)],
        [tr('rejectedRecords'),row.rejections && typeof row.rejections === 'object'
          ? rejectionSummary(d,language) || '0' : '—'],
        ...(row.evidenceIssue && rejectionSummary(d,language)
          ? [[tr('citationCheck'),caption('issues',row.evidenceIssue,language)] as [string,string]] : []),
        [tr('selection'),caption('order',row.selection,language)],
        [tr('delivery'),[...new Set(d.views.map(view => caption('deliveries',view.delivery,language)))].join(' · ')
          || (d.cached ? tr('cachedResult') : '—')],
      ]}/>
      {d.total !== null ? <Detail title={tr('attemptTokenUsage')} data={[
        [tr('inputOutput'), fmt(use.inputTokens ?? null) + ' / ' + fmt(use.outputTokens ?? null)],
        [tr('cacheReadWrite'),fmt(use.cacheReadTokens ?? null) + ' / ' + fmt(use.cacheWriteTokens ?? null)],
      ]}/> : <p>{d.localGate ? tr('localWaitNoModelUsage')
        : d.cached ? tr('cacheUsageHint')
        : tr('usageIsUnconfirmed')}</p>}
    </>}
  </>
}

function Feedback({ d, language, data, initial, inspection }: {
  inspection: Inspection
  d: TraceDetails; language: Language; data: CandidatePaths; initial: number | null
}) {
  const tr = messages.t(language)
  const [selected,select] = React.useState(initial)
  if (!d.shown) return <>
    <Unshown d={d} inspection={inspection} language={language}/>
    <p>{tr('noCandidatesWereShown')}</p>
  </>
  const n = (type: string) => data.paths.filter(p => p.actions.some(a => a.event === type)).length
  const accept = d.linkedActions.find(a => a.event === 'accept')
  const owner = typeof accept?.exposureId === 'string' ? data.owners.get(accept.exposureId) : null
  return <>
    <div className="nt-funnel">{[tr('valid'),tr('shown'),tr('inserted'),tr('sent')].map((label,i) =>
      <div key={i}><b>{fmt([d.count,d.candidates.length,n('accept'),n('send')][i] ?? null)}</b><span>{label}</span></div>)}</div>
    <CandidateList data={data} language={language} selected={selected} select={select} source={d.source} inspection={inspection}/>
    <Unshown d={d} inspection={inspection} language={language}/>
    <details className="nt-fields nt-feedback-stats"><summary>{tr('attemptTotals')}</summary>
    <Detail title={tr('thisAttempt')} data={[
      [tr('modelCalls'),d.call?.billingUnknown ? '—' : d.call?.event === 'model-call' && !d.cached ? 1 : d.call ? 0 : '—'],
      [tr('displayGroups'), d.views.every(v => typeof v.slateId === 'string') ? new Set(d.views.map(v => v.slateId)).size : '—'],
      [tr('impressions'),d.views.length],
      [tr('displayToInsertion'),ms(elapsed(accept?.ts,owner?.ts))],
    ]}/>
    <p className="nt-note">{tr('feedbackHint')}</p>
    </details>
  </>
}

function TraceView({ turns, rows, sessionId, language, panelId, turn, suspended, tools, turnLink }: {
  turnLink:React.ReactNode
  tools:ToolPanel
  suspended: boolean
  turns: TraceTurn[]; rows: StoredRow[]; sessionId: string; language: Language; panelId:string; turn:number
}) {
  const d = React.useMemo(() => traceDetails(rows), [rows])
  const tr = messages.t(language)
  const key = d.attempt?.opportunityId ?? d.call?.opportunityId
  const model = useModelResult(sessionId, typeof key === 'string' ? key : null)
  const data = React.useMemo(() => candidatePaths(d), [d])
  const pending = !!model && !model.done && !!d.attempt && !d.call
  const state = pending ? 'pending' : d.state
  const [now, setNow] = React.useState(Date.now)
  const snapshot = useTracePrompt(d.call)
  const expires = d.views.reduce((next,row) => Math.min(next,getExample(row)?.expires ?? Infinity),snapshot?.expires ?? Infinity)
  // If the window was suspended, an inspector can receive input before
  // its timer fires. Refresh the main path and the detail together.
  function refreshExpired() {
    if (Number.isFinite(expires) && Date.now()>=expires) setNow(Date.now())
  }
  React.useEffect(() => {
    if (pending) {
      const id = setInterval(() => setNow(Date.now()), 500)
      return () => clearInterval(id)
    }
    if (!Number.isFinite(expires)) return
    const remaining = Math.max(0, expires - Date.now())
    const id = setTimeout(() => setNow(Date.now()), remaining + 1)
    return () => clearTimeout(id)
  }, [pending, expires])
  const parts = React.useMemo(() => snapshot ? splitPrompt(snapshot.messages) : [], [snapshot])
  const wait = elapsed(now, d.attempt?.ts)
  const delay = elapsed(d.call?.ts, d.manual ? d.click?.ts : d.attempt?.ts)
  const timing = pending ? tr('waiting') : d.localGate ? tr('localCheckTime') : d.display !== null
    ? d.approx !== null ? tr('clickToView') : d.turnDelay !== null ? tr('turnToView') : tr('firstDisplay')
    : d.manual && d.click ? tr('clickToResponse') : tr('requestTime')
  const duration = pending ? wait : d.display ?? delay
  const measure = pending ? tr('wait') : d.localGate ? tr('localCheck') : d.display !== null ? tr('firstView') : tr('reply')
  const stamp = d.attempt?.ts ?? d.click?.ts ?? d.entry?.ts ?? d.call?.ts ?? d.shown?.ts
  const source = d.manual ? tr('manual') : d.attempt || d.entry ? tr('auto') : tr('history')
  const delivery = d.localGate ? tr('local') : d.cached ? tr('cached') :
    d.call?.event === 'model-call' ? tr('live') : ''
  const result = caption('outcomes',state,language)
  const description = [source,delivery,explanation(d,state,language),d.shown && tr('shownPrefix')+fmt(d.candidates.length)]
    .filter(Boolean).join(' · ')
  const canCompare = turns.length>1 || (turns[0]?.attempts.length ?? 0)>1
  const status = <div className="nt-row nt-status">
      <span role="status" className="nt-badge" data-tone={tone(state)} title={description}
        aria-label={result+' · '+description}><Mark name={outcomeMark(state)}/>{result}</span>
      {tools.open && <span className="nt-request-trigger">{source}</span>}
      {stamp != null && <time title={localDateTime(stamp)}>{clock(stamp,false)}</time>}
      <div className="nt-stats">
        {duration !== null && <div role="group" title={timing} aria-label={timing+' '+ms(duration)}>
          <small>{measure}</small><strong>{d.approx!==null && '≈'}{fmt(duration)}</strong><small>ms</small>
        </div>}
        <div><small><CompactLabel full={tr('attemptTokens')} short={tr('tokens')}/></small><strong>{fmt(cost(d))}</strong></div>
      </div>
    </div>
  return <div className="nt-content" role="tabpanel" id={panelId} aria-labelledby={panelId+'-turn-'+turn}
      onClickCapture={refreshExpired} onKeyDownCapture={refreshExpired}>
      <TraceProcess tools={tools} turnLink={turnLink} status={status} suspended={suspended} canCompare={canCompare} rows={rows} d={d} language={language} data={data} pending={pending} wait={wait} model={model}
        snapshot={snapshot} parts={parts}
        feedback={(inspection,initial)=><Feedback d={d} language={language} data={data} initial={initial} inspection={inspection}/>}
        compare={canCompare ? <>
          <CompareAttempts turns={turns} d={d} language={language} rows={rows}/>
          <details className="nt-diagnostics"><summary>{tr('requestDetails')}</summary>
            <Reasoning d={d} language={language}/>
          </details>
        </> : <Reasoning d={d} language={language}/>}/>
    </div>
}

function TraceSession({ sessionId, language, settingsButton, suspended }: {
  sessionId: string; language: Language; settingsButton: React.ReactNode; suspended: boolean
}) {
  const turns = useTraceRows(sessionId)
  const tr = messages.t(language)
  const [mode,setMode] = React.useState<SessionView>('turns')
  const [toolKey,setToolKey] = React.useState<string>()
  const launcher = React.useRef<HTMLButtonElement>(null)
  const [pin, setPin] = React.useState<{turn:number;waiting:boolean} | null>(null)
  const [which, setWhich] = React.useState<number | null>(null)
  const index = pin !== null ? turns.findIndex(item => item.turn === pin.turn) : -1
  const live = React.useMemo(()=>liveTurn(turns),[turns])
  const active = index < 0 ? live : index
  const current = turns[active]
  const panelId = React.useId()
  // Inspecting the latest auto-off check should not pin future requests
  // once that turn actually starts. Explicit historical selections stay put.
  React.useLayoutEffect(()=>{
    if (pin?.waiting && current && index===live && !current.attempts.every(manualOnly)) setPin(null)
  },[current,index,live,pin])
  const select = (n: number, attemptIndex?: number) => {
    const target=turns[n]
    setPin(!target || (n===live && attemptIndex===undefined) ? null : {
      turn:target.turn,waiting:n===turns.length-1 && attemptIndex===undefined && target.attempts.every(manualOnly),
    })
    setWhich(attemptIndex ?? null)
  }
  const pick = (n: number, attemptIndex?: number) => {
    setToolKey(undefined)
    setMode('turns')
    select(n,attemptIndex)
  }
  const attempt = current && index >= 0 && which !== null && current.attempts[which] ? which : (current?.attempts.length ?? 1) - 1
  const rows = current?.attempts[attempt]
  function changePage(next:SessionView) {
    if (next==='overview') setToolKey(undefined)
    setMode(next)
  }
  const home={settingsButton,turns,language,mode,setMode:changePage,onPick:pick}
  if (!current || !rows) return <TraceOverview {...home}>
    <div className="nt-empty"><b>{tr('noLocalRecords')}</b>
      <p>{tr('emptyTraceHint')}</p></div>
  </TraceOverview>
  const keyFor=(i:number)=>{
    const records=current.attempts[i]!
    return JSON.stringify([current.turn,i,records[0]?.ts,manualOnly(records)])
  }
  const runKey=keyFor(attempt)
  const link=sentTurnLink(turns,active,attempt)
  const turnLink=link && <button type="button" data-linked-turn={link.turn}
    onClick={()=>pick(link.index,link.attempt===turns[link.index]!.attempts.length-1 ? undefined : link.attempt)}>
    {link.back ? tr('viewSourceTurn', { turn: link.turn })
      : tr('sentToTurn', { turn: link.turn })} ›
  </button>
  const tools:ToolPanel={
    open:toolKey===runKey, requestLabel:turnLabel(current.turn,language), launcher, hide:()=>setToolKey(undefined),
    attempt, requestCount:current.attempts.length,
    selectAttempt(next) {
      if (!current.attempts[next] || next===attempt) return
      select(active,next)
      setToolKey(keyFor(next))
    },
  }
  const position=tools.requestCount>1 ? (attempt+1)+'/'+tools.requestCount : ''
  const title=tr('requestDetailsAndTools')+(position ? ' '+position : '')
  const requestDetails=<button type="button" data-trace-tools="" ref={launcher} aria-label={title} title={title}
      aria-expanded={tools.open} onKeyDown={e=>{
        if (tools.open && e.key==='Escape') { tools.hide(); e.stopPropagation() }
      }} onClick={()=>setToolKey(tools.open ? undefined : runKey)}>
      <Mark name="request" size={15}/><span>{tr('requestDetailsLabel')}</span>
      {position && <b data-request-position="">{position}</b>}
    </button>
  return <TraceOverview {...home}>
    <TraceNavigation {...{turns,active,attempt,pick,language,panelId,live}} pinned={index>=0} tools={requestDetails}/>
    <TraceView tools={tools} turnLink={turnLink} key={runKey} turns={turns} rows={rows} sessionId={sessionId}
      language={language} panelId={panelId} turn={current.turn} suspended={suspended || mode==='overview'}/>
  </TraceOverview>
}

// Keep the inspector, pinned attempt and comparison mounted while viewing
// preferences. Use the host settings component in a separate style scope.
function TracePages({sessionId, lang, t}: Props) {
  const preference = useInterfaceLanguage()
  const automatic = hostLanguage(t, lang)
  const language = preference === 'auto' ? automatic : preference
  const sessionArchive = useSessionArchive(sessionId,language)
  const copy = interfaceCopy(language)
  const [settings, showSettings] = React.useState(false)
  const launcher = React.useRef<HTMLButtonElement>(null)
  const back = React.useRef<HTMLButtonElement>(null)
  const returning = React.useRef(false)
  React.useLayoutEffect(() => {
    if (settings) back.current?.focus({preventScroll:true})
    else if (returning.current) launcher.current?.focus({preventScroll:true})
    returning.current = settings
  }, [settings])
  const title = copy('settings.title')
  const settingsButton = <>
    <span data-session-version="">v{BUILD}</span>
    <button type="button" ref={launcher} data-trace-settings=""
      aria-label={title} title={title} onClick={()=>showSettings(true)}>
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75"
        strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M10 2h4l.7 2.6 2 .9 2.4-1.1 2.3 3.7-2 1.9v4l2 1.9-2.3 3.7-2.4-1.1-2 .9L14 22h-4l-.7-2.6-2-.9-2.4 1.1-2.3-3.7 2-1.9v-4l-2-1.9 2.3-3.7 2.4 1.1 2-.9z"/>
        <circle cx="12" cy="12" r="3.4"/>
      </svg>
    </button>
  </>
  return <>
    <div data-nextcue-trace="" lang={language} hidden={settings}>
      <TraceSession sessionId={sessionId} language={language} suspended={settings} settingsButton={settingsButton}/>
    </div>
    {settings && <section data-nextcue-settings-page="" lang={language} aria-label={title}
      onKeyDown={e=>{
        if (e.key!=='Escape' || e.defaultPrevented || e.nativeEvent.isComposing) return
        e.preventDefault()
        e.stopPropagation()
        showSettings(false)
      }}>
      <header>
        <button ref={back} type="button" data-settings-back="" onClick={()=>showSettings(false)}>
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M7 3 2 8l5 5M2 8h12"/>
          </svg>{copy('settings.back')}
        </button>
        <h3>{title}</h3><span>v{BUILD}</span>
      </header>
      <div className="nextcue-settings-scroll"><NextCueSettings t={interfaceCopy(automatic)} sessionArchive={sessionArchive}/></div>
    </section>}
  </>
}

export function NextCueTrace(props: Props) {
  if (props.visible === false) return null
  return <TracePages key={JSON.stringify([props.sessionId,props.focusRevision])} {...props}/>
}
