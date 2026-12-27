import assert from 'node:assert/strict'
import test from 'node:test'
import { mountTrace } from './trace-harness.mjs'

const ledgerKey = 'dsh-cue.ledger.v2'
const lines = ['列出本周新增的三条要求。', '用一张表比较两次评测的结果。', '给出一个遗漏提示的对话示例。']

async function mount(t, modelAuto) {
  const calls = []
  const view = { sessionId: 's', turn: 1, opportunityId: 's:1', lang: 'zh', open: false, hardSilence: false, modelEligible: true }
  const source = modelAuto ? 'model.followup' : 'model.request'
  const nextCueSuggestions = {
    async start() {
      calls.push('start')
      return { ok: true, value: { requestId: 'one', opportunityId: view.opportunityId, turn: 1, supportsWait: true } }
    },
    async poll() {
      calls.push('poll')
      const suggestions = lines.map((zh, i) => {
        const text = { zh, en: 'English alternative ' + i }
        return {
          id: 'candidate-' + i, turn: 1, intent: 'next-step', kind: 'next', carrier: 'draft', safety: 'fill',
          source, text, insert: text, label: text, createdAt: Date.now(), ttlMs: 60000, confidence: 0.85,
          refs: [], evidence: [{ posture: 'idle-after-answer', signal: 'model.cue', source, matchedRole: 'assistant' }],
        }
      })
      return { ok: true, value: { requestId: 'one', done: true, charged: true, outcome: 'accepted', suggestions } }
    },
    async cancel() { calls.push('cancel') },
  }
  const app = await mountTrace(t, { modelAuto, view, nextCueSuggestions })
  return { ...app, calls }
}

function checkExamples({ aside, click }, expected) {
  if (!aside.querySelector('[data-stage=display][aria-expanded=true]')) click('[data-stage=display]')
  for (const line of lines) assert.equal(aside.textContent.includes(line), expected.includes(line), 'timeline ' + line)
  if (!aside.querySelector('[data-linked=feedback]')) click('[data-open-feedback]')
  const options = [...aside.querySelectorAll('.nt-option')]
  assert.equal(options.length, expected.length)
  expected.forEach((line, index) => assert.ok(options[index].textContent.includes(line), 'candidate ' + line))
  assert.doesNotMatch(aside.textContent, /English alternative/)
}

test('shown choices survive closing the picker and accepting one draft, but never survive clearing local records', async t => {
  const app = await mount(t, false)
  const { document, aside, show, click, rows, waitForImpressions, localStorage, opened, calls, drafts, sync } = app
  click('[data-nextcue-trigger]')
  await waitForImpressions(3)
  assert.deepEqual([...document.querySelectorAll('[role="option"]')].map(el => el.getAttribute('aria-label')), lines)
  const before = localStorage.getItem(ledgerKey)
  click('[data-nextcue-trace-open]')
  assert.deepEqual(opened, ['dsh-nextcue-trace'])
  assert.equal(document.querySelector('[data-nextcue-picker]'), null)
  show()
  checkExamples(app, lines)
  assert.equal(localStorage.getItem(ledgerKey), before)
  click('[data-nextcue-trigger]')
  click('[role="option"]', 1)
  assert.deepEqual(drafts, [lines[1]])
  assert.equal(document.querySelector('[data-nextcue-picker]'), null)
  assert.equal(rows('impression').length, 3)
  assert.deepEqual(rows('accept').map(r => r.exposureId), [rows('impression')[1].exposureId])
  const accepted = localStorage.getItem(ledgerKey)
  checkExamples(app, lines)
  assert.equal(localStorage.getItem(ledgerKey), accepted)
  const stored = JSON.stringify(localStorage)
  for (const line of lines) assert.ok(!stored.includes(line))
  assert.doesNotMatch(stored, /English alternative/)
  sync(null)
  assert.equal(aside.querySelector('.nt-option'), null)
  for (const line of lines) assert.ok(!aside.textContent.includes(line))
  // Restoring only the old metadata must not revive an in-memory text cache.
  sync(accepted)
  click('[data-stage=display]')
  for (const selector of ['[data-open-feedback]','[data-close-feedback]']) {
    click(selector)
    for (const line of lines) assert.ok(!aside.textContent.includes(line))
  }
  assert.deepEqual(calls, ['start', 'poll'])
})

test('the automatic trace shows only the visible ghost, never unexposed model alternatives', async t => {
  const app = await mount(t, true)
  await app.waitForImpressions(1)
  assert.equal(app.document.querySelector('[data-dsh-nextcue] span[title]').textContent, lines[0])
  const before = app.localStorage.getItem(ledgerKey)
  app.show()
  checkExamples(app, lines.slice(0, 1))
  assert.equal(app.localStorage.getItem(ledgerKey), before)
  assert.deepEqual(app.calls, ['start', 'poll'])
  assert.deepEqual(app.drafts, [])
})

test('opening a specific displayed sentence reveals just its own history until expiry', async t => {
  const app = await mount(t, false)
  const { aside, show, click, rows, waitForImpressions, window, calls, drafts } = app
  click('[data-nextcue-trigger]')
  await waitForImpressions(3)
  click('[data-nextcue-trace-open]')
  show()
  click('[data-stage=display]')
  click('.nt-preview', 1)
  const current = () => aside.querySelector('.nt-option[data-open=true]')
  assert.ok(current().textContent.includes(lines[1]))
  assert.match(current().textContent, /助手回复.*模型自评分85 \/ 100.*浮窗 #2/)
  assert.doesNotMatch(current().textContent,/#2 → #2/)
  assert.equal(current().querySelector('dd[title="0.85"]').textContent,'85 / 100')
  assert.equal(aside.querySelectorAll('.nt-journey').length, 1)
  assert.deepEqual(drafts, [])
  click('[data-nextcue-trigger]')
  click('[role="option"]', 1)
  assert.match(current().querySelector('.nt-log').textContent, /浮窗 #2.*已填入/)
  assert.equal(current().querySelectorAll('.nt-log time').length, 2)
  click('.nt-option button', 2)
  assert.ok(current().textContent.includes(lines[2]))
  assert.doesNotMatch(current().textContent, /已填入/)
  window.Date.now = () => Date.now() + 16 * 60_000
  click('[data-close-feedback]')
  assert.match(aside.textContent, /原句未保留/)
  for (const line of lines) assert.ok(!aside.textContent.includes(line))
  assert.equal(rows('impression').length, 3)
  assert.deepEqual(calls, ['start', 'poll'])
})
