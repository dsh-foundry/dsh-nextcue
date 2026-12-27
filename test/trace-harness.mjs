import assert from 'node:assert/strict'
import { loadClientRuntime } from './client-runtime.mjs'

const ledgerKey = 'dsh-cue.ledger.v2'

// Keep the composer and the optional sidebar in separate React roots, as in
// Harness. Tests supply a stub or an in-process host for the RPC boundary.
export async function mountTrace(t, { modelAuto = false, view, nextCueSuggestions, seedRows = [], memory = [], phrasing, generationRules }) {
  const { JSDOM, VirtualConsole, react, reactDOM, cue } = loadClientRuntime()
  const errors = [], effects = [], drafts = [], opened = [], slots = new Map()
  const dom = new JSDOM(`<div data-composer-card>
    <div data-composer-input contenteditable="true" tabindex="0"></div><main></main>
  </div><aside></aside>`, {
    url: 'https://nextcue.invalid/', runScripts: 'outside-only', pretendToBeVisual: true,
    virtualConsole: new VirtualConsole().on('jsdomError', error => errors.push(error)),
  })
  const { window } = dom
  const { document, localStorage } = window
  const context = dom.getInternalVMContext()
  react.runInContext(context)
  reactDOM.runInContext(context)
  const { createRoot, flushSync } = window.ReactDOM, h = window.React.createElement
  const composer = createRoot(document.querySelector('main'))
  const aside = document.querySelector('aside')
  const sidebar = createRoot(aside)
  t.after(() => {
    try {
      sidebar.unmount()
      composer.unmount()
      for (const dispose of effects.reverse()) dispose()
    } finally { window.close() }
    assert.deepEqual(errors, [])
  })
  localStorage.setItem('dsh-cue.settings.v1', JSON.stringify({ modelAuto, phrasing, generationRules }))
  if (memory.length) localStorage.setItem('dsh-cue.memory.v1',JSON.stringify(memory))
  if (seedRows.length) localStorage.setItem(ledgerKey,JSON.stringify(seedRows))
  const noop = () => {}
  const tr = key => key === 'meta.lang' ? 'zh' : key
  const ctx = {
    locale: { register: () => noop, bind: () => tr },
    remote: { $mount: async () => {}, nextCueSuggestions },
    sidebarRightTabs: { register: () => noop },
    sidebarRight: { mounted: { getSnapshot: () => 's' }, openTab: id => opened.push(id) },
    slots: {
      inject: (_, fn) => fn(),
      register(slot, component) { slots.set(slot.id ?? slot.name, component); return noop },
    },
    get: name => ctx[name],
    inject: (_, fn) => fn(ctx),
    effect(fn) { const dispose = fn(); if (typeof dispose === 'function') effects.push(dispose) },
  }
  window.__ModuleLoader__ = { load: ({ factory }) => factory(() => window.React).apply(ctx) }
  cue.runInContext(context)
  await new Promise(resolve => setImmediate(resolve))
  const props = {
    sessionId: 's', t: tr,
    useProjection: key => key === 'modelSelection' ? { next: { provider: 'fixture', model: 'one' } } : view,
    useInput: select => select({ draft: '', phase: 'plain', queue: [], attachmentIds: [] }),
    useSession: select => select({ running: false, pendingSubmissions: [] }),
    inputActions: {
      captureInsertion: () => ({ start: 0, end: 0, draftRev: 1 }),
      insertText(draft) { drafts.push(draft); return true },
    },
    useTabInfo: () => ({ tab: { visible: true, navigation: { revision: 1 } } }),
  }
  flushSync(() => composer.render(h(window.React.Fragment, null,
    h(slots.get('dsh-nextcue-ghost'), props), h(slots.get('dsh-nextcue-trigger'), props),
    h(slots.get('dsh-nextcue-picker'), props))))
  const show = () => flushSync(() => sidebar.render(h(slots.get('sidebar.right.pane.tab'), props)))
  const click = (selector, index = 0) => {
    const button = document.querySelectorAll(selector)[index]
    assert.ok(button, 'missing ' + selector)
    flushSync(() => button.click())
  }
  const rows = event => JSON.parse(localStorage.getItem(ledgerKey) ?? '[]').filter(r => r.event === event)
  async function waitForRows(event, count) {
    for (let i = 0; i < 120 && rows(event).length < count; i++) {
      await new Promise(resolve => window.requestAnimationFrame(resolve))
    }
    assert.equal(rows(event).length, count)
  }
  const waitForImpressions = count => waitForRows('impression', count)
  function sync(newValue) {
    if (newValue === null) localStorage.removeItem(ledgerKey)
    else localStorage.setItem(ledgerKey, newValue)
    flushSync(() => window.dispatchEvent(new window.StorageEvent('storage', { key: ledgerKey, newValue, storageArea: localStorage })))
  }
  return { window, document, aside, show, rows, click, waitForRows, waitForImpressions, localStorage, opened, drafts, sync }
}
