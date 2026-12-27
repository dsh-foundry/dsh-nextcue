import * as React from 'react'
import { PLUGIN_NAME } from './store.js'
import { Mark } from './trace-visuals.js'
import { stageTime, timings, tokenUsage, type StoredRow } from './ledger-stats.js'
import { caption, tone } from './trace-labels.js'
import { hostTime, ms } from './trace-events.js'
import { triggerLabel, turnLabel, type PickAttempt } from './trace-navigation.js'
import { requestTime, traceDetails, type TraceDetails, type TraceTurn } from './trace.js'
import { session as messages } from './catalogs.js'
import type { Language } from './messages.js'

// Only the last attempt determines a turn's final status. Earlier attempts
// still count toward cost, linked actions and diagnostic shortcuts.
const buckets = messages.group('buckets')
const bucketColors = {
  silent: 'var(--violet)',
  waiting: 'var(--ov-slate)',
  shown: 'var(--blue)',
  inserted: 'var(--ov-aqua)',
  edited: 'var(--gold)',
  sent: 'var(--mint)',
  declined: 'var(--ov-peach)',
  skipped: 'var(--sub)',
  withheld: 'var(--ov-slate)',
  failed: 'var(--red)',
  cancelled: 'var(--ov-slate)',
  unresolved: 'var(--ov-faint)',
} as const satisfies Record<keyof typeof buckets, string>
type Bucket = keyof typeof buckets

function finalBucket(state: string): Bucket {
  switch (state) {
    case 'abstained': return 'silent'
    case 'local-wait': return 'waiting'
    case 'shown': return 'shown'
    case 'accept': return 'inserted'
    case 'edit': return 'edited'
    case 'send': case 'verbatim': case 'edited-send': return 'sent'
    case 'dismiss': case 'type-through': case 'undo': return 'declined'
    case 'skipped': return 'skipped'
    case 'accepted': case 'withheld': return 'withheld'
    case 'cancelled': return 'cancelled'
    case 'insert-failed': case 'submit-failed': case 'invalid': case 'error': case 'timeout': case 'empty': return 'failed'
    default: return 'unresolved'
  }
}

const fields = ['inputTokens', 'cacheReadTokens', 'cacheWriteTokens', 'outputTokens'] as const
const fmt = (n: number) => n.toLocaleString('en-US')

type Jump = { index:number; attempt:number; d:TraceDetails }
function summarize(turns: TraceTurn[]) {
  let slow:Jump|undefined
  let slowest=0
  let failure:Jump|undefined
  let quiet:Jump|undefined
  let recorded=0
  const groups = new Map<Bucket, { count: number; latest: number }>()
  const durations: number[] = []
  const samples: {index:number;attempt:number;duration:number;ts:number}[] = []
  const flow = { shown: 0, inserted: 0, edited: 0, sent: 0 }
  const sums = { inputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 0 }
  const present = { ...sums }
  let calls = 0, missing = 0, unknown = 0
  function account(row: StoredRow, index:number, attempt:number) {
    if (row.cached === true) return
    if (row.billingUnknown === true) { unknown++; return }
    if (row.event !== 'model-call') return
    calls++
    const duration = stageTime(row.modelLatencyMs)
    if (duration !== null) {
      durations.push(duration)
      samples.push({index,attempt,duration,ts:requestTime(turns[index]!.attempts[attempt]!) ?? -1})
    }
    const usage = tokenUsage(row.usage)
    // Legacy hosts also return four zeroes when the provider omitted usage.
    if (!Object.values(usage).some(n => n > 0)) { missing++; return }
    if (Object.keys(usage).length !== fields.length) missing++
    for (const key of fields) {
      const value = usage[key]
      if (value !== undefined) { sums[key] += value; present[key]++ }
    }
  }
  turns.forEach(({ attempts }, index) => {
    const seen = new Set<string>()
    const requests = new Set<string>()
    let editedSend = false
    recorded+=attempts.length
    for (const [i,attempt] of attempts.entries()) {
      const d=traceDetails(attempt)
      const name=finalBucket(d.state)
      if (i===attempts.length-1) groups.set(name, { count:(groups.get(name)?.count ?? 0)+1, latest:index })
      if (name==='failed') failure={index,attempt:i,d}
      if (name==='silent' || d.state==='withheld') quiet={index,attempt:i,d}
      if (d.shown) {
        seen.add('impression')
        for (const action of d.linkedActions) {
          if (typeof action.event==='string') seen.add(action.event)
          if (action.event==='send' && action.edited===true) editedSend=true
        }
      }
      let terminal = false
      for (const row of attempt) {
        if (row.event !== 'model-call' && row.event !== 'model-result') continue
        terminal = true
        // An old ledger may omit one or both IDs. Never deduplicate by time,
        // candidate or turn alone: two paid retries can have the same result.
        const ids: string[] = []
        if (typeof row.requestId === 'string' && row.requestId) ids.push('r:' + row.requestId)
        if (typeof row.attemptId === 'string' && row.attemptId) ids.push('a:' + row.attemptId)
        if (ids.some(id => requests.has(id))) continue
        for (const id of ids) requests.add(id)
        account(row,index,i)
        const elapsed=hostTime(d)
        if (row.event==='model-call' && row.cached!==true && row.billingUnknown!==true &&
          name!=='failed' && name!=='cancelled' && elapsed!==null && elapsed>slowest) {
          slowest=elapsed
          slow={index,attempt:i,d}
        }
      }
      if (!terminal && attempt.some(row => row.event === 'model-attempt'
        || (row.event === 'impression' && row.delivery !== 'cached' && row.delivery !== 'reuse' && row.delivery !== 'shared'))) unknown++
    }
    if (seen.has('impression')) flow.shown++
    if (seen.has('accept')) flow.inserted++
    if (seen.has('edit') || editedSend) flow.edited++
    if (seen.has('send')) flow.sent++
  })
  const distribution = (Object.keys(bucketColors) as Bucket[]).flatMap(key => {
    const group = groups.get(key)
    return group ? [{ key, ...group }] : []
  })
  function amount(keys: readonly (typeof fields[number])[]) {
    const sum = keys.reduce((n, key) => n + sums[key], 0)
    if (!Number.isSafeInteger(sum)) return '—'
    if (unknown || keys.some(key => present[key] !== calls)) return sum ? '≥' + fmt(sum) : '—'
    return fmt(sum)
  }
  return {
    recent: samples.sort((a,b)=>a.ts-b.ts).slice(-12),
    latency: timings(durations),
    distribution, flow, calls, missing, unknown, recorded,
    slow, issues:[failure,quiet].filter((j):j is Jump=>!!j && j.d!==slow?.d),
    inputSum:sums.inputTokens+sums.cacheReadTokens+sums.cacheWriteTokens, outputSum:sums.outputTokens,
    total: amount(fields), input: amount(fields.slice(0, 3)), output: amount(['outputTokens']),
    uncached: amount(['inputTokens']), read: amount(['cacheReadTokens']), write: amount(['cacheWriteTokens']),
  }
}

export type SessionView = 'turns' | 'overview'

function Summary({turns,language,onPick}:{
  turns:TraceTurn[];language: Language;onPick:PickAttempt
}) {
  // Summarize only while Overview is open. Switching turns need not walk the archive.
  const s=React.useMemo(()=>summarize(turns),[turns])
  const tr = messages.t(language)
  const {latency,flow}=s
  const stages=[
    [tr('shown'),flow.shown,'var(--blue)'],
    [tr('inserted'),flow.inserted,'var(--ov-aqua)'],
    [tr('edited'),flow.edited,'var(--gold)'],
    [tr('sent'),flow.sent,'var(--mint)'],
  ] as const
  const partial=[
    s.missing && tr('incompleteUsage')+' '+fmt(s.missing),
    s.unknown && tr('unconfirmedBilling')+' '+fmt(s.unknown),
  ].filter(Boolean).join(' · ')
  function jump(j:Jump,kind:'slow'|'issue') {
    const {index,attempt,d}=j
    const turn=turns[index]!.turn
    const duration=hostTime(d)
    const label=turnLabel(turn,language)+(turns[index]!.attempts.length>1?' · #'+(attempt+1):'')
    const source=triggerLabel(d,language)
    const reason=kind==='slow'?tr('slowestValidReply'):caption('outcomes',d.state,language)
    return <button type="button" key={turn+'-'+attempt} data-overview-jump={kind}
      data-jump-turn={turn} data-jump-attempt={attempt} data-tone={kind==='slow'?'gold':tone(d.state)}
      onClick={()=>onPick(index,attempt)}>
      <i/><span>{reason}</span><b>{label}</b>{source && <small>{source}</small>}
      {duration!==null && <time>{ms(duration)}</time>}<span aria-hidden="true">›</span>
    </button>
  }
  const peak = Math.max(1,...s.recent.map(item=>item.duration))
  const timeTitle = latency.count>1 ? tr('hostP50P95') : tr('hostTime')
  return <div className="nt-ov-expanded">
    <div className="nt-session-title">
      <b>{tr('sessionOverview')}</b>
      <small>{fmt(turns.length)}{(turns.length===1 ? tr('turn') : tr('turnsSuffix'))}
        {s.recorded!==turns.length && ' · '+fmt(s.recorded)+tr('records')}</small>
    </div>
    <div className="nt-ov-grid">
      <section className="nt-ov-usage">
        <h4><Mark name="layers"/>{tr('tokenUsage')}
          <small>{tr('modelCalls')} <b>{fmt(s.calls)}</b></small></h4>
        {s.calls || s.unknown ? <>
          <b data-overview-total="">{s.total}</b>
          {!partial && s.total!=='—' && <div className="nt-ov-meter" aria-hidden="true">
            <span style={{flex:s.inputSum}}/><span style={{flex:s.outputSum}}/>
          </div>}
          <div className="nt-row">{(['input','output'] as const).map(k=>
            <span key={k} data-tone={k==='input'?'blue':'violet'}><i/>{k==='input'?tr('input'):tr('output')}
              {s[k]==='—'?' —':k==='input'?<b data-overview-input="">{s.input}</b>:<b data-overview-output="">{s.output}</b>}
            </span>)}</div>
          {!!s.calls && <dl className="nt-ov-cache" aria-label={tr('inputTokenBreakdown')}>
            <div><dt>{tr('uncached')}</dt><dd data-overview-uncached="">{s.uncached}</dd></div>
            <div><dt>{tr('cacheRead')}</dt><dd data-overview-read="">{s.read}</dd></div>
            <div><dt>{tr('cacheWrite')}</dt><dd data-overview-write="">{s.write}</dd></div>
          </dl>}
          {partial && <p className="nt-ov-incomplete" title={tr('onlyKnownCountsAreIncluded')}>{partial}</p>}
        </> : <div className="nt-ov-idle"><b data-overview-total="">0</b> Token · {tr('noNewModelCalls')}</div>}
      </section>
      <section className="nt-ov-duration">
        <h4><Mark name="time"/>{timeTitle}
          {latency.count>0 && <small>{fmt(latency.count)}{(latency.count===1 ? tr('sample') : tr('samples'))}</small>}</h4>
        <b data-overview-latency="">{latency.count>1 && <>{fmt(latency.p50!)}<span> / </span></>}
          {latency.p95===null?'—':<>{fmt(latency.p95)}<small> ms</small></>}</b>
        {s.recent.length>1 && <div className="nt-ov-samples">
          <small>{tr('lastCount', { count: s.recent.length })}</small>
          <div>{s.recent.map(({index,attempt,duration})=>{
            const item=turns[index]!
            const label=turnLabel(item.turn,language)+(item.attempts.length>1?' · #'+(attempt+1):'')+' · '+ms(duration)
            return <button type="button" key={item.turn+'-'+attempt} data-overview-sample={item.turn}
              aria-label={label} title={label} onClick={()=>onPick(index,attempt)}>
              <span style={{height:duration/peak*100+'%'}}/>
            </button>
          })}</div>
        </div>}
      </section>
      {!!flow.shown && <section>
        <h4><Mark name="show"/>{tr('suggestionUse')}<small>{tr('distinctTurns')}</small></h4>
        <div className="nt-ov-flow">{stages.map(([name,n,color])=>
          <div key={name}><b>{fmt(n)}</b>{name}<div><span style={{width:100*n/flow.shown+'%',background:color}}/></div></div>)}</div>
      </section>}
      <section>
        <h4><Mark name="ring"/>{tr('finalStatusByTurn')}</h4>
        <div className="nt-ov-meter nt-ov-status" aria-hidden="true">
          {s.distribution.map(({key,count})=><span key={key} style={{flex:count,background:bucketColors[key]}}/>)}
        </div>
        <div className="nt-ov-key">{s.distribution.map(({key,count,latest})=>{
          const label=buckets[key][language]
          const target=turnLabel(turns[latest]!.turn,language)
          const hint=label+' · '+count+' ('+Math.round(100*count/turns.length)+'%) · '+tr('goTo')+target
          return <button type="button" key={key} data-overview-state={key} title={hint} aria-label={hint}
            onClick={()=>onPick(latest)}><i style={{background:bucketColors[key]}}/>{label}<b>{fmt(count)}</b></button>
        })}</div>
      </section>
    </div>
    {(s.slow || !!s.issues.length) && s.recorded>1 && <section className="nt-ov-jumps">
      <h4><Mark name="trigger"/>{tr('quickLinks')}</h4>
      {s.slow && jump(s.slow,'slow')}{s.issues.map(j=>jump(j,'issue'))}
    </section>}
  </div>
}

export function TraceOverview({turns,language,mode,setMode,onPick,settingsButton,children}:{
  turns:TraceTurn[]; language: Language; mode:SessionView; setMode:(next:SessionView)=>void; onPick:PickAttempt
  settingsButton:React.ReactNode; children:React.ReactNode
}) {
  const tr = messages.t(language)
  const id=React.useId()
  const tabs=React.useRef<HTMLDivElement>(null)
  const overview=mode==='overview'
  function activate(next:SessionView) {
    setMode(next)
    tabs.current?.querySelector<HTMLButtonElement>('[data-home-tab="'+next+'"]')?.focus({preventScroll:true})
  }
  const pick:PickAttempt=(index,attempt)=>{activate('turns');onPick(index,attempt)}
  return <section className="nt-overview" onKeyDown={e=>{
    if (overview && e.key==='Escape' && !e.nativeEvent.isComposing) {e.stopPropagation();activate('turns')}
  }}>
    <header className="nt-ov-head">
      <div className="nt-home-tabs" role="tablist" aria-label={PLUGIN_NAME} ref={tabs} onKeyDown={e=>{
        if (e.altKey || e.ctrlKey || e.metaKey || e.nativeEvent.isComposing) return
        const next=e.key==='Home'?'turns':e.key==='End'?'overview':
          e.key==='ArrowLeft'||e.key==='ArrowRight' ? overview?'turns':'overview' : null
        if (next) {e.preventDefault();e.stopPropagation();activate(next)}
      }}>
        {(['turns','overview'] as const).map(page=>
          <button type="button" key={page} role="tab" id={id+'-tab-'+page}
            data-home-tab={page} data-overview-details={page==='overview'?'':undefined}
            aria-controls={id+'-'+page} aria-selected={mode===page} tabIndex={mode===page?0:-1}
            onClick={()=>activate(page)}>
            <Mark name={page==='turns'?'chat':'chart'} size={15}/>
            {page==='turns'?tr('turns'):tr('overview')}
          </button>)}
      </div>
      <div className="nt-ov-actions">{settingsButton}</div>
    </header>
    <div className="nt-turns-page" role="tabpanel" id={id+'-turns'} aria-labelledby={id+'-tab-turns'} hidden={overview}>
      {children}
    </div>
    <div className={overview?'nt-session-pane':undefined} role="tabpanel" id={id+'-overview'}
      aria-labelledby={id+'-tab-overview'} hidden={!overview}>
      {overview && (turns.length ? <Summary {...{turns,language}} onPick={pick}/> :
        <div className="nt-empty"><b>{tr('noLocalRecords')}</b></div>)}
    </div>
  </section>
}
