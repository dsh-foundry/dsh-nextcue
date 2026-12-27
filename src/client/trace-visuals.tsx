import * as React from 'react'
import type { DirectionSlot } from '../host/decision-trace.js'
import { decision as messages } from './catalogs.js'
import type { Language } from './messages.js'

// Layout rules may hide a prefix in a narrow pane. Keep one accessible label
// and leave translations without a removable prefix intact.
export function CompactLabel({ full, short, className }: { full: string; short: string; className?: string }) {
  if (full === short || !full.endsWith(short)) return <>{full}</>
  return <><span className={className}>{full.slice(0, -short.length)}</span>{short}</>
}

// The same marks identify a branch in the fork, the merge and the inspector.
// Every decision also has a word label. Colour alone never encodes an outcome.
const paths = {
  down:'M5 9l7 7 7-7',
  request:'M5 3h10l4 4v14H5zM14 3v5h5M9 12h6M9 16h4',
  chart:'M4 20V4M4 20h17M9 15v-4M14 15V5M19 15V8',
  close:'M6 6l12 12M18 6 6 18',
  layers:'M3 7 12 3l9 4-9 4zM3 12l9 4 9-4M3 17l9 4 9-4',
  reply:'M4 4h16v13H9l-5 4zM8 9h8M8 12.5h5',
  trigger:'M13 2 4 14h7l-1 8 10-13h-8z',
  chat:'M4 4h12v10H9l-5 4zM19 8h2v13l-5-4h-5M8 8h4',
  fork:'M12 7V12M5 16v-2a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v2M14.5 5a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0ZM7.5 19a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0ZM21.5 19a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0Z',
  filter:'M3 5h18l-7 8v5l-4 2v-7z',
  display:'M3 4h18v13H3zM12 17v4M7 21h10M7 9h10M7 12h6',
  wait:'M6 3h12M6 21h12M7 3v4l10 10v4M17 3v4L7 17v4',
  pause:'M8 5v14M16 5v14',
  pass:'M5 12l5 5L20 6',
  block:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM6 6l12 12',
  skip:'M5 5l10 7-10 7zM19 5v14',
  back:'M3 10h12a6 6 0 0 1 0 12h-5M9 4l-6 6 6 6',
  show:'M2 12s4-7 10-7 10 7 10 7-4 7-10 7-10-7-10-7ZM15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0Z',
  hide:'M3 3l18 18M5 7q-2 2-3 5s4 7 10 7l4-1M9 5l3-.5c6 0 10 7.5 10 7.5l-3 4M10 10a3 3 0 0 0 4 4',
  send:'M3 4l18 8-18 8 3-8zM6 12h15',
  edit:'M3 21l5-1L21 7l-4-4L4 16zM14 6l4 4',
  insert:'M4 12h11m-5-5 5 5-5 5M19 4v16',
  order:'M4 6h9M4 12h6M4 18h4M18 5v14m-4-4 4 4 4-4',
  swap:'M3 6h3c5 0 7 12 12 12h3m-4-4 4 4-4 4M3 18h3q2 0 4-3m4-6q2-3 4-3h3m-4-4 4 4-4 4',
  ring:'M12 3a9 9 0 1 1-9 9M4 8l.5-1M7 4.5l1-.5',
  time:'M12 2a10 10 0 1 0 .01 0 M12 6v6l4 2',
  unknown:'M9 8a3.2 3.2 0 1 1 5 2.6L12 13v1M12 18h.01M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0Z',
  cite:'M4 16h6V9H4v7q0 4 4 4M14 16h6V9h-6v7q0 4 4 4',
  history:'M3 4v6h6M3 10a9 9 0 1 1 2 8M12 7v5l3 2',
  memory:'M6 4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v17l-6-4-6 4ZM9 8h6M9 12h4',
  profile:'M16 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM4 21a8 6 0 0 1 16 0',
} as const
export type MarkName=keyof typeof paths
export function Mark({name,size=14}:{name:MarkName;size?:number}) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true"
    stroke="currentColor" strokeWidth={name==='pass'?2.6:1.85} strokeLinecap="round" strokeLinejoin="round">
    <path d={paths[name]}/>
  </svg>
}

export function stopMark(slot:DirectionSlot):MarkName {
  return slot.stop==='retracted' ? 'back' : slot.stop==='frame' || slot.reject ? 'block' : 'skip'
}

export function outcomeMark(state:string):MarkName {
  switch(state) {
    case 'accept': return 'insert'
    case 'send':case 'verbatim':case 'edited-send':return 'send'
    case 'edit':return 'edit'
    case 'undo':return 'back'
    case 'dismiss':case 'type-through':return 'skip'
    case 'shown':return 'show'
    case 'invalid':case 'error':case 'insert-failed':case 'submit-failed':return 'block'
    case 'pending':case 'local-wait':return 'wait'
    case 'withheld':return 'hide'
    case 'cancelled':case 'skipped':return 'skip'
    case 'abstained':return 'pause'
    case 'timeout':return 'time'
    case 'accepted':return 'pass'
    default:return 'unknown'
  }
}

export function scoreText(score:number) {
  return Number(score.toFixed(2))===score ? score.toFixed(2) : String(score)
}

// Move the decimal point of the recorded number. Multiplying 0.29 directly
// would print 28.999999999999996. Never round the detailed comparison.
export function scorePoints(score:number) {
  const [value,exponent='0']=String(score).split('e')
  return String(Number(value+'e'+(Number(exponent)+2)))
}

// Only the presentation scale changes. Keep extra precision for a contested
// cutoff. A 0.59999 rejection must never look like a passing 60.
export function points(score:number,threshold:number|undefined):string {
  const rounded=Math.round(score*1000)/10
  if (threshold!==undefined && score<threshold && rounded>=Math.round(threshold*1000)/10)
    return '<'+Math.ceil(Number(scorePoints(threshold))*10)/10
  if (rounded===100 && score<1) return '<100'
  if (rounded===0 && score>0) return '>0'
  return String(rounded)
}

export function ScoreRing({score,threshold,low,language,unchecked=false,gauge=false,measured=false}:{
  gauge?:boolean; measured?:boolean
  unchecked?:boolean
  score:number | undefined; threshold:number | undefined; low:boolean; language: Language
}) {
  const tr = messages.t(language)
  const valid=score!==undefined && score>=0 && score<=1
  const label=valid ? points(score,threshold) : score===undefined ? '—' : '!'
  const text=score===undefined ? tr('scoreUnavailable') :
    tr('modelScore')+scoreText(score)+(valid?'':tr('outOfRange'))+
    (threshold!==undefined ? tr('cutoffSeparator')+scoreText(threshold) : '')
  const spoken=valid ? tr('modelScoreLabelOutOf100', { label }) : text
  const limit=gauge && measured && valid && threshold!==undefined && threshold>=0 && threshold<=1 ? threshold : undefined
  return <span className="nt-score-ring" data-gauge={gauge} data-score={score} data-low={low} data-valid={valid}
    role="img" data-unchecked={unchecked}
    aria-label={spoken+(unchecked ? tr('notCheckedIndividually') : '')}
    title={text+(unchecked ? tr('notCheckedIndividuallySuffix') : '')}>
    <svg width="36" height={gauge?20:36} viewBox={gauge?'0 0 36 20':'0 0 36 36'} fill="none" aria-hidden="true" strokeWidth={gauge?2.2:2.6}>
      <circle cx="18" cy="18" r="15.6" stroke={gauge?'var(--rim)':'var(--edge)'} pathLength="100" style={gauge?{strokeDasharray:'50 50'}:undefined}
        transform={gauge?'rotate(180 18 18)':undefined}/>
      {valid && score>0 && <circle cx="18" cy="18" r="15.6" pathLength="100" stroke="currentColor"
        strokeDasharray={score*(gauge?50:100)+' 100'} transform={gauge?'rotate(180 18 18)':'rotate(-90 18 18)'}/>}
      {limit!==undefined && <path data-gauge-cutoff={limit} d="M.4 18h5.1" strokeWidth=".85" stroke="var(--fg)"
        transform={'rotate('+(limit*180)+' 18 18)'}/>}
    </svg>
    <span data-digits={label.length}>{label}</span>
  </span>
}

export function ScoreKey({language,threshold,compact=false}:{language: Language;threshold:number|undefined;compact?:boolean}) {
  const tr = messages.t(language)
  return <span className="nt-score-key" data-compact={compact} title={tr('modelScoreHint')}>
    <span><Mark name="ring"/>{tr('modelScoreLabel')}{!compact && <small>/ 100</small>}</span>
    {threshold!==undefined && <span data-cutoff={threshold}>
      {tr('cutoffScore', { score: scorePoints(threshold) })}</span>}
  </span>
}
