import assert from 'node:assert/strict'
import test from 'node:test'
import * as React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { JSDOM } from 'jsdom'
import { build } from 'tsdown'

// Keep the component private in the production client, as for feedback.test.
const [bundle] = await build({
  config:false, entry:['src/client/trace-markdown.tsx'], platform:'node', write:false, clean:false,
  logLevel:'silent', deps:{ neverBundle:['react'] },
})
const code = bundle.chunks[0].code.replace('"react"',JSON.stringify(import.meta.resolve('react')))
const { TraceMarkdown } = await import('data:text/javascript;base64,' + Buffer.from(code).toString('base64'))
function view(text, ranges = []) {
  const html = renderToStaticMarkup(React.createElement(TraceMarkdown,{ text, ranges }))
  return JSDOM.fragment(html).querySelector('.nt-md')
}
const excerpt = (text, value, active=true, start=text.indexOf(value)) => ({
  start, end:start + value.length, active, onSelect:()=>{}, label:value,
})

test('a repeated excerpt uses the supplied UTF-16 offset in code, not the first match', () => {
  const text = [
    '## 🧪 测试','说明：`ttl === 0`','> **检查**','1. 不改接口','2. *保留条件*',
    '```ts','if (ttl === 0) return load()','```','',
    '| 输入 | 状态 |','| :--- | ---: |','| 0 | 跳过缓存 |','- ~~提交~~',
  ].join('\r\n')
  const value = 'ttl === 0'
  const doc = view(text,[
    excerpt(text,value,true,text.lastIndexOf(value)),excerpt(text,'跳过缓存',false),excerpt(text,'检查',false),
  ])
  assert.equal(doc.querySelector('h2').textContent,'🧪 测试')
  assert.equal(doc.querySelector('p code').textContent,value)
  assert.equal(doc.querySelector('blockquote strong .nt-md-link').textContent,'检查')
  assert.equal(doc.querySelector('ol li em').textContent,'保留条件')
  assert.equal(doc.querySelector('ul li del').textContent,'提交')
  assert.equal(doc.querySelector('table tbody td button').textContent,'跳过缓存')
  assert.equal(doc.querySelectorAll('mark').length,1)
  assert.equal(doc.querySelector('pre[data-language=ts] code mark[data-source-hit] button').textContent,value)
  assert.equal(doc.querySelectorAll('button.nt-md-link[type=button][aria-label]').length,3)
})

test('local prompt reading never creates navigable URLs, network embeds, or active HTML', () => {
  const html = '<img src="https://example.invalid/x" onerror="alert(1)">'
  const text = [html,'![demo](https://example.invalid/track)','[click](javascript:alert(1))',
    '<script>alert(1)</script>','```js" onclick="oops','<iframe src="https://example.invalid/"></iframe>'].join('\n')
  const doc = view(text,[excerpt(text,html)])
  assert.equal(doc.querySelector('mark').textContent,html)
  assert.equal(doc.querySelector('a,img,iframe,script,link,svg,[src],[href],[onclick],[onerror]'),null)
  assert.match(doc.querySelector('pre code').textContent,/<iframe/u)
})

test('matching source syntax or exceeding the rich rendering budget preserves the exact active excerpt', () => {
  for (const [text,value] of [['Title\n\n**a** and\nb','**a** and\nb'], ['*'.repeat(5000)+'end','end']]) {
    const doc = view(text,[excerpt(text,value,false),excerpt(text,value),{start:-1,end:10,active:true}])
    assert.equal(doc.querySelector('pre').textContent,text)
    assert.equal(doc.querySelector('mark').textContent,value)
    assert.equal(doc.querySelectorAll('button').length,1)
  }
})
