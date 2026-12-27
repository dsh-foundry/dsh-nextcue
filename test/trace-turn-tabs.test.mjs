import assert from 'node:assert/strict'
import test from 'node:test'
import { mountTrace } from './trace-harness.mjs'

function row(turn, tick, event = 'model-call', attemptId = 'request-' + turn) {
  return {
    sessionId: 's', turn, turnKey: 's:turn:' + turn, opportunityId: 's:' + turn,
    event, attemptId, ts: 1780000000000 + tick, trigger: 'manual', modelOutcome: 'abstained',
  }
}

async function mount(t, seedRows) {
  const app = await mountTrace(t, { view: { sessionId: 's', turn: 1, lang: 'zh' }, seedRows })
  app.show()
  const { aside, window } = app
  const find = selector => aside.querySelector(selector)
  const selected = () => find('.nt-ribbon [role=tablist] [role=tab][aria-selected=true]')
  const ids = () => [...aside.querySelectorAll('.nt-ribbon [role=tablist] [role=tab]')].map(b => Number(b.dataset.traceTurn))
  const press = (key, target = selected()) => window.ReactDOM.flushSync(() =>
    target.dispatchEvent(new window.KeyboardEvent('keydown', { key, bubbles: true })))
  const search = value => {
    const input = find('[data-turn-search]')
    const set = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set
    window.ReactDOM.flushSync(() => {
      set.call(input, value)
      input.dispatchEvent(new window.Event('input', { bubbles: true }))
    })
    return input
  }
  return { ...app, find, selected, ids, press, search }
}

test('unsupported session language falls back to the host in the composer and sidebar', async t => {
  const view = { sessionId: 's', turn: 1, lang: 'unsupported', modelEligible: true, opportunityId: 's:1' }
  const app = await mountTrace(t, { view, seedRows: [row(1, 1)] })
  app.show()
  assert.equal(app.document.querySelector('[data-nextcue-trigger]').lang, 'zh')
  assert.equal(app.aside.querySelector('[data-nextcue-trace]').lang, 'zh')
  assert.equal(app.aside.querySelector('[data-home-tab=turns]').textContent, '轮次')
  app.click('[data-trace-settings]')
  app.click('[data-interface-language=en]')
  app.click('[data-settings-back]')
  assert.equal(app.aside.querySelector('[data-home-tab=turns]').textContent, 'Turns')
})

test('turn tabs follow request time, ignoring late replies and feedback while allowing retries', async t => {
  const rows = [row(7, 1), row(9, 2, 'model-attempt'), row(3, 3), row(9, 4)]
  const { ids, selected, sync, click, find } = await mount(t, rows)
  assert.deepEqual(ids(), [3, 9, 7])
  assert.equal(selected().dataset.traceTurn, '3')
  rows.push(row(7, 5, 'dismiss'), row(9, 5, 'accept', 'legacy-unlinked'))
  sync(JSON.stringify(rows))
  assert.deepEqual(ids(), [3, 9, 7])
  click('[data-trace-turn="9"]')
  rows.push(row(7, 6, 'model-attempt', 'retry'), row(7, 7, 'model-call', 'retry'))
  sync(JSON.stringify(rows))
  assert.deepEqual(ids(), [7, 3, 9])
  assert.equal(selected().dataset.traceTurn, '9')
  click('.nt-latest')
  assert.equal(selected().dataset.traceTurn, '7')
  assert.equal(find('.nt-ribbon').dataset.currentAttempt, '1')
  assert.equal(find('.nt-ribbon select'), null)
  rows.push(row(2, 8))
  sync(JSON.stringify(rows))
  assert.equal(selected().dataset.traceTurn, '2')
  assert.equal(find('.nt-ribbon').dataset.currentAttempt, '0')
})

test('switching home pages preserves a pinned attempt and follows new turns only in live mode', async t => {
  const rows = [row(2, 1), row(2, 2, 'model-call', 'retry')]
  const { window, find, selected, click, sync } = await mount(t, rows)
  const backToTurn = (newRows) => {
    click('[data-home-tab=overview]')
    assert.equal(find('.nt-turns-page').hidden,true)
    sync(JSON.stringify(newRows))
    assert.ok(find('.nt-session-pane'))
    click('[data-home-tab=turns]')
    assert.equal(find('.nt-turns-page').hidden,false)
    assert.equal(find('.nt-session-pane'), null)
  }
  rows.push(row(3, 3))
  backToTurn(rows)
  assert.equal(find('.nt-latest'), null)
  assert.equal(selected().dataset.traceTurn,'3')
  click('[data-trace-turn="2"]')
  click('[data-trace-tools]')
  const attempt = find('.nt-run-tools[data-open=true] select[data-request-attempt]')
  assert.equal(attempt.value, '1')
  attempt.value = '0'
  window.ReactDOM.flushSync(() => attempt.dispatchEvent(new window.Event('change', { bubbles: true })))
  backToTurn([...rows,row(4,4)])
  assert.equal(selected().dataset.traceTurn, '2')
  assert.equal(find('.nt-ribbon').dataset.currentAttempt, '0')
  assert.equal(find('[data-request-attempt]'), null)
})

test('the turn menu shows the selected retry and its timestamp even after closing request details',async t=>{
  const rows=[row(1,1),row(2,2),row(3,3),{...row(4,4000),modelOutcome:'invalid',modelLatencyMs:1679},
    {...row(4,8000,'model-call','retry'),modelOutcome:'accepted',modelLatencyMs:1051},
    row(4,8001,'impression','retry'),{...row(4,8002,'send','retry'),edited:true},row(5,9000)]
  const {click,find,selected}=await mount(t,rows)
  click('[data-home-tab=overview]')
  click('[data-overview-sample="4"]')
  assert.equal(selected().title,'第 4 轮 · 校验未通过')
  assert.equal(find('[data-request-position]').textContent,'1/2')
  click('[data-trace-tools]')
  assert.equal(find('[data-request-attempt]').value,'0')
  click('[data-close-tools]')
  click('[data-turn-jump]')
  const option='[data-turn-option="4"]'
  assert.equal(find(option+' span').textContent,'校验未通过')
  assert.equal(find(option+' time').textContent,new Date(rows[3].ts).toTimeString().slice(0,8))
  click(option)
  assert.equal(find('[data-request-position]').textContent,'1/2')
  click('[data-trace-turn="5"]')
  assert.equal(find('[data-request-position]'),null)
  click('[data-turn-jump]')
  assert.equal(find(option+' span').textContent,'编辑后发送')
  assert.equal(find(option+' time').textContent,new Date(rows[4].ts).toTimeString().slice(0,8))
  click(option)
  assert.equal(find('[data-request-position]').textContent,'2/2')
})

test('large sessions keep tabs and jump options bounded and focus the shared panel’s active tab', async t => {
  const rows = Array.from({ length: 1200 }, (_, i) => row((i+1)*2, i))
  const { document, aside, ids, selected, press, click, find, search } = await mount(t, rows)
  function checkTab(turn, position) {
    const tab = selected()
    const panel = find('.nt-content[role=tabpanel]')
    assert.equal(tab.dataset.traceTurn, String(turn))
    assert.equal(tab.getAttribute('aria-setsize'), String(rows.length))
    assert.equal(tab.getAttribute('aria-posinset'), String(position))
    assert.equal(tab.getAttribute('aria-controls'), panel.id)
    assert.equal(panel.getAttribute('aria-labelledby'), tab.id)
    assert.equal(aside.querySelectorAll('.nt-ribbon [role=tab][tabindex="0"]').length, 1)
    assert.equal(document.activeElement, tab)
    assert.ok(ids().length <= 25)
    assert.equal(find('.nt-ribbon select'), null)
  }
  assert.equal(ids()[0], 2400)
  assert.equal(find('[data-turn-search]'), null)
  press('End')
  checkTab(2, 1200)
  press('ArrowLeft')
  checkTab(4, 1199)
  press('Home')
  checkTab(2400, 1)
  press('ArrowRight')
  checkTab(2398, 2)
  click('[data-turn-jump]')
  assert.equal(aside.querySelectorAll('[data-turn-option]').length, 20)
  assert.equal(find('[data-turn-option]').dataset.turnOption, '2400')
  click('.nt-turn-lookup .nt-row button:last-child')
  assert.equal(find('[data-turn-option]').dataset.turnOption, '2360')
  click('[data-turn-option="2360"]')
  checkTab(2360, 21)
  click('[data-turn-jump]')
  press('Enter', search('9999'))
  assert.equal(find('[data-turn-option]'), null)
  press('Escape', find('[data-turn-search]'))
  assert.equal(document.activeElement, find('[data-turn-jump]'))
  click('[data-turn-jump]')
  press('Enter', search('040'))
  checkTab(40, 1181)
  assert.equal(find('[data-turn-search]'), null)
  assert.equal(find('[data-turn-option]'), null)
})

function gate(turn,tick,projection='s:'+turn) {
  return {...row(turn,tick,'opportunity'),trigger:'auto',gateReason:'manual-only',
    opportunityId:projection,attemptId:undefined,modelOutcome:undefined}
}

function sentSuggestion() {
  const exposure={exposureId:'seen',slateId:'manual',candidateId:'candidate',position:0}
  return [gate(2,1),row(2,2,'manual-request'),row(2,3,'model-attempt'),
    {...row(2,4),modelOutcome:'accepted',usage:{inputTokens:201,cacheReadTokens:120,cacheWriteTokens:0,outputTokens:20}},
    {...row(2,5,'impression'),...exposure},
    {...row(2,6,'accept'),...exposure,attemptId:undefined},
    {...row(2,7,'send'),...exposure,attemptId:undefined,edited:false}]
}

test('a manual suggestion sent as the next user message stays visible when automatic checks are off',async t=>{
  const rows=sentSuggestion()
  const {selected,ids,find,sync,click}=await mount(t,rows)
  assert.equal(selected().dataset.traceTurn,'2')
  assert.equal(find('[data-linked-turn]'),null)
  rows.push(gate(3,8))
  sync(JSON.stringify(rows))
  assert.deepEqual(ids(),[3,2])
  assert.equal(selected().dataset.traceTurn,'2')
  assert.equal(Boolean(find('.nt-latest')),false)
  assert.match(find('[data-flow-node=output] [data-linked-turn="3"]').textContent,/发送至第 3 轮/)
  click('[data-linked-turn="3"]')
  assert.equal(selected().dataset.traceTurn,'3')
  assert.equal(find('[data-flow-node=choice]'),null)
  assert.match(find('[data-linked-turn="2"]').textContent,/第 2 轮/)
  click('[data-linked-turn="2"]')
  assert.equal(selected().dataset.traceTurn,'2')
  click('[data-home-tab=overview]')
  assert.equal(find('[data-overview-total]').textContent,'341')
  click('[data-home-tab=turns]')
  click('[data-trace-turn="3"]')
  click('.nt-latest')
  assert.equal(selected().dataset.traceTurn,'2')
  rows.push(row(3,9,'manual-request'),row(3,10,'model-attempt'))
  sync(JSON.stringify(rows))
  assert.equal(selected().dataset.traceTurn,'3')
  assert.equal(find('[data-linked-turn]'),null)
  rows.push({...row(3,11),modelOutcome:'accepted'},row(3,12,'impression'))
  sync(JSON.stringify(rows))
  assert.equal(find('[data-result-kind]').dataset.resultKind,'shown')
  assert.equal(find('[data-linked-turn]'),null)
})

test('opening a saved session follows the last real prediction without inventing a sent-message link',async t=>{
  const rows=[row(1,1),...sentSuggestion(),gate(3,8)]
  rows[7].exposureId='unrelated'
  const {selected,find,sync,click}=await mount(t,rows)
  assert.equal(selected().dataset.traceTurn,'2')
  assert.equal(find('[data-linked-turn]'),null)
  click('[data-trace-turn="3"]')
  assert.equal(find('[data-linked-turn]'),null)
  click('[data-trace-turn="1"]')
  rows.push(row(3,9,'manual-request'),row(3,10))
  sync(JSON.stringify(rows))
  assert.equal(selected().dataset.traceTurn,'1')
  click('.nt-latest')
  assert.equal(selected().dataset.traceTurn,'3')
})

test('a mismatched candidate cannot claim a send or link to the following turn via exposure ID alone',async t=>{
  const rows=[...sentSuggestion(),gate(3,8)]
  rows[6].candidateId='different'
  const {selected,find,click}=await mount(t,rows)
  assert.equal(selected().title,'第 2 轮 · 采纳待确认')
  assert.equal(find('[data-linked-turn]'),null)
  click('[data-trace-turn="3"]')
  assert.equal(find('[data-linked-turn]'),null)
})

test('only manual gates follow the newest turn until a request exists and a later projection cannot mask a retry',async t=>{
  const rows=[gate(1,1),gate(2,2),gate(3,3)]
  const {selected,sync,find}=await mount(t,rows)
  assert.equal(selected().dataset.traceTurn,'3')
  rows.push(gate(3,4,'s:3:refresh'),row(3,5,'manual-request'),row(3,6,'model-attempt'),row(3,7))
  sync(JSON.stringify(rows))
  assert.match(selected().title,/主动静默/)
  assert.equal(find('[data-linked-turn]'),null)
  rows.push({...gate(4,8),gateReason:'budget'})
  sync(JSON.stringify(rows))
  assert.equal(selected().dataset.traceTurn,'4')
})

test('a manual click replaces the inspected auto-off check, including its stale detail pane',async t=>{
  const rows=[...sentSuggestion(),gate(3,8)]
  const {selected,find,click,sync}=await mount(t,rows)
  click('[data-trace-turn="3"]')
  click('[data-trace-tools]')
  assert.equal(find('[data-trace-tools]').getAttribute('aria-expanded'),'true')
  rows.push(row(3,9,'manual-request'),row(3,10,'model-attempt'),row(3,11))
  sync(JSON.stringify(rows))
  assert.equal(selected().dataset.traceTurn,'3')
  assert.equal(find('[data-trace-tools]').getAttribute('aria-expanded'),'false')
  assert.equal(Boolean(find('.nt-latest')),false)
  rows.push(gate(4,12),row(4,13,'manual-request'),row(4,14,'model-attempt'))
  sync(JSON.stringify(rows))
  assert.equal(selected().dataset.traceTurn,'4')
})
