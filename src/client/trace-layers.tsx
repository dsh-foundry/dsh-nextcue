import * as React from 'react'
import { promptTokens, tokenLabel } from './trace-tokens.js'
import { sourceFor, type Piece, type Snapshot } from './trace-prompt.js'
import { context as messages } from './catalogs.js'
import type { Language } from './messages.js'

export const LAYER_KEYS=['rules','history','current','plan','personal','execution','trajectory','policy'] as const
export type Layer=typeof LAYER_KEYS[number]
const names = messages.group('layers')
type Bucket={key:Layer; size:number; parts:Piece[]}
type Composition={total:number; estimated:boolean; rows:Bucket[]; system:boolean}

function titleOf(key:Layer,system:boolean,language: Language) {
  const tr = messages.t(language)
  // Old and dialogue-prefix requests carry their instructions in a user message.
  if (key==='rules' && !system) return tr('instructions')
  return names[key][language]
}

function layerOf(p:Piece,system:boolean):Layer {
  const source=sourceFor(p,system)
  switch (source) {
    case 'current': case 'history': case 'rules': case 'trajectory': case 'policy':return source
    case 'memory': case 'profile':return 'personal'
    case 'facts':return 'execution'
    default:return 'plan'
  }
}

// The source offsets still address the original JSON. Only display weights
// use the token partition shared with the full prompt inspector.
export function layerBreakdown(parts:Piece[],snapshot?:Snapshot,measured?:number):Composition|undefined {
  if (!parts.length || !snapshot?.messages.length) return
  const {sizes,total,estimated}=promptTokens(snapshot,parts,measured)
  if (sizes.size!==parts.length || !total) return
  const system=snapshot.messages[0]?.role==='system'
  const rows:Bucket[]=LAYER_KEYS.map(key=>({key,size:0,parts:[]}))
  for (const part of parts) {
    const row=rows[LAYER_KEYS.indexOf(layerOf(part,system))]!
    row.parts.push(part)
    row.size+=sizes.get(part)!
  }
  if (rows.reduce((n,r)=>n+r.size,0)!==total) return
  return {rows,total,estimated,system}
}

const fmt=(n:number)=>n.toLocaleString('en-US')
function percent(n:number,total:number) {
  const fraction=100*n/total
  if (!n || !total) return '—'
  if (n===total) return '100%'
  return fraction<.1?'<0.1%':fraction>99.9?'>99.9%':fraction.toFixed(1)+'%'
}

export function LayerStrip({layers,language}:{layers:Composition|undefined;language: Language}) {
  const tr = messages.t(language)
  if (!layers) return null
  const {total,rows,estimated}=layers
  return <span className="nt-input-ratio" data-input-tokens={total} data-estimated={estimated} data-language={language}>
    <span className="nt-prompt-pie" title={tr('prompt')+' · '+tokenLabel(total,estimated)}>
      <svg viewBox="0 0 100 100" aria-hidden="true" fill="none" strokeWidth="11">
        <g transform="rotate(-90 50 50)">
          {rows.map(({key,size},i)=>size>0 && <circle key={key} data-layer-bar={key} data-ink={key}
            cx="50" cy="50" r="44" pathLength={total} stroke="var(--ink)"
            strokeDasharray={size+' '+total} strokeDashoffset={-rows.slice(0,i).reduce((sum,r)=>sum+r.size,0)}/>)}
        </g>
      </svg>
      <span><strong data-long={total>=(estimated?1000:10000)}>{estimated && '≈'}{fmt(total)}</strong>
        <span><span>{tr('input')}</span> {tr('tokens')}</span>
      </span>
    </span>
    <span className="nt-prompt-key">
      {rows.map(({key,size,parts})=>{
        const title=titleOf(key,layers.system,language)
        const share=percent(size,total)
        const caption=title+' · '+(parts.length ? tokenLabel(size,true)+' · '+share+tr('ofInput') : tr('notSent'))
        return <span key={key} data-input-layer={key} data-input-size={size} data-empty={!parts.length} data-ink={key} title={caption}>
          <span>{title}</span>
          <strong>{parts.length ? '≈'+fmt(size) : '—'}</strong><small data-input-share={key}>{share}</small>
        </span>
      })}
    </span>
  </span>
}

type ChartProps={
  layers:Composition; language: Language; active:Layer|undefined; select:(k:Layer)=>void
  cacheReadTokens:number|undefined
  children:(key:Layer,parts:Piece[])=>React.ReactNode
  open:()=>void
}

export function LayerChart({layers,language,active,select,children,open,cacheReadTokens}:ChartProps) {
  const {rows,total,estimated}=layers
  const id=React.useId()
  const chart=React.useRef<HTMLDivElement>(null)
  React.useLayoutEffect(()=>{
    if (!active) return
    const row=chart.current?.querySelector<HTMLElement>('[data-layer][aria-expanded=true]')
    const pane=row?.closest<HTMLElement>('.nt-scene-body')
    if (!row || !pane) return
    const top=row.getBoundingClientRect().top-pane.getBoundingClientRect().top
    if (top<0 || top+100>pane.clientHeight) pane.scrollTop+=top-8
  },[active])
  const tr = messages.t(language)
  const basis=estimated ? tr('estimatedFromMessages')
    : tr('reportedInputHint')
  // The provider reports reads for the entire input, never for an individual
  // slice. Keep the receipt separate from estimated layer sizes.
  const read=!estimated && cacheReadTokens!==undefined && Number.isSafeInteger(cacheReadTokens)
    && cacheReadTokens>=0 && cacheReadTokens<=total ? cacheReadTokens : undefined
  return <div ref={chart} className="nt-composition" data-context-tokens={total} data-estimated={estimated} data-focused-layer={active}>
    <div className="nt-row nt-composition-head">
      <span title={basis}><strong>{estimated && '≈'}{fmt(total)}</strong> Token</span>
      {read!==undefined && <span data-cache-read={read} title={tr('cacheReadHint')}>
        {tr('cacheRead')} <b>{fmt(read)}</b>{read>0 && ' · '+percent(read,total)}
      </span>}
      <button type="button" className="nt-link" data-request-prompt="" onClick={open}>{tr('fullPrompt')} ↗</button>
    </div>
    <div className="nt-layer-grid">
      <div className="nt-layer-bar" aria-hidden="true">
        {rows.map(({key,size})=>size>0 && <span key={key} data-content-share={key} data-ink={key}
          style={{width:100*size/total+'%'}}/>)}
      </div>
      <div className="nt-layer-legend">
        {rows.map(({key,size,parts})=>{
          const title=titleOf(key,layers.system,language)
          const share=percent(size,total)
          const empty=!parts.length
          const caption=title+' · '+(empty ? tr('notSent') : tokenLabel(size,true)+' · '+share)
          const selected=active===key
          return <div className="nt-layer" data-ink={key} data-empty={empty} key={key}>
            <button type="button" data-layer={key} data-tokens={size} aria-controls={id+key}
              aria-expanded={selected} onClick={()=>select(key)} aria-label={caption} title={caption}>
              <span className="nt-layer-label">{title}</span>
              {empty ? <small>{tr('notSent')}</small> : <><b>≈{fmt(size)}</b><small>{share}</small></>}
            </button>
            <div id={id+key} data-source-layer={key} hidden={!selected}>
              {children(key,parts)}
            </div>
          </div>
        })}
      </div>
    </div>
  </div>
}
