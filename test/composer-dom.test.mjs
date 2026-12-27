import test from 'node:test'
import assert from 'node:assert/strict'
import { loadClientRuntime } from './client-runtime.mjs'

const candidates = [
  { zh: '列出重点。', en: 'List the key points.' },
  { zh: '给我一个例子。', en: 'Give me an example.' },
  { zh: '比较这两种方案。', en: 'Compare the two options.' },
]

// The inference validator deliberately forbids input actions. Here the same
// browser runtime mounts an editable slot so native focus and key events apply.
async function mountComposer(t, {
  modelAuto = true, outcomes = [], assessment, modelError, hidden = false, supportsWait = true, pendingPolls = 0, onStart, onPoll,
  candidateCount = 1, choices = candidates, configureWindow,
} = {}) {
  const { JSDOM, VirtualConsole, react, reactDOM, cue } = loadClientRuntime()
  const errors = [], disposers = [], drafts = [], starts = []
  const virtualConsole = new VirtualConsole().on('jsdomError', error => errors.push(error))
  const dom = new JSDOM(`<button id="outside"></button><div data-composer-card tabindex="-1">
    <div contenteditable="true" tabindex="-1"></div>
    <div data-composer-input contenteditable="true" tabindex="-1"></div>
    <button aria-haspopup="true"></button><a href="#help">Help</a><input>
    <div role="menuitem" tabindex="0"></div><main></main>
  </div>`, { url: 'https://nextcue.invalid/', runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole })
  const { window } = dom
  const { document } = window
  configureWindow?.(window)
  Object.defineProperty(document, 'visibilityState', { get: () => hidden ? 'hidden' : 'visible' })
  const context = dom.getInternalVMContext()
  let root, Ghost, Trigger, Picker, Hint
  t.after(() => {
    try {
      root?.unmount()
      for (const dispose of disposers.reverse()) dispose()
    } finally { window.close() }
    assert.deepEqual(errors, [])
  })

  const view = { lang: 'zh', turn: 1, opportunityId: 's:1', open: false, hardSilence: false, modelEligible: true }
  const suggestions = () => choices.slice(0, candidateCount).map((text, index) => ({
    id: 'candidate-' + index, source: 'model.followup', kind: 'next', carrier: 'draft', safety: 'fill',
    turn: view.turn, text, insert: text, label: text, createdAt: window.Date.now(), ttlMs: 60000, confidence: 0.88,
    intent: 'next-step', refs: [], evidence: [{ posture: 'idle-after-answer', signal: 'model.cue', source: 'model.followup' }],
  }))
  const wire = [], nextCueSuggestions = {}, cancelled = new Set()
  const host = {
    async start({ options: { trigger, opportunityId } }) {
      starts.push(trigger)
      const result = { requestId: String(starts.length), opportunityId, turn: view.turn, ...(supportsWait ? { supportsWait } : {}) }
      await onStart?.(result)
      return { ok: true, value: result }
    },
    async poll({ requestId }) {
      await onPoll?.(requestId)
      if (pendingPolls > 0) {
        pendingPolls--
        return { ok: true, value: { requestId, done: false, suggestions: [] } }
      }
      const outcome = cancelled.has(requestId) ? 'cancelled' : outcomes[Number(requestId) - 1] ?? 'accepted'
      return { ok: true, value: { requestId, done: true, charged: true, outcome, assessment,
        ...(modelError && {error:modelError}),
        suggestions: outcome === 'accepted' ? suggestions() : [] } }
    },
    async cancel({ requestId }) {
      cancelled.add(requestId)
      return { ok: true, value: true }
    },
  }
  // Mirror Harness prepareInvocation. It checks positional arity against
  // the mounted descriptor, then omits undefined fields on the wire.
  async function $mount({ descriptors }) {
    for (const { method, parameters } of descriptors) {
      nextCueSuggestions[method] = (...values) => {
        if (values.length !== parameters.length) {
          errors.push(new Error(`${method} expected ${parameters.length} arguments, got ${values.length}`))
          return { ok: false }
        }
        const args = Object.fromEntries(parameters.flatMap(({ wire }, i) =>
          values[i] === undefined ? [] : [[wire, values[i]]]))
        wire.push({ method, args })
        return host[method](args)
      }
    }
  }
  window.localStorage.setItem('dsh-cue.settings.v1', JSON.stringify({ modelAuto }))
  react.runInContext(context)
  reactDOM.runInContext(context)
  window.__ModuleLoader__ = { load({ factory }) {
    factory(() => window.React).apply({
      locale: { register() {} }, remote: { $mount },
      inject: (_, fn) => fn({ remote: { nextCueSuggestions } }),
      effect(fn) {
        const dispose = fn()
        if (typeof dispose === 'function') disposers.push(dispose)
      },
      slots: {
        inject: (_, fn) => fn(),
        register({ id, name }, component) {
          if (id === 'dsh-nextcue-ghost') Ghost = component
          if (id === 'dsh-nextcue-trigger') Trigger = component
          if (id === 'dsh-nextcue-picker') {
            assert.equal(name, 'conversation.input.overlay')
            Picker = component
          }
          if (id === 'dsh-nextcue-hint') Hint = component
        },
      },
    })
  } }
  cue.runInContext(context)
  await new Promise(resolve => setImmediate(resolve))
  const span = { start: 0, end: 0, draftRev: 21 }
  const input = { draft: '', phase: 'plain', queue: [], attachmentIds: [] }
  const selection = { next: { provider:'fixture', model:'one' } }
  const props = {
    sessionId: 's', t: () => 'zh',
    useProjection: key => key === 'modelSelection' ? selection : view,
    useInput: select => select(input),
    useSession: select => select({ running: false, pendingSubmissions: [] }),
    inputActions: {
      captureInsertion: () => span,
      insertText(draft, range) { drafts.push({ draft, range }); return true },
    },
  }
  const { flushSync } = window.ReactDOM
  const setHidden = value => flushSync(() => {
    hidden = value
    document.dispatchEvent(new window.Event('visibilitychange'))
  })
  root = window.ReactDOM.createRoot(document.querySelector('main'))
  const { createElement, Fragment } = window.React
  const render = () => flushSync(() => root.render(createElement(Fragment, null,
    createElement('div', { 'data-composer-overlay': '' }, createElement(Ghost, props), createElement(Picker, props)),
    createElement(Trigger, props),
    createElement('div', { 'data-composer-dock': '' }, createElement(Hint, props)))))
  const switchSession = sessionId => {
    props.sessionId = sessionId
    view.opportunityId = sessionId + ':' + view.turn
    render()
  }
  render()
  const card = document.querySelector('[data-composer-card]')
  const editor = card.querySelector('[data-composer-input]')
  const trigger = card.querySelector('main > button')
  const picker = () => card.querySelector('[data-nextcue-picker]')
  const options = () => [...card.querySelectorAll('[data-nextcue-picker] button[role="option"]')]
  const status = () => picker()?.querySelector('[role=status]') ?? null
  const retry = () => picker()?.querySelector('[data-nextcue-retry]') ?? null
  const pointerDown = target => flushSync(() => {
    target.dispatchEvent(new window.PointerEvent('pointerdown', { bubbles: true, cancelable: true }))
  })
  const ledger = () => JSON.parse(window.localStorage.getItem('dsh-cue.ledger.v2') ?? '[]')
  async function waitFor(ready, message) {
    for (let i = 0; i < 120 && !ready(); i++) {
      await new Promise(resolve => window.requestAnimationFrame(resolve))
    }
    assert.ok(ready(), message)
  }
  const waitForCue = () => waitFor(() => card.hasAttribute('data-dsh-nextcue-host') || options().length > 0,
    'neither an automatic draft nor a manual option has appeared')

  function press(key, options) {
    const event = new window.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...options })
    document.activeElement.dispatchEvent(event)
    return event.defaultPrevented
  }
  return { card, document, drafts, editor, flushSync, ledger, press, render, span, starts, text: choices[0], trigger,
    input, selection, setHidden, view, waitFor, waitForCue, window, wire, switchSession,
    picker, options, status, retry, pointerDown }
}

const full = '先检查 handleSearch 的时序，再按现有接口做最小修复。  保留现有行为，避免旧结果覆盖新结果。'.repeat(3)
const longChoice = { zh: full, en: full }

// jsdom doesn't perform line layout. Simulate overflow and a subsequent wider
// composer, leaving the real picker, focus, RPC and insertion guards in use.
function twoLines(window) {
  const card = window.document.querySelector('[data-composer-card]')
  card.getBoundingClientRect = () => ({ width:300, height:96, left:0, right:300, top:420, bottom:516 })
  Object.defineProperty(window, 'innerWidth', { value:300 })
  Object.defineProperty(window.HTMLSpanElement.prototype, 'clientHeight', { get: () => 36 })
  Object.defineProperty(window.HTMLSpanElement.prototype, 'scrollHeight', { get: () => 90 })
}

const languageKey = 'dsh-nextcue.interface-language.v1'
function syncLanguage({ window, flushSync }, newValue) {
  const storageArea = window.localStorage
  if (newValue === null) storageArea.removeItem(languageKey)
  else storageArea.setItem(languageKey, newValue)
  flushSync(() => window.dispatchEvent(new window.StorageEvent('storage', { key:languageKey, newValue, storageArea })))
}

test('disabled trigger explains the actual input blocker and tracks the UI language without a request', async t => {
  const app = await mountComposer(t, {modelAuto:false})
  const { input, render, trigger, view, starts, drafts, flushSync, window } = app
  function expect(reason) {
    assert.equal(trigger.disabled, true)
    assert.match(trigger.title, reason)
    assert.equal(trigger.getAttribute('aria-label'), trigger.title)
    trigger.click()
  }
  for (const [key,value,zh,en] of [
    ['attachmentIds',['PRIVATE'],/附件/,/attachments/], ['queue',[{}],/排队/,/queued/],
    ['phase','submitting',/输入框/,/editor/], ['phase','claimed',/输入框/,/editor/],
    ['phase','adjudicating',/输入框/,/editor/], ['draft','PRIVATE',/草稿/,/draft/],
  ]) {
    const was = input[key]
    input[key] = value
    render()
    expect(zh)
    syncLanguage(app, 'en')
    expect(en)
    assert.doesNotMatch(trigger.title,/PRIVATE/)
    syncLanguage(app, 'zh')
    input[key] = was
  }
  render()
  flushSync(()=>window.dispatchEvent(new window.CompositionEvent('compositionstart')))
  expect(/输入法/)
  flushSync(()=>window.dispatchEvent(new window.CompositionEvent('compositionend')))
  assert.equal(trigger.disabled,false)
  Object.assign(view,{ modelEligible:false, hardSilence:true, posture:'waiting-approval' })
  render()
  expect(/审批/)
  view.posture='waiting-answer'
  render()
  expect(/回答/)
  assert.deepEqual(starts,[])
  assert.deepEqual(drafts,[])
})

test('model errors offer a safe action without triggering automatic retries', async t=>{
  const app=await mountComposer(t,{modelAuto:false, outcomes:['error'], modelError:'model-failed'})
  app.trigger.click()
  await app.waitFor(app.retry,'missing retry after model failure')
  assert.match(app.status().textContent,/切换模型/)
  syncLanguage(app,'en')
  assert.match(app.status().textContent,/switch models/)
  assert.deepEqual(app.starts,['manual'])
})

for (const [error,zh,en] of [
  ['route-unavailable',/所选模型/,/selected model/],
  ['inactive-session',/重新打开会话/,/Reopen/],
  ['missing-dialogue',/对话内容/,/conversation text/],
  ['busy',/繁忙/,/busy/],
  ['PRIVATE failure',/建议生成失败/,/Could not generate/],
]) {
  test('manual start failure shows safe bilingual guidance with the existing retry action · '+error, async t=>{
    const app=await mountComposer(t,{modelAuto:false, onStart:result=>Object.assign(result,{requestId:null,error})})
    const { trigger, status, starts, retry, waitFor, ledger }=app
    trigger.click()
    await waitFor(retry,'missing retry after a failed start')
    assert.match(status().textContent,zh)
    syncLanguage(app,'en')
    assert.match(status().textContent,en)
    assert.doesNotMatch(status().textContent+JSON.stringify(ledger()),/PRIVATE/)
    assert.deepEqual(starts,['manual'])
    assert.ok(!ledger().some(r=>r.event==='impression'))
  })
}

test('interface changes update the inline hint, preview and explanation without a second exposure', async t => {
  const app = await mountComposer(t, { configureWindow:twoLines })
  const { card, drafts, flushSync, ledger, press, starts, waitForCue } = app
  await waitForCue()
  const original = ledger()
  const why = card.querySelector('[data-dsh-nextcue] [aria-haspopup=dialog]')
  const expand = card.querySelector('[data-nextcue-expand]')
  flushSync(() => expand.click())
  syncLanguage(app, 'en')
  assert.equal(card.querySelector('[data-composer-dock]').textContent, 'Esc to dismiss')
  assert.equal(card.querySelector('[data-nextcue-fill]').textContent, 'Insert')
  assert.equal(card.querySelector('.nc-preview-body').textContent, candidates[0].zh)
  assert.equal(why.title, 'Why this suggestion')
  flushSync(() => why.click())
  const explanation = card.querySelector('[data-dsh-nextcue] [role=dialog]')
  assert.match(explanation.textContent, /Model score/)
  syncLanguage(app, null)
  assert.match(explanation.textContent, /模型自评/)
  assert.deepEqual(ledger(), original)
  assert.deepEqual(starts, ['auto'])
  assert.deepEqual(drafts, [])
  flushSync(() => why.click())
  flushSync(() => assert.equal(press('Tab'), true))
  assert.equal(drafts[0].draft, candidates[0].zh)
})

test('a persisted UI language and live changes keep the picker selection, focus and original draft', async t => {
  const app = await mountComposer(t, {
    modelAuto:false, candidateCount:3, configureWindow:window => window.localStorage.setItem(languageKey, 'en'),
  })
  const { document, editor, trigger, flushSync, waitForCue, picker, options, ledger, press, starts, drafts } = app
  assert.equal(trigger.lang, 'en')
  flushSync(() => trigger.click())
  await waitForCue()
  assert.equal(picker().getAttribute('aria-label'), 'Choose a suggestion')
  flushSync(() => assert.equal(press('ArrowDown'), true))
  const selected = options()[1]
  const original = ledger()
  syncLanguage(app, 'zh')
  assert.equal(picker().getAttribute('aria-label'), '选择下一句')
  syncLanguage(app, 'en')
  assert.equal(trigger.getAttribute('aria-label'), 'Close dsh-nextcue suggestions')
  assert.equal(document.activeElement, editor)
  assert.equal(selected, picker().querySelector('[aria-selected=true]'))
  assert.deepEqual(options().map(option => option.getAttribute('aria-label')), candidates.map(cue => cue.zh))
  assert.deepEqual(ledger(), original)
  assert.deepEqual(starts, ['manual'])
  flushSync(() => assert.equal(press('Tab'), true))
  assert.equal(drafts[0].draft, candidates[1].zh)
})

test('an English conversation can present Chinese retry actions without retrying', async t => {
  const app = await mountComposer(t, { modelAuto:false, outcomes:['timeout'] })
  const { view, render, trigger, waitFor, retry, status, starts } = app
  view.lang = 'en'
  render()
  trigger.click()
  await waitFor(retry, 'expected a retry action')
  assert.equal(retry().textContent, 'Retry')
  syncLanguage(app, 'zh')
  assert.equal(retry().textContent, '重试')
  assert.match(status().textContent, /超时/)
  syncLanguage(app, null)
  assert.equal(retry().textContent, 'Retry')
  assert.deepEqual(starts, ['manual'])
})

test('clipped inline suggestion opens and closes without spending or changing the draft', async t => {
  const { card, editor, drafts, flushSync, ledger, press, starts, waitForCue, waitFor, window, span } =
    await mountComposer(t, { choices:[longChoice], configureWindow:twoLines })
  await waitForCue()
  const button = card.querySelector('[data-nextcue-expand]')
  const preview = () => card.querySelector('[data-nextcue-preview]')
  assert.ok(button)
  assert.equal(preview(), null)
  editor.focus()
  flushSync(() => button.dispatchEvent(new window.MouseEvent('mouseover', { bubbles:true })))
  await waitFor(preview, 'hover should reveal the complete text')
  assert.equal(preview().querySelector('.nc-preview-body').textContent, full)
  assert.equal(preview().style.width, '276px')
  assert.equal(preview().id, button.getAttribute('aria-controls'))
  Object.defineProperties(preview(), { clientHeight:{ value:120 }, scrollHeight:{ value:280 } })
  Object.defineProperty(preview().querySelector('.nc-preview-bar'), 'offsetHeight', { value:44 })
  assert.equal(press('PageDown'), true)
  assert.ok(preview().scrollTop > 0 && preview().scrollTop < 120 - 44)
  assert.equal(press('PageUp'), true)
  assert.equal(preview().scrollTop, 0)
  flushSync(() => assert.equal(press('Escape'), true))
  assert.equal(preview(), null)
  assert.deepEqual(drafts, [])
  assert.deepEqual(starts, ['auto'])
  assert.deepEqual(ledger().filter(row => ['dismiss','impression','accept'].includes(row.event)).map(r=>r.event), ['impression'])
  assert.ok(!JSON.stringify(ledger()).includes('handleSearch'))
  flushSync(() => button.click())
  assert.equal(preview().querySelector('.nc-preview-body').textContent, full)
  flushSync(() => assert.equal(press('Tab'), true))
  assert.deepEqual(drafts, [{ draft:full, range:span }])
  assert.equal(preview(), null)
})

test('touch previews clipped text before filling and resizing removes the preview control', async t => {
  const { card, drafts, flushSync, span, waitForCue, window } =
    await mountComposer(t, { choices:[longChoice], configureWindow(window) {
      twoLines(window)
      window.matchMedia = () => ({ matches:true })
    } })
  await waitForCue()
  const label = card.querySelector('[data-dsh-nextcue] span[title]')
  flushSync(() => label.click())
  assert.deepEqual(drafts, [])
  assert.ok(card.querySelector('[data-nextcue-preview]'))
  Object.defineProperty(label, 'scrollHeight', { value:36, configurable:true })
  flushSync(() => window.dispatchEvent(new window.Event('resize')))
  assert.equal(card.querySelector('[data-nextcue-preview]'), null)
  assert.equal(card.querySelector('[data-nextcue-expand]'), null)
  Object.defineProperty(label, 'scrollHeight', { value:90 })
  flushSync(() => window.dispatchEvent(new window.Event('resize')))
  flushSync(() => label.click())
  flushSync(() => card.querySelector('[data-nextcue-fill]').click())
  assert.deepEqual(drafts, [{ draft:full, range:span }])
})

test('paging a tall picker option keeps its full original text, selection and Tab target', async t => {
  const { options, picker, flushSync, press, drafts, span, trigger, waitForCue } = await mountComposer(t, {
    modelAuto:false, candidateCount:2, choices:[candidates[0],longChoice],
  })
  flushSync(() => trigger.click())
  await waitForCue()
  const list = picker().querySelector('[role=listbox]')
  list.getBoundingClientRect = () => ({ top:10, bottom:110, height:100 })
  const [,row] = options()
  row.getBoundingClientRect = () => ({ top:52-list.scrollTop, bottom:332-list.scrollTop, height:280 })
  assert.equal(row.querySelector('[dir=auto]').textContent, full)
  flushSync(() => assert.equal(press('ArrowDown'), true))
  assert.equal(list.scrollTop, 42)
  assert.equal(row.getAttribute('aria-selected'), 'true')
  assert.equal(press('PageDown'), true)
  assert.equal(list.scrollTop, 121)
  assert.equal(press('PageUp'), true)
  assert.equal(list.scrollTop, 42)
  assert.deepEqual(drafts, [])
  flushSync(() => assert.equal(press('Tab'), true))
  assert.deepEqual(drafts, [{ draft:full, range:span }])
})

test('composer shortcuts yield to focused controls and insert once on rapid Tab presses', async t => {
  const { card, document, drafts, editor, flushSync, press, span, text, waitForCue } = await mountComposer(t)
  await waitForCue()
  for (const control of document.querySelectorAll('button, a, input, [role="menuitem"], [contenteditable]:not([data-composer-input]), [data-composer-card]')) {
    control.focus()
    assert.equal(document.activeElement, control)
    assert.equal(press('Tab'), false, control.outerHTML)
    assert.equal(press('Escape'), false, control.outerHTML)
  }
  editor.focus()
  flushSync(() => card.querySelector('[data-dsh-nextcue] button').click())
  const dialog = card.querySelector('[role="dialog"]')
  assert.equal(press('Tab'), false, 'open dialog owns Tab even when editor retains focus')
  assert.equal(press('Escape'), false, 'open dialog owns Escape even when editor retains focus')
  dialog.querySelector('button').focus()
  assert.equal(press('Tab'), false, 'dialog owns focus')
  assert.equal(press('Escape'), false, 'dialog owns focus')
  flushSync(() => dialog.querySelector('button:last-child').click())
  editor.focus()
  const popup = card.querySelector('[aria-haspopup]')
  popup.setAttribute('aria-expanded', 'true')
  assert.equal(press('Tab'), false, 'open host popup owns Tab')
  assert.equal(press('Escape'), false, 'open host popup owns Escape')
  popup.removeAttribute('aria-expanded')
  for (const modifier of ['shiftKey', 'ctrlKey', 'altKey', 'metaKey', 'isComposing']) {
    assert.equal(press('Tab', { [modifier]: true }), false)
    assert.equal(press('Escape', { [modifier]: true }), false)
  }
  assert.deepEqual(drafts, [])
  flushSync(() => {
    assert.equal(press('Tab'), true)
    assert.equal(press('Tab'), false, 'second Tab must fall through before the next render')
  })
  assert.deepEqual(drafts, [{ draft: text.zh, range: span }])
  assert.equal(card.hasAttribute('data-dsh-nextcue-host'), false, 'native placeholder is restored')
})

test('Tab yields when the host revision or selection has changed before a render', async t => {
  const { drafts, editor, ledger, press, span, waitForCue } = await mountComposer(t)
  await waitForCue()
  editor.focus()
  span.end++
  assert.equal(press('Tab'), false)
  span.end--
  span.draftRev++
  assert.equal(press('Tab'), false)
  assert.deepEqual(drafts, [])
  assert.equal(ledger().some(row => ['accept', 'insert-failed'].includes(row.event)), false)
})

test('idle body shortcut respects a disabled editor and dismisses only once', async t => {
  const { document, drafts, editor, flushSync, ledger, press, waitForCue } = await mountComposer(t)
  await waitForCue()
  assert.equal(document.activeElement, document.body)
  editor.setAttribute('contenteditable', 'false')
  assert.equal(press('Tab'), false)
  assert.equal(press('Escape'), false)
  editor.setAttribute('contenteditable', 'true')
  flushSync(() => {
    assert.equal(press('Escape'), true)
    assert.equal(press('Escape'), false)
  })
  assert.deepEqual(drafts, [])
  assert.equal(ledger().filter(row => row.event === 'dismiss').length, 1)
})

test('the picker shows all three drafts in order and only inserts the clicked draft', async t => {
  const { card, document, drafts, editor, flushSync, ledger, options, picker, pointerDown, span, trigger, waitForCue } =
    await mountComposer(t, { modelAuto: false, candidateCount: 3 })
  assert.equal(trigger.getAttribute('aria-haspopup'), 'dialog')
  assert.equal(trigger.getAttribute('aria-expanded'), 'false')
  assert.equal(picker(), null)
  trigger.click()
  await waitForCue()
  assert.equal(trigger.getAttribute('aria-expanded'), 'true')
  assert.equal(picker().getAttribute('role'), 'dialog')
  assert.equal(document.getElementById(trigger.getAttribute('aria-controls')), picker())
  assert.equal(card.querySelector('[data-dsh-nextcue]'), null)
  assert.equal(card.hasAttribute('data-dsh-nextcue-host'), false)
  assert.equal(card.querySelector('[data-composer-dock]').textContent, '')
  const rows = options()
  assert.deepEqual(rows.map(row => row.getAttribute('aria-label')), candidates.map(text => text.zh))
  assert.deepEqual(rows.map(row => row.getAttribute('aria-selected')), ['true', 'false', 'false'])
  assert.deepEqual(drafts, [])
  pointerDown(rows[2])
  assert.equal(options().length, 3, 'pointerdown inside must leave the option mounted for click')
  flushSync(() => rows[2].click())
  assert.deepEqual(drafts, [{ draft: candidates[2].zh, range: span }])
  assert.equal(picker(), null)
  assert.equal(trigger.getAttribute('aria-expanded'), 'false')
  assert.equal(document.activeElement, editor)
  const impressions = ledger().filter(row => row.event === 'impression')
  assert.deepEqual(impressions.map(row => row.position), [0, 1, 2])
  assert.deepEqual(ledger().filter(row => row.event === 'accept').map(row => row.exposureId), [impressions[2].exposureId])
  assert.equal(ledger().some(row => row.event === 'send'), false)
})

test('arrow keys navigate the picker and Tab inserts the selected option once', async t => {
  const { drafts, editor, flushSync, options, picker, press, span, trigger, waitForCue } =
    await mountComposer(t, { modelAuto: false, candidateCount: 3 })
  trigger.click()
  await waitForCue()
  editor.focus()
  const selected = () => options().filter(row => row.getAttribute('aria-selected') === 'true')
    .map(row => row.getAttribute('aria-label'))
  for (const [key, index] of [['ArrowDown', 1], ['ArrowDown', 2], ['ArrowUp', 1]]) {
    flushSync(() => assert.equal(press(key), true))
    assert.deepEqual(selected(), [candidates[index].zh])
  }
  for (const modifier of ['ctrlKey', 'metaKey', 'altKey', 'isComposing']) {
    assert.equal(press('Tab', { [modifier]: true }), false)
  }
  assert.deepEqual(drafts, [])
  flushSync(() => {
    assert.equal(press('Tab'), true)
    assert.equal(press('Tab'), false)
  })
  assert.deepEqual(drafts, [{ draft: candidates[1].zh, range: span }])
  assert.equal(picker(), null)
})

test('plain Enter inserts the highlighted draft without reaching the host send handler', async t => {
  const { drafts, editor, flushSync, ledger, picker, press, span, trigger, waitForCue } =
    await mountComposer(t, { modelAuto: false, candidateCount: 2 })
  trigger.click()
  await waitForCue()
  for (const modifier of ['shiftKey', 'ctrlKey', 'metaKey', 'altKey', 'isComposing']) {
    assert.equal(press('Enter', { [modifier]: true }), false)
  }
  assert.equal(press('Enter', { keyCode: 229 }), false)
  assert.deepEqual(drafts, [])
  const hostKeys = []
  editor.addEventListener('keydown', event => hostKeys.push(event.key))
  flushSync(() => {
    assert.equal(press('ArrowDown'), true)
    assert.equal(press('Enter'), true)
  })
  assert.deepEqual(hostKeys, [])
  assert.deepEqual(drafts, [{ draft: candidates[1].zh, range: span }])
  assert.equal(picker(), null)
  assert.equal(ledger().some(row => row.event === 'send'), false)
  assert.equal(press('Enter'), false)
  assert.deepEqual(hostKeys, ['Enter'])
})

test('the picker yields to another expanded host control and closes when focus leaves', async t => {
  const { card, document, drafts, flushSync, picker, press, trigger, waitForCue } =
    await mountComposer(t, { modelAuto: false })
  trigger.click()
  await waitForCue()
  const popup = card.querySelector('button[aria-haspopup="true"]')
  popup.setAttribute('aria-expanded', 'true')
  for (const key of ['ArrowDown', 'Enter', 'Tab', 'Escape']) assert.equal(press(key), false)
  assert.ok(picker())
  popup.removeAttribute('aria-expanded')
  const outside = document.getElementById('outside')
  flushSync(() => outside.focus())
  assert.equal(picker(), null)
  assert.equal(document.activeElement, outside)
  assert.equal(press('Tab'), false)
  assert.deepEqual(drafts, [])
})

test('Escape, outside pointerdown and the trigger close the picker without spending or counting again', async t => {
  const { document, drafts, flushSync, ledger, options, picker, pointerDown, press, starts, trigger, waitForCue } =
    await mountComposer(t, { modelAuto: false, candidateCount: 2 })
  trigger.click()
  await waitForCue()
  const outside = document.getElementById('outside')
  const close = [
    () => flushSync(() => assert.equal(press('Escape'), true)),
    () => flushSync(() => picker().querySelector('[data-nextcue-close]').click()),
    () => pointerDown(outside),
    () => {
      pointerDown(trigger)
      assert.ok(picker(), 'pointerdown on the trigger must not race with its toggle')
      flushSync(() => trigger.click())
    },
  ]
  for (const dismiss of close) {
    dismiss()
    assert.equal(picker(), null)
    assert.equal(trigger.getAttribute('aria-expanded'), 'false')
    assert.equal(press('Tab'), false)
    flushSync(() => trigger.click())
    assert.equal(options().length, 2)
  }
  assert.deepEqual(starts, ['manual'])
  assert.equal(ledger().filter(row => row.event === 'model-call').length, 1)
  assert.deepEqual(ledger().filter(row => row.event === 'impression').map(row => row.position), [0, 1])
  assert.deepEqual(drafts, [])
})

test('a request finishing after the picker closes stays hidden until explicitly reopened', async t => {
  const finish = Promise.withResolvers()
  const { flushSync, ledger, options, picker, press, starts, trigger, waitFor } =
    await mountComposer(t, { modelAuto: false, onPoll: () => finish.promise })
  flushSync(() => { trigger.click(); trigger.click() })
  assert.deepEqual(starts, ['manual'], 'a rapid double click must never start a second model request')
  if (!picker()) flushSync(() => trigger.click())
  flushSync(() => assert.equal(press('Escape'), true))
  assert.equal(picker(), null)
  finish.resolve()
  await waitFor(() => ledger().some(row => row.event === 'model-call'), 'missing settlement')
  assert.equal(picker(), null)
  assert.equal(ledger().some(row => row.event === 'impression'), false)
  flushSync(() => trigger.click())
  assert.equal(options().length, 1)
  assert.equal(ledger().filter(row => row.event === 'impression').length, 1)
  assert.deepEqual(starts, ['manual'])
})

test('switching sessions withdraws the picker and the next click targets the new session', async t => {
  const { drafts, options, picker, press, switchSession, trigger, waitForCue, wire } =
    await mountComposer(t, { modelAuto: false })
  trigger.click()
  await waitForCue()
  const [old] = options()
  switchSession('other')
  assert.equal(picker(), null)
  assert.equal(trigger.getAttribute('aria-expanded'), 'false')
  assert.equal(press('Tab'), false)
  old.click()
  assert.deepEqual(drafts, [])
  trigger.click()
  await waitForCue()
  assert.deepEqual(wire.filter(call => call.method === 'start').map(call => call.args.sessionId), ['s', 'other'])
  assert.equal(options().length, 1)
})

test('manual clicks and Tab respect the current selection and never overwrite newly typed text', async t => {
  const { drafts, input, ledger, options, picker, press, render, span, trigger, waitForCue } =
    await mountComposer(t, { modelAuto: false, candidateCount: 2 })
  trigger.click()
  await waitForCue()
  const rows = options()
  span.end++
  rows[1].click()
  assert.equal(press('Tab'), false)
  span.end--
  span.draftRev++
  input.draft = 'Keep my own draft.'
  rows[0].click()
  assert.equal(press('Tab'), false)
  render()
  assert.equal(picker(), null)
  assert.equal(trigger.disabled, true)
  assert.deepEqual(drafts, [])
  assert.equal(input.draft, 'Keep my own draft.')
  assert.equal(ledger().some(row => ['accept', 'insert-failed'].includes(row.event)), false)
})

for (const [modelAuto, failure] of [[false, 'invalid'], [false, 'timeout'], [false, 'error'], [true, 'empty'], [true, 'abstained']]) {
  test(`picker retries ${modelAuto ? 'joined auto' : 'manual'} ${failure} only on an explicit retry`, async t => {
    const { document, drafts, editor, flushSync, ledger, press, render, retry, starts, status, trigger, waitFor, waitForCue } =
      await mountComposer(t, { modelAuto, outcomes: [failure] })
    trigger.focus()
    flushSync(() => trigger.click())
    assert.equal(document.activeElement, editor, 'activating dsh-nextcue returns focus to the composer')
    await waitFor(retry, 'failure should offer a deliberate retry in the picker')
    render()
    assert.equal(trigger.disabled, false)
    assert.equal(trigger.textContent, 'dsh-nextcue')
    assert.equal(retry().textContent, '重试')
    assert.ok(status().textContent.includes(({ invalid:'可用', timeout:'超时', error:'失败', empty:'可用', abstained:'自动请求' })[failure]))
    assert.deepEqual(starts, [modelAuto ? 'auto' : 'manual'])
    assert.equal(press('Tab'), false)
    const button = retry()
    flushSync(() => { button.click(); button.click() })
    button.click()
    await waitForCue()
    assert.equal(retry(), null)
    assert.deepEqual(starts, [modelAuto ? 'auto' : 'manual', 'manual'])
    const requests = ledger().filter(row => row.event === 'manual-request')
    assert.equal(requests.length, 2)
    assert.notEqual(requests[0].slateId, requests[1].slateId)
    flushSync(() => assert.equal(press('Tab'), true))
    assert.equal(drafts.length, 1)
  })
}

test('toggling the picker while it loads shares the request and enables Tab only when ready', async t => {
  const finish = Promise.withResolvers()
  const { flushSync, starts, trigger, waitForCue, press, drafts, picker, options, status, ledger } = await mountComposer(t, {
    modelAuto:false, onPoll:() => finish.promise,
  })
  flushSync(() => trigger.click())
  assert.equal(trigger.getAttribute('aria-busy'), 'true')
  assert.equal(trigger.textContent, 'dsh-nextcue')
  assert.equal(status().textContent, '正在生成建议…')
  assert.equal(press('Tab'), false)
  flushSync(() => trigger.click())
  assert.equal(picker(), null)
  assert.equal(trigger.getAttribute('aria-expanded'), 'false')
  flushSync(() => trigger.click())
  assert.equal(status().textContent, '正在生成建议…')
  assert.deepEqual(starts, ['manual'])
  finish.resolve()
  await waitForCue()
  assert.equal(trigger.getAttribute('aria-busy'), 'false')
  assert.equal(options().length, 1)
  assert.equal(ledger().filter(row => row.event === 'model-call').length, 1)
  assert.equal(press('Tab'), true)
  assert.equal(drafts.length, 1)
})

for (const [assessment, lang, expected] of [
  ['complete','zh','本轮任务已完成'], ['waiting_user','zh','补充信息'], ['withdrawn','zh','已撤回'],
  ['uncertain','en','No clear next message'], ['waiting_user','en','Your input'], ['SECRET DETAIL','zh','暂时没有把握'],
]) {
  test('manual no-draft status is visible and scoped to this turn: ' + assessment + '/' + lang, async t => {
    const { card, ledger, press, render, retry, starts, status, trigger, view, waitFor, drafts, picker } =
      await mountComposer(t, { modelAuto:false, outcomes:['abstained'], assessment })
    view.lang = lang
    render()
    trigger.click()
    await waitFor(() => status()?.textContent.includes(expected), 'missing visible reason')
    assert.equal(trigger.disabled, false)
    assert.equal(trigger.textContent, 'dsh-nextcue')
    assert.equal(retry(), null)
    assert.doesNotMatch(card.textContent, /SECRET DETAIL/)
    assert.equal(card.hasAttribute('data-dsh-nextcue-host'), false)
    assert.equal(press('Tab'), false)
    assert.deepEqual(drafts, [])
    assert.deepEqual(starts, ['manual'])
    assert.equal(ledger().some(row => row.event === 'impression'), false)
    Object.assign(view, { turn:2, opportunityId:'s:2' })
    render()
    assert.equal(status(), null)
    assert.equal(picker(), null)
    assert.equal(trigger.getAttribute('aria-expanded'), 'false')
    assert.equal(trigger.disabled, false)
    assert.equal(trigger.textContent, 'dsh-nextcue')
  })
}

test('a background abstention has no visible status until the user requests a suggestion', async t => {
  const { card, ledger, starts, trigger, waitFor, waitForCue } = await mountComposer(t, { outcomes:['abstained'] })
  await waitFor(() => ledger().some(row => row.modelOutcome === 'abstained'), 'no auto decision')
  assert.equal(card.querySelector('main [role=status]'), null)
  assert.equal(trigger.textContent, 'dsh-nextcue')
  trigger.click()
  await waitForCue()
  assert.deepEqual(starts, ['auto', 'manual'])
})

test('the automatic ghost and dock hint give way to the picker without a second request', async t => {
  const { card, flushSync, options, picker, starts, trigger, waitForCue } =
    await mountComposer(t, { candidateCount: 2 })
  await waitForCue()
  assert.ok(card.hasAttribute('data-dsh-nextcue-host'))
  assert.equal(card.querySelector('[data-dsh-nextcue] span[title]').textContent, candidates[0].zh)
  assert.equal(card.querySelector('[data-composer-dock] [role=status]').textContent, '按 Esc 忽略')
  assert.equal(picker(), null)
  const why=card.querySelector('[data-dsh-nextcue] [aria-haspopup="dialog"]')
  flushSync(() => why.click())
  const explanation=card.querySelector('[data-dsh-nextcue] [role="dialog"]')
  assert.match(explanation.textContent,/回复结束.*模型自评88 \/ 100/)
  assert.doesNotMatch(explanation.textContent,/idle-after-answer|model\.cue|model\.followup|—/)
  flushSync(() => why.click())
  flushSync(() => trigger.click())
  assert.deepEqual(options().map(option => option.getAttribute('aria-label')), candidates.slice(0, 2).map(text => text.zh))
  assert.deepEqual(options().map(option=>option.getAttribute('aria-posinset')),['1','2'])
  assert.equal(picker().querySelector('.nc-index'),null)
  assert.equal(card.querySelector('[data-dsh-nextcue]'), null)
  assert.equal(card.hasAttribute('data-dsh-nextcue-host'), false)
  assert.equal(card.querySelector('[data-composer-dock]').textContent, '')
  assert.deepEqual(starts, ['auto'])
})

test('an automatic abstention joined in another window leaves one manual action available', async t => {
  const { trigger, retry, starts, waitFor, waitForCue } = await mountComposer(t, {
    modelAuto:false, outcomes:['abstained'],
    onStart(value) { if (value.requestId === '1') value.sourceTrigger = 'auto' },
  })
  trigger.click()
  await waitFor(retry, 'joining an automatic request should allow a manual retry')
  assert.equal(starts.length, 1)
  retry().click()
  await waitForCue()
  assert.equal(starts.length, 2)
})

test('manual abstention never sends a second request on subsequent clicks', async t => {
  const { flushSync, ledger, picker, press, retry, starts, status, trigger, waitFor } =
    await mountComposer(t, { modelAuto: false, outcomes: ['abstained'] })
  trigger.click()
  await waitFor(() => ledger().some(row => row.modelOutcome === 'abstained'), 'missing abstention')
  await waitFor(status, 'missing reason for abstention')
  const message = status().textContent
  flushSync(() => trigger.click())
  assert.equal(picker(), null)
  flushSync(() => trigger.click())
  assert.equal(status().textContent, message)
  assert.equal(retry(), null)
  assert.equal(press('Tab'), false)
  assert.deepEqual(starts, ['manual'])
})

test('clearing records withdraws the active cue and prevents a new auto request on this turn', async t => {
  const { card, flushSync, ledger, picker, press, render, starts, trigger, view, waitForCue, window } = await mountComposer(t)
  await waitForCue()
  flushSync(() => trigger.click())
  assert.ok(picker())
  assert.deepEqual(starts, ['auto'])
  const key = 'dsh-cue.ledger.v2'
  window.localStorage.removeItem(key)
  flushSync(() => window.dispatchEvent(new window.StorageEvent('storage', { key, storageArea: window.localStorage })))
  assert.equal(press('Tab'), false)
  assert.equal(picker(), null)
  assert.equal(card.hasAttribute('data-dsh-nextcue-host'), false)
  view.opportunityId = 's:1:revision'
  render()
  assert.deepEqual(ledger(), [])
  assert.deepEqual(starts, ['auto'])
  Object.assign(view, { turn: 2, opportunityId: 's:2' })
  render()
  await waitForCue()
  assert.deepEqual(starts, ['auto', 'auto'])
})

for (const supportsWait of [true, false]) {
  test(`mounted poll sends exactly the wire fields for ${supportsWait ? 'waiting' : 'legacy'} hosts`, async t => {
    const { waitForCue, wire } = await mountComposer(t, { supportsWait })
    await waitForCue()
    assert.deepEqual(wire.map(({ method }) => method), ['start', 'poll'])
    assert.deepEqual(wire[1].args, { sessionId: 's', requestId: '1', ...(supportsWait ? { waitForCompletion: true } : {}) })
  })
}

for (const cached of [true, false]) {
  test(`legacy ${cached ? 'cached' : 'live'} handle waits only where needed, including after a pending poll`, async t => {
    const sequence = []
    const { window, ledger, setHidden, waitForCue, wire } = await mountComposer(t, {
      hidden: true, supportsWait: false, pendingPolls: 1,
      onStart(result) { result.cached = cached },
      onPoll() { sequence.push('poll') },
    })
    const schedule = window.setTimeout.bind(window)
    window.setTimeout = (fn, ms, ...args) => {
      if (ms === 150) sequence.push('backoff')
      return schedule(fn, ms === 150 ? 0 : ms, ...args)
    }
    setHidden(false)
    await waitForCue()
    assert.deepEqual(sequence, [...(cached ? [] : ['backoff']), 'poll', 'backoff', 'poll'])
    assert.deepEqual(wire.map(({ method }) => method), ['start', 'poll', 'poll'])
    assert.equal(ledger().filter(row => row.event === 'model-call').length, cached ? 0 : 1)
  })
}

test('hidden pages defer spending, preserve live charges and measure display only on return', async t => {
  const finish = Promise.withResolvers()
  const { card, ledger, setHidden, starts, trigger, waitFor, waitForCue, window } =
    await mountComposer(t, { hidden: true, onPoll: () => finish.promise })
  assert.equal(trigger.disabled, true)
  assert.deepEqual(starts, [])
  assert.equal(ledger().some(row => row.event === 'model-attempt'), false)
  setHidden(false)
  assert.deepEqual(starts, ['auto'])
  setHidden(true)
  finish.resolve()
  await waitFor(() => ledger().some(row => row.event === 'model-call'), 'call must still settle while hidden')
  assert.equal(ledger().some(row => row.event === 'impression'), false)
  assert.equal(card.hasAttribute('data-dsh-nextcue-host'), false)
  window.Date.now = () => Date.now() + 4500
  setHidden(false)
  await waitForCue()
  setHidden(true)
  setHidden(false)
  await waitForCue()
  const impressions = ledger().filter(row => row.event === 'impression')
  assert.equal(impressions.length, 1)
  assert.ok(impressions[0].firstDisplayMs >= 4500, 'time in background must not be subtracted')
  assert.deepEqual(starts, ['auto'])
})

for (const joined of [true, false]) {
  test(`auto age crossed mid-poll ${joined ? 'honors a manual join' : 'retires the pending result'}`, async t => {
    const finish = Promise.withResolvers()
    const { card, flushSync, ledger, setHidden, starts, trigger, view, waitFor, waitForCue, window } =
      await mountComposer(t, { hidden: true, onPoll: () => finish.promise })
    view.endedAt = Date.now() - 15 * 60_000 + 5000
    setHidden(false)
    assert.deepEqual(starts, ['auto'])
    if (joined) flushSync(() => trigger.click())
    window.Date.now = () => Date.now() + 10000
    finish.resolve()
    await waitFor(() => ledger().some(row => row.event === 'model-call'), 'missing terminal usage')
    if (!joined) {
      assert.equal(card.hasAttribute('data-dsh-nextcue-host'), false)
      assert.equal(ledger().some(row => row.event === 'impression'), false)
      flushSync(() => trigger.click())
    }
    await waitForCue()
    assert.deepEqual(starts, joined ? ['auto'] : ['auto', 'manual'])
    assert.deepEqual(ledger().filter(row => row.event === 'model-call').map(row => row.trigger), starts)
    assert.deepEqual(ledger().filter(row => row.event === 'impression').map(row => row.trigger), ['manual'])
  })
}

test('a manual result that expired while hidden can be refreshed on a new click', async t => {
  const finish = Promise.withResolvers()
  const { card, flushSync, ledger, picker, setHidden, starts, trigger, waitFor, waitForCue, window } =
    await mountComposer(t, { modelAuto: false, onPoll: () => finish.promise })
  flushSync(() => trigger.click())
  setHidden(true)
  finish.resolve()
  await waitFor(() => ledger().some(row => row.event === 'model-call'), 'missing manual usage')
  window.Date.now = () => Date.now() + 61000
  setHidden(false)
  assert.equal(picker(), null)
  assert.equal(trigger.getAttribute('aria-expanded'), 'false')
  assert.equal(card.hasAttribute('data-dsh-nextcue-host'), false)
  assert.deepEqual(starts, ['manual'])
  assert.equal(trigger.disabled, false)
  flushSync(() => trigger.click())
  await waitForCue()
  assert.deepEqual(starts, ['manual', 'manual'])
  assert.equal(ledger().filter(row => row.event === 'impression').length, 1)
})

test('expired options refuse a click or Tab before the expiry timer gets a turn', async t => {
  const { drafts, ledger, options, press, trigger, waitForCue, window } =
    await mountComposer(t, { modelAuto: false, candidateCount: 2 })
  trigger.click()
  await waitForCue()
  window.Date.now = () => Date.now() + 61000
  options()[1].click()
  assert.equal(press('Tab'), false)
  assert.deepEqual(drafts, [])
  assert.equal(ledger().some(row => ['accept', 'insert-failed'].includes(row.event)), false)
})

for (const stale of [true, false]) {
  test(`typing during a joined auto start cancels one ${stale ? 'mismatched' : 'matching'} handle`, async t => {
    const start = Promise.withResolvers()
    const { drafts, flushSync, input, ledger, press, render, starts, trigger, waitFor, wire } =
      await mountComposer(t, { onStart(result) {
        if (stale) result.opportunityId = 's:stale'
        return start.promise
      } })
    flushSync(() => trigger.click())
    input.draft = 'My own draft'
    render()
    start.resolve()
    await waitFor(() => ledger().some(row => ['model-result', 'model-call'].includes(row.event)), 'missing settlement')
    assert.deepEqual(starts, ['auto'])
    assert.deepEqual(wire.filter(call => call.method === 'cancel'), [
      { method: 'cancel', args: { sessionId: 's', requestId: '1' } },
    ])
    assert.equal(wire.filter(call => call.method === 'poll').length, stale ? 0 : 1)
    if (stale) assert.ok(ledger().some(row => row.billingUnknown && row.error === 'stale'))
    else assert.equal(ledger().filter(row => row.event === 'model-call').length, 1)
    assert.equal(press('Tab'), false)
    assert.equal(input.draft, 'My own draft')
    input.draft = ''
    render()
    assert.deepEqual(drafts, [])
    assert.equal(ledger().some(row => row.event === 'impression'), false)
    assert.deepEqual(starts, ['auto'])
  })
}

test('a late handle for an earlier turn cannot cancel or overwrite the active one', async t => {
  const first = Promise.withResolvers()
  const { card, ledger, render, starts, view, waitFor, waitForCue, wire } =
    await mountComposer(t, { onStart: result => result.turn === 1 ? first.promise : undefined })
  Object.assign(view, { turn: 2, opportunityId: 's:2' })
  render()
  await waitForCue()
  first.resolve()
  await waitFor(() => ledger().filter(row => row.event === 'model-call').length === 2, 'missing final usage')
  assert.deepEqual(starts, ['auto', 'auto'])
  assert.deepEqual(wire.filter(call => call.method === 'cancel').map(call => call.args.requestId), ['1'])
  assert.equal(ledger().find(row => row.modelOutcome === 'cancelled')?.turnKey, 's:turn:1')
  assert.deepEqual(ledger().filter(row => row.event === 'impression').map(row => row.opportunityId), ['s:2'])
  assert.equal(card.hasAttribute('data-dsh-nextcue-host'), true)
})

test('hiding the trigger after joining auto preserves the original eligible request', async t => {
  const finish = Promise.withResolvers()
  const { flushSync, ledger, starts, trigger, waitForCue, window } =
    await mountComposer(t, { onPoll: () => finish.promise })
  flushSync(() => trigger.click())
  const key = 'dsh-cue.settings.v1'
  window.localStorage.setItem(key, JSON.stringify({ modelAuto: true, showTrigger: false }))
  flushSync(() => window.dispatchEvent(new window.StorageEvent('storage', { key, storageArea: window.localStorage })))
  finish.resolve()
  await waitForCue()
  assert.deepEqual(starts, ['auto'])
  assert.deepEqual(ledger().filter(row => row.event === 'impression').map(row => row.trigger), ['auto'])
})

test('a pending model change removes the local draft and only a new click regenerates', async t => {
  const { card, drafts, editor, flushSync, ledger, press, render, selection, starts, trigger, waitForCue } =
    await mountComposer(t)
  await waitForCue()
  assert.deepEqual(starts, ['auto'])
  selection.next = { provider:'new-provider', model:'new-model' }
  render()
  assert.equal(card.hasAttribute('data-dsh-nextcue-host'), false)
  editor.focus()
  assert.equal(press('Tab'), false)
  assert.deepEqual(drafts, [])
  assert.deepEqual(starts, ['auto'])
  flushSync(() => trigger.click())
  await waitForCue()
  assert.deepEqual(starts, ['auto','manual'])
  assert.doesNotMatch(JSON.stringify(ledger()), /new-provider|new-model/)
})
