import type { DecisionTrace } from '../host/decision-trace.js'
import { signalLabels, variantLabels, traceBuild } from './trace-branch-labels.js'
import { getExample } from './trace-examples.js'
import { estimatedSize } from './trace-tokens.js'
import { INTENT_LABELS, MODEL_ERRORS, traceInput } from './ledger.js'
import { stageTime, type StoredRow } from './ledger-stats.js'
import { caption, hasCaption, tone } from './trace-labels.js'
import { elapsed, feedbackState, traceDetails, type TraceDetails } from './trace.js'
import { isRecord, rejectionCounts } from './store.js'
import { timeline as messages } from './catalogs.js'
import type { Language } from './messages.js'

export const fmt = (n: number | null) => n === null ? '—' : n.toLocaleString('en-US')
export const ms = (n: number | null) => n === null ? '—' : fmt(n) + ' ms'

export function clock(value: unknown, precise = true) {
  const at = stageTime(value)
  if (at === null || at > 8640000000000000) return '—'
  const date = new Date(at)
  return date.toTimeString().slice(0,8) + (precise ? '.' + String(date.getMilliseconds()).padStart(3,'0') : '')
}

export function localDateTime(value: unknown) {
  const at = stageTime(value), time = clock(at,false)
  if (at === null || time === '—') return '—'
  const date = new Date(at)
  return [date.getMonth()+1,date.getDate()].map(v => String(v).padStart(2,'0')).join('/') + ' ' + time
}

export function hostTime(d: TraceDetails, key: 'modelLatencyMs'|'firstTextMs'|'firstCandidateMs' = 'modelLatencyMs') {
  return !d.cached && d.call?.event === 'model-call' && !d.call.billingUnknown ? stageTime(d.call[key]) : null
}

export function cost(d: TraceDetails) {
  return d.total ?? (!d.call?.billingUnknown && (d.cached || d.localGate || hasCaption('gates',d.reason)) ? 0 : null)
}

export function contextMode(row: StoredRow | undefined, language: Language) {
  return caption('contextModes',row?.contextMode,language)
}

export const stageIcons = {
  entry: 'M13 2 4 14h7l-1 8 10-13h-8z',
  request: 'M4 7h15m-5-5 5 5-5 5m6 5H5m5-5-5 5 5 5',
  input: 'M3 7l9-4 9 4-9 4z M3 12l9 4 9-4 M3 17l9 4 9-4',
  prompt: 'M7 6H5L2 12l3 6h2M17 6h2l3 6-3 6h-2M14 4l-4 16',
  model: 'M2 12h5l3-9 4 18 3-9h5',
  checks: 'M12 2 4 5v6c0 5 4 9 8 11 4-2 8-6 8-11V5z M8 11l3 3 5-5',
  rank: 'M4 5h10M4 11h7M4 17h4M18 5v14m-4-4 4 4 4-4',
  display: 'M4 4h16v12H9l-5 4z M8 8h8 M8 12h5',
  action: 'M5 6h9a6 6 0 1 1 0 12H9 M9 2 5 6l4 4',
} as const
export type Stage = keyof typeof stageIcons
export type TraceEvent = {
  stage: Stage
  row: StoredRow
  title: string
  summary: string
  color: string
  batch?: StoredRow[]
  // These records describe what was inside the response. They do not have
  // a client start/end time of their own.
  derived?: boolean
  waiting?: boolean
}

export function position(row: StoredRow) {
  const n = stageTime(row.position)
  return n !== null && n <= 2 ? '#' + (n + 1) : '—'
}

export function rankOf(row: StoredRow) {
  const n = stageTime(row.validatedRank)
  return n && n <= 3 ? '#' + n : '—'
}

export function matchedRole(row: StoredRow, language: Language) {
  return caption('matchedRoles',row.matchedRole,language)
}

export function clickState(row: StoredRow, language: Language) {
  return caption('clickStates',row.clickState,language)
}

export function gateLabel(row: StoredRow, language: Language) {
  const tr = messages.t(language)
  const label = caption('gates',row.gateReason,language)
  if (label !== '—') return label
  return row.modelEligible === true ? tr('modelEligible')
    : row.modelEligible === false ? tr('ineligible') : '—'
}

// The order in storage is the event order, even when two records have the
// same clock reading. Never interpolate a time for a logical substep.
export function traceEvents(rows: StoredRow[], d: TraceDetails, language: Language, pending: boolean, trace: DecisionTrace | undefined) {
  const tr = messages.t(language)
  const events: TraceEvent[] = []
  const groups = new Map<string, StoredRow[]>()
  for (const row of d.views) {
    if (typeof row.slateId !== 'string' || !row.slateId) continue
    const batch = groups.get(row.slateId)
    if (batch) batch.push(row)
    else groups.set(row.slateId, [row])
  }
  const views = new Set(d.views), actions = new Set(d.actions)
  for (const row of rows) {
    if (row === d.entry) {
      events.push({ stage:'entry', row, title:tr('autoCheck'), summary:gateLabel(row,language),
        color:row.gateReason ? 'dim' : 'blue' })
    } else if (row.event === 'manual-request') {
      const state = clickState(row,language)
      events.push({ stage:'entry', row, title:tr('manualTrigger'), color:'blue',
        summary:state === '—' ? tr('nextcueClicked') : state })
    } else if (row === d.attempt) {
      events.push({ stage:'request', row, title:tr('requestStarted'), color:'blue',
        summary:d.localGate ? tr('localCheck') : contextMode(row,language) })
    } else if (row === d.call) {
      const facts = traceInput(row.inputSummary)
      if (!d.cached && !d.localGate && facts) {
        const user = fmt(facts.userTurns), assistant = fmt(facts.assistantTurns)
        events.push({ stage:'input', row, derived:true, title:tr('context'), color:facts.truncated ? 'gold' : 'blue',
          summary:tr('messageCounts', { user, assistant })
            + (facts.truncated ? tr('clippedSuffix') : '') })
      }
      if (trace && !d.localGate) {
        events.push({ stage:'prompt', row, derived:true, title:tr('promptStage')+' v2', color:'violet',
          summary:[variantLabels[trace.prompt.variant][language],...trace.prompt.signals.map(k=>signalLabels[k][language])].join(' · ') })
      }
      const result = d.outcome ?? 'unknown'
      const assessment = caption('assessments',row.assessment,language)
      events.push({ stage:'model', row, title:d.cached ? tr('cacheHit')
        : d.localGate ? tr('localWait')
        : row.event === 'model-call' ? tr('response') : tr('result'),
        summary:assessment !== '—' && (result==='accepted'||result==='abstained') ? assessment : caption('outcomes',result,language),
        color:trace && result==='accepted' ? 'violet' : tone(result) })
      if (!d.cached && (result === 'accepted' || result === 'invalid' || Object.keys(rejectionCounts(row.rejections)).length)) {
        const rejected = Object.values(rejectionCounts(row.rejections)).reduce((sum,v) => sum + v, 0)
        events.push({ stage:'checks', row, derived:true, title:tr('validation'),
          summary: d.count === null && !rejected ? caption('outcomes',result,language)
            : tr('countValid', { count: fmt(d.count) }) + (rejected ? tr('rejectedFlags', { rejected }) : ''),
          color:rejected || result === 'invalid' ? 'gold' : 'mint' })
      }
      if (trace?.ranking) {
        const ranked = trace.frames.flatMap(frame=>frame.slots).filter(s=>s.final)
        const first = ranked.find(s=>s.final===1)
        const promoted = first?.rank && first.rank!==1 ? '#'+first.rank+' → #1' : null
        events.push({stage:'rank',row,derived:true,title:tr('ranking'),
          summary:promoted ? promoted+' · '+tr('reordered')
            : caption('order',row.selection,language)+' · '+tr('countRanked', { count: ranked.length }),
          color:row.selection==='withheld' ? 'gold' : 'blue'})
      }
    } else if (views.has(row)) {
      const batch = typeof row.slateId === 'string' && groups.get(row.slateId) || [row]
      if (batch[0] !== row) continue
      const first = batch.find(view=>view.position===0)
      const example = first && getExample(first)
      const label = example ? estimatedSize(example.text) : ''
      const summary = [tr('countShown', { count: batch.length }),
        label && batch.length > 1 ? tr('first') + label : label].filter(Boolean).join(' · ')
      events.push({ stage:'display', row, batch, title:row.trigger === 'manual' ? tr('pickerDisplay')
        : row.trigger === 'auto' ? tr('inlineDisplay') : tr('display'), color:'blue', summary })
    } else if (actions.has(row)) {
      const state = feedbackState(row)
      events.push({ stage:'action', row, title:caption('outcomes',state,language), color:tone(state),
        summary:position(row) === '—' ? tr('feedback') : tr('draft') + position(row) })
    }
  }
  if (pending && d.attempt) events.push({ stage:'model', row:d.attempt, waiting:true,
    title:tr('waiting'), color:'blue', summary:tr('inProgress') })
  return events
}

export function eventTime(event: TraceEvent, source: unknown, absolute: boolean, language: Language) {
  const tr = messages.t(language)
  if (event.derived) return tr('inResult')
  if (event.waiting) return '…'
  const at = event.row.ts
  if (absolute) return clock(at)
  const delta = elapsed(at, source), before = elapsed(source, at)
  return delta !== null ? '+' + ms(delta) : before !== null ? '−' + ms(before) : '—'
}

// One client clock, from the chosen origin to the last timed event.
// Earlier checks, the host's own clocks and inferred substeps have no span.
export function clientSpans(events: TraceEvent[], source: unknown) {
  const start = stageTime(source)
  if (start === null) return null
  let cursor = 0
  const spans = new Map<TraceEvent,{ start:number; duration:number }>()
  for (const item of events) {
    if (item.derived || item.waiting) continue
    const end = elapsed(item.row.ts,start)
    if (end === null && !spans.size && elapsed(start,item.row.ts) !== null) continue
    if (end === null || end < cursor) return null
    spans.set(item,{ start:cursor, duration:end-cursor })
    cursor = end
  }
  return cursor ? { spans, total:cursor } : null
}

// Project a small, typed diagnostic view. Do not dump a StoredRow or copy
// arbitrary keys from storage, even for the expandable developer readout.
export function eventFields(event: TraceEvent) {
  const fields: [string,string][] = []
  const row = event.row
  function scalar(name: string, value: unknown) {
    if (typeof value === 'boolean' || stageTime(value) !== null) fields.push([name,String(value)])
  }
  function label(group: Parameters<typeof caption>[0], name: string, value: unknown) {
    if (hasCaption(group,value)) fields.push([name,value])
  }
  function mode() {
    if (hasCaption('contextModes',row.contextMode)) fields.push(['contextMode',row.contextMode])
  }
  if (!event.derived && !event.waiting) scalar('ts',row.ts)
  if (row.trigger === 'manual' || row.trigger === 'auto') fields.push(['trigger',row.trigger])
  switch (event.stage) {
    case 'entry': {
      scalar('endedAt',row.endedAt)
      scalar('eligible',row.eligible)
      scalar('modelEligible',row.modelEligible)
      label('gates','gateReason',row.gateReason)
      label('postures','posture',row.posture)
      const state = row.conditions
      if (isRecord(state)) for (const key of ['automatic','firstOnly','foreground','inputBusy','running','fatigued','ready']) {
        if (typeof state[key] === 'boolean') scalar('conditions.' + key,state[key])
      }
      if (hasCaption('clickStates',row.clickState)) fields.push(['clickState',row.clickState])
      break
    }
    case 'request':
      mode()
      scalar('estimatedTokens',row.estimatedTokens)
      break
    case 'input': {
      mode()
      const facts = traceInput(row.inputSummary)
      if (facts) for (const [key,value] of Object.entries(facts)) fields.push([key,String(value)])
      break
    }
    case 'prompt': {
      const build = traceBuild(row.build)
      if (build!=='—') fields.push(['build',build])
      mode()
      break
    }
    case 'rank':
      scalar('validatedCount',row.validatedCount)
      label('order','selection',row.selection)
      break
    case 'model':
      if (event.waiting) break
      label('outcomes','modelOutcome',row.modelOutcome)
      label('assessments','assessment',row.assessment)
      label('scopes','actionScope',row.actionScope)
      if (typeof row.error === 'string' && MODEL_ERRORS.has(row.error)) fields.push(['error',row.error])
      scalar('cached',row.cached)
      scalar('billingUnknown',row.billingUnknown)
      if (row.event === 'model-call' && !row.cached && !row.billingUnknown) {
        for (const key of ['modelLatencyMs','prepareMs','firstTextMs','firstCandidateMs'] as const) scalar(key,row[key])
        const usage = traceDetails([row]).usage
        for (const [key,value] of Object.entries(usage)) scalar('usage.' + key, value)
      }
      break
    case 'checks':
      scalar('validatedCount',row.validatedCount)
      label('order','selection',row.selection)
      label('issues','evidenceIssue',row.evidenceIssue)
      for (const [key,value] of Object.entries(rejectionCounts(row.rejections))) scalar('rejections.' + key,value)
      break
    case 'display':
      label('deliveries','delivery',row.delivery)
      scalar('firstDisplayMs',row.firstDisplayMs)
      scalar('turnDisplayMs',row.turnDisplayMs)
      for (const [i,view] of (event.batch ?? []).entries()) {
        for (const key of ['position','validatedRank'] as const) scalar('shown[' + i + '].' + key,view[key])
        if (typeof view.intent === 'string' && Object.hasOwn(INTENT_LABELS,view.intent)) fields.push(['shown[' + i + '].intent',view.intent])
        if (hasCaption('matchedRoles',view.matchedRole)) fields.push(['shown[' + i + '].matchedRole',view.matchedRole])
      }
      break
    case 'action':
      scalar('position',row.position)
      scalar('edited',row.edited)
      break
  }
  return fields
}
