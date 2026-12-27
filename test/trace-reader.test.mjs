import assert from 'node:assert/strict'
import test from 'node:test'
import { createSuggestionService } from '../lib/host/index.js'
import { mountTrace } from './trace-harness.mjs'

const quote = 'cache["a\\\\b"]'
const reply = [
  '## 🔎 检查 "缓存"',
  '| 名称 | 表达式 |',
  '| --- | --- |',
  '| 缓存 | `' + quote + '` |',
  '```ts',
  'if (' + quote + ' === 0) return load()',
  '```',
].join('\n')
const frame = {
  state: 'open', scope: 'text', need: 'latest', current: quote,
  decision: 'continue', confidence: 0.9, text: '再给一个缓存失效的例子。',
  alternatives: [['verify', 0.5, '怎么验证这个条件？']],
}

// Record the actual input to the fixture provider, independently of the reader.
async function mount(t, mode) {
  const message = (role, text) => ({ role, content: [{ type: 'text', text }] })
  const session = {
    id: 's', requestContext: () => ({ provider: 'fixture', model: 'one' }),
    deriveMessages: () => [
      message('user', '解释缓存的读取过程。'), message('assistant', '示例：' + quote),
      message('user', '用表格和代码解释这个键。'), message('assistant', reply),
    ],
  }
  const view = {
    sessionId: 's', turn: 2, opportunityId: 's:2', lang: 'zh', open: false,
    hardSilence: false, modelEligible: true, cacheReadTokens: mode === 'cached' ? 388 : 0,
  }
  const calls = [], methods = []
  const service = createSuggestionService({
    get(name) { return this[name] },
    agents: { get: () => ({ session }) },
    llm: { async *stream({ messages }) {
      calls.push(messages.map(message => message.content[0].text))
      yield { type: 'text-delta', text: JSON.stringify(frame) + '\n' }
      yield { type: 'finish', reason: { kind: 'stop' } }
    } },
  }, { stateOf: () => ({ view }) })
  const nextCueSuggestions = Object.fromEntries(['start', 'poll', 'cancel'].map(name => [name, async (...args) => {
    methods.push(name)
    return { ok: true, value: await service[name](...args) }
  }]))
  const app = await mountTrace(t, { view, nextCueSuggestions })
  app.click('[data-nextcue-trigger]')
  await app.waitForRows('model-call', 1)
  await app.waitForImpressions(1)
  assert.equal(app.rows('model-call')[0].contextMode, mode)
  const before = [...methods]
  const ledger = 'dsh-cue.ledger.v2'
  const stored = app.localStorage.getItem(ledger)
  app.show()
  return {
    ...app, messages: calls[0], q: selector => app.aside.querySelector(selector),
    async assertReadOnly() {
      await new Promise(resolve => app.window.requestAnimationFrame(resolve))
      assert.equal(calls.length, 1)
      assert.deepEqual(methods, before)
      assert.deepEqual(app.drafts, [])
      assert.equal(app.localStorage.getItem(ledger), stored)
    },
  }
}

for (const mode of ['compact', 'cached']) {
  test(mode+' left and right scroll panes distinguish repeated matches in one message', async t => {
    const {click,q,assertReadOnly}=await mount(t,mode)
    const line='[data-passage=A2] '
    assert.equal(q(line+'bdi').textContent,reply)
    click(line+'[data-spot="1"]')
    assert.equal(q('[data-reader-target] pre [data-source-hit]').textContent,quote)
    assert.equal(q(line+'[data-reader-match]').dataset.spot,'1')
    click('[data-reader-prev]')
    assert.equal(q('[data-reader-target] td [data-source-hit]').textContent,quote)
    assert.equal(q(line+'[data-reader-match]').dataset.spot,'0')
    click('[data-reader-mode]')
    click('[data-reader-next]')
    assert.equal(q(line+'[data-reader-match]').dataset.spot,'1')
    assert.equal(q(line+'bdi').textContent,reply)
    await assertReadOnly()
  })

  test(mode + ' reader preserves the selected occurrence across Markdown and exact prompt source', async t => {
    const { aside, click, document, messages, q, assertReadOnly } = await mount(t, mode)
    click('[data-passage=A2]')
    const active = '[data-reader-target][data-reader-role=assistant] '
    assert.equal(q(active + 'td code [data-source-hit]').textContent, quote)
    click(active + 'pre[data-language=ts] code button')
    assert.equal(q(active + 'pre [data-source-hit]').textContent, quote)
    assert.equal(q('[data-reader-focus]').dataset.passage, 'A2')
    click('[data-reader-mode]')
    assert.deepEqual(Array.from(aside.querySelectorAll('pre[data-prompt-message]'), el => el.textContent), messages)
    const encoded = value => mode === 'cached' ? value : JSON.stringify(value).slice(1, -1)
    function assertRaw(prefix) {
      const index = messages.findIndex(text => text.includes(encoded(prefix + quote)))
      assert.ok(index >= 0)
      const input = messages[index]
      const start = input.indexOf(encoded(prefix + quote)) + encoded(prefix).length
      const block = q('pre[data-prompt-message="' + index + '"]')
      const hit = block.querySelector('mark[data-reader-target] strong[data-source-hit]')
      const before = document.createRange()
      before.setStart(block, 0)
      before.setEndBefore(hit)
      assert.equal(before.toString(), input.slice(0, start))
      assert.equal(hit.textContent, encoded(quote))
      assert.equal(q('[data-recenter]').title, '第 2 轮 · assistant · L' + input.slice(0, start).split('\n').length)
    }
    assertRaw('if (')
    click('[data-reader-prev]')
    assertRaw('| 缓存 | `')
    click('[data-reader-mode]')
    assert.equal(q(active + 'td code [data-source-hit]').textContent, quote)
    click('[data-reader-next]')
    assert.equal(q(active + 'pre [data-source-hit]').textContent, quote)
    assert.equal(aside.querySelectorAll('[data-source-hit]').length, 1)
    await assertReadOnly()
  })
}

test('previewing a blocked draft leaves the reader in place until its output is inspected', async t => {
  const { click, q, assertReadOnly } = await mount(t, 'compact')
  click('[data-passage=A2]')
  click('[data-reader-target] pre code button')
  const reader = q('[data-reader=markdown]')
  click('[data-branch="2"]')
  assert.ok(reader && q('[data-reader=markdown]') === reader)
  assert.equal(q('[data-reader-target] pre [data-source-hit]').textContent, quote)
  assert.equal(q('[data-output-inspect="2"] bdi').textContent, frame.alternatives[0][2])
  click('[data-output-inspect="2"]')
  assert.equal(q('[data-reader]'), null)
  assert.equal(q('[data-branch-detail="2"] [data-original]').textContent, frame.alternatives[0][2])
  click('[data-branch-source=A2]')
  assert.equal(q('[data-reader-target] td [data-source-hit]').textContent, quote)
  await assertReadOnly()
})
