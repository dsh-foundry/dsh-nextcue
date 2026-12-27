import * as React from 'react'
import { NS, PLUGIN_NAME, getInterfaceLanguage, type Translate } from './store.js'
import { NextCueTrace } from './trace-panel.js'
import { hostLanguage } from './locale.js'
import { session as messages } from './catalogs.js'
import type { Language } from './messages.js'

type Dispose = () => void
const TRACE = 'dsh-nextcue-trace'
const BODY = 'sidebar.right.pane.tab'
const TITLE = 'sidebar.right.pane.tab.title'

interface TraceProps {
  sessionId: string
  t: Translate
  useProjection?: (key: 'nextcue') => { lang?: Language | null } | undefined
  useTabInfo?: () => { tab: { visible: boolean; navigation: { revision: number } } }
}

interface TraceSlots {
  inject(name: typeof BODY | typeof TITLE, setup: () => Dispose): Dispose
  register(slot: { name: typeof BODY | typeof TITLE; key: string; locale?: string },
    component: React.ComponentType<TraceProps>): Dispose
}

interface TraceScope {
  slots: TraceSlots
  sidebarRightTabs: {
    register(definition: {
      id: string; kind: string; title: () => string
      guide: { id: string; order: number; title: () => string; description: () => string; icon: typeof TraceIcon }[]
    }): Dispose
  }
  sidebarRight: {
    mounted?: { getSnapshot(): string | undefined }
    openTab(kind: string): void
  }
}

export interface TraceContext {
  get?(name: 'sidebarRightTabs' | 'sidebarRight'): unknown
  locale: { bind?(ns: string): Translate }
  inject(names: ['sidebarRightTabs', 'sidebarRight'], bind: (scope: TraceScope) => Dispose): { dispose?(): void } | Dispose | undefined
}

function TraceIcon({ size = 16 }: { size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path d="M2 12h5l3-9 4 18 3-9h5" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round"/>
  </svg>
}

function TraceTitle() {
  return <span>{PLUGIN_NAME}</span>
}

function TraceBody({ sessionId, t, useTabInfo, useProjection }: TraceProps) {
  const tab = useTabInfo?.()?.tab
  const lang = useProjection?.('nextcue')?.lang ?? null
  if (!sessionId) return null
  return <NextCueTrace key={sessionId} sessionId={sessionId} t={t} lang={lang} visible={tab?.visible ?? true}
    focusRevision={tab?.navigation?.revision ?? 0} />
}

// Only offer navigation when the active sidebar can render the trace.
type OpenTrace = (sessionId: string) => boolean
let opener: OpenTrace | null = null
const listeners = new Set<() => void>()
function setOpener(next: OpenTrace | null) {
  opener = next
  for (const notify of listeners) notify()
}
function subscribe(notify: () => void) {
  listeners.add(notify)
  return () => { listeners.delete(notify) }
}
const current = () => opener
export function useTraceOpener() {
  return React.useSyncExternalStore(subscribe, current, current)
}

/** The sidebar is optional and may arrive after the composer or be unloaded. */
export function mountTrace(ctx: TraceContext): Dispose {
  if (typeof ctx.get !== 'function') return () => {}
  // Harness can initialize its sidebar after the conversation. Wait for the
  // service instead of registering a second copy in the conversation tab bar.
  let stopped = false
  function bind(scope: TraceScope): Dispose {
    if (stopped) return () => {}
    const { slots, sidebarRightTabs, sidebarRight } = scope
    const release: Dispose[] = []
    const open: OpenTrace = sessionId => {
      if (stopped || opener !== open) return false
      try {
        if (sidebarRight.mounted && sidebarRight.mounted.getSnapshot() !== sessionId) return false
        sidebarRight.openTab(TRACE)
        return true
      } catch { return false }
    }
    function disconnect() {
      for (const dispose of release.splice(0).reverse()) dispose()
      if (opener === open) setOpener(null)
    }
    try {
      const title = () => PLUGIN_NAME
      const t = ctx.locale.bind?.(NS)
      release.push(sidebarRightTabs.register({
        id: TRACE, kind: TRACE, title, guide: [{
          id: TRACE, order: 35, title, icon: TraceIcon,
          description: () => {
            const language = getInterfaceLanguage()
            const selected = language === 'auto' ? hostLanguage(t) : language
            return messages.t(selected)('guideDescription')
          },
        }],
      }))
      release.push(slots.inject(TITLE, () => slots.register({ name: TITLE, key: TRACE }, TraceTitle)))
      release.push(slots.inject(BODY, () => {
        const dispose = slots.register({ name: BODY, key: TRACE, locale: NS }, TraceBody)
        if (typeof sidebarRight.openTab === 'function') setOpener(open)
        return () => {
          if (opener === open) setOpener(null)
          dispose()
        }
      }))
    } catch {
      // An unsupported shell should never take down suggestion rendering.
      disconnect()
    }
    return disconnect
  }
  let watcher: ReturnType<TraceContext['inject']>
  try {
    // Cordis treats a constructible callback as a plugin class, losing its disposer.
    watcher = ctx.inject(['sidebarRightTabs', 'sidebarRight'], scope => bind(scope))
  } catch { /* The optional sidebar service is unavailable. */ }
  return () => {
    stopped = true
    if (typeof watcher === 'function') watcher()
    else watcher?.dispose?.()
  }
}
