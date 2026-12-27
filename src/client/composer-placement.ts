import * as React from 'react'

// The overlay belongs to the editor card. Its top edge is the fallback anchor
// on older hosts. A top-layer popover also escapes scroll and stacking contexts.
export function usePlacement(panel: React.RefObject<HTMLDivElement>, anchorId: string | null) {
  React.useLayoutEffect(() => {
    const node = panel.current
    const card = node?.closest('[data-composer-card]')
    if (!node || !card || !anchorId || !node.isConnected) return
    const anchor = document.getElementById(anchorId)
    let topLayer = false
    if (typeof node.showPopover === 'function') {
      try {
        node.setAttribute('popover', 'manual')
        node.showPopover()
        topLayer = true
      } catch { node.removeAttribute('popover') }
    }
    const place = () => {
      const rect = card.getBoundingClientRect()
      const button = anchor?.getBoundingClientRect() ?? rect
      const edge = 12, gap = 8
      const width = Math.min(448, rect.width, window.innerWidth - edge * 2)
      if (width <= 0) return
      const center = button.left + button.width / 2
      const min = Math.max(edge, rect.left)
      const max = Math.min(window.innerWidth - edge, rect.right) - width
      const x = Math.max(edge, Math.min(max, Math.max(min, center - width / 2)))
      const above = rect.top - gap - edge
      const below = window.innerHeight - rect.bottom - gap - edge
      const up = above >= 260 || above >= below
      const space = Math.max(0, up ? above : below)
      // The picker and inline preview can have different positioned ancestors.
      const origin = topLayer ? null : node.offsetParent?.getBoundingClientRect()
      Object.assign(node.style, {
        position: topLayer ? 'fixed' : 'absolute',
        width: width + 'px', maxHeight: Math.min(440, space) + 'px',
        left: (topLayer ? x : x - (origin?.left ?? rect.left)) + 'px',
        top: up ? 'auto' : (topLayer ? rect.bottom + gap : rect.bottom - (origin?.top ?? rect.top) + gap) + 'px',
        bottom: up ? (topLayer ? window.innerHeight - rect.top + gap : (origin?.bottom ?? rect.top) - rect.top + gap) + 'px' : 'auto',
      })
    }
    place()
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(place) : null
    observer?.observe(card)
    if (anchor) observer?.observe(anchor)
    window.addEventListener('resize', place)
    window.addEventListener('scroll', place, true)
    return () => {
      window.removeEventListener('resize', place)
      window.removeEventListener('scroll', place, true)
      observer?.disconnect()
      if (topLayer && node.isConnected && node.matches(':popover-open')) node.hidePopover()
    }
  }, [anchorId, panel])
}
