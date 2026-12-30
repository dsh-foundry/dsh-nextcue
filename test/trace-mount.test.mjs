import test from 'node:test'
import assert from 'node:assert/strict'
import { loadClientRuntime } from './client-runtime.mjs'

const id = 'dsh-nextcue-trace'
const tab = 'sidebar.right.pane.tab'
const fallback = 'conversation.view'
const legacyKey = 'remote.nextCueSuggestions'
const currentKey = 'remote:nextCueSuggestions'

// One client activation, with a delayed or changing optional host service.
// All calls run inside the test realm, with only fixture data.
async function mount(t, { delayed = false, rejectBody = false, remoteKeys = [legacyKey] } = {}) {
  const { JSDOM, VirtualConsole, react, reactDOM, cue } = loadClientRuntime()
  const errors = [], effects = [], slots = new Map(), specs = new Map(), opened = [], calls = []
  const dom = new JSDOM('<div data-composer-card><div data-composer-input contenteditable="true" tabindex="0"></div><main></main></div>', {
    url: 'https://nextcue.invalid/', pretendToBeVisual: true, runScripts: 'outside-only',
    virtualConsole: new VirtualConsole().on('jsdomError', err => errors.push(err)),
  })
  const { window } = dom
  const { document } = window
  const context = dom.getInternalVMContext()
  react.runInContext(context)
  reactDOM.runInContext(context)
  let root, definition, connect, disconnect, selected = 'test'
  const release = () => { for (const dispose of effects.splice(0).reverse()) dispose() }
  t.after(() => {
    try { root?.unmount(); release() } finally { window.close() }
    assert.deepEqual(errors, [])
  })
  const registry = { register(type) { definition = type; return () => { definition = null } } }
  const view = {
    sessionId: 'test', turn: 1, opportunityId: 'test:1', lang: 'zh',
    open: false, modelEligible: true, hardSilence: false,
  }
  const rpc = {
    async start() {
      calls.push('start')
      return { ok: true, value: { turn: 1, opportunityId: 'test:1', supportsWait: true, requestId: 'req' } }
    },
    async poll() {
      calls.push('poll')
      const text = { en: 'Compare options.', zh: '比较方案。' }
      return { ok: true, value: { requestId: 'req', done: true, charged: true, outcome: 'accepted', suggestions: [{
        id: 'suggestion', turn: 1, safety: 'fill', carrier: 'draft', intent: 'next-step', kind: 'next',
        createdAt: Date.now(), ttlMs: 60000, confidence: 0.8, source: 'model.request', text, insert: text,
      }] } }
    },
    async cancel() { calls.push('cancel') },
  }
  const requested = []
  const seat = {
    inject(name, fn) { requested.push(name); return fn() },
    register(options, component) {
      const key = options.key || options.name === fallback ? options.name : options.id
      if (rejectBody && key === tab) throw new Error('body unsupported')
      slots.set(key, component)
      specs.set(key, options)
      return () => { slots.delete(key); specs.delete(key) }
    },
  }
  const tr = () => 'zh'
  const bindings = [], releases = []
  let mounted = false
  const host = {
    get(name) {
      if (name.startsWith('remote')) return mounted && remoteKeys.includes(name) ? rpc : undefined
      return delayed ? undefined : registry
    },
    locale: { register() {}, bind: () => tr }, slots: seat, remote: { async $mount() { mounted = true } },
    effect(fn) { const dispose = fn(); if (typeof dispose === 'function') effects.push(dispose) },
    inject(names, fn) {
      if (names[0].startsWith('remote')) {
        bindings.push(...names)
        if (!names.every(key => host.get(key))) return
        const detach = fn({ remote: { nextCueSuggestions: rpc } })
        return { dispose() { releases.push(...names); detach() } }
      }
      connect = () => {
        const scope = {
          slots: seat, sidebarRightTabs: registry,
          sidebarRight: { mounted: { getSnapshot: () => selected }, openTab: value => opened.push(value) },
        }
        // Cordis constructs class-style plugins and only collects a cleanup
        // function from a normal effect. Reproduce both activation paths.
        if (fn.prototype) Reflect.construct(fn, [scope])
        else disconnect = fn(scope)
      }
      if (!delayed) connect()
      return { dispose: () => disconnect?.() }
    },
  }
  window.__ModuleLoader__ = { load({ factory }) { factory(() => window.React).apply(host) } }
  cue.runInContext(context)
  await new Promise(resolve => setImmediate(resolve))

  const { flushSync } = window.ReactDOM, h = window.React.createElement
  const input = { draft: '', phase: 'plain', queue: [], attachmentIds: [] }
  const props = {
    sessionId: 'test', t: tr, useProjection: () => view,
    useSession: fn => fn({ running: false }), useInput: fn => fn(input),
  }
  async function showPicker() {
    root = window.ReactDOM.createRoot(document.querySelector('main'))
    flushSync(() => root.render(h(window.React.Fragment, null, h(slots.get('dsh-nextcue-trigger'), props),
      h(slots.get('dsh-nextcue-picker'), props))))
    flushSync(() => document.querySelector('[data-nextcue-trigger]').click())
    for (let i = 0; i < 60 && !document.querySelector('[role="option"]'); i++) {
      await new Promise(resolve => window.requestAnimationFrame(resolve))
    }
    assert.ok(document.querySelector('[role="option"]'))
  }
  return {
    specs, slots, opened, calls, flushSync, connect, release, showPicker, props, requested, bindings, releases,
    detach: () => disconnect?.(),
    definition: () => definition, select: id => { selected = id },
    link: () => document.querySelector('[data-nextcue-trace-open]'),
    ledger: () => window.localStorage.getItem('dsh-cue.ledger.v2'),
  }
}

for (const remoteKeys of [[legacyKey], [currentKey], [currentKey, legacyKey]]) {
  test(`one Cordis watcher drives the picker and trace when the host exposes ${remoteKeys.join(' and ')}`, async t => {
    const h = await mount(t, { remoteKeys })
    assert.deepEqual(h.bindings, [remoteKeys[0]])
    await h.showPicker()
    assert.deepEqual(h.calls, ['start', 'poll'])
    assert.ok(h.link())
    h.flushSync(h.release)
    assert.deepEqual(h.releases, h.bindings)
  })
}

test('dsh-nextcue registers one session tab and guide, forwards visibility and revision, and disposes all trace seats', async t => {
  const h = await mount(t), entry = h.definition()
  assert.equal(entry.id, id)
  assert.equal(entry.kind, id)
  assert.equal(entry.title(), 'dsh-nextcue')
  assert.equal(entry.guide[0].title(), entry.title())
  assert.equal(h.slots.get(tab + '.title')().props.children, entry.title())
  assert.match(entry.guide[0].description(), /时间线/)
  assert.equal(h.specs.get(tab).key, id)
  assert.equal(h.specs.get(tab + '.title').key, id)
  assert.ok(!h.slots.has(fallback))
  const props = { ...h.props, useTabInfo: () => ({ tab: { visible: false, navigation: { revision: 8 } } }) }
  const body = h.slots.get(tab)(props)
  assert.equal(body.props.visible, false)
  assert.equal(body.props.sessionId, 'test')
  assert.equal(body.props.t, props.t)
  assert.equal(body.props.lang, 'zh')
  assert.equal(body.props.focusRevision, 8)
  assert.equal(h.slots.get(tab)({ ...props, sessionId: '' }), null)
  h.release()
  assert.equal(h.definition(), null)
  assert.ok(!h.slots.has(tab) && !h.slots.has(tab + '.title'))
  assert.deepEqual(h.calls, [])
})

test('late sidebar leaves Chat intact and opens from the picker without calling or recording again', async t => {
  const h = await mount(t, { delayed: true })
  assert.ok(!h.slots.has(fallback))
  await h.showPicker()
  assert.equal(h.link(), null)
  const before = h.ledger()
  assert.equal(JSON.parse(before).filter(r => r.event === 'impression').length, 1)
  h.flushSync(h.connect)
  assert.ok(!h.slots.has(fallback))
  assert.equal(h.link().textContent, '查看过程')
  h.select('other-session')
  h.flushSync(() => h.link().click())
  assert.deepEqual(h.opened, [])
  h.select('test')
  h.flushSync(() => h.link().click())
  assert.deepEqual(h.opened, [id])
  assert.equal(h.link(), null)
  assert.equal(h.ledger(), before)
  assert.deepEqual(h.calls, ['start', 'poll'])
})

test('unsupported body rolls back the registry and title, leaving Chat intact', async t => {
  const h = await mount(t, { rejectBody: true })
  assert.equal(h.definition(), null)
  assert.ok(!h.slots.has(tab) && !h.slots.has(tab + '.title'))
  assert.ok(!h.slots.has(fallback))
  h.release()
  assert.ok(!h.slots.has(fallback))
})

test('a delayed, restarted or disposed sidebar never requests a conversation view', async t => {
  const h = await mount(t, { delayed: true })
  assert.ok(!h.requested.includes(fallback))
  h.connect()
  assert.equal(h.specs.get(tab).key, id)
  h.detach()
  assert.ok(!h.slots.has(tab))
  h.connect()
  assert.equal(h.specs.get(tab).key, id)
  h.release()
  h.connect()
  assert.ok(!h.slots.has(tab))
  assert.ok(!h.requested.includes(fallback))
  assert.deepEqual(h.calls, [])
})
