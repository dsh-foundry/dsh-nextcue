import * as React from 'react'

// Move only the intended text pane. scrollIntoView would also move the
// surrounding workflow, the split inspector or the Harness conversation.
export function centerText(box:HTMLElement, target:Element) {
  if (!box.clientHeight || box.scrollHeight<=box.clientHeight) return
  const rect=target.getBoundingClientRect()
  const top=box.getBoundingClientRect().top+box.clientTop
  box.scrollTop+=rect.top-top-Math.max(0,(box.clientHeight-rect.height)/2)
}

// Each new record starts at its evidence (or at the top). Ordinary parent
// renders and manually scrolling the text must not pull it back into place.
export function useTextAnchor<T extends HTMLElement>(selector:string, identity:unknown) {
  const ref=React.useRef<T>(null)
  React.useLayoutEffect(()=>{
    const box=ref.current
    if (!box) return
    const align=()=>{
      const target=box.querySelector('[data-reader-match]') ?? box.querySelector(selector)
      if (target) centerText(box,target)
    }
    box.scrollTop=0
    align()
    if (typeof ResizeObserver==='undefined') return
    const observer=new ResizeObserver(align)
    observer.observe(box)
    return ()=>observer.disconnect()
  },[selector,identity])
  return ref
}
