import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { loadClientRuntime } from './client-runtime.mjs'
import { mountTrace } from './trace-harness.mjs'

const version = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version
const selectedTurn = '.nt-ribbon [role=tablist] [role=tab][aria-selected=true]'
const requestPicker = '.nt-run-tools[data-open=true] select[data-request-attempt]'
const turnsTab = '[data-home-tab=turns]'
const overviewTab = '[data-home-tab=overview]'
const ledger = 'dsh-cue.ledger.v2'
const usage = { inputTokens: 100, cacheReadTokens: 40, cacheWriteTokens: 10, outputTokens: 20 }
function row(turn, event, attemptId, extra) {
  return { sessionId: 's', turn, turnKey: 's:turn:' + turn, opportunityId: 's:' + turn, event, attemptId, ...extra }
}

function mount(t, rows, lang = 'zh') {
  const { JSDOM, VirtualConsole, react, reactDOM, cue } = loadClientRuntime()
  const errors = [], dispose = []
  const dom = new JSDOM('<main></main>', {
    url: 'https://nextcue.invalid/', runScripts: 'outside-only', pretendToBeVisual: true,
    virtualConsole: new VirtualConsole().on('jsdomError', error => errors.push(error)),
  })
  const { window } = dom
  const context = dom.getInternalVMContext()
  react.runInContext(context)
  reactDOM.runInContext(context)
  const { document, localStorage } = window
  const { createRoot, flushSync } = window.ReactDOM
  const root = createRoot(document.querySelector('main'))
  const saved = JSON.stringify(rows.map((r, i) => ({ ts: 1780000000000 + i, ...r })))
  localStorage.setItem(ledger, saved)
  const noop = () => {}
  let Body
  const tr = key => key === 'meta.lang' ? lang : key
  const ctx = {
    locale: { register: () => noop, bind: () => tr },
    remote: { $mount: async () => {} },
    sidebarRightTabs: { register: () => noop },
    sidebarRight: { openTab: noop },
    slots: {
      inject: (_, fn) => fn(),
      register(slot, component) { if (slot.name === 'sidebar.right.pane.tab') Body = component; return noop },
    },
    get: name => ctx[name], inject: (_, fn) => fn(ctx),
    effect(fn) { const release = fn(); if (typeof release === 'function') dispose.push(release) },
  }
  t.after(() => {
    root.unmount()
    for (const fn of dispose.reverse()) fn()
    window.close()
    assert.deepEqual(errors, [])
  })
  window.__ModuleLoader__ = { load: ({ factory }) => factory(() => window.React).apply(ctx) }
  cue.runInContext(context)
  flushSync(() => root.render(window.React.createElement(Body, { sessionId: 's', t: tr })))
  const find = selector => document.querySelector(selector)
  const click = selector => {
    const target = find(selector)
    assert.ok(target, selector)
    assert.ok(!target.closest('[hidden]'), 'control should be on the current page: '+selector)
    flushSync(() => target.click())
    assert.equal(localStorage.getItem(ledger), saved)
  }
  const counts = () => ['total','input','output'].map(key => find('[data-overview-' + key + ']')?.textContent)
  const cache = () => ['uncached','read','write'].map(key => find('.nt-ov-usage .nt-ov-cache [data-overview-' + key + ']')?.textContent)
  return { find, click, counts, cache }
}

test('home tabs switch independent pages and keep keyboard navigation separate from turn selection', t => {
  const { click, find } = mount(t, [
    row(1, 'model-call', 'first', { modelOutcome:'accepted', usage }),
    row(2, 'model-call', 'second', { modelOutcome:'abstained', usage }),
  ], 'en')
  const header = find('.nt-ov-head')
  const tabs = [...header.querySelectorAll('[role=tablist] [role=tab]')]
  const [turns, overview] = tabs
  assert.deepEqual(tabs.map(tab=>tab.dataset.homeTab), ['turns','overview'])
  assert.deepEqual(tabs.map(tab=>tab.textContent), ['Turns','Overview'])
  assert.equal(overview, find('[data-overview-details]'))
  assert.equal(header.querySelector('[role=tablist] button:not([role=tab])'),null)
  assert.ok(header.querySelector('[data-trace-settings]'))
  assert.equal(header.querySelector('[data-session-version]').textContent,'v'+version)
  assert.equal(header.querySelector('[data-session-summary],dl,.nt-ribbon,.nt-session-pane'),null)
  const document = header.ownerDocument
  const window = document.defaultView
  const press = (tab, key) => window.ReactDOM.flushSync(() =>
    tab.dispatchEvent(new window.KeyboardEvent('keydown',{key,bubbles:true,cancelable:true})))
  click('[data-trace-turn="1"]')
  const panel = find('.nt-turns-page[role=tabpanel]')
  const trace = panel.querySelector('.nt-content')
  const ribbon = panel.querySelector('.nt-ribbon')
  assert.ok(trace && ribbon)
  function checkPage(active) {
    assert.deepEqual(tabs.map(tab=>tab.tabIndex), tabs.map(tab=>tab===active ? 0 : -1))
    assert.deepEqual(tabs.map(tab=>tab.getAttribute('aria-selected')), tabs.map(tab=>String(tab===active)))
    const visible = active===turns ? panel : find('.nt-session-pane[role=tabpanel]')
    assert.ok(visible && visible.id && active.id)
    assert.equal(visible.getAttribute('aria-labelledby'),active.id)
    assert.equal(active.getAttribute('aria-controls'),visible.id)
    assert.equal(visible.hidden,false)
    assert.equal(panel.hidden,active!==turns)
    assert.ok(find('.nt-content')===trace)
    assert.ok(find('.nt-ribbon')===ribbon)
    assert.equal(find(selectedTurn).dataset.traceTurn,'1')
    if (active===turns) assert.equal(find('.nt-session-pane'),null)
    else {
      assert.equal(visible.querySelector('.nt-content,.nt-ribbon,[data-trace-tools]'),null)
      assert.equal(visible.querySelector('[data-overview-total]').textContent,'340')
    }
  }
  checkPage(turns)
  click(turnsTab)
  checkPage(turns)
  turns.focus()
  for (const [key, target] of [['ArrowRight',overview],['ArrowLeft',turns],['End',overview],['Home',turns]]) {
    press(document.activeElement,key)
    checkPage(target)
    assert.equal(document.activeElement.dataset.homeTab,target.dataset.homeTab)
  }
  click(overviewTab)
  const activePanel=find('.nt-session-pane')
  click(overviewTab)
  assert.ok(find('.nt-session-pane')===activePanel)
  checkPage(overview)
  press(find('[data-overview-state=silent]'),'Escape')
  checkPage(turns)
  assert.equal(document.activeElement,turns)
})

test('overview separates final turn status, per-turn activity and paid attempts, with no writes during navigation', t => {
  const { click, find, counts, cache } = mount(t, [
    row(1, 'opportunity', undefined, { gateReason: 'draft' }),
    row(2, 'model-call', 'silent', { modelOutcome: 'abstained', usage }),
    row(3, 'model-attempt', 'bad'),
    row(3, 'model-call', 'bad', { modelOutcome: 'invalid', usage }),
    row(3, 'model-attempt', 'retry'),
    row(3, 'model-call', 'retry', { requestId: 'same', modelOutcome: 'accepted', usage }),
    row(3, 'model-call', 'retry', { requestId: 'same', modelOutcome: 'accepted', usage }),
    row(3, 'impression', 'retry'), row(3, 'impression', 'retry', { delivery: 'reuse' }),
    row(3, 'accept', 'retry'), row(3, 'undo', 'retry'), row(3, 'accept', 'retry'),
    row(3, 'edit', 'retry'), row(3, 'edit', 'retry'), row(3, 'send', 'retry', { edited: true }),
    row(4, 'model-result', 'reuse', { modelOutcome: 'accepted', cached: true, usage }),
    row(4, 'impression', 'reuse'),
    row(5, 'model-result', 'retry', { modelOutcome: 'error' }),
    row(6, 'model-result', 'other', { modelOutcome: 'abstained', cached: true }),
    row(7, 'impression', 'edit', { delivery: 'cached' }), row(7, 'accept', 'edit'), row(7, 'edit', 'edit'),
    row(8, 'impression', 'accept', { delivery: 'cached' }), row(8, 'accept', 'accept'),
    row(9, 'model-call', 'wrong-session', { sessionId: 'another', usage }),
  ])
  assert.equal(find(overviewTab).getAttribute('aria-selected'), 'false')
  assert.equal(find('[data-session-summary],.nt-session-metrics'),null)
  assert.equal(find('[data-overview-history],.nt-history,[data-history-search],[data-turn-picker]'), null)
  assert.equal(find('[data-clear-session]'), null)
  assert.ok(find('.nt-ribbon [data-trace-tools]'))
  assert.equal(find('.nt-ov-key'), null)
  assert.equal(find('.nt-ov-detail'), null)
  assert.equal(find('[data-overview-total]'),null)
  assert.equal(find(selectedTurn).dataset.traceTurn,'8')
  click('[data-overview-details]')
  assert.match(find('.nt-session-title').textContent,/8 轮.*9 条记录/)
  assert.deepEqual(counts(), ['510', '450', '60'])
  const states = [...find('.nt-ov-key').querySelectorAll('button')]
  assert.deepEqual(Object.fromEntries(states.map(el => [el.dataset.overviewState, Number(el.querySelector('b').textContent)])),
    { silent: 2, shown: 1, inserted: 1, edited: 1, sent: 1, skipped: 1, failed: 1 })
  assert.deepEqual([...find('.nt-ov-flow').querySelectorAll('b')].map(el => el.textContent), ['4', '3', '2', '1'])
  assert.equal(find('.nt-ov-detail,[data-overview-rates],.nt-session-pane .nt-archive,[data-clear-session]'),null)
  assert.deepEqual(cache(), ['300','120','30'])
  assert.match(find('.nt-ov-usage').textContent,/模型调用 3.*非缓存输入300.*缓存读取120.*缓存写入30/)
  click('[data-overview-state="silent"]')
  assert.equal(find(selectedTurn).dataset.traceTurn,'6')
  assert.equal(find(turnsTab).getAttribute('aria-selected'),'true')
  assert.equal(find('.nt-ov-detail'), null)
  assert.equal(find('.nt-ov-key'), null)
  assert.equal(find(turnsTab).ownerDocument.activeElement, find(turnsTab))
  click('[data-overview-details]')
  assert.deepEqual(counts(), ['510', '450', '60'])
})

test('the Token card splits input without double-counting reads, writes or result reuse', t => {
  const { find, click, counts, cache } = mount(t, [
    row(1,'model-call','paid',{usage:{inputTokens:2585,cacheReadTokens:640,cacheWriteTokens:0,outputTokens:200}}),
    row(2,'model-result','reused',{cached:true,usage}),
  ],'en')
  click(overviewTab)
  assert.deepEqual(counts(), ['3,425','3,225','200'])
  assert.deepEqual(cache(), ['2,585','640','0'])
  assert.deepEqual([...find('.nt-ov-cache').querySelectorAll('dt')].map(el=>el.textContent),['Uncached','Cache read','Cache write'])
  assert.ok(!find('.nt-ov-cache').closest('details,[hidden]'))
  assert.equal(find('.nt-session-pane :is(details,.nt-archive,.nt-ov-incomplete)'),null)
})

test('empty Overview has no archive, clear action or extra metrics',t=>{
  const { click, find }=mount(t,[],'en')
  click(overviewTab)
  assert.equal(find('.nt-session-pane').textContent,'No local records')
  assert.equal(find('.nt-session-pane :is(details,.nt-archive,[data-clear-session])'),null)
})

test('partial provider reports and unsettled requests yield lower bounds, never fabricated zero usage', t => {
  const { find, click, counts, cache } = mount(t, [
    row(1, 'model-call', 'partial', { usage: { inputTokens: 20, outputTokens: -1 } }),
    row(2, 'model-result', 'uncertain', { billingUnknown: true, usage }),
    row(3, 'model-call', 'zero', { usage: { inputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 0 } }),
    row(4, 'model-attempt', 'pending', { estimatedTokens: 14000 }),
  ], 'en')
  click('[data-overview-details]')
  assert.deepEqual(counts(), ['≥20', '≥20', undefined])
  assert.deepEqual(cache(), ['≥20','—','—'])
  assert.equal(find('.nt-ov-usage .nt-ov-meter'),null)
  assert.match(find('.nt-ov-usage .nt-ov-incomplete').textContent,/Incomplete usage 2.*Unconfirmed billing 2/)
})

test('cache bounds apply to missing fields only', t => {
  const { find, click, counts, cache } = mount(t, [
    row(1,'model-call','known',{usage}),
    row(2,'model-call','partial',{usage:{inputTokens:15,cacheWriteTokens:0,outputTokens:5}}),
  ])
  click(overviewTab)
  assert.deepEqual(counts(), ['≥190','≥165','25'])
  assert.deepEqual(cache(), ['115','≥40','10'])
  assert.equal(find('.nt-ov-incomplete').textContent,'用量不完整 1')
})

test('a session with only skipped requests and cached results has no new usage', t => {
  const { find, click, counts } = mount(t, [
    row(1, 'opportunity', undefined, { gateReason: 'draft' }),
    row(2, 'model-result', 'cache', { cached: true, usage }),
  ])
  click('[data-overview-details]')
  assert.equal(find('[data-overview-latency]').textContent,'—')
  assert.deepEqual(counts(), ['0', undefined, undefined])
  assert.match(find('.nt-ov-idle').textContent,/0 Token · 无新增模型调用/)
  assert.equal(find('.nt-ov-flow'),null)
  assert.equal(find('.nt-ov-cache,.nt-ov-detail'),null)
  assert.equal(find('.nt-ov-incomplete'), null)
})

test('overview preserves exact token counts and the partial usage indicator', t => {
  const { find, click } = mount(t, [
    row(1, 'model-call', 'paid', { usage: { inputTokens: 1289999 }, modelLatencyMs: 1230 }),
  ], 'en')
  click('[data-overview-details]')
  assert.equal(find('[data-overview-latency]').textContent,'1,230 ms')
  assert.equal(find('[data-overview-total]').textContent,'≥1,289,999')
})

test('request status distinguishes first display from a reply and Escape returns to Turns', t => {
  const { click, find } = mount(t, [
    row(1, 'model-attempt', 'silent'),
    row(1, 'model-call', 'silent', { modelOutcome:'abstained', assessment:'complete', usage }),
    row(2, 'model-attempt', 'shown'),
    row(2, 'model-call', 'shown', { modelOutcome:'accepted', usage }),
    row(2, 'impression', 'shown', { delivery:'live', firstDisplayMs:413 }),
  ])
  assert.match(find('.nt-status').textContent,/已展示.*首显413ms.*本次 Token170/)
  click('[data-overview-details]')
  assert.equal(find('[data-overview-total]').textContent,'340')
  assert.ok(find('.nt-ov-cache'))
  const button = find('[data-overview-details]')
  const window = button.ownerDocument.defaultView
  window.ReactDOM.flushSync(()=>button.dispatchEvent(new window.KeyboardEvent('keydown',{key:'Escape',bubbles:true})))
  assert.equal(find('.nt-ov-cache'),null)
  assert.equal(window.document.activeElement,find(turnsTab))
  click('[data-trace-turn="1"]')
  assert.match(find('.nt-status').textContent,/主动静默.*响应1ms.*本次 Token170/)
  assert.equal(find('[data-overview-total]'),null)
  click('[data-overview-details]')
  assert.equal(find('[data-overview-total]').textContent,'340')
})

test('host latency counts distinct paid attempts and skips incomplete or cached samples', t => {
  const { click, find } = mount(t, [
    row(1, 'model-call', 'a', { usage, modelLatencyMs: 100 }),
    row(1, 'model-call', 'a', { usage, modelLatencyMs: 100 }),
    row(2, 'model-call', 'b', { usage, modelLatencyMs: 550 }),
    row(2, 'model-result', 'c', { cached: true, modelLatencyMs: 3200 }),
    row(3, 'model-result', 'd', { billingUnknown: true, modelLatencyMs: 2222 }),
    row(4, 'model-call', 'e', { usage, modelLatencyMs: 1000 }),
  ])
  click('[data-overview-details]')
  assert.equal(find('[data-overview-latency]').textContent, '550 / 1,000 ms')
  assert.deepEqual([...find('.nt-ov-samples').querySelectorAll('button')].map(b=>b.dataset.overviewSample), ['1','2','4'])
  assert.equal(find('[data-overview-rates]'), null)
  assert.equal(find('.nt-ov-flow'), null)
  assert.equal(find('.nt-ov-detail'),null)
  click('[data-overview-sample="2"]')
  assert.equal(find(turnsTab).ownerDocument.activeElement,find(turnsTab))
  assert.equal(find(selectedTurn).dataset.traceTurn,'2')
  assert.equal(find('.nt-ribbon').dataset.currentAttempt,'0')
  assert.equal(find('.nt-session-pane'),null)
})

test('overview plots the last twelve requests in start order and links to the exact retry', t => {
  const rows = Array.from({length:12},(_,i)=>[
    row(i+1,'model-attempt','original'),
    row(i+1,'model-call','original',{usage,modelLatencyMs:i+1}),
  ]).flat()
  // Turn 3 finishes after turn 12. Retrying turn 1 must not bring its
  // original sample back into the window or move the late reply.
  const [late] = rows.splice(5,1)
  rows.push(late, row(1,'model-attempt','retry'), row(1,'model-call','retry',{usage,modelLatencyMs:13}))
  const {find,click}=mount(t,rows,'en')
  click(overviewTab)
  const bars = [...find('.nt-ov-samples').querySelectorAll('button')]
  assert.deepEqual(bars.map(b=>Number(b.dataset.overviewSample)),[2,3,4,5,6,7,8,9,10,11,12,1])
  assert.equal(bars.at(-1).getAttribute('aria-label'),'Turn 1 · #2 · 13 ms')
  assert.equal(find('[data-overview-latency]').textContent,'7 / 13 ms')
  click('[data-overview-sample="1"]')
  assert.equal(find(selectedTurn).dataset.traceTurn,'1')
  assert.equal(find('.nt-ribbon').dataset.currentAttempt,'1')
  assert.equal(find('.nt-session-pane'),null)
})

test('overview distinguishes confirmed zero cache counts from unreported usage',t=>{
  const { click,find,cache }=mount(t,[row(1,'model-call','one',{modelOutcome:'abstained',modelLatencyMs:0,
    usage:{...usage,cacheReadTokens:0,cacheWriteTokens:0}})])
  click('[data-overview-details]')
  assert.equal(find('[data-overview-latency]').textContent,'0 ms')
  assert.equal(find('[data-overview-sample]'),null)
  assert.doesNotMatch(find('.nt-session-pane').textContent,/P50|P95/)
  assert.deepEqual(cache(), ['100','0','0'])
  assert.equal(find('.nt-ov-incomplete'),null)
  assert.equal(find('.nt-ov-detail'),null)
  assert.equal(find('[data-overview-input]').textContent,'100')
})

test('overview shows zero use counts without a separate rate section', t => {
  const { click, find } = mount(t, [
    row(1, 'model-call', 'shown', { modelOutcome:'accepted', usage }),
    row(1, 'impression', 'shown', { intent:'verify-result' }),
  ])
  click('[data-overview-details]')
  assert.deepEqual([...find('.nt-ov-flow').querySelectorAll('b')].map(el=>el.textContent),['1','0','0','0'])
  assert.equal(find('[data-overview-rates],.nt-ov-detail'),null)
  assert.match(find('.nt-ov-usage').textContent,/模型调用 1/)
})

test('session summary counts shown and sent turns once, including earlier attempts on the same turn', t => {
  const input = lengthPolicy => ({ userTurns:2, assistantTurns:2, taskItems:0, toolResults:0, truncated:false, lengthPolicy })
  const { click, find } = mount(t, [
    row(2, 'model-call', 'a', { modelOutcome:'accepted', inputSummary:input('short') }),
    row(2, 'impression', 'a', { intent:'continue-task' }),
    row(2, 'impression', 'a', { intent:'continue-task', delivery:'reuse' }),
    row(2, 'send', 'a'), row(2, 'send', 'a'),
    row(2, 'model-call', 'b', { modelOutcome:'accepted', inputSummary:input('detailed') }),
    row(2, 'impression', 'b', { intent:'verify-result' }),
    row(3, 'model-call', 'c', { modelOutcome:'accepted', inputSummary:input('detailed') }),
    row(3, 'impression', 'c', { intent:'verify-result' }),
    row(3, 'send', 'c', { edited:true }),
    row(4, 'model-call', 'd', { inputSummary:input('UNTRUSTED'), assessment:'UNTRUSTED', rejections:{ UNTRUSTED:5 } }),
    row(4, 'impression', 'd', { intent:'UNTRUSTED', text:'UNTRUSTED' }),
  ], 'en')
  assert.doesNotMatch(find('.nt-ov-head').outerHTML, /UNTRUSTED/)
  click('[data-overview-details]')
  assert.deepEqual([...find('.nt-ov-flow').querySelectorAll('b')].map(el=>el.textContent),['3','0','1','2'])
  assert.doesNotMatch(find('.nt-session-pane').outerHTML, /UNTRUSTED/)
})

test('session summary excludes sends unbound to a displayed candidate, even on the same attempt', t => {
  const inputSummary = { userTurns:1, assistantTurns:1, taskItems:0, toolResults:0, truncated:false, lengthPolicy:'standard' }
  const view = { exposureId:'seen', candidateId:'candidate', slateId:'slate' }
  const sends = [
    { ...view, exposureId:'missing' }, { ...view, candidateId:'other' }, { ...view, slateId:'other' },
    {}, view, { candidateId:'candidate' },
  ]
  const { find, click } = mount(t, sends.flatMap((send, i) => [
    row(i + 1, 'model-call', 'same', { modelOutcome:'accepted', inputSummary }),
    row(i + 1, 'impression', 'same', view), row(i + 1, 'send', 'same', send),
  ]), 'en')
  for (let i=1;i<=sends.length;i++) {
    const expected = i<=4 ? 'Unresolved' : 'Sent'
    click('[data-trace-turn="'+i+'"]')
    assert.equal(find(selectedTurn).title,'Turn '+i+' · '+expected)
    click('[data-trace-tools]')
    assert.equal(find('.nt-status .nt-badge').textContent,expected)
    click('[data-close-tools]')
  }
  click('[data-overview-details]')
  assert.equal(find('.nt-ov-flow > div:last-child b').textContent,'2')
  assert.equal(find('.nt-ov-flow > div:first-child b').textContent,'6')
  assert.equal(find('[data-overview-state=sent] b').textContent,'2')
  assert.equal(find('[data-overview-state=unresolved] b').textContent,'4')
})

test('unbound feedback never implies adoption, while unkeyed legacy activity stays on its own request',t=>{
  const view={exposureId:'seen',candidateId:'candidate'}
  const { find,click }=mount(t,[
    row(1,'send','orphan',view),
    row(2,'impression','one',view),row(2,'accept','one',{...view,candidateId:'other'}),
    row(3,'impression','two',view),row(3,'edit','two',{...view,exposureId:'not-seen'}),
    row(4,'impression','older'),row(4,'send','older',{edited:false}),
  ])
  assert.equal(find(selectedTurn).title,'第 4 轮 · 原样发送')
  for (let i=1;i<=3;i++) {
    click('[data-trace-turn="'+i+'"]')
    assert.equal(find(selectedTurn).title,'第 '+i+' 轮 · 采纳待确认')
    click('[data-trace-tools]')
    assert.equal(find('.nt-status .nt-badge').textContent,'采纳待确认')
    click('[data-close-tools]')
  }
  click(overviewTab)
  assert.deepEqual([...find('.nt-ov-flow').querySelectorAll('b')].map(el=>el.textContent),['3','0','0','1'])
  assert.equal(find('[data-overview-state=unresolved] b').textContent,'3')
  assert.equal(find('[data-overview-state=sent] b').textContent,'1')
})

test('aggregate panels and turn navigation never expose displayed or alternate candidate text', async t => {
  const lines = ['继续列出输入条件。', '解释为什么请求会超时。']
  const view = { sessionId:'s', turn:1, opportunityId:'s:1', lang:'zh', open:false, hardSilence:false, modelEligible:true }
  const nextCueSuggestions = {
    async start() { return { ok:true, value:{ requestId:'one', opportunityId:view.opportunityId, turn:1, supportsWait:true } } },
    async poll() {
      const suggestions = lines.map((zh, i) => {
        const text = { zh, en:'not-displayed' }
        return { id:'cue-' + i, turn:1, intent:i ? 'verify-result' : 'next-step', kind:'next', carrier:'draft', safety:'fill',
          source:'model.request', text, insert:text, label:text, createdAt:Date.now(), ttlMs:i ? 60000 : 300000, confidence:0.85, refs:[], evidence:[] }
      })
      return { ok:true, value:{ requestId:'one', done:true, charged:true, outcome:'accepted', usage, suggestions } }
    },
  }
  const app = await mountTrace(t, { view, nextCueSuggestions })
  app.click('[data-nextcue-trigger]')
  await app.waitForImpressions(2)
  app.click('[data-nextcue-trace-open]')
  app.show()
  const privateText = /继续列出|请求会超时|not-displayed/
  for (const selector of ['.nt-ov-head', '.nt-ribbon']) {
    assert.doesNotMatch(app.aside.querySelector(selector).outerHTML, privateText)
  }
  app.click('[data-overview-details]')
  assert.doesNotMatch(app.aside.querySelector('.nt-session-pane').outerHTML, privateText)
  assert.doesNotMatch(JSON.stringify(app.localStorage), privateText)
})

test('request comparison follows the selected attempt and excludes cached and unconfirmed timings', t=>{
  const {click,find}=mount(t,[
    row(1,'model-call','old',{modelOutcome:'abstained',modelLatencyMs:2300,usage}),
    row(2,'model-call','first',{modelOutcome:'accepted',modelLatencyMs:384,usage:{...usage,inputTokens:525}}),
    row(2,'model-result','second',{modelOutcome:'accepted',cached:true,modelLatencyMs:7800,usage}),
    row(3,'model-result','fail',{modelOutcome:'error',billingUnknown:true,modelLatencyMs:5288,usage}),
  ])
  click('[data-trace-turn="2"]')
  click('[data-trace-tools]')
  selectAttempt(find(requestPicker),'0')
  assert.equal(find(requestPicker).value,'0')
  click('[data-compare]')
  const table=()=>find('.nt-compare table').textContent
  assert.match(table(),/−1,916 ms.*\+425/s)
  assert.doesNotMatch(table(),/长度策略|缓存读取/)
  click('[data-diff-only]')
  assert.match(table(),/缓存读取4040/)
  assert.doesNotMatch(table(),/长度策略/)
  for (const row of find('.nt-compare table').querySelectorAll('tr[data-different]')) {
    assert.ok([...row.querySelectorAll('td')].some(cell=>cell.textContent!=='—'))
  }
  assert.doesNotMatch(table(),/7,800|5,288/)
})

test('a lone turn has one tab, no duplicate picker and a request details control', t=>{
  const {find,click}=mount(t,[row(5,'model-call','five',{modelOutcome:'abstained',usage})],'en')
  assert.equal(find(selectedTurn).dataset.traceTurn,'5')
  assert.equal(find('.nt-ribbon').querySelectorAll('[role=tab]').length,1)
  assert.equal(find('.nt-ribbon select'),null)
  const tools='.nt-ribbon [data-trace-tools]'
  assert.equal(find(tools).textContent,'Request details')
  assert.equal(find('[data-request-position]'),null)
  click(tools)
  assert.equal(find('.nt-run-tools').hidden,false)
  assert.equal(find('[data-request-attempt]'),null)
  click('[data-overview-details]')
  assert.equal(find(tools).getAttribute('aria-expanded'),'false')
  assert.ok(find('.nt-session-pane'))
  click(turnsTab)
  assert.equal(find('.nt-session-pane'),null)
  assert.equal(find('.nt-run-tools').hidden,true)
  click(tools)
  assert.equal(find('.nt-run-tools').hidden,false)
})

test('turn tabs support keyboard navigation and Overview jumps to an earlier request without a ribbon picker', t=>{
  const {find,click}=mount(t,[
    row(2,'model-call','start',{modelOutcome:'abstained',usage}),
    row(4,'model-call','early',{trigger:'auto',modelOutcome:'timeout',modelLatencyMs:2150}),
    row(4,'model-call','again',{trigger:'manual',modelOutcome:'accepted',usage,modelLatencyMs:810}),
    row(4,'impression','again'),
    row(9,'model-result','replay',{cached:true,modelLatencyMs:7880}),
  ],'en')
  const selected=()=>find(selectedTurn)
  const press=key=>{
    const button=selected()
    const w=button.ownerDocument.defaultView
    w.ReactDOM.flushSync(()=>button.dispatchEvent(new w.KeyboardEvent('keydown',{key,bubbles:true})))
    assert.equal(w.document.activeElement,selected())
  }
  assert.equal(find('[data-request-attempt]'),null)
  press('End')
  assert.equal(selected().dataset.traceTurn,'2')
  press('ArrowLeft')
  assert.equal(selected().dataset.traceTurn,'4')
  assert.equal(find('.nt-ribbon').dataset.currentAttempt,'1')
  assert.equal(find('[data-request-position]').textContent,'2/2')
  assert.equal(find('.nt-ribbon .nt-select,.nt-ribbon select,[data-request-attempt]'),null)
  assert.doesNotMatch(find('.nt-ribbon').textContent,/Manual|Shown/)
  press('Home')
  assert.equal(selected().dataset.traceTurn,'9')
  click('[data-overview-details]')
  assert.equal(find('[data-overview-jump=slow]').dataset.jumpAttempt,'1')
  assert.equal(find('[data-overview-jump=issue]').dataset.jumpAttempt,'0')
  click('[data-overview-jump=issue]')
  assert.equal(selected().dataset.traceTurn,'4')
  assert.equal(find('.nt-ribbon').dataset.currentAttempt,'0')
  assert.equal(find('[data-request-position]').textContent,'1/2')
  assert.match(find('[data-trace-tools]').getAttribute('aria-label'),/1\/2$/)
  assert.equal(find('.nt-session-pane'),null)
  click('[data-trace-tools]')
  assert.equal(find(requestPicker).value,'0')
  assert.equal(find('[data-request-label]').textContent,'Turn 4')
  assert.deepEqual([...find(requestPicker).options].map(o=>o.textContent),['Request 1','Request 2'])
  assert.equal(find('.nt-run-tools .nt-badge').textContent,'Timed out')
  click('[data-close-tools]')
  click('.nt-latest')
  assert.equal(selected().dataset.traceTurn,'9')
  assert.equal(find('.nt-latest'),null)
})

function selectAttempt(el,value) {
  const w=el.ownerDocument.defaultView
  el.value=value
  w.ReactDOM.flushSync(()=>el.dispatchEvent(new w.Event('change',{bubbles:true})))
}

test('switching requests in details updates the main output and follows latest on demand',t=>{
  const {find,click}=mount(t,[
    row(2,'model-call','first',{modelOutcome:'abstained',usage}),
    row(2,'model-call','retry',{trigger:'manual',modelOutcome:'accepted',usage}),
    row(2,'impression','retry'),
  ],'en')
  const output=()=>find('[data-flow-node=output] [data-result-kind]').dataset.resultKind
  assert.equal(output(),'shown')
  click('[data-trace-tools]')
  assert.equal(find(requestPicker).value,'1')
  selectAttempt(find(requestPicker),'0')
  assert.equal(find(requestPicker).value,'0')
  assert.equal(find('[data-trace-tools]').getAttribute('aria-expanded'),'true')
  click('[data-close-tools]')
  assert.equal(find('[data-request-attempt]'),null)
  assert.equal(output(),'empty')
  assert.match(find('[data-flow-node=output]').textContent,/The model abstained/)
  click('[data-trace-tools]')
  assert.equal(find(requestPicker).value,'0')
  click('[data-close-tools]')
  click('.nt-latest')
  assert.equal(find('.nt-ribbon').dataset.currentAttempt,'1')
  assert.equal(output(),'shown')
})

test('turn navigation uses actual IDs across gaps and preserves the active attempt while inspecting the session',t=>{
  const {find,click}=mount(t,[2,4,6,9,12].flatMap(turn=>[
    row(turn,'model-call','a',{trigger:'manual',modelOutcome:'accepted',usage}),
    row(turn,'model-call','b',{trigger:'manual',modelOutcome:'accepted',usage}),
  ]))
  const turns=[...find('.nt-ribbon [role=tablist]').querySelectorAll('[role=tab]')].map(tab=>tab.dataset.traceTurn)
  assert.deepEqual(turns,['12','9','6','4','2'])
  click('[data-trace-turn="6"]')
  assert.equal(find('.nt-ribbon').dataset.currentAttempt,'1')
  click('[data-trace-tools]')
  assert.equal(find('[data-request-label]').textContent,'第 6 轮')
  assert.deepEqual([...find(requestPicker).options].map(o=>o.textContent),['请求 1','请求 2'])
  assert.equal(find(requestPicker).value,'1')
  selectAttempt(find(requestPicker),'0')
  assert.equal(find(requestPicker).value,'0')
  click('[data-overview-details]')
  assert.equal(find('[data-request-attempt]'),null)
  click(turnsTab)
  assert.equal(find(selectedTurn).dataset.traceTurn,'6')
  assert.equal(find('.nt-ribbon').dataset.currentAttempt,'0')
  click('[data-trace-turn="9"]')
  assert.equal(find(selectedTurn).dataset.traceTurn,'9')
  assert.equal(find('.nt-ribbon').dataset.currentAttempt,'1')
})
