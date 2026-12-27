import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import vm from 'node:vm'

const source = await readFile(new URL('../lib/client/index.js', import.meta.url), 'utf8')
const {version:build} = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'))
const oldBuild = build === '0.1.0-beta.1' ? '0.1.0-beta.0' : '0.1.0-beta.1'

function renderHarness(settings = {}, rpc = null, hooks = {}) {
  const storage = hooks.storage ?? new Map([['dsh-cue.settings.v1', JSON.stringify(settings)]])
  const callbacks = new Map()
  const slots = new Map()
  let current = null, disconnect
  const sameDeps = (left, right) => Array.isArray(left) && Array.isArray(right)
    && left.length === right.length && left.every((value, index) => Object.is(value, right[index]))
  function hook(init) {
    const index = current.index++
    if (!(index in current.state)) current.state[index] = init()
    return current.state[index]
  }
  const React = {
    useId: () => "test-id",
    createElement: (type, props, ...children) => ({ type, props: props ?? {}, children: children.flat() }),
    useRef: value => hook(() => ({ current: value })),
    useState: value => {
      const box = hook(() => ({ value: typeof value === 'function' ? value() : value }))
      return [box.value, next => { box.value = typeof next === 'function' ? next(box.value) : next }]
    },
    useMemo: (fn, deps) => {
      const box = hook(() => ({}))
      if (!sameDeps(box.deps, deps)) Object.assign(box, { deps, value: fn() })
      return box.value
    },
    useCallback: (fn, deps) => React.useMemo(() => fn, deps),
    useLayoutEffect: (fn, deps) => React.useEffect(fn, deps),
    useEffect: (fn, deps) => {
      const box = hook(() => ({}))
      if (!sameDeps(box.deps, deps)) {
        current.effects.push(() => {
          box.cleanup?.()
          box.deps = deps
          box.cleanup = fn()
        })
      }
    },
    useSyncExternalStore: (_subscribe, snapshot) => snapshot(),
  }
  const editor = { focus() { document.activeElement = editor }, closest: () => null }
  const card = { contains: () => true, querySelector: selector => selector === '[contenteditable="true"]' ? editor : null, setAttribute() {}, removeAttribute() {} }
  const document = {
    activeElement: editor,
    body: {},
    createElement: () => ({ setAttribute() {}, remove() {} }),
    head: { append() {} },
    querySelector: () => card,
  }
  const window = {
    matchMedia: () => ({ matches: true }),
    localStorage: {
      getItem: key => storage.get(key) ?? null,
      setItem: (key, value) => {
        if (hooks.storageFull) throw new Error('QuotaExceededError')
        storage.set(key, value)
      },
      removeItem: key => storage.delete(key),
    },
    addEventListener: (name, fn) => { callbacks.set(name, fn) },
    removeEventListener: (name, fn) => { if (callbacks.get(name) === fn) callbacks.delete(name) },
    __ModuleLoader__: { load({ factory }) {
      const plugin = factory(name => {
        assert.equal(name, 'react')
        return React
      })
      plugin.apply({
        locale: { register() {} },
        remote: { $mount: hooks.mount ?? (async () => {}) },
        inject: (_names, fn) => (disconnect = fn({ remote: { nextCueSuggestions: rpc } })),
        effect: fn => fn(),
        slots: { inject: (_name, fn) => fn(), register: ({ name, id }, component) => slots.set(name === 'settings.section.icon' ? 'icon:' + id : id, component) },
      })
    } },
  }
  const timers = new Set()
  const timeout = (fn, ms) => {
    const timer = setTimeout(() => { timers.delete(timer); fn() }, hooks.delays?.[ms] ?? ms)
    timers.add(timer)
    return timer
  }
  const cancelTimeout = timer => { clearTimeout(timer); timers.delete(timer) }
  let offset = 0
  class Clock extends Date {
    static now() { return Date.now() + offset }
  }
  vm.runInNewContext(source, { window, document, Date: Clock, setTimeout: timeout, clearTimeout: cancelTimeout })
  const input = { draft: '', phase: 'plain', queue: [], attachmentIds: [] }
  const session = { running: false, pendingSubmissions: [], promptError: null }
  const span = { start: 0, end: 0, draftRev: 1 }
  const view = { open: false, turn: 1, opportunityId: 's:1:r1', hardSilence: false,
    modelEligible: false, cue: rule('a', 'Run the tests.'), manual: rule('a', 'Run the tests.'),
    candidates: [], lang: 'en', lastUserMessage: null, cacheReadTokens: 100 }
  const props = {
    sessionId: 's', t: key => key === 'meta.lang' ? 'en' : key,
    useInput: selector => selector(input), useSession: selector => selector(session), useProjection: () => view,
    inputActions: { captureInsertion: () => span, insertText: text => { input.draft = text; return true } },
  }
  const instances = new Map()
  function render(id) {
    const renderer = instances.get(id) ?? { state: [] }
    instances.set(id, renderer)
    Object.assign(renderer, { index: 0, effects: [] })
    current = renderer
    const node = slots.get(id)(props)
    if (node?.props.ref) node.props.ref.current = { closest: () => card }
    current = null
    renderer.effects.forEach(fn => fn())
    return node
  }
  function key(name) {
    callbacks.get('keydown')?.({
      key: name, preventDefault() {}, stopPropagation() {},
    })
  }
  return {
    input, session, span, view, render, key, elapse: ms => { offset += ms }, disconnect: () => disconnect?.(), editorFocused: () => document.activeElement === editor,
    composition: active => callbacks.get(active ? 'compositionstart' : 'compositionend')?.(),
    storage, storageEvent: key => callbacks.get('storage')?.({
      storageArea: window.localStorage, key, newValue: storage.get(key) ?? null,
    }),
    ledger: () => JSON.parse(storage.get('dsh-cue.ledger.v2') ?? '[]'),
    seedLedger: rows => storage.set('dsh-cue.ledger.v2', JSON.stringify(rows)),
    dispose: () => { for (const timer of timers) cancelTimeout(timer) },
  }
}

// Select a real tab, then inspect its semantic cells rather than matching
// a particular language, punctuation, or serialization of the React tree.
function settingsPanel(h, id) {
  const page = h.render('nextcue')
  const tab = page.children[0].children.find(node => node.props['data-tab'] === id)
  tab.props.onClick()
  const panel = h.render('nextcue').children.find(node => node?.props?.role === 'tabpanel' && !node.props.hidden)
  assert.equal(panel.props.id, tab.props['aria-controls'])
  const nodes = []
  function visit(node) {
    if (!node?.props) return
    nodes.push(node)
    node.children.forEach(visit)
  }
  visit(panel)
  function cells(key) {
    const row = nodes.find(node => node.props['data-metric'] === key)
    assert.ok(row, 'missing ' + id + ' metric ' + key)
    const text = node => node?.children ? node.children.map(text).join('') : String(node ?? '')
    return row.children.slice(1).map(text)
  }
  function omitted(...keys) {
    for (const key of keys) assert.equal(nodes.some(node=>node.props['data-metric']===key),false,id+' should omit '+key)
  }
  return { panel, nodes, cells, omitted, value: key => cells(key)[0] }
}

function rule(id, text) {
  return { id, kind: 'next', safety: 'fill', source: 'context.todo', intent: 'continue-todo',
    text: { zh: text, en: text }, insert: { zh: text, en: text }, turn: 1,
    createdAt: Date.now(), ttlMs: 3600000, confidence: 0.8,
    evidence: [{ posture: 'idle', signal: 'task', source: 'context.todo' }],
  }
}

function model(id, text) {
  return { ...rule(id, text), source: 'model.followup', carrier: 'draft' }
}

function suggestionTextNode(node) {
  return node?.children.find(child => child?.type === 'span' && typeof child.props.title === 'string')
}

function textOf(node) {
  return suggestionTextNode(node)?.props.title ?? null
}

function hash(text) {
  let value = 2166136261
  for (const char of text) value = Math.imul(value ^ char.charCodeAt(0), 16777619)
  return (value >>> 0).toString(16)
}

const ghost = 'dsh-nextcue-ghost'
const trigger = 'dsh-nextcue-trigger'
const picker = 'dsh-nextcue-picker'
function options(h) {
  return h.render(picker)?.children.find(node => node?.props?.role === 'listbox')?.children ?? []
}
function retryControl(h) {
  return h.render(picker)?.children.flatMap(node => node?.children ?? [])
    .find(node => node?.props?.['data-nextcue-retry'] !== undefined)
}

// The default projection deliberately contains stale, pre-0.16 rule drafts.
// Even our successful flows must ignore them in all three UI surfaces.
async function withModel(t, suggestions = [model('a', 'Run the unit tests.')]) {
  const calls = []
  const h = renderHarness({ modelAuto: true }, {
    start: async (_session, _memory, { opportunityId, trigger }) => {
      calls.push(trigger)
      return { ok: true, value: { requestId: 'model-' + calls.length, opportunityId } }
    },
    poll: async (_session, requestId) => ({ ok: true, value: {
      requestId, done: true, outcome: 'accepted', charged: true, suggestions,
    } }),
  }, { delays: { 150: 2 } })
  t.after(h.dispose)
  await nextTick()
  h.view.modelEligible = true
  h.calls = calls
  assert.equal(h.render(ghost), null)
  await waitFor(() => h.ledger().some(row => row.event === 'model-call'))
  return h
}

for (const [lang, text, shortcut, spoken] of [
  ['zh', '为什么低音和上方音的关系变了，听感重心就会换？', '按 Tab 填入', '按 Tab 填入草稿'],
  ['en', 'Compare the second and third chords.', 'Press Tab to insert', 'Press Tab to insert the draft'],
]) {
  test('composer starts with the suggestion and labels Tab without inserting the hint (' + lang + ')', async t => {
    const h = await withModel(t, [model('draft', text)])
    h.view.lang = lang
    const overlay = h.render(ghost)
    const draft = suggestionTextNode(overlay)
    assert.equal(overlay.children[0], draft)
    assert.equal(draft.children[0], text)
    assert.equal(draft.props.style.WebkitLineClamp, 2)
    const hint = overlay.children.find(el => el?.children?.some(child => child?.type === 'kbd'))
    assert.ok(hint)
    assert.equal(hint.props.style.whiteSpace, 'nowrap')
    assert.equal(hint.children.map(child => child?.type === 'kbd' ? child.children[0] : child).join(''), shortcut)
    assert.ok(overlay.children.some(el => el?.type === 'span' && el.children[0]?.includes(spoken)))
    assert.ok(overlay.children.some(el => el?.type === 'button' && el.children[0] === '?'))
    const dock = h.render('dsh-nextcue-hint')
    assert.deepEqual(dock.children, [lang === 'zh' ? '按 Esc 忽略' : 'Esc to dismiss'])
    assert.equal(dock.props.style.whiteSpace, 'nowrap')
    assert.ok(h.render(trigger).children.some(el => el?.type?.name === 'Star'))
    h.key('Tab')
    assert.equal(h.input.draft, text)
    assert.equal(h.ledger().filter(row => row.event === 'accept').length, 1)
    assert.equal(h.ledger().some(row => row.event === 'send'), false)
  })
}

test('typing is attributed to the previously visible cue and suppresses same-turn revisions', async t => {
  const h = await withModel(t)
  assert.ok(h.render(ghost))
  h.input.draft = 'My own next step.'
  assert.equal(h.render(ghost), null)
  assert.equal(h.ledger().filter(row => row.event === 'type-through').length, 1)
  h.input.draft = ''
  h.view.opportunityId = 's:1:r2'
  h.view.cue = rule('b', 'Review the output.')
  assert.equal(h.render(ghost), null)
  assert.equal(h.ledger().filter(row => row.event === 'impression').length, 1)
})

test('Escape suppresses revised automatic opportunities but permits explicit manual retry', async t => {
  const h = await withModel(t)
  assert.ok(h.render(ghost))
  h.key('Escape')
  assert.equal(h.render(ghost), null)
  h.view.opportunityId = 's:1:r2'
  assert.equal(h.render(ghost), null)
  h.render(trigger).props.onClick()
  assert.equal(h.render(ghost), null)
  await waitFor(() => h.ledger().filter(row => row.event === 'model-call').length === 2)
  assert.deepEqual(h.calls, ['auto', 'manual'])
  assert.equal(h.render(ghost), null)
  assert.equal(options(h)[0].props['aria-label'], 'Run the unit tests.')
  assert.equal(h.ledger().filter(row => row.event === 'dismiss').length, 1)
  assert.equal(h.ledger().filter(row => row.event === 'impression').length, 2)
})

test('hard silence suppresses both model entry points even with stale projection data', async t => {
  const h = await withModel(t)
  h.view.hardSilence = true
  assert.equal(h.render(ghost), null)
  assert.equal(h.render(trigger).props.disabled, true)
  h.render(trigger).props.onClick()
  assert.deepEqual(options(h), [])
  assert.equal(h.ledger().some(row => row.event === 'impression'), false)
})

for (const edited of [false, true]) {
  test(`durable user admission attributes ${edited ? 'edited' : 'unedited'} sends, optimistic clear does not`, async t => {
    const h = await withModel(t)
    h.render(ghost)
    h.key('Tab')
    assert.ok(h.editorFocused())
    assert.ok(h.input.draft)
    if (edited) h.input.draft = 'Run the unit tests only.'
    h.render(ghost)
    const text = h.input.draft
    h.session.pendingSubmissions = [{ requestId: 'req-1', text, time: Date.now() }]
    h.input.draft = ''
    h.render(ghost)
    assert.equal(h.ledger().filter(row => row.event === 'send').length, 0)
    h.session.pendingSubmissions = []
    h.view.lastUserMessage = { seq: 12, rpcId: 'req-1', textHash: hash(text) }
    h.view.open = true
    h.view.turn = 2
    h.render(ghost)
    const send = h.ledger().find(row => row.event === 'send')
    assert.equal(send.edited, edited)
    assert.equal(send.exposureId, h.ledger().find(row => row.event === 'accept').exposureId)
  })
}

test('manual alternative has its own impression and outcome with zero false type-through', async t => {
  const h = await withModel(t, [model('a', 'Check the fixture.'), model('b', 'Review the implementation.')])
  h.view.candidates = [h.view.cue, rule('b', 'Review the implementation.')]
  h.render(ghost)
  h.render(trigger).props.onClick()
  h.render(ghost)
  const alternatives = options(h)
  assert.deepEqual(alternatives.map(item => item.props['aria-label']), ['Check the fixture.', 'Review the implementation.'])
  assert.deepEqual(h.calls, ['auto'])
  alternatives[1].props.onClick()
  assert.equal(h.input.draft, 'Review the implementation.')
  h.render(ghost)
  const accept = h.ledger().find(row => row.event === 'accept')
  assert.equal(accept.carrier, 'chip')
  assert.equal(accept.position, 1)
  assert.ok(h.ledger().some(row => row.event === 'impression' && row.exposureId === accept.exposureId))
  assert.equal(h.ledger().filter(row => row.event === 'type-through').length, 0)
})

test('cold cache compact generation is opt-in and late stream stays closed after typing', async t => {
  const starts = []
  const cancels = []
  const rpc = {
    start: async (...args) => {
      starts.push(args)
      return { ok: true, value: { requestId: 'model-1' } }
    },
    cancel: async (...args) => { cancels.push(args); return { ok: true } },
    poll: async () => ({ ok: true, value: { done: true, opportunityId: 's:1:r1',
      charged: true, usage: { inputTokens: 400, outputTokens: 12 },
      outcome: 'accepted', suggestions: [model('late', 'Check the profile.')] } }),
  }
  const h = renderHarness({ modelAuto: true }, rpc)
  t.after(h.dispose)
  await new Promise(resolve => setImmediate(resolve))
  h.view.cue = null
  h.view.manual = null
  h.view.modelEligible = true
  h.view.cacheReadTokens = 0
  assert.equal(h.render(ghost), null)
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(starts.length, 1)
  assert.equal(starts[0][2].contextMode, 'compact')
  h.input.draft = 'I will type this myself'
  h.render(ghost)
  h.input.draft = ''
  await new Promise(resolve => setTimeout(resolve, 220))
  assert.equal(h.render(ghost), null)
  assert.equal(cancels.length, 1)
  assert.equal(h.ledger().filter(row => row.event === 'model-call').length, 1)
  assert.equal(h.ledger().filter(row => row.event === 'impression').length, 0)
})

test('a manual cached model draft never mixes in rule alternatives', async t => {
  const rpc = {
    start: async () => ({ ok: true, value: { requestId: 'model-2' } }),
    poll: async () => ({ ok: true, value: { done: true, opportunityId: 's:1:r1',
      outcome: 'accepted', charged: false, cached: true, suggestions: [model('alternative', 'Check the new profile.')] } }),
  }
  const h = renderHarness({}, rpc)
  t.after(h.dispose)
  await new Promise(resolve => setImmediate(resolve))
  h.view.modelEligible = true
  assert.equal(h.render(ghost), null)
  h.render(trigger).props.onClick()
  assert.equal(h.render(ghost), null)
  await new Promise(resolve => setTimeout(resolve, 220))
  assert.equal(h.render(ghost), null)
  assert.deepEqual(options(h).map(item => item.props['aria-label']), ['Check the new profile.'])
  assert.equal(h.ledger().filter(row => row.event === 'model-call').length, 0)
  assert.equal(h.ledger().find(row => row.event === 'impression').delivery, 'cached')
  assert.equal(h.ledger().find(row => row.event === 'impression').firstDisplayMs, undefined)
  const { value, omitted } = settingsPanel(h, 'performance')
  omitted('displayed','firstDisplay')
  assert.equal(value('cached'), '1')
})

test('automatic model mode ignores rule-backed projections and exposes the model primary', async t => {
  const starts = []
  const rpc = {
    start: async (...args) => { starts.push(args); return { ok: true, value: { requestId: 'model-rule' } } },
    poll: async () => ({ ok: true, value: { done: true, opportunityId: 's:1:r1', charged: true,
      outcome: 'accepted',
      usage: { inputTokens: 500, outputTokens: 12 },
      suggestions: [model('primary', 'Run the affected target tests.')] } }),
  }
  const h = renderHarness({ modelAuto: true }, rpc)
  t.after(h.dispose)
  await new Promise(resolve => setImmediate(resolve))
  h.view.modelEligible = true
  assert.equal(h.render(ghost), null)
  assert.equal(starts.length, 1)
  assert.equal(starts[0][2].trigger, 'auto')
  await new Promise(resolve => setTimeout(resolve, 220))
  assert.equal(textOf(h.render(ghost)), 'Run the affected target tests.')
  assert.deepEqual(options(h), [])
  const rows = h.ledger()
  assert.equal(rows.filter(row => row.event === 'model-attempt').length, 1)
  assert.equal(rows.find(row => row.event === 'model-call').modelOutcome, 'accepted')
  assert.equal(rows.filter(row => row.event === 'impression')[0].source, 'model.followup')
  assert.equal(rows.find(row => row.event === 'opportunity').modelEligible, true)
})

test('terminal model diagnostics record only known outcomes without counting uncharged results as calls', async t => {
  for (const result of [
    { outcome: 'error', charged: false },
    { outcome: 'unknown-value', charged: true },
  ]) {
    const rpc = {
      start: async () => ({ ok: true, value: { requestId: 'diagnostics' } }),
      poll: async () => ({ ok: true, value: { done: true, opportunityId: 's:1:r1', suggestions: [], ...result } }),
    }
    const h = renderHarness({ modelAuto: true }, rpc)
    t.after(h.dispose)
    await new Promise(resolve => setImmediate(resolve))
    h.view.modelEligible = true
    h.render(ghost)
    await new Promise(resolve => setTimeout(resolve, 220))
    h.render(ghost)
    if (result.charged) {
      const row = h.ledger().find(row => row.event === 'model-call')
      assert.ok(row)
      assert.equal(Object.hasOwn(row, 'modelOutcome'), false)
    } else {
      assert.equal(h.ledger().filter(row => row.event === 'model-call').length, 0)
      assert.equal(h.ledger().find(row => row.event === 'model-result').modelOutcome, 'error')
    }
  }
})

test('model abstention remains silent without a second request', async t => {
  let starts = 0
  const rpc = {
    start: async () => { starts += 1; return { ok: true, value: { requestId: 'abstain' } } },
    poll: async () => ({ ok: true, value: { done: true, opportunityId: 's:1:r1', charged: true, outcome: 'abstained', suggestions: [] } }),
  }
  const h = renderHarness({ modelAuto: true }, rpc)
  t.after(h.dispose)
  await new Promise(resolve => setImmediate(resolve))
  h.view.modelEligible = true
  assert.equal(h.render(ghost), null)
  await new Promise(resolve => setTimeout(resolve, 220))
  assert.equal(h.render(ghost), null)
  h.render(ghost)
  assert.equal(starts, 1)
})

test('a slow model stays quiet until the terminal accepted candidate arrives', async t => {
  let finish
  const h = renderHarness({ modelAuto: true }, {
    start: async () => ({ ok: true, value: { requestId: 'slow' } }),
    poll: async () => {
      await new Promise(resolve => { finish = resolve })
      return { ok: true, value: { done: true, charged: true, outcome: 'accepted',
        suggestions: [model('late', 'Check the new profile.')] } }
    },
  }, { delays: { 150: 2 } })
  t.after(h.dispose)
  await nextTick()
  h.view.modelEligible = true
  assert.equal(h.render(ghost), null)
  await waitFor(() => finish)
  assert.equal(h.render(ghost), null)
  assert.equal(h.ledger().filter(row => row.event === 'impression').length, 0)
  finish()
  await nextTick()
  assert.equal(textOf(h.render(ghost)), 'Check the new profile.')
  assert.equal(h.ledger().filter(row => row.event === 'impression').length, 1)
})

test('a closed projection waits for the session to idle without dismissing the turn', async t => {
  const starts = []
  const h = renderHarness({ modelAuto: true }, {
    start: async (_id, _memory, { trigger }) => {
      starts.push(trigger)
      return { ok: true, value: { requestId: 'closed-first', supportsWait: true } }
    },
    poll: async () => ({ ok: true, value: { done: true, charged: true, outcome: 'accepted',
      suggestions: [model('idle', 'Review the results.')] } }),
  })
  t.after(h.dispose)
  await nextTick()
  h.session.running = true
  h.view.modelEligible = true
  h.render(ghost)
  assert.deepEqual(starts, [])
  h.session.running = false
  h.render(ghost)
  await nextTick()
  assert.equal(textOf(h.render(ghost)), 'Review the results.')
  assert.deepEqual(starts, ['auto'])
  assert.equal(settingsPanel(h, 'performance').value('displayed'), '1/1')
})

test('typing, IME and manual requests still close an interrupted opportunity', async t => {
  for (const action of ['typing', 'ime', 'manual']) {
    const starts = []
    const h = renderHarness({ modelAuto: true }, {
      start: async (_id, _memory, { trigger }) => { starts.push(trigger); return { ok: false } },
    })
    t.after(h.dispose)
    await nextTick()
    h.view.open = true
    h.render(ghost)
    Object.assign(h.view, { open: false, modelEligible: true })
    if (action === 'manual') h.render(trigger).props.onClick()
    if (action === 'typing') h.input.draft = 'typing'
    if (action === 'ime') h.composition(true)
    h.session.running = true
    h.render(ghost)
    await nextTick()
    h.input.draft = ''
    if (action === 'ime') h.composition(false)
    h.session.running = false
    h.render(ghost)
    assert.deepEqual(starts, action === 'manual' ? ['manual'] : [], action)
  }
})

test('a disconnected service and an explicit model opt-out have distinct trigger hints', async t => {
  for (const [settings, expected] of [[{},/disconnected/],[{modelSuggestions:false},/Use session model/]]) {
    const h=renderHarness(settings)
    t.after(h.dispose)
    await nextTick()
    h.view.modelEligible=true
    const button=h.render(trigger).props
    assert.equal(button.disabled,true)
    assert.match(button.title,expected)
    assert.equal(button.title,button['aria-label'])
    button.onClick()
    assert.equal(h.ledger().length,0)
  }
})

test('auto reserve fits exactly, but one token less pauses only automatic starts', async t => {
  for (const tokens of [86000,86001]) {
    const starts=[]
    const h=renderHarness({modelAuto:true},{
      start:async (_s,_m,{trigger})=>{starts.push(trigger);return {ok:false}},
    })
    t.after(h.dispose)
    await nextTick()
    h.view.modelEligible=true
    h.seedLedger([{ts:Date.now(),event:'model-call',trigger:'auto',usage:{inputTokens:tokens}}])
    h.render(ghost)
    if (tokens===86001) {
      assert.deepEqual(starts,[])
      h.render(trigger).props.onClick()
    }
    assert.deepEqual(starts,[tokens===86000 ? 'auto' : 'manual'])
    await nextTick()
  }
})

test('budget refusal and first-turn-only both remain silent', async t => {
  let starts = 0
  const rpc = { start: async () => { starts += 1; return { ok: false } } }
  const h = renderHarness({ modelAuto: true, modelFirstOnly: true }, rpc)
  t.after(h.dispose)
  await new Promise(resolve => setImmediate(resolve))
  h.view.modelEligible = true
  h.view.turn = 2
  h.view.opportunityId = 's:2:r1'
  assert.equal(h.render(ghost), null)
  assert.equal(starts, 0)
  const budget = renderHarness({ modelAuto: true }, rpc)
  t.after(budget.dispose)
  await new Promise(resolve => setImmediate(resolve))
  budget.view.modelEligible = true
  budget.seedLedger([{ ts: Date.now(), event: 'model-call', trigger: 'auto', usage: { inputTokens: 99000 } }])
  assert.equal(budget.render(ghost), null)
  assert.equal(budget.render(ghost), null)
  assert.equal(starts, 0)
})

test('auto model uses compact history for long warm conversations', async t => {
  const starts = []
  const rpc = { start: async (...args) => { starts.push(args); return { ok: false } } }
  const h = renderHarness({ modelAuto: true }, rpc)
  t.after(h.dispose)
  await new Promise(resolve => setImmediate(resolve))
  h.view.modelEligible = true
  h.view.contextTokens = 100000
  h.view.cacheReadTokens = 99000
  h.render(ghost)
  assert.equal(starts[0][2].contextMode, 'compact')
})

test('old sessions skip automatic inference and remain available on demand', async t => {
  const calls = []
  const h = renderHarness({ modelAuto: true }, { start: async (...args) => { calls.push(args); return { ok: false } } })
  t.after(h.dispose)
  await new Promise(resolve => setImmediate(resolve))
  Object.assign(h.view, { modelEligible: true, endedAt: Date.now() - 3600000, cue: null })
  assert.equal(h.render(ghost), null)
  assert.equal(calls.length, 0)
  h.render(trigger).props.onClick()
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(calls.length, 1)
  assert.equal(calls[0][2].trigger, 'manual')
})

test('reopening a completed automatic opportunity does not incur another model call', async t => {
  const calls = []
  const h = renderHarness({ modelAuto: true }, { start: async (...args) => { calls.push(args); return { ok: false } } })
  t.after(h.dispose)
  await new Promise(resolve => setImmediate(resolve))
  h.view.modelEligible = true
  h.seedLedger([{ ts: Date.now(), event: 'model-call', trigger: 'auto', opportunityId: 's:1:r1', modelOutcome: 'abstained' }])
  h.render(ghost)
  assert.equal(h.render(ghost), null)
  assert.equal(calls.length, 0)
  h.view.opportunityId = 's:2:r1'
  h.view.turn = 2
  h.view.contextTokens = 12000
  h.render(ghost)
  assert.equal(calls.length, 1)
  assert.equal(calls[0][2].contextMode, 'compact')
})

test('offline integration: projection → streamed suggestion → Tab → confirmed send → settings', async t => {
  const { applyCueEvent, initCueState } = await import('../lib/host/engine.js')
  const { createSuggestionService } = await import('../lib/host/index.js')
  let state = initCueState({ id: 's', createdAt: Date.now(), version: 5 })
  let seq = 0
  const tick = (type, data) => { state = applyCueEvent(state, { type, data, time: Date.now(), seq: ++seq }) }
  const user = 'Compare two cities and draft a walking itinerary.'
  const answer = 'Comparison complete. The walking itinerary is still missing.'
  const blocks = text => [{ type: 'text', text }]
  tick('turn/start', { turn: 1 })
  tick('user/message', { source: { kind: 'user' }, content: blocks(user) })
  tick('assistant/message', { message: { content: blocks(answer) } })
  tick('turn/end', { turn: 1, reason: { kind: 'completed' } })
  assert.equal(state.view.cue, null)
  assert.equal(state.view.modelEligible, true)
  const draft = 'Draft the walking itinerary with distances between stops.'
  const agent = { session: { id: 's', header: {}, requestContext: () => ({ provider: 'fixture', model: 'offline' }),
    deriveMessages: () => [{ role: 'user', content: blocks(user) }, { role: 'assistant', content: blocks(answer) }] } }
  let finishStream
  const waitForUsage = new Promise(resolve => { finishStream = resolve })
  t.after(() => finishStream())
  const llm = { stream: async function* () {
    const line = JSON.stringify({ state: 'partial', decision: 'continue', need: 'U1', scope: 'text',
      confidence: 0.83, current: 'walking itinerary is still missing', text: draft })
    yield { type: 'text-delta', text: line.slice(0, 20) }
    yield { type: 'text-delta', text: line.slice(20) }
    await waitForUsage
    yield { type: 'usage', usage: { inputTokens: 200, outputTokens: 30 } }
    yield { type: 'finish', reason: { kind: 'stop' } }
  } }
  const service = createSuggestionService({ get: key => key === 'agents' ? { get: () => agent } : llm }, { stateOf: () => state })
  const rpc = Object.fromEntries(['start', 'poll', 'cancel'].map(method =>
    [method, async (...args) => ({ ok: true, value: await service[method](...args) })]))
  const h = renderHarness({ modelAuto: true }, rpc)
  t.after(h.dispose)
  await new Promise(resolve => setImmediate(resolve))
  Object.assign(h.view, state.view)
  assert.equal(h.render(ghost), null)
  await new Promise(resolve => setTimeout(resolve, 210))
  assert.equal(h.render(ghost), null)
  assert.equal(h.ledger().some(row => row.event === 'model-call'), false)
  finishStream()
  await waitFor(() => h.ledger().some(row => row.event === 'model-call'))
  assert.equal(textOf(h.render(ghost)), draft)
  const call = h.ledger().find(row => row.event === 'model-call')
  assert.equal(call.assessment, 'partial')
  assert.equal(call.actionScope, 'text')
  assert.ok(!JSON.stringify(call).includes('itinerary'))
  h.key('Tab')
  assert.equal(h.input.draft, draft)
  assert.equal(h.ledger().some(row => row.event === 'send'), false)
  h.render(ghost)
  h.session.pendingSubmissions = [{ requestId: 'send-2', text: draft, time: Date.now() }]
  h.input.draft = ''
  h.render(ghost)
  h.session.pendingSubmissions = []
  tick('turn/start', { turn: 2 })
  tick('user/message', { source: { kind: 'user', rpcId: 'send-2' }, content: blocks(draft) })
  Object.assign(h.view, state.view)
  h.render(ghost)
  assert.equal(h.ledger().filter(row => row.event === 'send' && row.edited === false).length, 1)
  assert.equal(h.ledger().filter(row => row.event === 'model-call').length, 1)
  assert.equal(settingsPanel(h, 'adoption').value('modelSent'), '1/1')
  assert.equal(settingsPanel(h, 'adoption').value('firstAuto'), '100')
  const times = settingsPanel(h, 'performance').cells('firstCandidate')
  assert.match(times[0], /^\d+ ms$/)
  assert.deepEqual(times, [times[0], times[0], '1'])
})

test('upgrading the projection does not rebill the same session turn', async t => {
  for (const prior of [{ sessionId: 's', opportunityId: 's:1:old' }, { turnKey: 's:turn:1' }]) {
    const calls = []
    const h = renderHarness({ modelAuto: true }, { start: async (...args) => { calls.push(args); return { ok: false } } })
    t.after(h.dispose)
    await new Promise(resolve => setImmediate(resolve))
    h.view.modelEligible = true
    h.seedLedger([{ ts: Date.now(), event: 'model-call', trigger: 'auto', modelOutcome: 'invalid', ...prior }])
    h.render(ghost)
    assert.equal(calls.length, 0)
    h.render(trigger).props.onClick()
    assert.equal(calls.length, 1)
    assert.equal(calls[0][2].trigger, 'manual')
  }
})

test('diagnostics show categorical rejections only and uncharged stale starts are counted separately', async t => {
  const h = renderHarness({ modelAuto: true }, { start: async () => ({ ok: true, value: { requestId: null, error: 'stale' } }) })
  t.after(h.dispose)
  await new Promise(resolve => setImmediate(resolve))
  h.view.modelEligible = true
  h.seedLedger([{ ts: Date.now(), event: 'model-call', trigger: 'manual', modelOutcome: 'invalid',
    rejections: { intent: 2, privateText: 3, scope: 'private' } }])
  h.render(ghost)
  await new Promise(resolve => setImmediate(resolve))
  const { panel, value } = settingsPanel(h, 'model')
  assert.equal(value('intent'), '2')
  assert.doesNotMatch(JSON.stringify(panel), /privateText/)
  assert.equal(h.ledger().filter(x => x.event === 'model-call').length, 1)
  assert.equal(h.ledger().find(x => x.event === 'model-result').modelOutcome, 'cancelled')
})

const nextTick = () => new Promise(resolve => setImmediate(resolve))
const waitFor = async predicate => {
  for (let i = 0; i < 100 && !predicate(); i++) await new Promise(resolve => setTimeout(resolve, 5))
  assert.ok(predicate(), 'expected the asynchronous operation to complete')
}

test('an initial render before RPC registration does not pin a rule over a model suggestion', async t => {
  let starts = 0
  const h = renderHarness({ modelAuto: true }, {
    start: async () => { starts++; return { ok: true, value: { requestId: 'cold' } } },
    poll: async () => ({ ok: true, value: {
      done: true, charged: true, outcome: 'accepted', suggestions: [model('new', 'Check the new parser.')]
    } }),
  }, { delays: { 150: 2 } })
  t.after(h.dispose)
  h.view.modelEligible = true
  assert.equal(h.render(ghost), null)
  await nextTick()
  assert.equal(h.render(ghost), null)
  await waitFor(() => h.ledger().some(row => row.event === 'model-call'))
  assert.equal(textOf(h.render(ghost)), 'Check the new parser.')
  assert.equal(starts, 1)
  assert.deepEqual(h.ledger().filter(row => row.event === 'impression').map(row => row.source), ['model.followup'])
})

test('a late RPC mount stays quiet until ready and starts a single request', async t => {
  let mount, starts = 0
  const h = renderHarness({ modelAuto: true }, { start: async () => { starts++; return { ok: false } } },
    { mount: () => new Promise(resolve => { mount = resolve }) })
  t.after(h.dispose)
  h.view.modelEligible = true
  assert.equal(h.render(ghost), null)
  await nextTick()
  assert.equal(h.render(ghost), null)
  assert.equal(starts, 0)
  mount()
  await nextTick()
  assert.equal(h.render(ghost), null)
  assert.equal(starts, 1)
  assert.equal(h.ledger().filter(row => row.event === 'impression').length, 0)
})

test('failed or revoked streams never expose interim text and record a terminal result', async t => {
  for (const mode of ['stale', 'cancelled', 'mismatch', 'failed', 'throw']) {
    let finish, polls = 0
    const h = renderHarness({ modelAuto: true }, {
      start: async () => ({ ok: true, value: { requestId: 'stream' } }),
      poll: async () => {
        if (++polls === 1) return { ok: true, value: { done: false, suggestions: [model('first', 'Transient draft.')] } }
        await new Promise(resolve => { finish = resolve })
        if (mode === 'throw') throw Error('connection lost')
        if (mode === 'failed') return { ok: false }
        if (mode === 'mismatch') return { ok: true, value: { done: true, requestId: 'other-request' } }
        return { ok: true, value: { done: true, error: mode, outcome: 'cancelled', charged: true, suggestions: [] } }
      },
    }, { delays: { 150: 2 } })
    t.after(h.dispose)
    await nextTick()
    h.view.modelEligible = true
    h.render(ghost)
    await waitFor(() => finish)
    assert.equal(h.render(ghost), null)
    finish()
    await nextTick()
    h.key('Tab')
    assert.equal(h.input.draft, '', mode)
    assert.equal(h.render(ghost), null, mode)
    assert.equal(h.ledger().some(row => row.event === 'impression'), false)
    const rows = h.ledger().filter(row => ['model-call', 'model-result'].includes(row.event))
    assert.equal(rows.length, 1)
    assert.equal(rows[0].modelOutcome, ['failed', 'throw'].includes(mode) ? 'error' : 'cancelled')
    assert.equal(rows[0].billingUnknown === true, ['failed', 'throw', 'mismatch'].includes(mode))
  }
})

test('a click during automatic inference shares the request and stale chips never surface', async t => {
  let finish, starts = 0, polls = 0
  const h = renderHarness({ modelAuto: true }, {
    start: async () => { starts++; return { ok: true, value: { requestId: 'shared' } } },
    poll: async () => {
      if (++polls === 1) return { ok: true, value: { done: false, suggestions: [
        model('first', 'Write examples.'), model('second', 'Review the errors.'),
      ] } }
      await new Promise(resolve => { finish = resolve })
      return { ok: true, value: { done: true, outcome: 'cancelled', error: 'stale' } }
    },
  }, { delays: { 150: 2 } })
  t.after(h.dispose)
  await nextTick()
  h.view.modelEligible = true
  h.render(ghost)
  h.render(trigger).props.onClick()
  await waitFor(() => finish)
  assert.equal(starts, 1)
  assert.equal(h.render(ghost), null)
  assert.deepEqual(options(h), [])
  finish()
  await nextTick()
  h.key('Tab')
  assert.equal(h.input.draft, '')
  assert.equal(h.render(ghost), null)
  assert.deepEqual(options(h), [])
  assert.equal(retryControl(h), undefined)
  assert.equal(h.render(trigger).props['aria-expanded'], true)
  h.render(trigger).props.onClick()
  assert.equal(h.render(trigger).props.disabled, true)
})

test('a hung poll is bounded, reserved conservatively and not automatically billed again', async t => {
  let starts = 0, cancels = 0
  const rpc = {
    start: async () => { starts++; return { ok: true, value: { requestId: 'hung' } } },
    poll: async () => new Promise(() => {}),
    cancel: async () => { cancels++ },
  }
  const h = renderHarness({ modelAuto: true }, rpc, { delays: { 150: 2, 13000: 12 } })
  t.after(h.dispose)
  await nextTick()
  h.view.modelEligible = true
  h.render(ghost)
  await waitFor(() => h.ledger().some(row => row.billingUnknown))
  assert.equal(cancels, 1)
  assert.equal(h.ledger().find(row => row.billingUnknown).modelOutcome, 'timeout')
  assert.equal(h.render(ghost), null)
  const reloaded = renderHarness({ modelAuto: true }, rpc)
  t.after(reloaded.dispose)
  await nextTick()
  reloaded.view.modelEligible = true
  reloaded.seedLedger(h.ledger())
  reloaded.render(ghost)
  assert.equal(reloaded.render(ghost), null)
  assert.equal(starts, 1)

  // A turn with no prior attempt would fit below 100k without the
  // uncertain charge. Reserving it must also block a different turn.
  const other = renderHarness({ modelAuto: true, autoBudget: '100k' }, rpc)
  t.after(other.dispose)
  await nextTick()
  Object.assign(other.view, { modelEligible: true, turn: 2, opportunityId: 's:2:new' })
  other.seedLedger([...h.ledger(), { event: 'model-call', ts: Date.now(), trigger: 'auto', usage: { inputTokens: 98000 } }])
  other.render(ghost)
  assert.equal(other.render(ghost), null)
  assert.equal(starts, 1)
})

test('a late start after the RPC deadline is cancelled and cannot revive the suggestion', async t => {
  let resolveStart, polls = 0
  const cancelled = []
  const h = renderHarness({ modelAuto: true }, {
    start: () => new Promise(resolve => { resolveStart = resolve }),
    poll: async () => { polls++; return { ok: false } },
    cancel: async (...args) => { cancelled.push(args) },
  }, { delays: { 13000: 8 } })
  t.after(h.dispose)
  await nextTick()
  h.view.modelEligible = true
  h.render(ghost)
  await waitFor(() => h.ledger().some(row => row.billingUnknown))
  assert.equal(h.render(ghost), null)
  resolveStart({ ok: true, value: { requestId: 'late' } })
  await nextTick()
  assert.deepEqual(cancelled, [['s', 'late']])
  assert.equal(polls, 0)
  assert.equal(h.ledger().filter(row => row.event === 'model-result').length, 1)
  assert.equal(h.ledger().filter(row => row.event === 'model-call').length, 0)
  assert.equal(h.render(ghost), null)
})

test('expired streamed cues cannot be accepted or reused, but an explicit request can refresh them', async t => {
  const first = model('first', 'A short-lived suggestion.')
  const second = model('second', 'Generate fresh examples.')
  const starts = []
  const h = renderHarness({ modelAuto: true }, {
    start: async (_id, _memory, options) => {
      starts.push(options.trigger)
      return { ok: true, value: { requestId: options.trigger } }
    },
    poll: async (_id, requestId) => ({ ok: true, value: {
      requestId, done: true, charged: true, outcome: 'accepted',
      suggestions: [requestId === 'auto' ? first : second],
    } }),
  }, { delays: { 150: 2 } })
  t.after(h.dispose)
  await nextTick()
  h.view.modelEligible = true
  h.render(ghost)
  await waitFor(() => h.ledger().some(row => row.event === 'model-call'))
  assert.equal(textOf(h.render(ghost)), 'A short-lived suggestion.')
  h.elapse(first.ttlMs + 1)
  second.createdAt += first.ttlMs + 1
  h.key('Tab')
  assert.equal(h.input.draft, '')
  assert.equal(h.render(ghost), null)
  assert.deepEqual(starts, ['auto'])
  h.render(trigger).props.onClick()
  await waitFor(() => h.ledger().filter(row => row.event === 'model-call').length === 2)
  assert.deepEqual(starts, ['auto', 'manual'])
  assert.equal(h.render(ghost), null)
  assert.equal(options(h)[0].props['aria-label'], 'Generate fresh examples.')
})

test('RPC registration never overrides opt-out or hard silence', async t => {
  for (const options of [{ modelAuto: false }, { modelAuto: true, modelSuggestions: false }, { modelAuto: true }]) {
    let starts = 0
    const h = renderHarness(options, { start: async () => { starts++; return { ok: false } } })
    t.after(h.dispose)
    h.view.modelEligible = true
    h.view.hardSilence = options.modelAuto && options.modelSuggestions !== false
    assert.equal(h.render(ghost), null)
    await nextTick()
    assert.equal(h.render(ghost), null)
    assert.equal(starts, 0)
  }
})

test('projection text cannot masquerade as a model result without a live model service', async t => {
  const h = renderHarness({ modelAuto: true })
  t.after(h.dispose)
  await nextTick()
  const stale = model('stale', 'An old projected suggestion.')
  Object.assign(h.view, { modelEligible: true, cue: stale, manual: stale, candidates: [stale] })
  assert.equal(h.render(ghost), null)
  assert.equal(h.render('dsh-nextcue-hint'), null)
  assert.equal(h.render(trigger).props.disabled, true)
  h.render(trigger).props.onClick()
  h.key('Tab')
  assert.deepEqual(options(h), [])
  assert.equal(h.input.draft, '')
  assert.deepEqual(h.ledger().map(row => row.event), ['opportunity'])
})

test('legacy model opt-outs remain quiet when the obsolete filters are removed', async t => {
  for (const preferences of [{ disabledKinds: ['next'] }, { disabledGroups: ['context'] }]) {
    let starts = 0
    const h = renderHarness({ modelAuto: true, ...preferences }, {
      start: async () => { starts++; return { ok: false } },
    })
    t.after(h.dispose)
    await nextTick()
    h.view.modelEligible = true
    assert.equal(h.render(ghost), null)
    assert.equal(starts, 0)
    assert.equal(h.render(trigger).props.disabled, false)
    const settings = JSON.stringify(h.render('nextcue'))
    assert.doesNotMatch(settings, /settings\.(?:kinds|sourcesHint|verbosity|proactivity)/)
  }
})

test('a terminal response preserves provider order and whitespace, never a template, local label or score sort', async t => {
  const first = { ...model('first', 'Check  both cases.'), confidence: 0.61 }
  const second = { ...model('second', 'Check  one exception.'), confidence: 1,
    label: { en: 'Untrusted label', zh: '伪造文案' } }
  const corrupt = { ...model('bad', 'Visible.'), insert: { en: 'Different.', zh: 'Different.' } }
  const h = await withModel(t, [
    null, rule('old', 'Local template.'), corrupt,
    { ...model('typo', 'Unexpected source.'), source: 'model.' },
    { ...model('turn', 'Another turn.'), turn: 2 },
    { ...model('safety', 'No insertion.'), safety: 'ask' },
    { ...model('bad-time', 'Expired.'), createdAt: 0 },
    { ...model('empty', 'Blank.'), text: { en: ' ', zh: ' ' }, insert: { en: ' ', zh: ' ' } },
    first, second, model('copy', second.text.en), model('third', 'Try a third test.'),
  ])
  h.view.lang = null
  h.view.candidates = [h.view.cue, model('fake', 'A stale model draft.')]
  assert.equal(textOf(h.render(ghost)), 'Check  both cases.')
  h.render(trigger).props.onClick()
  assert.equal(h.render(ghost), null)
  const alternatives = options(h)
  assert.deepEqual(alternatives.map(item => item.props['aria-label']), ['Check  both cases.', 'Check  one exception.', 'Try a third test.'])
  second.text.en = second.insert.en = 'Replaced after render.'
  alternatives[1].props.onClick()
  assert.equal(h.input.draft, 'Check  one exception.')
  assert.equal(h.ledger().filter(row => row.event === 'impression').every(row => row.source === 'model.followup'), true)
  assert.equal(JSON.stringify(h.ledger()).includes('Check  one exception.'), false)
})

test('manual failures reject even well-formed drafts in unsuccessful or invalid terminal snapshots', async t => {
  const good = model('first', 'Review the example.')
  for (const terminal of [
    ...['abstained', 'empty', 'invalid', 'error', 'timeout', 'cancelled', 'unknown', undefined].map(outcome => ({ outcome })),
    { outcome: 'accepted', error: 'invalid-output' },
    { outcome: 'accepted', suggestions: [rule('only', 'Rule only.')] },
    { outcome: 'accepted', suggestions: [] },
  ]) {
    const h = renderHarness({}, {
      start: async () => ({ ok: true, value: { requestId: 'manual' } }),
      poll: async () => ({ ok: true, value: { done: true, charged: true, suggestions: [good], ...terminal } }),
    }, { delays: { 150: 2 } })
    t.after(h.dispose)
    await nextTick()
    h.view.modelEligible = true
    assert.equal(h.render(ghost), null)
    h.render(trigger).props.onClick()
    await waitFor(() => h.ledger().some(row => row.event === 'model-call'))
    assert.equal(h.render(ghost), null)
    assert.deepEqual(options(h), [])
    const retry = ['empty', 'invalid', 'error', 'timeout', 'accepted'].includes(terminal.outcome)
    assert.equal(Boolean(retryControl(h)), retry)
    h.key('Tab')
    assert.equal(h.input.draft, '')
    assert.equal(h.ledger().some(row => row.event === 'impression'), false)
  }
})

test('a draft revision before React commits revokes both primary and alternative click handlers', async t => {
  const h = await withModel(t, [model('first', 'Write examples.'), model('second', 'Review the errors.')])
  h.render(ghost)
  h.render(trigger).props.onClick()
  assert.equal(h.render(ghost), null)
  const [primary, chip] = options(h)
  h.input.draft = 'Keep my own input'
  h.span.draftRev++
  primary.props.onClick()
  chip.props.onClick()
  assert.equal(h.input.draft, 'Keep my own input')
  assert.equal(h.ledger().some(row => ['accept', 'insert-failed'].includes(row.event)), false)
})

test('RPC disconnect revokes the cached result and stale Tab, click and chip handlers', async t => {
  const h = await withModel(t, [model('first', 'Write examples.'), model('second', 'Review the errors.')])
  h.render(ghost)
  h.render(trigger).props.onClick()
  assert.equal(h.render(ghost), null)
  const [primary, chip] = options(h)
  h.disconnect()
  h.key('Tab')
  primary.props.onClick()
  chip.props.onClick()
  assert.equal(h.input.draft, '')
  assert.equal(h.render(ghost), null)
  assert.deepEqual(options(h), [])
  assert.equal(h.ledger().some(row => row.event === 'accept'), false)
})

test('warm automatic requests allow for host fallback to compact history when reserving tokens', async t => {
  let starts = 0
  const h = renderHarness({ modelAuto: true }, {
    start: async () => { starts++; return { ok: false } },
  })
  t.after(h.dispose)
  await nextTick()
  Object.assign(h.view, { modelEligible: true, contextTokens: 200, cacheReadTokens: 180 })
  h.seedLedger([{ ts: Date.now(), event: 'model-call', trigger: 'auto', usage: { inputTokens: 90000 } }])
  assert.equal(h.render(ghost), null)
  assert.equal(starts, 0)
  assert.equal(h.render(trigger).props.disabled, false)
  h.render(trigger).props.onClick()
  assert.equal(starts, 1)
})

test('first display is measured on the committed auto primary, not at parse, poll, reuse, or an alternate', async t => {
  const h = renderHarness({ modelAuto:true }, {
    start: async () => ({ok:true, value:{requestId:'timer'}}),
    poll: async () => ({ok:true,value:{
      done:true, charged:true, outcome:'accepted', prepareMs:3, firstTextMs:7, firstCandidateMs:12, latencyMs:18,
      suggestions:[model('main','Suggest something specific.'), model('alt','Compare two alternatives.')],
    }}),
  },{delays:{150:2}})
  t.after(h.dispose)
  await nextTick()
  h.view.modelEligible = true
  h.view.endedAt = Date.now() - 650
  h.render(ghost)
  await waitFor(() => h.ledger().some(row => row.event === 'model-call'))
  assert.equal(settingsPanel(h, 'performance').value('displayed'), '0/1')
  h.elapse(310)
  const old = suggestionTextNode(h.render(ghost))
  h.render(ghost)
  h.render(trigger).props.onClick()
  old.props.onClick()
  assert.equal(h.input.draft,'','stale automatic callback must not accept the manual presentation')
  h.render(ghost)
  h.render(picker)
  const rows = h.ledger()
  const displays = rows.filter(row => row.event === 'impression')
  assert.ok(rows.every(row => row.build === build), 'every new ledger row must match the package version')
  assert.deepEqual(displays.map(row => row.delivery), ['live','reuse','reuse'])
  assert.equal(displays[0].attemptId,rows.find(row=>row.event==='model-call').attemptId)
  assert.equal(displays.filter(row=>row.firstDisplayMs != null).length,1)
  const {firstDisplayMs,turnDisplayMs} = displays[0]
  assert.ok(firstDisplayMs >= 310)
  assert.ok(turnDisplayMs - firstDisplayMs >= 650)
  assert.equal(JSON.stringify(rows).includes('Suggest something'),false)
  const { value, cells, omitted } = settingsPanel(h, 'performance')
  assert.deepEqual(cells('prepare'), ['3 ms','3 ms','1'])
  assert.deepEqual(cells('firstText'), ['7 ms','7 ms','1'])
  assert.equal(cells('firstCandidate')[0], '12 ms')
  assert.deepEqual(cells('firstDisplay'), [firstDisplayMs + ' ms', firstDisplayMs + ' ms', '1'])
  assert.equal(cells('turnDisplay')[0], turnDisplayMs + ' ms')
  omitted('cached')
  assert.deepEqual(['displayed','reuse'].map(value), ['1/1','1'])
})

test('latency quantiles exclude repeats, old unverified records, stale calls, failures and non-live results', async t => {
  const h = renderHarness()
  t.after(h.dispose)
  const sample = {build,source:'model.followup',carrier:'ghost',trigger:'auto',delivery:'live',position:0}
  const call = {build,event:'model-call', trigger:'auto', modelOutcome:'accepted'}
  const display = {...sample,event:'impression',firstDisplayMs:9000}
  const times = [600,200,1000,300,500,100,400,700,900,800,100,200,300,400,500,600,700,800,900,2000]
  h.seedLedger([
    ...times.flatMap((firstDisplayMs, i) => [{...call,attemptId:String(i)},{...display,attemptId:String(i),firstDisplayMs}]),
    {...display,attemptId:'0'},display,
    {...call,attemptId:'x',modelOutcome:'timeout'},{...display,attemptId:'x'},
    {...call,attemptId:'missing'},
    {...display,delivery:'cached',attemptId:'cached'},
    {...display,trigger:'manual',delivery:'reuse',attemptId:'manual'},
  ])
  const { value, cells, omitted } = settingsPanel(h, 'performance')
  assert.deepEqual(cells('firstDisplay'), ['500 ms','1000 ms','20'])
  omitted('turnDisplay')
  assert.deepEqual(['displayed','cached','reuse'].map(value), ['20/22','1','1'])
})

test('adoption separates manual and automatic fills, sends and per-turn coverage', t => {
  const h = renderHarness()
  t.after(h.dispose)
  const auto = {trigger:'auto', turnKey:'a', exposureId:'g1', source:'model.followup', ts:Date.now()}
  const manual = {...auto, turnKey:'b', trigger:'manual', exposureId:'m1'}
  h.seedLedger([
    ...['a','a','b','c'].map(turnKey => ({event:'opportunity',turnKey,eligible:true,modelEligible:turnKey !== 'c'})),
    ...['impression','accept','send'].map(event => ({...auto,event,edited:false})),
    {...auto, event:'impression', exposureId:'g2'},
    ...['impression','accept','send'].map(event => ({...manual,event,edited:true})),
    {...manual,event:'manual-request'},
  ])
  const { value, cells } = settingsPanel(h, 'adoption')
  assert.deepEqual(cells('auto'), ['2','1','1','50%'])
  assert.deepEqual(cells('manual'), ['1','1','0','0%'])
  assert.deepEqual(cells('total'), ['3','2','1','33.3%'])
  assert.deepEqual(cells('coverage'), ['1/3','33.3%'])
  assert.deepEqual(cells('modelCoverage'), ['1/2','50%'])
  assert.deepEqual(['sends','unchanged','edited','modelSent','effective'].map(value), ['2','1','1','1/2','33.3'])
})

test('first auto sends per 100 include missed turns and only credit the original matching exposure once', t => {
  const h = renderHarness()
  t.after(h.dispose)
  const primary = { trigger: 'auto', source: 'model.followup', position: 0, carrier: 'ghost' }
  const seen = (turnKey, exposureId, extra) => ({ ...primary, turnKey, exposureId, event: 'impression', ...extra })
  const send = row => ({ ...row, event: 'send', edited: false })
  const first = seen('a', 'first')
  const manual = seen('b', 'manual', { trigger: 'manual', delivery: 'reuse' })
  const edited = seen('c', 'changed')
  const prior = seen('d', 'prior')
  const later = seen('d', 'later')
  const unseen = seen('e', 'unseen')
  const incomplete = seen('f', undefined)
  const replacement = seen('f', 'replacement')
  const blocked = seen('silent', 'blocked')
  h.seedLedger([
    ...['a','a','b','c','d','e','f','g','h'].map(turnKey => ({ event: 'opportunity', turnKey, eligible: true })),
    { event: 'opportunity', turnKey: 'silent', eligible: false },
    first, first, send(first), send(first),
    manual, send(manual),
    edited, { ...send(edited), edited: true }, send(edited),
    prior, later, send(later),
    send(unseen), unseen, { ...unseen, event: 'accept' }, { ...unseen, event: 'submit-failed' },
    incomplete, replacement, send(replacement),
    seen('g', 'other'), send(seen('g', 'first')),
    blocked, send(blocked),
  ])
  const { value, cells } = settingsPanel(h, 'adoption')
  assert.deepEqual(cells('coverage'), ['6/8', '75%'])
  assert.equal(value('firstAuto'), '12.5')
  assert.equal(value('effective'), '87.5')
})

test('missing primary exposure metadata and manual sends cannot inflate automatic sends', t => {
  const h = renderHarness()
  t.after(h.dispose)
  const variants = [
    { position: 1 }, { carrier: 'chip' }, { source: 'rule.answer' },
    { exposureId: '' }, { carrier: undefined }, { position: undefined },
  ]
  const main = { source: 'model.followup', trigger: 'auto', position: 0, carrier: 'ghost' }
  h.seedLedger([
    ...variants.flatMap((extra, i) => {
      const entry = { ...main, turnKey: 't' + i, exposureId: 'e' + i, ...extra }
      return [{ event: 'opportunity', eligible: true, turnKey: entry.turnKey },
        { ...entry, event: 'impression' }, { ...entry, event: 'send', edited: false }]
    }),
    { event: 'opportunity', eligible: true, turnKey: 'other' },
    { ...main, event: 'impression', turnKey: 'other', exposureId: 'one' },
    { ...main, event: 'send', turnKey: 'other', exposureId: 'one', trigger: 'manual', edited: false },
    { ...main, event: 'send', turnKey: 'other', exposureId: 'one' },
  ])
  const { value } = settingsPanel(h, 'adoption')
  assert.equal(value('firstAuto'), '0')
  assert.equal(value('effective'), '100')
})

test('empty settings omit missing timing and adoption rows and retain the overview', t => {
  const h = renderHarness()
  t.after(h.dispose)
  const overview = settingsPanel(h, 'overview')
  assert.deepEqual(['impressions','accepts','acceptRate','interference'].map(overview.value), ['0','0','—','—'])
  assert.equal(settingsPanel(h, 'model').value('cache'), '—')
  settingsPanel(h, 'adoption').omitted('total','firstAuto','coverage')
  settingsPanel(h, 'performance').omitted('firstDisplay','turnDisplay')
})

test('a measured zero millisecond first display and turn time remain visible', t => {
  const h = renderHarness()
  t.after(h.dispose)
  h.seedLedger([
    { build, trigger:'auto', event:'model-call', modelOutcome:'accepted', attemptId:'zero' },
    { build, trigger:'auto', event:'impression', attemptId:'zero', source:'model.followup',
      carrier:'ghost', delivery:'live', position:0, firstDisplayMs:0, turnDisplayMs:0 },
  ])
  const timing=settingsPanel(h,'performance')
  assert.deepEqual(timing.cells('firstDisplay'),['0 ms','0 ms','1'])
  assert.deepEqual(timing.cells('turnDisplay'),['0 ms','0 ms','1'])
})

test('both sides of first display and delivery counts are build-specific while budget and history survive upgrades', t => {
  const h = renderHarness()
  t.after(h.dispose)
  const call = {event:'model-call',trigger:'auto',modelOutcome:'accepted',ts:Date.now(),usage:{inputTokens:100}}
  const display = {event:'impression',source:'model.followup',carrier:'ghost',trigger:'auto',
    delivery:'live',position:0,firstDisplayMs:5000,turnDisplayMs:6000}
  h.seedLedger([
    {...call,attemptId:'untagged',firstCandidateMs:30}, {...display,attemptId:'untagged'},
    {...call,build:oldBuild,attemptId:'old'}, {...display,build,attemptId:'old'},
    {...call,build,attemptId:'current'}, {...display,build:oldBuild,attemptId:'current'},
    {...display,build,attemptId:'current',firstDisplayMs:125,turnDisplayMs:225},
    {...display,delivery:'cached'}, {...display,delivery:'reuse',build:oldBuild}, {...display,delivery:'shared'},
  ])
  const { value, cells, nodes, omitted } = settingsPanel(h, 'performance')
  assert.equal(nodes.find(el => el.type === 'select').props.value, build)
  assert.equal(value('displayed'),'1/1')
  omitted('cached','reuse','shared')
  assert.deepEqual(cells('firstDisplay'), ['125 ms','125 ms','1'])
  assert.deepEqual(cells('turnDisplay'), ['225 ms','225 ms','1'])
  assert.equal(cells('firstCandidate')[0], '30 ms')
  const usage = settingsPanel(h, 'model')
  assert.deepEqual(['model','tokens','today'].map(usage.value), ['3','300','300 / 100k'])
})

test('a click that joins an in-flight auto request counts once, separately from cached or automatic displays', async t => {
  const h = renderHarness({modelAuto:true}, {
    start: async () => ({ok:true,value:{requestId:'joined'}}),
    poll: async () => ({ok:true,value:{done:true,charged:true,outcome:'accepted',suggestions:[model('joined','Specific follow-up')]}}),
  },{delays:{150:2}})
  t.after(h.dispose)
  await nextTick()
  h.view.modelEligible = true
  h.render(ghost)
  const button = h.render(trigger)
  button.props.onClick()
  button.props.onClick()
  await waitFor(() => h.ledger().some(row=>row.event==='model-call'))
  assert.equal(h.render(ghost), null)
  assert.equal(options(h).length, 1)
  const rows = h.ledger()
  assert.equal(rows.filter(row=>row.event==='manual-request').length,1)
  assert.equal(rows.filter(row=>row.event==='model-attempt').length,1)
  const impression = rows.find(row => row.event === 'impression')
  assert.equal(impression.delivery,'shared')
  assert.equal(impression.firstDisplayMs,undefined)
  assert.equal(settingsPanel(h, 'performance').value('shared'), '1')
})

test('unsettled automatic attempts survive reload and same-turn revisions, including their budget reservation', async t => {
  let finish, starts = 0
  const rpc = { start: () => { starts++; return new Promise(resolve => { finish = resolve }) } }
  const first = renderHarness({modelAuto:true},rpc)
  t.after(first.dispose)
  await nextTick()
  first.view.modelEligible = true
  first.render(ghost)
  const rows = first.ledger()
  const reservation = rows.find(row=>row.event==='model-attempt')
  assert.ok(reservation.attemptId)
  assert.equal(reservation.estimatedTokens,14000)
  first.view.opportunityId = 's:1:revised'
  first.render(ghost)
  for (const turn of [1,2]) {
    const loaded = renderHarness({modelAuto:true},rpc)
    t.after(loaded.dispose)
    await nextTick()
    loaded.seedLedger([...rows,{event:'model-call',trigger:'auto',ts:Date.now(),usage:{inputTokens:80000}}])
    Object.assign(loaded.view,{modelEligible:true,turn,opportunityId:'s:' + turn + ':reload'})
    loaded.render(ghost)
    assert.equal(starts,1)
  }
  finish({ok:true,value:{requestId:null,error:'stale'}})
  await nextTick()
  assert.equal(settingsPanel(first, 'model').value('today'), '0 / 100k')
})

test('failed local storage cannot silently disable spend controls, manual generation stays available',async t=>{
  const starts = []
  const h = renderHarness({modelAuto:true},{
    start:async (_id,_memory,{trigger})=>{starts.push(trigger);return {ok:true,value:{requestId:null,error:'inactive-session'}}},
  },{storageFull:true})
  t.after(h.dispose)
  await nextTick()
  h.view.modelEligible = true
  h.render(ghost)
  assert.deepEqual(starts,[])
  h.render(trigger).props.onClick()
  assert.deepEqual(starts,['manual'])
})

test('cache hits settle attempt reservations without spending or improving inferred display latency', async t => {
  const h = renderHarness({modelAuto:true},{
    start: async ()=>({ok:true,value:{requestId:'cache:key',cached:true}}),
    poll: async ()=>({ok:true,value:{done:true,charged:false,cached:true,outcome:'accepted',
      suggestions:[model('cached','Show the comparison.')]}}),
  },{delays:{150:2}})
  t.after(h.dispose)
  await nextTick()
  h.view.modelEligible = true
  h.render(ghost)
  await waitFor(()=>h.ledger().some(row=>row.event==='model-result'))
  assert.ok(h.render(ghost))
  assert.equal(settingsPanel(h, 'model').value('today'), '0 / 100k')
  const { value, omitted } = settingsPanel(h, 'performance')
  assert.equal(value('cached'),'1')
  omitted('displayed','firstDisplay')
  assert.ok(h.ledger().find(row=>row.event==='model-result').cached)
})

test('untrusted transport errors and usage metadata never put plaintext into the ledger', async t => {
  const h = renderHarness({ modelAuto:true }, {
    start: async () => ({ok:true,value:{requestId:'scrub'}}),
    poll: async () => ({ok:true,value:{done:true,charged:true,error:'PRIVATE request text',outcome:'error',
      usage:{inputTokens:7,outputTokens:'PRIVATE',cacheReadTokens:-500000,extra:'PRIVATE'},
      prepareMs:'PRIVATE',firstTextMs:{text:'PRIVATE'},firstCandidateMs:'PRIVATE',contextMode:'PRIVATE',rejections:{detail:'PRIVATE'}}}),
  },{delays:{150:2}})
  t.after(h.dispose)
  await nextTick()
  h.view.modelEligible = true
  h.render(ghost)
  await waitFor(()=>h.ledger().some(row=>row.event==='model-call'))
  assert.doesNotMatch(JSON.stringify(h.ledger()),/PRIVATE/)
  assert.deepEqual(h.ledger().find(row=>row.event==='model-call').usage,{inputTokens:7})
  assert.equal(h.render(ghost),null)
})

test('an opt-out in another window blocks stale auto, manual and Tab handlers even before the storage event', async t => {
  for (const mode of ['auto', 'manual', 'event']) {
    const second = renderHarness({ modelAuto: true })
    t.after(second.dispose)
    const starts = []
    const first = renderHarness({}, {
      start: async (_session, _memory, { trigger }) => { starts.push(trigger); return { ok: false } },
    }, { storage: second.storage })
    t.after(first.dispose)
    await nextTick()
    first.view.modelEligible = true
    const staleButton = first.render(trigger)
    assert.equal(staleButton.props.disabled, false)
    second.storage.set('dsh-cue.settings.v1', JSON.stringify({ modelSuggestions: false, modelAuto: true }))
    if (mode === 'event') {
      first.storageEvent('dsh-cue.settings.v1')
      assert.equal(first.render(trigger).props.disabled, true)
    }
    if (mode === 'manual') staleButton.props.onClick()
    first.render(ghost)
    await nextTick()
    assert.deepEqual(starts, [], mode)
    assert.equal(first.ledger().some(entry => entry.event === 'manual-request'), false)
    assert.equal(first.ledger().some(entry => entry.event === 'model-attempt'), false)
  }
  const pending = await withModel(t)
  assert.ok(pending.render(ghost))
  pending.storage.set('dsh-cue.settings.v1', JSON.stringify({ modelAuto: false }))
  pending.key('Tab')
  assert.equal(pending.input.draft, '')
})

test('an auto opt-out before the storage event releases a joined manual request', async t => {
  const starts = []
  let finish
  const h = renderHarness({ modelAuto: true }, {
    start: async (_id, _memory, { trigger }) => {
      starts.push(trigger)
      return { ok: true, value: { requestId: trigger, supportsWait: true } }
    },
    poll: async (_id, requestId) => {
      const reply = { ok: true, value: { requestId, done: true, charged: true, outcome: 'accepted',
        suggestions: [model(requestId, requestId === 'auto' ? 'Discard this.' : 'Give a new example.')] } }
      if (requestId === 'auto') await new Promise(resolve => { finish = resolve })
      return reply
    },
  })
  t.after(h.dispose)
  await nextTick()
  h.view.modelEligible = true
  h.render(ghost)
  await waitFor(() => finish)
  h.render(trigger).props.onClick()
  assert.deepEqual(starts, ['auto'])
  h.storage.set('dsh-cue.settings.v1', JSON.stringify({ modelAuto: false }))
  finish()
  await waitFor(() => h.ledger().some(row => row.event === 'model-call'))
  assert.equal(h.render(ghost), null)
  h.key('Tab')
  assert.equal(h.input.draft, '')
  h.render(trigger).props.onClick()
  await nextTick()
  assert.deepEqual(starts, ['auto', 'manual'])
  assert.equal(h.render(ghost), null)
  assert.equal(options(h)[0].props['aria-label'], 'Give a new example.')
})

test('clearing history revokes late starts, in-flight polls and replies arriving before storage events', async t => {
  for (const stage of ['start', 'poll', 'queued-event']) {
    let release
    const delayed = new Promise(resolve => { release = resolve })
    let starts = 0, polls = 0
    const cancelled = []
    const h = renderHarness({ modelAuto: true }, {
      start: async () => {
        starts++
        if (stage === 'start') await delayed
        return { ok: true, value: { requestId: stage } }
      },
      poll: async () => {
        polls++
        await delayed
        return { ok: true, value: { done: true, charged: true, outcome: 'accepted', suggestions: [model('old', 'Do not restore.')] } }
      },
      cancel: async (_sessionId, id) => { cancelled.push(id) },
    }, { delays: { 150: 1 } })
    t.after(h.dispose)
    await nextTick()
    h.view.modelEligible = true
    h.render(ghost)
    await waitFor(() => stage === 'start' ? starts === 1 : polls === 1)
    const key = 'dsh-cue.ledger.v2'
    assert.ok(h.storage.delete(key))
    if (stage !== 'queued-event') h.storageEvent(key)
    release()
    await nextTick()
    assert.equal(h.render(ghost), null)
    assert.equal(h.storage.has(key), false, stage)
    if (stage === 'queued-event') h.storageEvent(key)
    else assert.deepEqual(cancelled, [stage])
    assert.equal(starts, 1)
    assert.equal(polls, stage === 'start' ? 0 : 1)
  }
})

test('RPC memory contains only the last eight allowed intent codes, even with arbitrary legacy data', async t => {
  let received
  const h = renderHarness({ modelAuto: true }, {
    start: async (_session, memory) => { received = memory; return { ok: false } },
  })
  t.after(h.dispose)
  await nextTick()
  h.storage.set('dsh-cue.memory.v1', JSON.stringify([
    { intent: 'continue-goal' },
    ...Array.from({ length: 5 }, () => ({ intent: 'summarize', ts: 123, topic: 'PRIVATE', label: 'PRIVATE' })),
    { intent: 'PRIVATE' }, { intent: '__proto__' }, { intent: 'follow-up', sessionId: 'PRIVATE' },
  ]))
  h.view.modelEligible = true
  h.render(ghost)
  assert.deepEqual(JSON.parse(JSON.stringify(received)), [
    ...Array.from({ length: 5 }, () => ({ intent: 'summarize' })), { intent: 'follow-up' },
  ])
})

test('automatic stage timings include interrupted calls and exclude missing, duplicate and non-live samples', async t => {
  const h = renderHarness()
  t.after(h.dispose)
  const call = { build, event:'model-call', trigger:'auto', ts:Date.now(), prepareMs:900, firstTextMs:900 }
  h.seedLedger([
    { ...call, attemptId:'a', modelOutcome:'accepted', prepareMs:1, firstTextMs:104 },
    { ...call, attemptId:'a' },
    { ...call, attemptId:'b', modelOutcome:'timeout', prepareMs:0, firstTextMs:null },
    { ...call, attemptId:'c', modelOutcome:'error', prepareMs:4, firstTextMs:88 },
    { ...call, attemptId:'d', modelOutcome:'cancelled', prepareMs:5, firstTextMs:null },
    { ...call, attemptId:'e', modelOutcome:'abstained', prepareMs:7, firstTextMs:600 },
    { ...call, attemptId:'missing', prepareMs:undefined, firstTextMs:undefined },
    { ...call, attemptId:'wrong', prepareMs:-5, firstTextMs:'650' },
    { ...call, attemptId:'old', build:oldBuild },
    { ...call, attemptId:'replay', cached:true },
    { ...call, attemptId:'manual', trigger:'manual' },
    { ...call, attemptId:'not-live', event:'model-result' },
    call,
  ])
  const { cells, omitted } = settingsPanel(h, 'performance')
  assert.deepEqual(cells('prepare'), ['4 ms','7 ms','5'])
  assert.deepEqual(cells('firstText'), ['104 ms','600 ms','3'])
  omitted('firstDisplay')
})

function priorActions(intent, actions) {
  return actions.flatMap((outcome, i) => {
    const turn = i + 1, ts = Date.now() - 30000 + i * 100
    const identity = { build, sessionId:'old', opportunityId:'old:'+turn, turnKey:'old:turn:'+turn, turn }
    const attemptId = 'call-'+i
    const call = { ...identity, ts, trigger:'auto', event:'model-call', modelOutcome:'accepted', requestId:'r'+i, attemptId }
    const cue = { ...identity, cueId:'c'+i, source:'model.followup', kind:'next', intent,
      carrier:'ghost', trigger:'auto', slateId:'s'+i, exposureId:'e'+i, candidateId:'k'+i, position:0 }
    return [call, { ...cue, ts:ts+1, event:'impression', attemptId },
      ...(['send','edit','undo'].includes(outcome) ? [{ ...cue, ts:ts+2, event:'accept' }] : []),
      { ...cue, ts:ts+3, event:outcome==='edit'?'send':outcome, edited:outcome==='edit' }]
  })
}

async function withFeedback(t, rows, { assessment = 'open', actionScope = 'text', gap = .05 } = {}) {
  const calls = []
  const suggestions = [
    { ...model('first','Explain the difference.'), intent:'explain-result', confidence:.82 },
    { ...model('second','Show a practical example.'), intent:'apply-result', confidence:.82-gap },
  ]
  const h = renderHarness({ modelAuto:true, fatigue:false }, {
    start: async (_, memory, { opportunityId, trigger }) => {
      calls.push({ trigger, memory })
      return { ok:true, value:{ requestId:'fresh', opportunityId } }
    },
    poll: async (_, requestId) => ({ ok:true, value:{ requestId, done:true, outcome:'accepted',
      suggestions, assessment, actionScope, charged:true } }),
  }, { delays:{150:2} })
  t.after(h.dispose)
  h.seedLedger(rows)
  await nextTick()
  h.view.modelEligible = true
  h.render(ghost)
  await waitFor(() => h.ledger().some(r => r.requestId==='fresh'))
  return { h, calls }
}

test('personalize a close open choice once, keeping raw feedback local and the original text intact', async t => {
  const { h,calls } = await withFeedback(t,priorActions('apply-result',Array(4).fill('send')))
  assert.equal(suggestionTextNode(h.render(ghost)).props.title,'Show a practical example.')
  assert.equal(h.ledger().findLast(r=>r.event==='impression').cueId,'second')
  assert.equal(h.ledger().findLast(r=>r.event==='model-call').intent,'apply-result')
  h.seedLedger([...h.ledger(), ...priorActions('apply-result',Array(4).fill('undo'))])
  assert.equal(suggestionTextNode(h.render(ghost)).props.title,'Show a practical example.')
  h.render(trigger).props.onClick()
  h.render(ghost)
  const choices = options(h)
  assert.deepEqual(choices.map(item => item.props['aria-label']), ['Show a practical example.', 'Explain the difference.'])
  choices[0].props.onClick()
  assert.equal(h.input.draft,'Show a practical example.')
  assert.equal(JSON.stringify(calls),'[{"trigger":"auto","memory":[]}]')
})

test('unambiguous tasks, unsafe scopes, large gaps and sparse or ambiguous feedback preserve model order', async t => {
  for (const options of [{ assessment:'partial' }, { assessment:'conflict' }, { actionScope:'external' },
    { actionScope:'workspace' }, { gap:.11 }, { n:2 }, { action:'type-through' }, { action:'edit' }]) {
    const { h } = await withFeedback(t,priorActions('apply-result',Array(options.n??4).fill(options.action??'send')),options)
    assert.equal(suggestionTextNode(h.render(ghost)).props.title,'Explain the difference.')
  }
})

test('repeated explicit rejection quiets automatic display without losing a manual choice or spending twice', async t => {
  for (const kind of ['dismiss','undo']) {
    const { h,calls } = await withFeedback(t,priorActions('explain-result',Array(4).fill(kind)))
    assert.equal(h.render(ghost),null)
    h.key('Tab')
    assert.equal(h.input.draft,'')
    assert.equal(h.ledger().filter(r=>r.event==='impression').length,4)
    h.render(trigger).props.onClick()
    assert.equal(h.render(ghost),null)
    assert.equal(options(h)[0].props['aria-label'],'Explain the difference.')
    assert.equal(h.ledger().findLast(r=>r.event==='impression').delivery,'reuse')
    assert.equal(calls.length,1)
  }
})

test('trace records observed blockers once, without adding attempts or reconstructing old gates', async t => {
  let calls = 0
  for (const reason of ['draft', 'manual-only', 'first-turn', 'running', 'blocked', 'budget']) {
    const h = renderHarness({ modelAuto: reason !== 'manual-only', modelFirstOnly: reason === 'first-turn' }, {
      start: async () => { calls++; return { ok: false } },
    })
    t.after(h.dispose)
    await nextTick()
    const endedAt = Date.now() - 25
    Object.assign(h.view, { posture: 'tool-failed', modelEligible: true, opportunityId: 's:2:r1', turn: 2, endedAt })
    if (reason === 'draft') h.input.draft = 'PRIVATE draft'
    if (reason === 'running') h.session.running = true
    if (reason === 'blocked') h.view.hardSilence = true
    if (reason === 'budget') h.seedLedger([{ ts: Date.now(), trigger: 'auto', event: 'model-call', usage: { inputTokens: 99000 } }])
    h.render(ghost)
    h.render(ghost)
    const rows = h.ledger().filter(r => r.sessionId === 's')
    assert.equal(rows.length, 1)
    assert.equal(rows[0].event, 'opportunity')
    assert.equal(rows[0].gateReason, reason)
    assert.equal(rows[0].posture, 'tool-failed')
    assert.equal(rows[0].endedAt, endedAt)
    assert.doesNotMatch(JSON.stringify(rows), /PRIVATE/)
  }
  assert.equal(calls, 0)
})

test('trace captures only verified manual timings, validated counts and allowlisted input fields', async t => {
  const counts = { userTurns: 2, assistantTurns: 1, taskItems: 0, toolResults: 1, truncated: true }
  for (const cached of [false, true]) {
    const h = renderHarness({}, {
      start: async () => ({ ok: true, value: { requestId: 'manual-summary', cached, supportsWait: true } }),
      poll: async () => ({ ok: true, value: {
        done: true, charged: !cached, cached, outcome: 'accepted', prepareMs: 17, firstTextMs: 47,
        selection: 'PRIVATE', validatedCount: 100, evidenceIssue:'PRIVATE', rejections:{ evidence:1 },
        inputSummary: { ...counts, extra:'PRIVATE', lengthPolicy:'PRIVATE', lengthSignal:'PRIVATE', draftLanguage:'PRIVATE',
          preferences:9, restrictions:8, ...(cached ? { taskItems: -1 } : {}) },
        suggestions: [model('a', 'PRIVATE one'), model('b', 'PRIVATE two'), model('c', 'PRIVATE two')],
      } }),
    })
    t.after(h.dispose)
    await nextTick()
    Object.assign(h.view, { modelEligible: true, posture: 'PRIVATE' })
    h.render(ghost)
    h.render(trigger).props.onClick()
    await waitFor(() => h.ledger().some(r => r.requestId === 'manual-summary'))
    const row = h.ledger().find(r => r.requestId === 'manual-summary')
    assert.equal(row.trigger, 'manual')
    assert.equal(row.event, cached ? 'model-result' : 'model-call')
    assert.equal(row.prepareMs, cached ? undefined : 17)
    assert.equal(row.firstTextMs, cached ? undefined : 47)
    assert.equal(row.validatedCount, 2)
    assert.equal(row.selection, 'original')
    assert.deepEqual(row.inputSummary, cached ? undefined : counts)
    assert.doesNotMatch(JSON.stringify(h.ledger()), /PRIVATE/)
  }
})

test('trace distinguishes automatic local reordering and withholding without exposing alternatives', async t => {
  for (const [intent, action, expected] of [['apply-result', 'send', 'reordered'], ['explain-result', 'dismiss', 'withheld']]) {
    const { h } = await withFeedback(t, priorActions(intent, Array(4).fill(action)))
    const result = h.ledger().find(r => r.requestId === 'fresh')
    assert.equal(result.selection, expected)
    assert.equal(result.validatedCount, 2)
    assert.equal(h.ledger().some(r => r.sessionId === 's' && r.event === 'impression'), false)
  }
})

test('a rule change blocks stale Tab before storage delivery and does not start another auto request',async t=>{
  const h=await withModel(t)
  assert.ok(h.render(ghost))
  const key='dsh-cue.settings.v1'
  h.storage.set(key,JSON.stringify({modelAuto:true,generationRules:'Prefer test coverage.'}))
  h.key('Tab')
  assert.equal(h.input.draft,'')
  h.storageEvent(key)
  assert.equal(h.render(ghost),null)
  assert.deepEqual(h.calls,['auto'])
  h.render(trigger).props.onClick()
  await waitFor(()=>h.ledger().filter(row=>row.event==='model-call').length===2)
  assert.deepEqual(h.calls,['auto','manual'])
})

test('a late reply with obsolete rules cannot replace a new slate or erase usage',async t=>{
  const generationRules='Verify the latest edit.'
  const key='dsh-cue.settings.v1'
  const starts=[],cancelled=[]
  let release
  const h=renderHarness({generationRules},{
    start:async (_s,_m,options)=>{
      starts.push(options.generationRules)
      return {ok:true,value:{requestId:'call'+starts.length,supportsWait:true}}
    },
    cancel:async (_s,id)=>{cancelled.push(id);return {ok:true,value:true}},
    poll:async (_s,requestId)=>{
      if(requestId==='call1')await new Promise(resolve=>{release=resolve})
      return {ok:true,value:{requestId,done:true,charged:true,outcome:'accepted',usage:{inputTokens:8},
        suggestions:[model(requestId,requestId==='call1'?'Old suggestion.':'New suggestion.')]}}
    },
  })
  t.after(h.dispose)
  await nextTick()
  h.view.modelEligible=true
  h.render(trigger).props.onClick()
  await waitFor(()=>release)
  h.storage.set(key,'{}')
  h.storageEvent(key)
  h.render(trigger).props.onClick()
  await waitFor(()=>h.ledger().some(r=>r.event==='model-call'))
  release()
  await waitFor(()=>h.ledger().filter(r=>r.event==='model-call').length===2)
  assert.deepEqual(starts,[generationRules,undefined])
  assert.deepEqual(cancelled,['call1'])
  assert.equal(options(h)[0].props['aria-label'],'New suggestion.')
  assert.ok(!JSON.stringify(h.ledger()).includes(generationRules))
  assert.ok(h.ledger().filter(r=>r.event==='model-call').every(r=>r.usage.inputTokens===8))
})

test('the extra rule text is reserved before automatic admission',async t=>{
  const starts=[]
  const generationRules='请先建议验证修改。'
  const h=renderHarness({modelAuto:true,generationRules},{
    start:async (_s,_m,opts)=>{starts.push(opts);return {ok:false}},
  })
  t.after(h.dispose)
  await nextTick()
  h.view.modelEligible=true
  h.seedLedger([{ts:Date.now(),event:'model-call',trigger:'auto',usage:{inputTokens:86000}}])
  h.render(ghost)
  assert.equal(starts.length,0)
  h.render(trigger).props.onClick()
  assert.equal(starts[0].trigger,'manual')
  assert.equal(starts[0].generationRules,generationRules)
  await nextTick()
})
