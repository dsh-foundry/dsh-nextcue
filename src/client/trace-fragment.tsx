import * as React from 'react'
import type { Piece } from './trace-prompt.js'
import type { OpenPrompt } from './prompt-inspector.js'
import { context as messages } from './catalogs.js'
import type { Language } from './messages.js'

// Keep each row's disclosure choice while leaving long, inactive source
// bodies out of the DOM. Structured fields keep their human-readable summary.
export function FragmentRow({role,part,label,preview,body,links,open,language,description,active=true}: {
  role:string;part:Piece;label?:string;preview:React.ReactNode;body:React.ReactNode
  links?:React.ReactNode;open:OpenPrompt;language: Language;description?:string;active?:boolean
}) {
  const tr = messages.t(language)
  const [showText,setShowText]=React.useState(!!part.role || part.source==='rules' || part.source==='policy')
  const expanded=active && showText
  const id=React.useId()
  const message=!!part.role || !!part.task
  const locate=tr('locateInPrompt')+' · '+(label || role)
  return <div className="nt-fragment">
    <div className="nt-fragment-line">
      <button type="button" id={id+'-head'} data-role-preview={role} data-input-source={message?part.key:undefined}
        aria-expanded={expanded} aria-controls={expanded?id:undefined} onClick={()=>setShowText(value=>!value)}>
        <span className="nt-fragment-head">
          <code title={description} lang="en">{role}</code>
          {label && <span className="nt-fragment-label">{label}</span>}
        </span>
        {!expanded && <bdi dir="auto">{preview}</bdi>}
      </button>
      <button type="button" data-input-locate={part.key} title={locate} aria-label={locate}
        onClick={()=>open({message:part.message,start:part.start})}>↗</button>
    </div>
    {expanded && <div id={id} role="group" aria-labelledby={id+'-head'} data-role-full={role}
      data-input-message={message?part.key:undefined} dir="auto">{body}</div>}
    {links}
  </div>
}

export function snippet(value:string) {
  const text=value.trim()
  const first=text.split(/[\n\r]/u,1)[0] ?? ''
  const chars=Array.from(first)
  return chars.slice(0,80).join('')+(chars.length>80 || first.length<text.length?'…':'')
}
