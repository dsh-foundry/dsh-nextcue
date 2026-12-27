import test from 'node:test'
import assert from 'node:assert/strict'
import { loadClientRuntime } from './client-runtime.mjs'
import meta from '../package.json' with { type: 'json' }

const oldBuild = meta.version === '0.1.0-beta.1' ? '0.1.0-beta.0' : '0.1.0-beta.1'
const SETTINGS = 'dsh-cue.settings.v1'
const LEDGER = 'dsh-cue.ledger.v2'
const LEGACY = 'dsh-cue.ledger.v1'
const MEMORY = 'dsh-cue.memory.v1'
const DISMISSED = 'dsh-cue.dismissed.v1'
const FATIGUE = 'dsh-cue.fatigue.v1'
const ARCHIVE = 'dsh-nextcue.keep-traces.v1'
const tabs = ['general', 'overview', 'adoption', 'model', 'performance']

// Exercise the registered settings section in its own browser realm. No chat
// session is mounted and all ledger data is local to this synthetic window.
async function mount(t, lang = 'en', rows = [], setup) {
  const { JSDOM, VirtualConsole, react, reactDOM, cue } = loadClientRuntime()
  const errors = [], calls = [], disposers = []
  const virtualConsole = new VirtualConsole()
  virtualConsole.on('jsdomError', error => errors.push(error))
  const dom = new JSDOM('<main></main>', {
    url: 'https://nextcue.invalid/', runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole,
  })
  const { window } = dom
  const { document, localStorage } = window
  const context = dom.getInternalVMContext()
  let root, Settings, strings, connected = false
  const disposeEffects = () => { for (const dispose of disposers.splice(0).reverse()) dispose() }
  t.after(() => {
    try {
      root?.unmount()
      disposeEffects()
    } finally { window.close() }
    assert.deepEqual(errors, [])
    assert.deepEqual(calls, [], 'settings must not request model suggestions')
  })
  localStorage.setItem(SETTINGS, JSON.stringify({ modelAuto: true, autoBudget: '100k' }))
  localStorage.setItem(LEDGER, JSON.stringify([
    ...rows,
    { event: 'impression', ts: Date.now(), source: 'model.followup', trigger: 'auto', sessionId: 'private-fixture' },
    { event: 'accept', ts: Date.now(), source: 'model.followup', trigger: 'auto' },
  ]))
  localStorage.setItem(LEGACY, JSON.stringify([{ event: 'manual-request' }]))
  setup?.({ window, localStorage })
  react.runInContext(context)
  reactDOM.runInContext(context)
  window.__ModuleLoader__ = {
    load({ factory }) {
      factory(name => {
        assert.equal(name, 'react')
        return window.React
      }).apply({
        locale: { register(_namespace, dictionaries) { strings = dictionaries[lang] } },
        remote: { async $mount() {} },
        inject(_names, fn) {
          connected = true
          const nextCueSuggestions = Object.fromEntries(['start', 'poll', 'cancel'].map(key => [key, () => calls.push(key)]))
          return fn({ remote: { nextCueSuggestions } })
        },
        effect(fn) {
          const dispose = fn()
          if (typeof dispose === 'function') disposers.push(dispose)
        },
        slots: {
          inject: (_name, fn) => fn(),
          register({ name, id }, component) {
            if (name === 'settings.section' && id === 'nextcue') Settings = component
          },
        },
      })
    },
  }
  cue.runInContext(context)
  await new Promise(resolve => setImmediate(resolve))
  assert.ok(connected && Settings && strings)
  const { flushSync } = window.ReactDOM
  const translate = key => strings[key] ?? key
  root = window.ReactDOM.createRoot(document.querySelector('main'))
  flushSync(() => root.render(window.React.createElement(Settings, { t: translate })))
  const find = selector => document.querySelector(selector)
  const all = selector => [...document.querySelectorAll(selector)]
  const tab = id => find('button[role="tab"][data-tab="' + id + '"]')
  const action = id => find('[data-action="' + id + '"]')
  const toggle = name => all('[role="switch"]').find(el => el.getAttribute('aria-label') === translate('settings.' + name))
  const storageEvent = (key, newValue = null, storageArea = localStorage) => flushSync(() => {
    window.dispatchEvent(new window.StorageEvent('storage', { key, newValue, storageArea }))
  })
  const click = element => flushSync(() => element.click())
  const open = id => click(tab(id))
  const press = key => {
    const event = new window.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })
    flushSync(() => document.activeElement.dispatchEvent(event))
    return event.defaultPrevented
  }
  return { window, document, localStorage, translate, all, tab, action, click, open, press, toggle, storageEvent, disposeEffects }
}

function active(ui, id) {
  const selected = ui.tab(id)
  assert.ok(selected, 'missing tab ' + id)
  assert.deepEqual(ui.all('[role="tab"][aria-selected="true"]'), [selected])
  assert.deepEqual(ui.all('[role="tab"]').filter(tab => tab.tabIndex === 0), [selected])
  const panels = ui.all('[role="tabpanel"]:not([hidden])')
  assert.equal(panels.length, 1)
  const [panel] = panels
  assert.ok(panel.id && selected.id)
  assert.equal(selected.getAttribute('aria-controls'), panel.id)
  assert.equal(panel.getAttribute('aria-labelledby'), selected.id)
  assert.doesNotMatch(panel.textContent, /settings\.|private-fixture|NaN|Infinity/)
  return panel
}

// JSDOM has no IndexedDB. Provide only empty totals and the clear operation.
// check-trace-archive.mjs exercises real Chromium commits, aborts and restart.
function recoverStorage(ui) {
  const stores = []
  ui.window.indexedDB = {
    open() {
      const request = { result: {
        transaction() {
          const tx = { objectStore: name => ({
            clear: () => stores.push(name),
            getAll() {
              const request = { result: [] }
              queueMicrotask(() => request.onsuccess())
              return request
            },
          }) }
          queueMicrotask(() => tx.oncomplete())
          return tx
        },
      } }
      queueMicrotask(() => request.onsuccess())
      return request
    },
  }
  return stores
}

test('trace history starts off, requires explicit opt-in and stops when the preference is removed', async t => {
  const ui = await mount(t, 'en', [], recoverStorage)
  const { localStorage, click, storageEvent } = ui
  const button = ui.toggle('archive')
  assert.equal(button.disabled, false)
  assert.equal(button.getAttribute('aria-checked'), 'false')
  assert.equal(localStorage.getItem(ARCHIVE), null)
  click(button)
  assert.equal(localStorage.getItem(ARCHIVE), 'true')
  assert.equal(button.getAttribute('aria-checked'), 'true')
  localStorage.removeItem(ARCHIVE)
  storageEvent(ARCHIVE)
  assert.equal(button.getAttribute('aria-checked'), 'false')
  assert.equal(button.disabled, false)
})

for (const value of ['true', 'false', '"true"', '{']) {
  test('trace history honors only saved booleans at startup (' + value + ')', async t => {
    const ui = await mount(t, 'en', [], env => {
      recoverStorage(env)
      env.localStorage.setItem(ARCHIVE, value)
    })
    const button = ui.toggle('archive')
    assert.equal(button.getAttribute('aria-checked'), String(value === 'true'))
    assert.equal(button.disabled, value !== 'true' && value !== 'false')
    assert.equal(ui.localStorage.getItem(ARCHIVE), value)
  })
}

async function expectClearResult(ui, stores, success) {
  for (let i=0;i<50 && !ui.action('clear');i++) await new Promise(resolve=>setTimeout(resolve,5))
  assert.deepEqual(stores.splice(0), ['events','prompts','totals'])
  assert.equal(ui.all('[role="alert"]').length, success ? 0 : 1)
  assert.equal(ui.all('[role="status"]').length, success ? 1 : 0)
  const message = ui.all(success ? '[role="status"]' : '[role="alert"]')[0]
  assert.equal(message.textContent.trim(), ui.translate(success ? 'settings.cleared' : 'settings.clearFailed'))
}

function rulesEditor(ui) {
  const {window,all,click,localStorage}=ui
  const field=()=>all('textarea[data-generation-rules]')[0]
  const save=()=>all('[data-rules-save]')[0]
  const clear=()=>all('[data-rules-clear]')[0]
  const valueSetter=Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype,'value').set
  return {
    field, save, clear, status:()=>all('[data-rules-status]')[0].textContent,
    stored:()=>JSON.parse(localStorage.getItem(SETTINGS)),
    edit:value=>window.ReactDOM.flushSync(()=>{
      valueSetter.call(field(),value)
      field().dispatchEvent(new window.Event('input',{bubbles:true}))
    }),
    commit:()=>click(save()),
  }
}

for (const lang of ['zh','en']) {
  test('generation rules are a local draft until saved and can be cleared ('+lang+')', async t=>{
    const ui=await mount(t,lang)
    const {field,save,clear,status,stored,edit,commit}=rulesEditor(ui)
    const {click,translate,open}=ui
    const label=name=>translate('settings.rules'+name)
    assert.equal(field().labels[0].textContent,label(''))
    assert.equal(field().placeholder,label('Example'))
    assert.equal(status(),label('Default'))
    assert.ok(save().disabled && clear().disabled)
    const rules='优先验证结果。\nKeep drafts concise.'
    edit('  '+rules+'  ')
    assert.equal(status(),label('Unsaved'))
    click(ui.toggle('trigger'))
    open('model')
    open('general')
    assert.equal(field().value,'  '+rules+'  ')
    assert.equal(stored().generationRules,undefined)
    commit()
    assert.equal(status(),label('Active'))
    assert.equal(field().value,rules)
    assert.equal(stored().generationRules,rules)
    assert.ok(save().disabled)
    click(ui.toggle('trigger'))
    assert.equal(stored().generationRules,rules)
    click(clear())
    assert.equal(save().textContent,label('Restore'))
    assert.equal(stored().generationRules,rules)
    click(clear()) // cancel the pending reset
    assert.equal(field().value,rules)
    click(clear())
    commit()
    assert.equal(field().value,'')
    assert.equal(status(),label('Default'))
    assert.ok(!('generationRules' in stored()))
    assert.equal(stored().modelAuto,true)
    assert.equal(stored().showTrigger,true)
    assert.doesNotMatch(ui.localStorage.getItem(LEDGER),/Keep drafts concise/)
  })
}

test('the rules editor blocks oversized or credential-like text without truncating or saving it', async t=>{
  const ui=await mount(t)
  const {field,save,status,stored,edit,commit}=rulesEditor(ui)
  const limit='🙂'.repeat(1000)
  edit(limit)
  commit()
  assert.equal(stored().generationRules,limit)
  for (const [text,key] of [[limit+'x','rulesTooLong'], ['password = '+'example'.repeat(2),'rulesSecret']]) {
    edit(text)
    assert.equal(field().value,text)
    assert.equal(field().getAttribute('aria-invalid'),'true')
    assert.equal(status(),ui.translate('settings.'+key))
    assert.ok(save().disabled)
    commit()
    assert.equal(stored().generationRules,limit)
  }
})

test('rule edits survive write failures and retry, while clean fields follow remote updates', async t=>{
  const ui=await mount(t)
  const {field,save,status,stored,edit,commit}=rulesEditor(ui)
  const remote=value=>{
    const config=JSON.stringify({...stored(),generationRules:value})
    ui.localStorage.setItem(SETTINGS,config)
    ui.storageEvent(SETTINGS,config)
  }
  remote('Use bullets')
  assert.equal(field().value,'Use bullets')
  edit('One sentence')
  remote('Ask a question')
  assert.equal(field().value,'One sentence')
  const storage=ui.window.Storage.prototype
  const write=storage.setItem
  storage.setItem=()=>{throw Error('quota')}
  commit()
  assert.equal(status(),ui.translate('settings.rulesFailed'))
  assert.equal(stored().generationRules,'Ask a question')
  assert.equal(field().value,'One sentence')
  assert.ok(!save().disabled)
  storage.setItem=write
  commit()
  assert.equal(stored().generationRules,'One sentence')
  assert.equal(status(),ui.translate('settings.rulesActive'))
  remote('Prefer brief drafts')
  assert.equal(field().value,'Prefer brief drafts')
})

test('the budget notice includes saved rules only and follows reset', async t=>{
  const ui=await mount(t,'en',[
    {event:'model-call',ts:Date.now(),trigger:'auto',usage:{inputTokens:86000}},
  ])
  const {edit,commit,clear}=rulesEditor(ui)
  const notice=/14,000 tokens left, below the (\d+,\d+)-token reserve/
  edit('建议下一步。'.repeat(100))
  assert.doesNotMatch(active(ui,'general').textContent,notice)
  commit()
  const match=active(ui,'general').textContent.match(notice)
  assert.ok(match && Number(match[1].replace(',',''))>14000)
  ui.open('model')
  assert.match(active(ui,'model').textContent,notice)
  ui.open('general')
  ui.click(clear())
  assert.match(active(ui,'general').textContent,notice)
  commit()
  assert.doesNotMatch(active(ui,'general').textContent,notice)
})

test('tone is optional, persisted only on an explicit selection and removable without a request', async t=>{
  const ui=await mount(t,'zh')
  const {window,localStorage,translate,all,storageEvent}=ui
  const select=all('select').find(el=>el.getAttribute('aria-label')===translate('settings.phrasing'))
  const set=value=>window.ReactDOM.flushSync(()=>{
    select.value=value
    select.dispatchEvent(new window.Event('change',{bubbles:true}))
  })
  const config=()=>JSON.parse(localStorage.getItem(SETTINGS))
  assert.equal(select.value,'auto')
  assert.ok(!('phrasing' in config()))
  for (const key of ['polite','direct','auto']) {
    set(key)
    assert.equal(select.value,key)
    assert.equal(config().phrasing,key==='auto'?undefined:key)
    assert.equal(config().modelAuto,true)
    assert.equal(config().autoBudget,'100k')
  }
  localStorage.setItem(SETTINGS,JSON.stringify({...config(),phrasing:'private-fields'}))
  storageEvent(SETTINGS,localStorage.getItem(SETTINGS))
  assert.equal(select.value,'auto')
  assert.ok(!ui.document.body.textContent.includes('private-fields'))
  window.Storage.prototype.setItem=()=>{throw Error('Storage full')}
  set('polite')
  assert.equal(select.value,'auto')
})

for (const lang of ['zh', 'en']) {
  test('settings render one localized panel per tab without changing preferences or calling the model (' + lang + ')',
    async t => {
      const ui = await mount(t, lang)
      const initial = ui.localStorage.getItem(SETTINGS)
      const buttons = ui.all('[role="tablist"] button[role="tab"]')
      assert.deepEqual(buttons.map(button => button.dataset.tab), tabs)
      active(ui, 'general')
      for (const button of buttons) {
        assert.match(button.textContent, lang === 'zh' ? /[\u3400-\u9fff]/u : /[A-Za-z]/u)
        assert.doesNotMatch(button.textContent, /settings\./)
        ui.click(button)
        active(ui, button.dataset.tab)
      }
      assert.equal(ui.localStorage.getItem(SETTINGS), initial)
    })
}

test('overview and model usage apply the metric grid and detail row styles', async t => {
  const ui = await mount(t)
  ui.open('overview')
  const grid = active(ui, 'overview').querySelector('dl.nextcue-kpis')
  assert.ok(grid)
  assert.equal(grid.querySelectorAll(':scope > [data-metric]').length, 4)
  assert.equal(ui.window.getComputedStyle(grid).display, 'grid')
  ui.open('model')
  const detail = active(ui, 'model').querySelector('dl.nextcue-details > [data-metric="today"]')
  assert.ok(detail)
  assert.equal(ui.window.getComputedStyle(detail).display, 'flex')
})

for (const lang of ['zh','en']) {
  test('daily reserve, depleted budget and unlimited budget use distinct localized notices ('+lang+')', async t=>{
    const ui=await mount(t,lang)
    const {open,click,localStorage,storageEvent,translate}=ui
    const today=Date.now()
    function set(used,reserved=0) {
      const ledger=JSON.stringify([
        {event:'model-call',ts:today,trigger:'auto',usage:{inputTokens:used}},
        {event:'model-attempt',ts:today,trigger:'auto',attemptId:'pending',estimatedTokens:reserved},
      ])
      localStorage.setItem(LEDGER,ledger)
      storageEvent(LEDGER,ledger)
    }
    const reserve=translate('settings.budgetReserve').replace('{left}','10,000').replace('{reserve}','14,000')
    const empty=translate('settings.budgetReached')
    set(76000,14000)
    for (const tab of ['general','model','performance']) {
      open(tab)
      assert.ok(active(ui,tab).textContent.includes(reserve),tab)
    }
    open('general')
    set(86000)
    assert.doesNotMatch(active(ui,'general').textContent,/14,000/)
    set(86001)
    assert.match(active(ui,'general').textContent,/13,999/)
    set(100000)
    assert.ok(active(ui,'general').textContent.includes(empty))
    click(ui.all('button').find(button=>button.textContent===translate('settings.budget.unlimited')))
    assert.ok(!active(ui,'general').textContent.includes(empty))
    set(90000)
    assert.ok(!active(ui,'general').textContent.includes(reserve))
  })
}

test('automatic options fold without resetting the budget, and inactive counters stay off the page', async t=>{
  const ui=await mount(t,'zh')
  const group=ui.document.querySelector('[data-auto-options]')
  assert.equal(group.open,true)
  ui.click(ui.toggle('modelAuto'))
  assert.equal(group.open,false)
  assert.equal(ui.toggle('modelFirstOnly').disabled,true)
  const saved=ui.localStorage.getItem(SETTINGS)
  ui.click(group.querySelector('summary'))
  assert.equal(group.open,true)
  assert.equal(group.querySelector('[aria-pressed=true]').textContent,'100k')
  assert.equal(ui.localStorage.getItem(SETTINGS),saved)
  ui.open('model')
  assert.equal(active(ui,'model').querySelector('.nextcue-counts,.nextcue-stack'),null)
  ui.open('performance')
  assert.equal(active(ui,'performance').querySelector('table'),null)
  ui.open('adoption')
  const panel=active(ui,'adoption')
  assert.equal(panel.querySelector('[data-adoption-details]'),null)
  assert.match(panel.textContent,/符合自动提示条件/)
  assert.equal(ui.localStorage.getItem(SETTINGS),saved)
})

test('the tab list moves keyboard focus, wraps at both ends and lets Tab leave', async t => {
  const ui = await mount(t)
  ui.tab('general').focus()
  for (const [key, id] of [['ArrowLeft','performance'], ['ArrowRight','general'],
    ['ArrowRight','overview'], ['End','performance'], ['Home','general']]) {
    ui.press(key)
    active(ui, id)
    assert.equal(ui.document.activeElement, ui.tab(id))
  }
  assert.equal(ui.press('Tab'), false)
})

test('without current samples the version picker shows tagged history, with explicit current and past views', async t => {
  const old = { build: oldBuild, trigger: 'auto', attemptId: 'old', ts: Date.now() }
  const ui = await mount(t, 'zh', [
    { ...old, event: 'model-call', modelOutcome: 'accepted', prepareMs: 12, firstTextMs: 62, firstCandidateMs: 120 },
    { ...old, event: 'impression', carrier: 'ghost', source: 'model.followup',
      delivery: 'live', position: 0, firstDisplayMs: 650, turnDisplayMs: 700 },
  ])
  ui.open('performance')
  const panel = active(ui, 'performance')
  const row = metric => [...panel.querySelectorAll('tr[data-metric="' + metric + '"] td')].map(td => td.textContent)
  const selector = panel.querySelector('select')
  assert.equal(selector.value, 'all')
  assert.match(panel.textContent, /正在显示全部版本/)
  assert.deepEqual(row('prepare'), ['12 ms', '12 ms', '1'])
  assert.deepEqual(row('firstDisplay'), ['650 ms', '650 ms', '1'])
  selector.selectedIndex = 1
  ui.window.ReactDOM.flushSync(() => selector.dispatchEvent(new ui.window.Event('change', { bubbles: true })))
  assert.match(panel.textContent, /选择“全部版本”/)
  for (const stage of ['prepare','firstText','firstDisplay','turnDisplay']) assert.deepEqual(row(stage),[])
  assert.equal(panel.querySelectorAll('table').length,1)
  assert.deepEqual(row('firstCandidate'), ['120 ms', '120 ms', '1'])
  selector.value = old.build
  ui.window.ReactDOM.flushSync(() => selector.dispatchEvent(new ui.window.Event('change', { bubbles: true })))
  assert.deepEqual(row('prepare'), ['12 ms', '12 ms', '1'])
  assert.deepEqual(row('firstText'), ['62 ms', '62 ms', '1'])
  assert.deepEqual(row('firstDisplay'), ['650 ms', '650 ms', '1'])
  assert.deepEqual(row('turnDisplay'), ['700 ms', '700 ms', '1'])
  assert.deepEqual(row('firstCandidate'), ['120 ms', '120 ms', '1'])
  ui.open('overview')
  assert.equal(active(ui, 'overview').querySelector('[data-metric="impressions"] dd').textContent, '2')
})

test('another window supplies the first current sample without closing settings or mixing builds', async t => {
  const base = { build:oldBuild, trigger:'auto', attemptId:'same-id', sessionId:'same', ts:Date.now() }
  const call = { ...base, event:'model-call', modelOutcome:'accepted', prepareMs:15, firstTextMs:120 }
  const display = { ...base, event:'impression', carrier:'ghost', source:'model.followup',
    delivery:'live', position:0, firstDisplayMs:650, turnDisplayMs:680 }
  const ui = await mount(t, 'en', [call, display])
  ui.open('performance')
  const panel = active(ui, 'performance')
  const select = panel.querySelector('select')
  const current = select.options[1].value
  const displayed = () => panel.querySelector('[data-metric="displayed"] dd').textContent
  const timing = () => Array.from(panel.querySelectorAll('tr[data-metric="firstDisplay"] td'), el => el.textContent)
  assert.equal(select.value, 'all')
  assert.equal(displayed(), '1/1')
  const rows = [call, display, { ...call, build:current }, { ...display, build:current, sessionId:'other' }]
  function append() {
    const json = JSON.stringify(rows)
    ui.localStorage.setItem(LEDGER, json)
    ui.storageEvent(LEDGER, json)
  }
  append()
  assert.equal(select.value, current)
  assert.equal(displayed(), '0/1')
  assert.match(panel.textContent, /no verified display/)
  rows.push({ ...display, build:current, firstDisplayMs:125 })
  append()
  assert.equal(displayed(), '1/1')
  assert.deepEqual(timing(), ['125 ms','125 ms','1'])
  select.value = 'all'
  ui.window.ReactDOM.flushSync(() => select.dispatchEvent(new ui.window.Event('change', { bubbles:true })))
  assert.equal(displayed(), '2/2')
  assert.deepEqual(timing(), ['125 ms','650 ms','2'])
  rows.push({ ...call, build:current, billingUnknown:true, attemptId:'missing' },
    { ...display, build:current, attemptId:'missing' }, { ...call, build:current },
    { ...display, build:current }, { ...call, build:current, trigger:'manual', attemptId:'manual' })
  append()
  assert.equal(displayed(), '2/2')
  assert.equal(select.value,'all')
  ui.localStorage.removeItem(LEDGER)
  ui.storageEvent(LEDGER)
  assert.equal(panel.querySelector('[data-metric="displayed"]'), null)
  assert.equal(panel.querySelector('table'),null)
  assert.equal(panel.querySelector('select'), null)
})

test('empty timing explains legacy, disabled, unconfirmed and manual-only traffic', async t => {
  const auto = { ts:Date.now(), trigger:'auto', event:'model-call', attemptId:'legacy', firstCandidateMs:450 }
  const ui = await mount(t, 'en', [auto, { ...auto, build:oldBuild, trigger:'manual' }])
  ui.open('performance')
  const panel = active(ui, 'performance')
  const build = panel.querySelector('select').value
  const setRows = rows => {
    const json = JSON.stringify(rows)
    ui.localStorage.setItem(LEDGER, json)
    ui.storageEvent(LEDGER, json)
  }
  assert.match(panel.textContent,/Older records without a version/)
  assert.match(panel.textContent,/450 ms/)
  assert.equal(panel.querySelector('[data-metric="displayed"]'),null)
  assert.doesNotMatch(panel.textContent,/0\/0/)
  setRows([{ ...auto, build, trigger:'manual' }])
  assert.match(panel.textContent,/Only manual calls/)
  setRows([{ ...auto, build, event:'model-attempt' }])
  assert.match(panel.textContent,/No fresh calls have been confirmed/)
  setRows([{ ...auto, build, attemptId:null }])
  assert.match(panel.textContent,/Incomplete automatic call records/)
  ui.open('general')
  ui.click(ui.toggle('modelAuto'))
  ui.open('performance')
  assert.match(active(ui, 'performance').textContent,/Automatic suggestions are off/)
})

test('a switch and token budget survive tab navigation, cancelling and confirming a ledger reset', async t => {
  const ui = await mount(t)
  const { click, action, open, localStorage } = ui
  const read = () => JSON.parse(localStorage.getItem(SETTINGS))
  const budget = () => ui.all('button').find(el => el.textContent === ui.translate('settings.budget.500k'))
  const toggle = () => ui.all('[role="switch"]').find(el => el.getAttribute('aria-label') === ui.translate('settings.modelFirstOnly'))
  const ledger = localStorage.getItem(LEDGER)
  const legacy = localStorage.getItem(LEGACY)
  click(budget())
  click(toggle())
  assert.equal(read().autoBudget, '500k')
  assert.equal(read().modelFirstOnly, true)
  const updated = localStorage.getItem(SETTINGS)
  click(action('clear'))
  assert.ok(action('confirm-clear'))
  click(action('cancel-clear'))
  assert.equal(action('confirm-clear'), null)
  click(action('clear'))
  open('overview')
  open('general')
  assert.equal(action('confirm-clear'), null)
  assert.equal(toggle().getAttribute('aria-checked'), 'true')
  assert.equal(budget().getAttribute('aria-pressed'), 'true')
  assert.equal(localStorage.getItem(LEDGER), ledger)
  assert.equal(localStorage.getItem(LEGACY), legacy)
  click(action('clear'))
  click(action('confirm-clear'))
  assert.equal(localStorage.getItem(LEDGER), null)
  assert.equal(localStorage.getItem(LEGACY), null)
  assert.equal(localStorage.getItem(SETTINGS), updated)
  assert.equal(ui.all('[role="status"]').length,0)
  assert.equal(ui.all('[role="alert"]')[0].textContent.trim(), ui.translate('settings.clearFailed'))
  const stores = recoverStorage(ui)
  click(action('clear'))
  click(action('confirm-clear'))
  await expectClearResult(ui,stores,true)
  assert.equal(localStorage.getItem(SETTINGS), updated)
  open('overview')
  active(ui, 'overview')
})

test('settings merge queued opt-outs before local edits and ignore stale or session-storage events', async t => {
  const { window, localStorage, storageEvent, toggle, click } = await mount(t)
  const auto = () => toggle('modelAuto').getAttribute('aria-checked')
  const original = localStorage.getItem(SETTINGS)
  localStorage.setItem(SETTINGS, JSON.stringify({ modelAuto: false, enabled: false, autoBudget: '500k' }))
  storageEvent(SETTINGS, null, window.sessionStorage)
  assert.equal(auto(), 'true')
  click(toggle('trigger'))
  const saved = JSON.parse(localStorage.getItem(SETTINGS))
  assert.equal(saved.enabled, false)
  assert.equal(saved.modelAuto, false)
  assert.equal(saved.autoBudget, '500k')
  assert.equal(saved.showTrigger, false)
  storageEvent(SETTINGS, original)
  assert.equal(auto(), 'false')
  localStorage.setItem(SETTINGS, original)
  storageEvent(SETTINGS, original)
  assert.equal(auto(), 'true')
  localStorage.removeItem(SETTINGS)
  storageEvent(SETTINGS)
  assert.equal(auto(), 'false')
  localStorage.setItem(SETTINGS, original)
  storageEvent(SETTINGS, original)
  assert.equal(auto(), 'true')
  localStorage.clear()
  storageEvent(null)
  assert.equal(auto(), 'false')
  assert.equal(localStorage.length, 0)
})

test('an inaccessible settings store cannot be overwritten or permit automatic calls', async t => {
  const ui = await mount(t)
  const { window, localStorage, toggle, click, storageEvent } = ui
  const original = localStorage.getItem(SETTINGS)
  const getItem = window.Storage.prototype.getItem
  window.Storage.prototype.getItem = function (key) {
    if (key === SETTINGS) throw new Error('storage disabled')
    return getItem.call(this, key)
  }
  storageEvent(SETTINGS, original)
  assert.equal(toggle('modelAuto').getAttribute('aria-checked'), 'false')
  click(toggle('modelAuto'))
  assert.equal(toggle('modelAuto').getAttribute('aria-checked'), 'false')
  assert.equal(ui.all('[role="alert"]')[0].textContent, ui.translate('settings.storageFailed'))
  window.Storage.prototype.getItem = getItem
  assert.equal(localStorage.getItem(SETTINGS), original)
})

test('remote deletion refreshes open statistics and effect cleanup stops synchronization', async t => {
  const ui = await mount(t)
  const { localStorage, storageEvent, open, toggle, disposeEffects } = ui
  open('overview')
  const views = () => active(ui, 'overview').querySelector('[data-metric="impressions"] dd').textContent
  assert.equal(views(), '1')
  localStorage.removeItem(LEDGER)
  storageEvent(LEDGER)
  assert.equal(views(), '0')
  assert.equal(localStorage.getItem(LEDGER), null)
  open('general')
  disposeEffects()
  localStorage.removeItem(SETTINGS)
  storageEvent(SETTINGS)
  assert.equal(toggle('modelAuto').getAttribute('aria-checked'), 'true')
})

for (const lang of ['zh', 'en']) {
  test('failed preference writes keep local opt-outs until saved (' + lang + ')', async t => {
    const ui = await mount(t, lang)
    const { window, localStorage, toggle, click, storageEvent } = ui
    const original = localStorage.getItem(SETTINGS)
    const setItem = window.Storage.prototype.setItem
    window.Storage.prototype.setItem = function (key, value) {
      if (key === SETTINGS) throw new Error('storage full')
      return setItem.call(this, key, value)
    }
    click(toggle('model'))
    storageEvent(SETTINGS, original)
    assert.equal(localStorage.getItem(SETTINGS), original)
    assert.equal(toggle('model').getAttribute('aria-checked'), 'false')
    assert.equal(toggle('modelAuto').getAttribute('aria-checked'), 'false')
    assert.equal(ui.all('[role="alert"]')[0].textContent, ui.translate('settings.storageFailed'))
    window.Storage.prototype.setItem = setItem
    click(toggle('trigger'))
    const saved = JSON.parse(localStorage.getItem(SETTINGS))
    assert.equal(saved.modelSuggestions, false)
    assert.equal(saved.modelAuto, false)
    assert.equal(ui.all('[role="alert"]').length, 0)
  })

  test('clear detects partial failures, tries all keys, and supports retry (' + lang + ')', async t => {
    const ui = await mount(t, lang)
    const { window, localStorage, action, click } = ui
    const settings = localStorage.getItem(SETTINGS)
    const blocked = lang === 'zh' ? MEMORY : LEDGER
    const stores = recoverStorage(ui)
    for (const key of [MEMORY, DISMISSED, FATIGUE]) localStorage.setItem(key, '[1]')
    const remove = window.Storage.prototype.removeItem
    window.Storage.prototype.removeItem = function (key) {
      if (key !== blocked) return remove.call(this, key)
      if (lang === 'zh') throw new Error('storage denied')
      // Silent no-op: successful return alone is insufficient.
    }
    click(action('clear'))
    click(action('confirm-clear'))
    await expectClearResult(ui,stores,false)
    for (const key of [LEDGER, LEGACY, MEMORY, DISMISSED, FATIGUE]) {
      assert.equal(localStorage.getItem(key) !== null, key === blocked, key)
    }
    window.Storage.prototype.removeItem = remove
    click(action('clear'))
    click(action('confirm-clear'))
    await expectClearResult(ui,stores,true)
    assert.equal(localStorage.length, 1)
    assert.equal(localStorage.getItem(SETTINGS), settings)
  })
}

function downloads({ window }) {
  let blob
  const files = []
  window.URL.createObjectURL = value => { blob = value; return 'blob:nextcue-fixture' }
  window.URL.revokeObjectURL = () => {}
  window.HTMLAnchorElement.prototype.click = function () { files.push(this.download) }
  const read = () => new Promise((resolve, reject) => {
    const reader = new window.FileReader()
    reader.onload = () => resolve(JSON.parse(reader.result))
    reader.onerror = () => reject(reader.error)
    reader.readAsText(blob)
  })
  return { files, read }
}

for (const lang of ['zh', 'en']) {
  test('the default export contains only allowlisted counters despite untrusted records (' + lang + ')', async t => {
    const ui = await mount(t, lang, [null, false, 'private text', {
      event: 'model-call', build: '1.2.3-private', requestId: 'private-request', ts: Date.now(),
      usage: { inputTokens: 98340 }, metadata: { text: 'private text' }, modelOutcome: 'untrusted',
    }])
    const { files, read } = downloads(ui)
    const { action, click, localStorage, translate } = ui
    localStorage.setItem(LEGACY, JSON.stringify({ text: 'private legacy', rows: [{ event: 'send' }] }))
    click(action('export'))
    assert.equal(action('confirm-raw'), null)
    assert.equal(action('export-summary').textContent, translate('settings.exportSummary'))
    assert.deepEqual(files, [])
    click(action('export-summary'))
    assert.deepEqual(files, ['dsh-nextcue-summary.json'])
    assert.deepEqual(await read(), {
      version: 1,
      counts: { opportunities: 0, eligibleOpportunities: 0, impressions: 1, accepts: 1, dismissals: 0, typeThrough: 0,
        sends: 0, uneditedSends: 0, editedSends: 0, undos: 0, manualRequests: 0, modelAttempts: 0, modelCalls: 1 },
    })
  })

  test('raw export requires risk confirmation and preserves current and legacy rows (' + lang + ')', async t => {
    const ui = await mount(t, lang)
    const { files, read } = downloads(ui)
    const { action, click, localStorage } = ui
    click(action('export'))
    click(action('raw'))
    assert.match(active(ui, 'general').textContent, lang === 'zh' ? /会话标识、时间戳和旧版记录/ : /session IDs, timestamps and legacy records/)
    click(action('cancel-export'))
    assert.deepEqual(files, [])
    click(action('export'))
    click(action('raw'))
    assert.deepEqual(files, [])
    click(action('confirm-raw'))
    assert.deepEqual(files, ['dsh-nextcue-ledger.json'])
    const { rows, legacyRows } = await read()
    assert.deepEqual(rows, JSON.parse(localStorage.getItem(LEDGER)))
    assert.deepEqual(legacyRows, JSON.parse(localStorage.getItem(LEGACY)))
  })
}

function autoRows(turn, ms = 2000) {
  const base = { sessionId: 's', turnKey: 's:turn:' + turn, opportunityId: 'o' + turn,
    build: meta.version, trigger: 'auto' }
  const candidate = { ...base, source: 'model.followup', carrier: 'ghost', position: 0, exposureId: 'view' + turn }
  return [
    { ...base, event: 'opportunity', eligible: true },
    { ...base, event: 'model-call', modelOutcome: 'accepted', attemptId: 'call' + turn },
    { ...candidate, event: 'impression', delivery: 'live', attemptId: 'call' + turn, firstDisplayMs: 450, turnDisplayMs: ms },
    { ...candidate, event: 'accept' },
    { ...candidate, event: 'send', edited: false },
  ]
}

for (const lang of ['en', 'zh']) {
  test('timely auto sends use all eligible turns and only the first live display (' + lang + ')', async t => {
    const [turn, call, view, accept, send] = autoRows(1)
    const late = autoRows(2, 2001)
    const edited = autoRows(3)
    const cached = autoRows(4)
    cached[2].delivery = 'cached'
    const ui = await mount(t, lang, [
      turn, turn, call, view, view, accept, send, send, // one confirmed send exactly at 2 s
      ...late.slice(0, 3), { ...late[2], turnDisplayMs: 500 }, ...late.slice(3),
      ...edited.slice(0, 4), { ...edited[4], edited: true }, edited[4],
      ...cached, ...autoRows(5).slice(0, 4), // Tab on its own is not a send
      autoRows(6)[0], // no request
      ...autoRows(7).slice(0, 3), { ...autoRows(7)[4], trigger: 'manual' },
      ...autoRows(8).slice(0, 3), { ...autoRows(8)[4], exposureId: 'wrong' },
      { ...autoRows(9)[0], eligible: false }, ...autoRows(9).slice(1),
    ])
    ui.open('adoption')
    const panel = active(ui, 'adoption')
    const metric = name => panel.querySelector('[data-metric="' + name + '"] dd').textContent
    assert.equal(metric('timelyAuto'), '12.5')
    assert.equal(metric('firstAuto'), '37.5')
    assert.ok(panel.textContent.includes(ui.translate('settings.missingTime').replace('{count}', '1')))
  })
}

test('old, inconsistent or unlinked display clocks never count as measured sends', async t => {
  const changes = [
    [2, { turnDisplayMs: undefined }], [2, { turnDisplayMs: '500' }], [2, { turnDisplayMs: 449 }],
    [2, { firstDisplayMs: -1 }], [2, { attemptId: 'orphan' }], [1, { modelOutcome: 'error' }],
    [1, { build: oldBuild }], [1, { cached: true }], [4, { opportunityId: 'other' }],
    [0, { sessionId: 'other' }], [1, { turnKey: 'other' }], [0, { opportunityId: 'other' }],
  ]
  const rows = changes.flatMap(([index, patch], n) => {
    const batch = autoRows(n + 1)
    Object.assign(batch[index], patch)
    return batch
  })
  const ui = await mount(t, 'en', rows)
  ui.open('adoption')
  const panel = active(ui, 'adoption')
  assert.equal(panel.querySelector('[data-metric="timelyAuto"] dd').textContent, '—')
  assert.equal(panel.querySelector('[data-metric="firstAuto"] dd').textContent, '100')
  assert.ok(panel.textContent.includes(ui.translate('settings.missingTime').replace('{count}', changes.length)))
})

test('a measured late send is zero timely sends, distinct from missing data', async t => {
  const ui = await mount(t, 'zh', autoRows(1, 2001))
  ui.open('adoption')
  assert.equal(active(ui, 'adoption').querySelector('[data-metric="timelyAuto"] dd').textContent, '0')
})

test('dsh-nextcue language switches the whole settings page and follows external changes independently', async t => {
  const ui = await mount(t, 'en')
  const { all, click, localStorage, storageEvent } = ui
  const key = 'dsh-nextcue.interface-language.v1'
  const choose = value => click(all('[data-interface-language=' + value + ']')[0])
  const check = (choice, lang) => {
    const selected = all('[data-interface-language][aria-pressed=true]')
    assert.deepEqual(selected.map(button => button.dataset.interfaceLanguage), [choice])
    assert.equal(all('[data-dsh-nextcue-settings]')[0].lang, lang)
    for (const id of tabs) assert.equal(/\p{Script=Han}/u.test(ui.tab(id).textContent), lang === 'zh')
  }
  const prefs = () => [SETTINGS, LEDGER, LEGACY].map(k => localStorage.getItem(k))
  const before = prefs()
  check('auto', 'en')
  choose('zh')
  check('zh', 'zh')
  assert.equal(localStorage.getItem(key), 'zh')
  for (const id of tabs) {
    ui.open(id)
    assert.match(active(ui, id).textContent, /\p{Script=Han}/u)
  }
  localStorage.setItem(key, 'en')
  storageEvent(key, 'en')
  active(ui, 'performance')
  ui.open('general')
  check('en', 'en')
  localStorage.setItem(key, 'unknown')
  storageEvent(key, 'unknown')
  check('auto', 'en')
  choose('zh')
  choose('auto')
  check('auto', 'en')
  assert.equal(localStorage.getItem(key), null)
  assert.deepEqual(prefs(), before)
})

test('failed language save leaves the selected value and suggestion settings intact', async t => {
  const { window, all, click, translate, localStorage } = await mount(t)
  const before = localStorage.getItem(SETTINGS)
  const storage = window.Storage.prototype
  const save = storage.setItem
  storage.setItem = () => { throw new Error('quota') }
  click(all('[data-interface-language=zh]')[0])
  assert.equal(all('.nextcue-language [role=alert]')[0].textContent, translate('settings.languageFailed'))
  assert.equal(all('[data-interface-language=auto]')[0].getAttribute('aria-pressed'), 'true')
  storage.setItem = save
  click(all('[data-interface-language=zh]')[0])
  assert.equal(all('[role=alert]').length, 0)
  assert.equal(localStorage.getItem(SETTINGS), before)
})
