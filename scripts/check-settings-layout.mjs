#!/usr/bin/env node
// Offline layout check. The preview uses the project's React builds. To run
// browser checks, provide Playwright and Chromium as for check:trace.
// Set DSH_HARNESS_ROOT to use the host's theme and web dependencies.
//
//   node scripts/check-settings-layout.mjs
//   node scripts/check-settings-layout.mjs --preview   (open with #check for in-browser diagnostics)
//   NEXTCUE_WIDTHS=390,564 NEXTCUE_SHOTS=390,564 NEXTCUE_LANGS=zh NEXTCUE_THEMES=dark node scripts/check-settings-layout.mjs
//
// NEXTCUE_SHOTS=none disables PNGs. NEXTCUE_EMPTY=1 tests an empty ledger. Override
// DSH_HARNESS_ROOT, NEXTCUE_CHROMIUM_PATH, NEXTCUE_THEME_CSS or NEXTCUE_OUTPUT as needed.
// JSON records content size (CSS pixels), not the surrounding host controls.
// Exit 1 for overflow or a broken tab contract. Heights are diagnostic only.
import assert from 'node:assert/strict'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const env = process.env
const harness = env.DSH_HARNESS_ROOT && resolve(env.DSH_HARNESS_ROOT)
const output = resolve(env.NEXTCUE_OUTPUT || join(root, 'dist/settings-preview'))
const web = createRequire(harness ? join(harness, 'apps/web/package.json') : import.meta.url)
const css = harness && join(harness, 'packages/client/ui-theme/src/styles')
const read = path => readFileSync(path, 'utf8')
const umd = name => read(join(dirname(web.resolve(name)), 'umd', name + '.production.min.js'))
const scripts = [umd('react'), umd('react-dom'), read(join(root, 'lib/client/index.js'))]
const build = JSON.parse(read(join(root, 'package.json'))).version
const tabs = ['general', 'overview', 'adoption', 'model', 'performance']
// Visit both export screens without downloading any data.
const exportSteps = [['export', 'export-summary'], ['raw', 'confirm-raw']]
const widths = (env.NEXTCUE_WIDTHS || '320,390,564,900').split(',').map(Number)
const shots = env.NEXTCUE_SHOTS === 'none' ? [] : (env.NEXTCUE_SHOTS || '564').split(',').map(Number)
const languages = (env.NEXTCUE_LANGS || 'zh,en').split(',')
const themes = (env.NEXTCUE_THEMES || 'dark,light').split(',')
assert([...widths, ...shots].every(n => Number.isInteger(n) && n >= 200 && n <= 2560), 'Invalid CSS width')
assert(languages.every(x => ['zh', 'en'].includes(x)) && themes.every(x => ['dark', 'light'].includes(x)), 'Invalid locale or theme')
const now = Date.parse('2026-12-15T12:00:00+08:00')
const empty = env.NEXTCUE_EMPTY === '1'

// All data is authored here. Both versions contribute to adoption and tokens.
// Only this build's 12 fresh automatic displays contribute to display latency.
function demoLedger() {
  const rows = []
  const stamp = i => now - [13, 33, 49, 75, 94, 125].filter(limit => i < limit).length * 86400000 - (139 - i) * 10000
  const old = build === '0.1.0-beta.1' ? '0.1.0-beta.0' : '0.1.0-beta.1'
  const turn = n => ({sessionId:'demo-' + n, turnKey:'demo-' + n + ':turn:1', turn:1})
  const add = (base, event, extra) => rows.push({...base, event, ...extra})
  for (let n = 0; n < 108; n++) {
    add({...turn(n), build:n >= 96 ? build : old, ts:stamp(n >= 96 ? n + 29 : n + 20) - 2000, trigger:'auto'},
      'opportunity', {eligible:true, modelEligible:n >= 4})
  }
  // 118 calls, 131 attempts, 166.1k total tokens, 47.2k automatic tokens today.
  // Some older calls predate result classification. A few manual calls produce
  // several editable alternatives. A reused presentation is never a new call.
  const failures = ['abstained', 'invalid', 'invalid', 'invalid', 'invalid', 'invalid', 'cancelled']
  const request = n => {
    const current = n >= 106
    const auto = n < 81 || current
    return {...turn(auto ? (current ? n - 10 : n + 4) : n - 81),
      trigger:auto ? 'auto' : 'manual', build:current ? build : old, attemptId:'a' + n,
      ts:stamp(current ? n + 19 : Math.min(124, n + 27)) - 1000}
  }
  for (let n = 0; n < 118; n++) {
    const base = request(n)
    const count = n >= 106 ? 3933 + Number(n < 110) : 1121 + Number(n < 78)
    const modelOutcome = n < 86 || n >= 106 ? 'accepted' : failures[n - 86]
    const rank = n >= 106 ? n - 70 : n < 36 ? n : n + 12
    add(base, 'model-attempt')
    add(base, 'model-call', {modelOutcome, ts:base.ts + 600,
      usage:{inputTokens:count - 652, cacheReadTokens:552, outputTokens:100},
      firstCandidateMs:base.trigger === 'auto' ? rank <= 46 ? 269 + rank*5 : rank < 88 ? 500 + (rank-47)*7 : 801 + (rank-88)*11 : undefined,
      rejections:n === 87 ? {intent:1,evidence:1,constraint:3,externalAction:1,reference:1} : undefined})
  }
  for (let n = 0; n < 13; n++) {
    const base = {...turn(n), trigger:'manual', ts:stamp(80+n), build:old, attemptId:'skip'+n}
    add(base, 'model-attempt')
    add(base, 'model-result', {cached:true})
  }
  for (let n = 0; n < 27; n++) add({...turn(n), trigger:'manual', ts:stamp(4*n), build:old}, 'manual-request')
  const accepted = [15, 17, 19, 21, 35, 63, 91, 111, 127, 135]
  const first = [511, 543, 560, 594, 611, 652, 663, 681, 698, 744, 788, 832]
  for (let i = 0; i < 139; i++) {
    const legacy = i < 27
    const current = i >= 125
    const auto = i < 4 || (i >= 15 && i < 19) || (i >= 27 && i < 108) || (current && i < 137)
    const call = i < 108 ? i - 27 : i < 125 ? 81 + Math.floor((i - 108)/3) : 106 + (i - 125)%12
    const position = i >= 108 && i < 125 ? (i - 108)%3 : 0
    const delay = first[i - 125]
    const base = {
      ...(legacy ? turn(i < 15 ? i : i - 15 + 4) : request(call)),
      ts:stamp(i), build:current ? build : old, exposureId:'e' + i,
      trigger:auto ? 'auto' : 'manual', position, carrier:position ? 'chip' : 'ghost',
      source:i < 5 ? 'rule.answer' : i < 15 ? 'manual.request' : legacy ? 'context.goal' : 'model.followup',
      delivery:i === 137 ? 'cached' : i === 138 ? 'reuse' : 'live',
    }
    add(base, 'impression', delay ? {firstDisplayMs:delay, turnDisplayMs:delay + (i === 136 ? 33 : 28)} : {})
    if (accepted.includes(i)) {
      add(base, 'accept')
      if ([35, 111, 135].includes(i)) add(base, 'send', {edited:i === 135})
      else add(base, 'undo')
    } else if ([8, 22, 40, 55, 72, 82, 100, 129].includes(i)) add(base, 'dismiss')
    else if ([11, 39, 76, 128].includes(i)) add(base, 'type-through')
  }
  return rows.sort((a,b) => a.ts - b.ts)
}

// Capture just the plugin contribution. The store belongs to an isolated
// about:blank document and cannot access any host's browser storage.
function bootstrap({lang, theme, ledger}) {
  document.documentElement.lang = lang
  document.documentElement.dataset.platform = 'darwin'
  document.body.toggleAttribute('data-ds-dark-theme', theme === 'dark')
  const memory = new Map([
    ['dsh-cue.settings.v1', JSON.stringify({enabled:true, modelAuto:true, autoBudget:'100k'})],
    ['dsh-cue.ledger.v2', JSON.stringify(ledger)],
  ])
  Object.defineProperty(window, 'localStorage', {value:{
    getItem:key => memory.get(key) ?? null,
    setItem:(key, value) => memory.set(key, String(value)),
    removeItem:key => memory.delete(key),
  }})
  window.__ModuleLoader__ = {load({factory}) {
    let Component, locales
    factory(name => {
      if (name !== 'react') throw Error('Unexpected dependency: ' + name)
      return window.React
    }).apply({
      locale:{register(_ns, dictionaries) { locales = dictionaries }},
      slots:{
        inject:(_name, fn) => fn(),
        register({name, id}, view) { if (name === 'settings.section' && id === 'nextcue') Component = view },
      },
      effect:fn => fn(), remote:{async $mount() {}},
      inject:(_names, fn) => fn({remote:{nextCueSuggestions:{}}}),
    })
    if (!Component || !locales) throw Error('Missing settings or locale')
    const root = window.ReactDOM.createRoot(document.querySelector('#settings'))
    window.renderSettings = locale => {
      const strings = locales[locale]
      const t = key => {
        if (!(key in strings)) throw Error('Missing ' + locale + ' translation: ' + key)
        return strings[key]
      }
      window.ReactDOM.flushSync(() => root.render(window.React.createElement(Component, {t})))
    }
    window.renderSettings(lang)
  }}
}

const style = [
  css ? read(join(css, 'base.css')) : `
    body { color-scheme:light; --dsw-font-family:system-ui; --dsw-alias-label-primary:#212329;
      --dsw-alias-label-secondary:#62666d; --dsw-alias-bg-layer-2:#fff; --dsw-alias-border-l2:#d2d4da }
    body[data-ds-dark-theme] { color-scheme:dark; --dsw-alias-label-primary:#f0f0f2;
      --dsw-alias-label-secondary:#b4b5bc; --dsw-alias-bg-layer-2:#171719; --dsw-alias-border-l2:#34353a }`,
  env.NEXTCUE_THEME_CSS ? read(env.NEXTCUE_THEME_CSS) : css ? read(join(css, 'design-platform.css')) : '',
  `* { box-sizing:border-box }
   body { margin:0; font:14px/1.45 var(--dsw-font-family); color:var(--dsw-alias-label-primary);
     background:var(--dsw-alias-bg-layer-2); -webkit-font-smoothing:antialiased }
   button { font:inherit; color:inherit }
   #frame { width:max-content; padding:16px }
   #settings { width:var(--width) }`,
].join('\n')

function measure(root) {
  const frame = document.querySelector('#settings')
  const bounds = frame.getBoundingClientRect()
  const overflow = []
  for (const el of [root, ...root.querySelectorAll('*')]) {
    const box = el.getBoundingClientRect()
    if (!box.width || !box.height || el instanceof SVGElement) continue
    const outside = Math.max(bounds.left - box.left, box.right - bounds.right)
    const excess = Math.max(outside, el.scrollWidth - el.clientWidth)
    if (excess > 1 && el.clientWidth > 1) {
      overflow.push({element:el.tagName, className:el.className, excess:Math.ceil(excess),
        text:el.textContent.trim().slice(0,45)})
    }
  }
  return {height:Math.ceil(bounds.height), rootWidth:Math.ceil(root.getBoundingClientRect().width),
    overflowX:Math.max(0, frame.scrollWidth - frame.clientWidth), overflow:overflow.slice(0,8)}
}

async function check(browser, lang, theme, results) {
  const context = await browser.newContext({
    offline:true, serviceWorkers:'block', locale:lang === 'zh' ? 'zh-CN' : 'en-US',
    colorScheme:theme, timezoneId:'Asia/Shanghai', deviceScaleFactor:2,
    viewport:{width:Math.max(...widths)+32, height:900}, reducedMotion:'reduce',
  })
  try {
    const page = await context.newPage()
    const errors = []
    page.on('pageerror', e => errors.push(e.message))
    page.on('download', () => errors.push('Unexpected download before export confirmation'))
    await context.route('**/*', route => { errors.push('Unexpected network request'); return route.abort() })
    await page.clock.setFixedTime(new Date(now))
    await page.setContent('<!doctype html><meta charset="utf-8"><main id="frame"><div id="settings"></div></main>')
    await page.addStyleTag({content:style})
    await page.evaluate(bootstrap, {lang,theme,ledger:empty ? [] : demoLedger()})
    for (const content of scripts) await page.addScriptTag({content})
    const root = page.locator('[data-dsh-nextcue-settings]')
    assert.deepEqual(errors, [])
    assert.equal(await root.count(), 1, 'Missing settings root')
    assert.equal(await root.getByRole('tab').count(), tabs.length, 'Unexpected number of tabs')
    for (const width of widths) {
      await page.evaluate(w => document.querySelector('#settings').style.setProperty('--width', w+'px'), width)
      for (const tab of tabs) {
        const locator = root.locator('[role=tab][data-tab="' + tab + '"]')
        await locator.click({timeout:2000})
        await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))))
        assert.deepEqual(errors, [])
        assert.equal(await locator.getAttribute('aria-selected'), 'true', 'Inactive ' + tab)
        assert.equal(await root.locator('[role=tab][aria-selected=true]').count(), 1)
        assert.equal(await root.locator('[role=tabpanel]:visible').count(), 1)
        async function capture(name) {
          const record = {lang,theme,width,tab:name,...await root.evaluate(measure)}
          if (shots.includes(width)) {
            record.png = [lang,theme,width,name].join('-')+'.png'
            await page.mouse.move(0,0)
            await page.locator('#frame').screenshot({path:join(output,record.png), animations:'disabled', scale:'device'})
          }
          results.push(record)
        }
        await capture(tab)
        if (tab === 'general') {
          const rules = root.locator('[data-generation-rules]')
          const save = root.locator('[data-rules-save]')
          const state = () => root.locator('[data-rules-status]').getAttribute('data-rules-status')
          assert.equal(await state(), 'rulesDefault')
          await rules.fill('x'.repeat(2001))
          assert.equal(await state(), 'rulesTooLong')
          assert.ok(await save.isDisabled())
          assert.ok(await rules.evaluate(e => e.scrollHeight > e.clientHeight && getComputedStyle(e).overflowY === 'auto'))
          await capture('general-rules-limit')
          const example = lang === 'zh' ? '用简短的中文提出下一步。\n修改代码后，优先建议验证结果。'
            : 'Suggest one short next step.\nAfter code changes, prioritize verifying the result.'
          await rules.fill(example)
          assert.equal(await state(), 'rulesUnsaved')
          await save.click({timeout:2000})
          assert.equal(await state(), 'rulesActive')
          assert.equal(await rules.inputValue(), example)
          await capture('general-rules-active')
          if (shots.includes(width)) {
            await root.locator('.nextcue-rules').screenshot({
              path: join(output, [lang,theme,width,'rules-editor.png'].join('-')), animations:'disabled', scale:'device',
            })
          }
          await root.locator('[data-rules-clear]').click({timeout:2000})
          assert.equal(await state(), 'rulesUnsaved')
          await capture('general-rules-restore')
          await save.click({timeout:2000})
          assert.equal(await state(), 'rulesDefault')
          const action = id => root.locator('[data-action="' + id + '"]')
          for (const [id, expected] of exportSteps) {
            await action(id).click({timeout:2000})
            assert.ok(await action(expected).isVisible(), 'Missing ' + expected)
            await capture(tab + '-' + id)
          }
          await action('cancel-export').click({timeout:2000})
          assert.ok(await action('export').isVisible())
          assert.deepEqual(errors, [])
        }
      }
    }
  } finally {
    await context.close()
  }
}

// Reuse the actual component, host token sheets and the in-memory demo ledger.
// The preview has no dependencies on Playwright, a running server or a user profile.
function preview(exportSteps) {
  const find = selector => document.querySelector(selector)
  const frame = find('#frame')
  const changeTab = id => window.ReactDOM.flushSync(() => find('[data-tab="' + id + '"]').click())
  function configure() {
    const lang = find('#lang').value
    const dark = find('#theme').value === 'dark'
    const width = Number(find('#width').value)
    frame.style.setProperty('--width', width + 'px')
    document.documentElement.lang = lang
    document.body.toggleAttribute('data-ds-dark-theme', dark)
    find('#caption').textContent = lang === 'zh' ? '设置预览 · 模拟数据' : 'Settings preview · Sample data'
    window.renderSettings(lang)
  }
  find('header').addEventListener('change', configure)
  configure()
  changeTab('overview')
  // Optional, fully offline layout audit in the user's browser.
  if (location.hash !== '#check') return
  const results = []
  document.body.classList.add('audit')
  for (const lang of ['zh','en']) for (const theme of ['dark','light']) {
    find('#lang').value = lang
    find('#theme').value = theme
    for (const width of [320,390,564,900]) {
      find('#width').value = width
      configure()
      for (const button of document.querySelectorAll('[role=tab]')) {
        const tab = button.dataset.tab
        changeTab(tab)
        const root = find('[data-dsh-nextcue-settings]')
        function capture(name, ready = true) {
          const record = measure(root)
          const visible = root.querySelectorAll('[role=tabpanel]:not([hidden])')
          const ok = ready && button.getAttribute('aria-selected') === 'true' && visible.length === 1 &&
            root.lang === lang && Math.abs(record.rootWidth - Math.min(840,width)) < 2 &&
            !record.overflowX && !record.overflow.length
          results.push({lang,theme,width,tab:name,ok,...record})
        }
        capture(tab)
        if (tab === 'general') {
          const action = id => find('[data-action="' + id + '"]')
          for (const [id, expected] of exportSteps) {
            window.ReactDOM.flushSync(() => action(id)?.click())
            capture(tab + '-' + id, Boolean(action(expected)))
          }
          window.ReactDOM.flushSync(() => action('cancel-export')?.click())
        }
      }
    }
  }
  const errors = results.filter(r => !r.ok)
  const heights = results.filter(r => r.width === 564 && r.theme === 'dark').map(r => [r.lang,r.tab,r.height].join(' '))
  const report = document.createElement('pre')
  report.textContent = (results.length - errors.length) + '/' + results.length + ' checks passed\n' +
    heights.join('\n') + '\n' + JSON.stringify(errors.slice(0,5),null,2)
  document.body.replaceChildren(report)
}

function savePreview() {
  const script = text => '<script>' + text.replace(/<\/script/gi, '<\\/script') + '</script>'
  const data = JSON.stringify({lang:'zh', theme:'dark', ledger:empty ? [] : demoLedger()})
  const start = 'const RealDate = Date; window.Date = class extends RealDate {' +
    'constructor(...args) { super(...(args.length ? args : [' + now + '])) } static now(){return ' + now + '}};' +
    '(' + bootstrap + ')(' + data + ');'
  const file = join(output, 'dsh-nextcue-settings-preview.html')
  mkdirSync(output, {recursive:true})
  writeFileSync(file, `<!doctype html>
<html lang="zh"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; connect-src 'none'">
<title>dsh-nextcue · 设置预览</title><style>${style}
body{background:var(--dsw-alias-bg-base);padding:clamp(4px,3vw,44px) 6px}
#frame{margin:auto;border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-2);border-radius:20px;width:min(calc(var(--width) + 34px),100%)}
#settings{width:100%}body.audit #frame{width:calc(var(--width) + 34px)}
header,nav{display:flex;align-items:center;flex-wrap:wrap;gap:6px}
header{justify-content:space-between;padding:2px 0 14px}
#caption{font-size:12px;color:var(--dsw-alias-label-secondary);margin-right:auto}
strong{font-size:18px}
nav select{font:inherit;font-size:12px;color:inherit;cursor:pointer;background:var(--dsw-alias-bg-layer-2);border:1px solid var(--dsw-alias-border-l2);border-radius:7px;padding:5px 8px}
pre{white-space:pre-wrap}
</style><body data-ds-dark-theme><main id="frame" style="--width:564px">
<header><strong>dsh-nextcue</strong><span id="caption"></span><nav>
<select id="lang" aria-label="语言"><option value="zh">中文</option><option value="en">English</option></select>
<select id="theme" aria-label="主题"><option value="dark">深色 / Dark</option><option value="light">浅色 / Light</option></select>
<select id="width" aria-label="面板宽度"><option>320</option><option>390</option><option selected>564</option><option>900</option></select>
</nav></header><div id="settings"></div></main>
${[start,...scripts,measure.toString()+';('+preview+')('+JSON.stringify(exportSteps)+')'].map(script).join('\n')}
</body></html>`)
  console.log(file)
}

if (process.argv.includes('--preview')) {
  savePreview()
  process.exit(0)
}

const { chromium } = web(env.NEXTCUE_PLAYWRIGHT || 'playwright')
const executablePath = env.NEXTCUE_CHROMIUM_PATH
const browser = await chromium.launch({headless:true, executablePath})
const results = []
try {
  mkdirSync(output, {recursive:true})
  for (const lang of languages) for (const theme of themes) await check(browser,lang,theme,results)
} finally {
  await browser.close()
}
const failures = results.filter(row => row.overflowX || row.overflow.length)
const summary = {build,fixture:empty ? 'empty' : 'synthetic', browser:browser.version(), checks:results.length,
  failures:failures.length, maxHeightByWidth:Object.fromEntries(widths.map(width =>
    [width, Math.max(...results.filter(row => row.width === width).map(row => row.height))]))}
writeFileSync(join(output,'layout.json'), JSON.stringify({...summary, results},null,2)+'\n')
console.log(JSON.stringify({...summary, output},null,2))
if (failures.length) {
  console.error(JSON.stringify(failures.slice(0,3),null,2))
  process.exitCode = 1
}
