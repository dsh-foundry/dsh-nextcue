import test from 'node:test'
import assert from 'node:assert/strict'
import { loadClientRuntime } from './client-runtime.mjs'

const ledgerKey = 'dsh-cue.ledger.v2'
const secret = 'private-untrusted-legacy-field'
const epoch = 1780000000000

function turn(sessionId, number, trigger = 'auto') {
  const turnKey = sessionId + ':turn:' + number
  const opportunityId = sessionId + ':' + number + ':example'
  return (event, offset, extra = {}) => ({
    sessionId, turn: number, turnKey, opportunityId, event, trigger, ts: epoch + offset, ...extra,
  })
}

// Exercise the shipped client bundle, independently of the host and composer.
// A sidebar must never synthesize an impression just because it rendered a row.
async function mount(t, rows) {
  const { JSDOM, VirtualConsole, react, reactDOM, cue } = loadClientRuntime()
  const errors = [], disposers = [], rpc = [], writes = []
  const virtualConsole = new VirtualConsole().on('jsdomError', e => errors.push(e))
  const dom = new JSDOM('<main></main>', {
    url: 'https://nextcue.invalid/', runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole,
  })
  const { window } = dom
  const { document, localStorage } = window
  const context = dom.getInternalVMContext()
  let root, Body
  t.after(() => {
    try {
      root?.unmount()
      for (const dispose of disposers.reverse()) dispose()
    } finally { window.close() }
    assert.deepEqual(errors, [])
    assert.deepEqual(rpc, [])
    assert.deepEqual(writes, [])
  })
  localStorage.setItem('dsh-cue.settings.v1', JSON.stringify({ modelAuto: true }))
  const { setItem, removeItem } = window.Storage.prototype
  setItem.call(localStorage, ledgerKey, JSON.stringify(rows))
  for (const key of ['setItem', 'removeItem', 'clear']) {
    const original = window.Storage.prototype[key]
    window.Storage.prototype[key] = function (...args) {
      writes.push([key, args[0]])
      return original.apply(this, args)
    }
  }
  react.runInContext(context)
  reactDOM.runInContext(context)
  const nextCueSuggestions = Object.fromEntries(['start', 'poll', 'cancel'].map(key =>
    [key, async () => { rpc.push(key); return { ok: false } }]))
  const noop = () => {}
  const translate = key => key === 'meta.lang' ? 'zh' : key
  const ctx = {
    locale: { register: () => noop, bind: () => translate },
    remote: { $mount: async () => {}, nextCueSuggestions },
    sidebarRightTabs: { register: () => noop },
    sidebarRight: { openTab: noop },
    slots: {
      inject: (_, fn) => fn(),
      register(slot, component) {
        if (slot.name === 'sidebar.right.pane.tab' && slot.key === 'dsh-nextcue-trace') Body = component
        return noop
      },
    },
    get: name => ctx[name],
    inject: (_, fn) => fn(ctx),
    effect(fn) {
      const release = fn()
      if (typeof release === 'function') disposers.push(release)
    },
  }
  window.__ModuleLoader__ = { load: ({ factory }) => factory(() => window.React).apply(ctx) }
  cue.runInContext(context)
  await new Promise(resolve => setImmediate(resolve))
  assert.ok(Body, 'the optional native sidebar registered')
  const { flushSync } = window.ReactDOM
  root = window.ReactDOM.createRoot(document.querySelector('main'))
  const render = (sessionId, visible = true) => flushSync(() => root.render(window.React.createElement(Body, {
    sessionId, t: translate, useTabInfo: () => ({ tab: { visible, navigation: { revision: 1 } } }),
  })))
  const find = selector => document.querySelector(selector)
  const text = () => find('main').textContent.replace(/\s+/g, ' ')
  const click = (selector,index=0) => {
    const button = document.querySelectorAll(selector)[index]
    assert.ok(button, 'missing ' + selector)
    flushSync(() => button.click())
  }
  function update(next) {
    const newValue = next == null ? null : JSON.stringify(next)
    if (newValue === null) removeItem.call(localStorage, ledgerKey)
    else setItem.call(localStorage, ledgerKey, newValue)
    flushSync(() => window.dispatchEvent(new window.StorageEvent('storage', {
      key: ledgerKey, newValue, storageArea: localStorage,
    })))
  }
  render('s')
  return { render, text, find, click, update, window }
}

test('trace separates RPC outcomes from user feedback and never replays a request', async t => {
  const a = turn('s', 8), b = turn('s', 9), c = turn('s', 10)
  const { find, text, click, render } = await mount(t, [
    a('opportunity', 0, { endedAt: epoch }),
    a('model-attempt', 42, { attemptId: 'a' }),
    a('model-call', 828, { attemptId: 'a', modelOutcome: 'accepted', assessment: 'open',
      actionScope: 'text', modelLatencyMs: 764, prepareMs: 24, firstTextMs: 390, firstCandidateMs: 678,
      usage: { inputTokens: 1640, cacheReadTokens: 640, cacheWriteTokens: 0, outputTokens: 116 } }),
    a('impression', 842, { attemptId: 'a', candidateId: 'c', exposureId: 'e', slateId: 'slate', position: 0,
      intent: secret, delivery: 'live', firstDisplayMs: 800, turnDisplayMs: 842 }),
    b('model-attempt', 1010, { attemptId: 'b' }),
    b('model-call', 1535, { turn: 0, attemptId: 'b', modelOutcome: 'abstained', assessment: 'complete' }),
    c('model-result', 1600, { turn: 0, attemptId: 'c', modelOutcome: 'timeout', billingUnknown: true, error: secret }),
    turn('other', 99)('opportunity', 1800),
  ])
  assert.ok(find('[data-nextcue-trace]'))
  assert.equal(find('[data-trace-turn="99"]'), null)
  assert.match(text(), /超时/)
  assert.doesNotMatch(text(), new RegExp(secret))
  click('[data-trace-turn="9"]')
  assert.match(text(), /静默/)
  click('[data-trace-turn="8"]')
  assert.match(text(), /842/)
  assert.match(text(), /2,?396/)
  assert.equal(find('.nt-inspector'),null)
  assert.equal(find('.nt-workbench').dataset.split,'false')
  assert.equal(find('[data-trace-divider]'),null)
  assert.equal(find('[data-request-meters]'),null)
  click('[data-trace-tools]')
  const meter=key=>find('[data-request-'+key+']')
  const parts=key=>Array.from(meter(key).querySelectorAll('dd'),el=>el.textContent.replace(/[,\s]|ms/g,''))
  assert.match(meter('time').querySelector('strong').textContent,/764 ms/)
  assert.deepEqual(parts('time'),['24','390','264','86'])
  assert.equal(meter('tokens').querySelector('strong').textContent,'2,396')
  assert.deepEqual(parts('tokens'),['1640','640','0','116'])
  assert.equal(meter('tokens').querySelectorAll('.nt-meter-strip span').length,3)
  click('[data-close-tools]')
  assert.equal(find('[data-request-meters]'),null)
  click('[data-stage=display]')
  assert.equal(find('.nt-workbench').dataset.split,'true')
  const divider=find('.nt-timeline > [data-trace-divider]')
  assert.equal(divider.getAttribute('aria-controls'),find('.nt-timeline > .nt-events').id)
  assert.equal(divider.getAttribute('aria-orientation'),'vertical')
  assert.ok(find('.nt-timeline > .nt-events + [data-trace-divider] + .nt-inspector'))
  assert.equal(find('[data-drawer], [data-inspector-shade]'),null)
  assert.ok(find('[data-scene="display"]'))
  assert.equal(find('.nt-flow'), null, 'host timings belong to the response inspector')
  click('[data-jump="model"]')
  assert.ok(find('[data-scene="model"]'))
  // The first candidate time is cumulative. The slices must add up to 764.
  assert.deepEqual([0, 1, 2, 3].map(i => find('[data-trace-phase="' + i + '"] b').textContent),
    ['24 ms', '390 ms', '264 ms', '86 ms'])
  click('[data-trace-phase="1"]')
  assert.match(text(), /51%/)
  for (const selector of ['[data-compare]','[data-compare]','[data-open-feedback]','[data-close-feedback]']) {
    click(selector)
    assert.doesNotMatch(text(), new RegExp(secret))
  }
  click('[data-trace-replay]')
  assert.equal(find('main').querySelectorAll('.nt-event').length, 1)
  render('other')
  assert.equal(find('[data-trace-turn="8"]'), null)
  assert.ok(find('[data-trace-turn="99"]'))
})

test('trace matches manual feedback by exposure, not by repeated display order', async t => {
  const r = turn('s', 3, 'manual')
  const slateId = 'manual-1'
  const choices = [0, 1, 2].map(position => r('impression', 1090 + position, {
    slateId, position, attemptId: 'a', delivery: 'live', exposureId: 'e' + position, candidateId: 'c' + position,
    intent: ['explain-result', 'verify-result', 'refine-result'][position],
  }))
  const linked = { slateId, position: 1, exposureId: 'e1', candidateId: 'c1' }
  const { click, find, text } = await mount(t, [
    r('manual-request', 0, { slateId }),
    r('model-attempt', 12, { attemptId: 'a' }),
    r('model-call', 1076, { attemptId: 'a', modelOutcome: 'accepted', validatedCount: 3 }),
    ...choices, choices[1],
    r('accept', 2650, linked), r('send', 4710, { ...linked, edited: false }),
  ])
  assert.match(text(), /1,?090/)
  click('[data-stage=display]')
  click('[data-open-feedback]')
  const values = [...find('.nt-funnel').querySelectorAll('b')].map(item => item.textContent)
  assert.deepEqual(values, ['3', '3', '1', '1'])
  const options = find('main').querySelectorAll('.nt-option')
  assert.equal(options.length, 3)
  assert.match(options[1].textContent, /验证结果.*原样发送/)
  assert.doesNotMatch(options[0].textContent + options[2].textContent, /原样发送/)
})

test('a hidden sidebar resumes from current local records and clears after cross-window removal', async t => {
  const r = turn('s', 1)
  const { find, render, update, text } = await mount(t, [
    r('model-call', 10, { modelOutcome: 'accepted', prepareMs: 31, firstTextMs: 20, firstCandidateMs: 12, modelLatencyMs: 40 }),
  ])
  assert.equal(find('[data-trace-phase="1"]'), null, 'inconsistent host clocks must not produce a waterfall')
  render('s', false)
  const old = [{ sessionId: 's', turn: 4, event: 'impression', ts: epoch + 100 }]
  update(old)
  render('s')
  assert.ok(find('[data-trace-turn="4"]'))
  assert.doesNotMatch(text(), /NaN|undefined|Invalid Date/)
  update([...old, turn('s', 5)('opportunity', 150, { gateReason: 'draft' })])
  assert.ok(find('[data-trace-turn="5"]'))
  update(null)
  assert.equal(find('[data-trace-turn]'), null)
})

test('retries retain their own host signals and a cache read never counts as another live call', async t => {
  const r = turn('s', 2, 'manual')
  const { click, find, text, window } = await mount(t, [
    r('manual-request', 0, { slateId: 'before' }),
    r('model-attempt', 1, { attemptId: 'first' }),
    r('model-call', 802, { attemptId: 'first', modelOutcome: 'invalid', rejections: { evidence: 1, [secret]: 100 },
      inputSummary: { userTurns: 4, assistantTurns: 2, taskItems: 0, toolResults: 1, truncated: false, raw: secret } }),
    r('manual-request', 1020, { slateId: 'after' }),
    r('model-attempt', 1023, { attemptId: 'second' }),
    r('model-result', 1030, { attemptId: 'second', modelOutcome: 'accepted', cached: true, modelLatencyMs: 833,
      usage: { inputTokens: 123456, outputTokens: 4, cacheReadTokens: 0, cacheWriteTokens: 0 } }),
    r('impression', 1032, { attemptId: 'second', slateId: 'after', exposureId: 'new', delivery: 'cached' }),
  ])
  assert.equal(find('.nt-ribbon select'), null)
  click('[data-trace-tools]')
  const attempts = find('.nt-run-tools[data-open=true] select[data-request-attempt]')
  assert.equal(attempts.options.length, 2)
  assert.equal(attempts.value, '1')
  assert.match(find('[data-request-time]').textContent,/复用缓存结果/)
  assert.equal(find('[data-request-tokens] strong').textContent,'0')
  assert.equal(find('[data-request-meters] .nt-meter-strip'),null)
  assert.equal(find('.nt-stats div:nth-child(2) strong').textContent, '0')
  assert.equal(find('.nt-flow'), null)
  assert.doesNotMatch(text(), /123,?456|833/)
  window.ReactDOM.flushSync(() => {
    attempts.value = '0'
    attempts.dispatchEvent(new window.Event('change', { bubbles: true }))
  })
  assert.equal(find('.nt-run-tools[data-open=true] select[data-request-attempt]').value, '0')
  assert.equal(find('[data-request-tokens] strong').textContent,'—')
  assert.match(find('[data-request-time]').textContent,/未记录/)
  click('[data-compare]')
  assert.match(text(), /4 \/ 2/)
  assert.match(text(), /缺乏依据 × 1/)
  assert.doesNotMatch(text(), new RegExp(secret))
})

test('comparison selects a specific earlier attempt and excludes untrusted details and unrelated sessions', async t => {
  const a = turn('s',1), b = turn('s',2)
  const summary = { userTurns:2, assistantTurns:2, toolResults:0, taskItems:0, truncated:false }
  const { find,click,window } = await mount(t, [
    turn('other',1)('model-call',6,{ modelOutcome:'timeout' }),
    a('model-call',10,{ attemptId:'old', modelOutcome:'invalid', rejections:{ evidence:1 }, evidenceIssue:secret }),
    b('model-call',40,{ attemptId:'earlier', modelOutcome:'abstained', assessment:'complete',
      inputSummary:{...summary,lengthPolicy:'standard',lengthSignal:'technical'} }),
    b('model-call',70,{ attemptId:'current', modelOutcome:'accepted', assessment:'open',
      inputSummary:{...summary,lengthPolicy:'detailed',lengthSignal:'technical',draftLanguage:'zh'} }),
    b('impression',80,{ attemptId:'current',draftChars:89,intent:'continue-task',text:secret }),
  ])
  click('[data-stage=input]')
  assert.match(find('[data-length-policy]').textContent, /详细.*含技术用语/)
  assert.doesNotMatch(find('[data-length-policy]').textContent, /50–110|字|Token/)
  click('[data-compare]')
  assert.ok(find('.nt-comparison .nt-compare table'))
  assert.equal(find('[data-compare]').getAttribute('aria-expanded'),'true')
  const menu = find('.nt-compare select')
  assert.equal(menu.options.length,2)
  assert.match(find('.nt-compare table').textContent,/第 2 轮 · #1.*本次.*标准详细/)
  assert.doesNotMatch(find('.nt-compare table').textContent,/首条长度|字符|≈\d+ Token/)
  window.ReactDOM.flushSync(()=>{
    menu.value='0'
    menu.dispatchEvent(new window.Event('change',{bubbles:true}))
  })
  assert.match(find('.nt-compare table').textContent,/第 1 轮.*缺乏依据 × 1/)
  assert.doesNotMatch(find('main').textContent,new RegExp(secret))
})

test('candidate details keep all displays, distinguish reuse and ignore unbound actions', async t => {
  const r = turn('s', 1)
  const same = { attemptId:'x', candidateId:'same', intent:'continue-task' }
  const first = { ...same, position:0, slateId:'a', exposureId:'inline', delivery:'live' }
  const next = { ...same, position:1, slateId:'b', exposureId:'picker', trigger:'manual', delivery:'reuse' }
  const { click, find, text } = await mount(t, [
    r('opportunity',0,{endedAt:epoch}), r('model-attempt',10,{attemptId:'x'}),
    r('impression',150,{...first, text:secret}), r('impression',500,next),
    r('accept',700,next), r('edit',810,next), r('send',1200,{...next,edited:true}),
    r('undo',2100,{...next,exposureId:'orphan'}),
  ])
  click('[data-stage=display]',1)
  click('.nt-preview')
  assert.equal(find('main').querySelectorAll('.nt-option').length,1)
  assert.match(find('.nt-log').textContent,/行内 #1.*浮窗 #2.*复用结果.*已填入.*已编辑.*编辑后发送/)
  assert.doesNotMatch(find('.nt-log').textContent,/已撤销/)
  assert.match(text(),/原句未保留/)
  assert.doesNotMatch(text(),new RegExp(secret))
})

test('a display branch isolates one exposure while the candidate history still follows reuse', async t => {
  const r = turn('s',1)
  const candidate = {attemptId:'x',candidateId:'same',intent:'continue-task'}
  const inline = {...candidate,position:0,slateId:'inline',exposureId:'a',delivery:'live',
    draftChars:17,matchedRole:'assistant',text:'Do not render arbitrary draft text'}
  const picker = {...candidate,position:1,slateId:'chooser',exposureId:'b',trigger:'manual',delivery:'reuse'}
  const other = {...picker,candidateId:'other',position:0,exposureId:'c',intent:'verify-result'}
  const {click,find,window}=await mount(t,[
    r('model-attempt',2,{attemptId:'x'}), r('model-call',120,{attemptId:'x',modelOutcome:'accepted'}),
    r('impression',130,inline),r('impression',520,other),r('impression',521,picker),
    r('accept',810,picker),r('edit',860,picker),r('undo',890,{...picker,slateId:'wrong'}),
  ])
  const active = () => window.document.activeElement
  const actions = () => [...window.document.querySelectorAll('[data-stage="action"][data-related="true"]')].map(b=>b.querySelector('b').textContent)
  assert.match(find('[data-exposure]').textContent,/助手回复/)
  assert.doesNotMatch(find('[data-exposure]').textContent,/arbitrary draft|字符|Token/)
  const keys=key=>window.ReactDOM.flushSync(()=>active().dispatchEvent(new window.KeyboardEvent('keydown',{key,bubbles:true,cancelable:true})))
  click('[data-trace-tools]')
  click('[data-timed]')
  click('[data-exposure]')
  assert.match(find('.nt-legacy-branch .nt-log').textContent,/行内 #1/)
  assert.doesNotMatch(find('.nt-legacy-branch .nt-log').textContent,/已编辑|已填入|浮窗/)
  assert.deepEqual(actions(),[])
  click('.nt-legacy-branch .nt-preview')
  assert.match(find('[data-linked=feedback] .nt-log').textContent,/行内 #1.*浮窗 #2.*已填入.*已编辑/)
  click('[data-exposure="1"]')
  assert.equal(find('[data-linked]'),null)
  assert.deepEqual(actions(),['已填入','已编辑'])
  assert.equal(active(),find('[data-exposure="1"]'))
  assert.match(find('.nt-legacy-branch .nt-log').textContent,/浮窗 #2.*已填入.*已编辑/)
  assert.doesNotMatch(find('.nt-legacy-branch .nt-log').textContent,/行内|已撤销/)
  click('[data-follow-event="2"]')
  assert.match(find('[data-scene=action]').textContent,/验证|继续当前任务/)
  assert.equal(find('[data-exposure][data-related=true]'),find('[data-exposure="1"]'))
  click('[data-return-view]')
  assert.equal(active(),find('[data-exposure="1"]'))
  keys('ArrowUp')
  assert.equal(active().dataset.exposure,'0')
  assert.match(find('.nt-inspector-head').textContent,/验证结果.*1 \/ 2/)
  assert.deepEqual(actions(),[])
  click('.nt-legacy-branch .nt-preview')
  click('[aria-label="下一分支"]')
  assert.equal(find('[data-linked]'),null)
  assert.equal(active(),find('[data-exposure="1"]'))
  assert.match(find('.nt-inspector-head').textContent,/继续当前任务.*2 \/ 2/)
  keys('ArrowLeft')
  assert.equal(active().dataset.stage,'display')
  keys('ArrowRight')
  assert.equal(active().dataset.exposure,'0')
  keys('ArrowDown')
  assert.equal(active().dataset.exposure,'1')
  keys('ArrowDown')
  assert.equal(active().dataset.stage,'action')
})

test('each inspector reads its own recorded step, including pre-click checks and distinct client and host times', async t => {
  const r = turn('s',3,'manual')
  const shared = {attemptId:'a'}
  const condition = { automatic:false, firstOnly:true, inputBusy:true, running:false, foreground:false, ready:true, fatigued:false, extra:secret }
  const view = {slateId:'slate',exposureId:'e',candidateId:'c',position:0,intent:'verify-result'}
  const { find,click,window,text } = await mount(t,[
    r('opportunity',4,{conditions:condition,gateReason:'manual-only',posture:'tool-failed',modelEligible:true,trigger:'auto'}),
    r('manual-request',20,{slateId:'slate',clickState:'new'}),
    r('model-attempt',27,{...shared,estimatedTokens:14000,contextMode:'cached'}),
    r('model-call',830,{...shared,modelOutcome:'accepted',assessment:'partial',actionScope:'workspace',validatedCount:2,
      rejections:{format:1,[secret]:9},selection:'reordered',modelLatencyMs:769,prepareMs:8,firstTextMs:465,firstCandidateMs:729,
      contextMode:'compact',error:secret,usage:{inputTokens:310,cacheReadTokens:100,cacheWriteTokens:1,outputTokens:67,[secret]:42},
      inputSummary:{userTurns:3,assistantTurns:2,taskItems:1,toolResults:0,truncated:true,private:secret}}),
    r('impression',841,{...view,...shared,draftChars:27,matchedRole:'user',validatedRank:2,delivery:'live',text:secret}),
    r('accept',982,view),r('edit',1201,view),r('send',2111,{...view,edited:true,text:secret}),
  ])
  const scene = () => find('[data-scene]').textContent
  const step = i => {
    const selector = '[data-step="'+(i-1)+'"]'
    if (find(selector).getAttribute('aria-expanded')!=='true') click(selector)
    else find(selector).focus()
  }
  assert.equal(find('[data-scene]'),null)
  assert.match(find('.nt-handling').textContent,/#1 验证结果.*已填入.*已编辑.*编辑后发送/)
  step(10)
  assert.equal(find('[data-scene]').dataset.scene,'action')
  assert.match(scene(),/编辑后发送/)
  click('[data-timed]')
  assert.match(find('.nt-event time').textContent,/−16 ms/)
  click('[data-time-mode]')
  assert.match(find('.nt-event time').textContent,/\d\d:\d\d:\d\d\.004/)
  click('[data-time-mode]')
  const fields = new Set()
  for (let i=1;i<=10;i++) {
    step(i)
    assert.equal(find('main').querySelectorAll('[data-scene]').length,1)
    const raw = find('.nt-fields')
    if (raw) {
      click('.nt-fields summary')
      fields.add(raw.textContent)
    }
    assert.doesNotMatch(text(),new RegExp(secret))
  }
  assert.equal(fields.size,10)
  step(1)
  assert.match(scene(),/自动提示关闭.*窗口后台.*输入框占用/)
  assert.doesNotMatch(scene(),/14,000|等待首字|编辑后发送/)
  step(2)
  assert.match(scene(),/点击前尚无请求/)
  step(3)
  assert.match(scene(),/缓存上下文.*7 ms.*14,000 Token/)
  step(4)
  assert.match(scene(),/输入411 Token.*截断.*原文/)
  step(5)
  assert.match(scene(),/候选就绪.*仍有要求未完成.*工作区.*宿主耗时769 ms/)
  assert.doesNotMatch(scene(),/编辑后发送|14,000/)
  step(6)
  assert.match(scene(),/通过 2.*拦截记录 1.*调序.*格式 × 1/)
  step(7)
  assert.match(scene(),/821 ms.*验证结果.*用户消息.*原序 #2/)
  assert.doesNotMatch(scene(),/字符|≈\d+ Token/)
  assert.doesNotMatch(find('.nt-fields').textContent,/draftChars/)
  step(8)
  assert.match(scene(),/已展示.*已填入/)
  assert.doesNotMatch(scene(),/编辑后发送|已编辑/)
  step(9)
  assert.match(scene(),/已编辑/)
  assert.doesNotMatch(scene(),/编辑后发送/)
  click('[data-timeline="spans"]')
  assert.equal(find('.nt-event-tools>span').textContent,'客户端 2,091 ms')
  assert.equal(find('[data-stage="model"] time').textContent,'803 ms')
  assert.equal(find('[data-stage="input"] .nt-track'),null)
  assert.equal(find('[data-stage="checks"] .nt-track'),null)
  const key = key => window.ReactDOM.flushSync(()=>window.document.activeElement.dispatchEvent(
    new window.KeyboardEvent('keydown',{key,bubbles:true,cancelable:true})))
  step(5)
  key('ArrowDown')
  assert.equal(find('[data-scene]').dataset.scene,'checks')
  key('Home')
  assert.equal(find('[data-scene]').dataset.scene,'entry')
  key('End')
  assert.equal(find('[data-scene]').dataset.scene,'action')
  click('[data-expand-scene]')
  assert.equal(find('.nt-workbench').dataset.expanded,'true')
  assert.equal(find('.nt-workbench').dataset.split,'false')
  assert.equal(find('[data-trace-divider]'),null)
  key('Escape')
  assert.equal(find('.nt-workbench').dataset.expanded,'false')
  assert.equal(find('.nt-workbench').dataset.split,'true')
  assert.ok(find('[data-trace-divider]'))
})

test('replay is local, pausable and reversible without showing later frames in the inspector', async t => {
  const r=turn('s',2)
  const id={attemptId:'a'}
  const { click,find }=await mount(t,[
    r('opportunity',1,{endedAt:epoch,modelEligible:true}), r('model-attempt',12,id),
    r('model-call',204,{...id,modelOutcome:'abstained',assessment:'complete'}),
  ])
  click('[data-trace-replay]')
  assert.ok(find('[data-scene="entry"]'))
  assert.equal(find('[data-stage="model"]'),null)
  click('[data-trace-replay]')
  assert.match(find('[data-trace-replay]').textContent,/继续/)
  click('[aria-label="下一步"]')
  assert.ok(find('[data-scene="request"]'))
  click('[aria-label="下一步"]')
  assert.ok(find('[data-scene="model"]'))
  click('[aria-label="上一步"]')
  assert.equal(find('[data-stage="model"]'),null)
  click('[data-stop-replay]')
  assert.ok(find('[data-stage="model"]'))
  assert.ok(find('[data-scene="request"]'))
})

test('reopening request details restores the summary or the current replay scene only', async t=>{
  const r=turn('s',2)
  const attemptId='a'
  const {click,find}=await mount(t,[
    r('opportunity',1,{endedAt:epoch,modelEligible:true}),r('model-attempt',2,{attemptId}),
    r('model-call',212,{attemptId,modelOutcome:'abstained',assessment:'complete'}),
  ])
  click('[data-trace-tools]')
  click('[data-timed]')
  assert.ok(find('[data-sequence=true]'))
  click('[data-trace-tools]')
  assert.ok(find('[data-request-meters]'))
  assert.ok(find('[data-sequence=false]'))
  assert.equal(find('[data-request-diagnostics]').open,false)
  click('[data-trace-replay]')
  click('[data-trace-replay]')
  click('[data-trace-tools]')
  assert.ok(find('.nt-run-tools [data-scene=entry]'))
  assert.equal(find('.nt-run-tools [data-request-meters],[data-stage=model]'),null)
  assert.doesNotMatch(find('.nt-run-tools').textContent,/本轮要求已完成/)
  click('.nt-run-tools [aria-label="下一步"]')
  assert.ok(find('.nt-run-tools [data-scene=request]'))
  click('[data-stop-replay]')
  assert.ok(find('.nt-run-tools [data-request-meters]'))
  assert.match(find('.nt-request-summary').textContent,/本轮要求已完成/)
})

test('reused slates and feedback resolve to the exact click and exposure, never an orphan in the same position',async t=>{
  const r=turn('s',2)
  const id={attemptId:'a'}
  const picker={trigger:'manual',slateId:'second',exposureId:'e2',candidateId:'c2',position:0}
  const { click,find,text }=await mount(t,[
    r('model-attempt',5,id), r('model-call',200,{...id,modelOutcome:'accepted'}),
    r('manual-request',220,{trigger:'manual',slateId:'first',clickState:'ready'}),
    r('impression',240,{...id,trigger:'manual',slateId:'first',exposureId:'e1',candidateId:'c1',position:0,
      intent:'continue-task',delivery:'reuse'}),
    r('manual-request',500,{trigger:'manual',slateId:'second',clickState:'ready'}),
    r('impression',539,{...id,...picker,intent:'verify-result',delivery:'reuse'}),
    r('accept',1000,picker),
    r('edit',1020,{...picker,exposureId:'unknown'}),
  ])
  assert.equal(find('main').querySelectorAll('[data-stage=display]').length,2)
  click('[data-stage=display]',1)
  assert.match(find('.nt-scene').textContent,/39 ms.*验证结果/)
  click('[data-stage=action]')
  assert.match(find('.nt-scene').textContent,/验证结果.*461 ms/)
  assert.doesNotMatch(find('.nt-scene').textContent,/已编辑|继续当前任务/)
  click('[aria-label="下一步"]')
  assert.match(find('.nt-scene').textContent,/未找到对应的展示/)
  assert.equal(find('.nt-preview'),null)
  assert.doesNotMatch(text(),/NaN|undefined/)
})

test('unknown fields and reversed client clocks cannot create a timing chart or echo the supplied string',async t=>{
  const r=turn('s',1)
  const { click,find,text }=await mount(t,[
    r('opportunity',100,{conditions:{foreground:secret,inputBusy:[],running:secret,automatic:{},[secret]:true},posture:secret}),
    r('model-attempt',200,{attemptId:'x',contextMode:secret,estimatedTokens:secret}),
    r('model-call',150,{attemptId:'x',modelOutcome:'invalid',error:secret,modelLatencyMs:-6,firstTextMs:secret,
      assessment:secret,actionScope:secret,rejections:{[secret]:1},selection:secret,evidenceIssue:secret,usage:{[secret]:1}}),
    r('impression',123,{attemptId:'x',matchedRole:secret,validatedRank:secret,intent:secret,text:secret}),
    r(secret,300,{attemptId:'x'}),
  ])
  click('[data-timed]')
  assert.equal(find('[data-timeline=spans]').disabled,true)
  for (const name of ['entry','request','model','checks','display']) {
    click('[data-stage='+name+']')
    assert.equal(find('.nt-flow'),null)
    assert.doesNotMatch(text(),new RegExp(secret+'|NaN|undefined'))
  }
})

test('branch view follows turn selection, labels local waits with zero usage and limits old traces to recorded facts',async t=>{
  const earlier=turn('s',1),local=turn('s',2),later=turn('s',3)
  const {click,find,text}=await mount(t,[
    earlier('model-attempt',10,{attemptId:'a'}),
    earlier('model-call',99,{attemptId:'a',modelOutcome:'accepted',assessment:'open',validatedCount:2}),
    earlier('impression',100,{attemptId:'a',intent:'verify-result',position:0,validatedRank:2,matchedRole:'assistant',
      candidateId:'old',exposureId:'old-view',delivery:'live',text:secret}),
    local('model-attempt',200,{attemptId:'b'}),
    local('model-result',201,{attemptId:'b',modelOutcome:'abstained',assessment:'waiting_user',localGate:'collecting',validatedCount:0,contextMode:'compact'}),
    later('model-call',300,{attemptId:'c',modelOutcome:'abstained',assessment:'waiting_user',localGate:secret}),
  ])
  assert.equal(find('[role=tab]:not([data-trace-turn],[data-home-tab]), [data-trace-tab]'),null)
  click('[data-stage=model]')
  assert.match(find('.nt-branch-end').textContent,/未记录分支明细/)
  assert.doesNotMatch(text(),/在本地停止|private-untrusted/)
  click('[data-trace-turn="2"]')
  assert.match(find('.nt-status').textContent,/本地等待/)
  assert.match(find('[data-trace-turn="2"]').getAttribute('aria-label'),/本地等待/)
  assert.match(find('[data-trace-turn="3"]').getAttribute('aria-label'),/主动静默/)
  assert.match(find('[data-workflow=decision]').textContent,/未调用模型.*等待分段材料/)
  click('[data-trace-tools]')
  assert.match(find('[data-request-time]').textContent,/未调用模型.*等待分段材料/)
  assert.equal(find('[data-request-block=context], [data-request-meters]'),null)
  assert.equal(find('[data-request-tokens] strong').textContent,'0')
  assert.equal(find('[data-request-branch]'),null)
  click('[data-stage=model]')
  assert.match(find('.nt-branch-end').textContent,/等待分段材料.*未调用模型/)
  assert.match(find('.nt-stats').textContent,/本次 Token0/)
  click('[data-trace-turn="1"]')
  assert.match(find('[data-exposure]').textContent,/验证结果.*校验 #2 → 展示 #1/)
  click('[data-trace-tools]')
  click('[data-timed]')
  click('[data-exposure]')
  assert.match(find('.nt-legacy-branch').textContent,/验证结果.*原句未保留.*#2 → #1/)
  assert.equal(find('[data-branch]'),null)
  assert.doesNotMatch(text(),/private-untrusted/)
  click('[data-trace-turn="2"]')
  assert.equal(find('[data-request-prompt]'),null)
  assert.match(text(),/未调用模型/)
})

test('session clearing is scoped to trace settings and Escape cancels confirmation before leaving settings', async t=>{
  const make=turn('s',1)
  const {click,find,window}=await mount(t,[make('opportunity',0),make('model-call',100,{modelOutcome:'abstained'})])
  assert.equal(find('[data-clear-session]'),null)
  click('[data-home-tab=overview]')
  assert.equal(find('.nt-archive,[data-clear-session]'),null)
  click('[data-home-tab=turns]')
  click('[data-trace-settings]')
  const archive='[data-nextcue-settings-page] .nt-archive'
  assert.ok(find(archive+' [data-archive-usage]'))
  click(archive+' [data-clear-session]')
  assert.equal(window.document.activeElement,find(archive+' [data-cancel-clear-session]'))
  window.ReactDOM.flushSync(()=>window.document.activeElement.dispatchEvent(
    new window.KeyboardEvent('keydown',{key:'Escape',bubbles:true})))
  assert.equal(find('[data-confirm-clear-session]'),null)
  assert.equal(window.document.activeElement,find(archive+' [data-clear-session]'))
  click('[data-settings-back]')
  assert.equal(find('[data-nextcue-settings-page]'),null)
  assert.equal(find('[data-home-tab=turns]').getAttribute('aria-selected'),'true')
  assert.equal(window.document.activeElement,find('[data-trace-settings]'))
  assert.equal(JSON.parse(window.localStorage.getItem(ledgerKey)).length,2)
})
