#!/usr/bin/env node
// Build an offline, interactive preview of the actual client contribution.
// No network, fixture downloads, profile access or provider required.
// --preview writes HTML only. --session-only runs the overview and navigation
// checks across the size matrix. --request-only checks request diagnostics.
// For inspection, point NEXTCUE_PLAYWRIGHT
// at an installed Playwright package and NEXTCUE_CHROMIUM_PATH at a browser.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { previewReplies } from './fixtures/trace-replies.mjs'
import { sampleFeedback } from './fixtures/trace-feedback.mjs'
import { initPreview } from './fixtures/trace-preview.mjs'

const root = fileURLToPath(new URL('../',import.meta.url))
const dest = resolve(process.env.NEXTCUE_OUTPUT || join(root,'dist/trace-preview'))
const require = createRequire(import.meta.url)
const read = path => readFileSync(path,'utf8')
const umd = name => read(join(dirname(require.resolve(name)),'umd',name+'.production.min.js'))
const version = JSON.parse(read(join(root,'package.json'))).version
const client = read(join(root,'lib/client/index.js'))
const fixtures = await previewReplies()
// Older records kept the displayed text and its citations without the raw
// reply or check log. Use exactly the same validated draft for both layouts.
for (const lang of ['zh','en']) {
  for (const sample of ['paragraphs','long']) {
    const saved=structuredClone(fixtures[lang][sample])
    delete saved.promptTrace.output
    fixtures[lang]['retained-'+sample]=saved
  }
}
const contents = [umd('react'),umd('react-dom'),'('+initPreview.toString()+')('+JSON.stringify(fixtures)+','+sampleFeedback.toString()+')',client,
  'Promise.resolve().then(window.runPreview)'].map(script=>'<script>'+script.replaceAll('</script','<\\/script')+'</script>').join('\n')
mkdirSync(dest,{recursive:true})
const file = join(dest,'trace.html')
writeFileSync(file,`<!doctype html><html lang="zh"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'">
<title>dsh-nextcue ${version} · 离线示例</title>
<style>
*{box-sizing:border-box}html{color-scheme:dark;--dsw-alias-bg-layer-1:#171719;--dsw-alias-label-primary:#f0f0f2;
--dsw-alias-label-secondary:#b4b5bc;--dsw-alias-border-l2:#34353a;--dsw-alias-state-business-primary:#84afff;background:#0e0f11}
html[data-theme=light]{color-scheme:light;--dsw-alias-bg-layer-1:white;--dsw-alias-label-primary:#212329;
--dsw-alias-label-secondary:#555e6e;--dsw-alias-border-l2:#dde1e7;--dsw-alias-state-business-primary:#235dd2;background:#edf0f4}
body{margin:0;display:flex;flex-direction:column;height:100vh;font:13px -apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif}
form{display:flex;align-items:center;gap:8px;justify-content:center;padding:9px;flex-wrap:wrap;color:var(--dsw-alias-label-secondary)}
form select{background:var(--dsw-alias-bg-layer-1);font:inherit;border:1px solid var(--dsw-alias-border-l2);border-radius:6px;padding:4px}
aside{margin:0 auto;flex:1;min-height:0;width:min(100%,var(--width));background:var(--dsw-alias-bg-layer-1)}
html[data-bare] form{display:none}html[data-bare] aside{width:100%}
[data-composer-card],[data-nextcue-picker]{position:fixed!important;top:-3000px!important;width:450px;visibility:hidden}
</style><body><form><span>dsh-nextcue ${version} · 离线示例</span>
<select name="case" aria-label="数据场景"><option value="branches">执行主线</option><option value="journey">填入与发送</option><option value="filtered">校验过滤</option>
<option value="multiple">多次返回</option><option value="alternative">自动备选</option><option value="ranked">偏好调序</option><option value="silent">模型静默</option>
<option value="retracted">整批撤回</option><option value="long">长句推荐</option><option value="wait">本地等待</option><option value="blocked">首选被拦截</option><option value="compact">旧版记录</option><option value="reuse">重复展示</option><option value="example">候选与引用</option>
<option value="history">历史与重试</option><option value="empty">空会话</option>
<option value="revision">年份变更</option><option value="resume">插问后继续</option><option value="scoped">只改当前步</option>
<option value="evidence">不同引用</option><option value="failed">测试失败</option><option value="task">只有待办</option>
<option value="mismatch">要求冲突</option><option value="missing">遗漏示例</option><option value="paragraphs">多段答复末尾的引用</option>
<option value="sources">历史、记忆与档案</option></select>
<select name="width" aria-label="面板宽度"><option value="narrow">侧栏</option><option value="wide">宽屏</option></select>
<select name="theme" aria-label="主题"><option value="dark">深色</option><option value="light">浅色</option></select>
<select name="lang" aria-label="语言"><option value="zh">中文</option><option value="en">English</option></select></form>
<div data-composer-card><div data-composer-input contenteditable="true"></div><main></main></div><aside></aside>
${contents}</body></html>`)
console.log(file)
if (process.argv.includes('--preview')) process.exit(0)
const { chromium } = require(process.env.NEXTCUE_PLAYWRIGHT || 'playwright')
const browser = await chromium.launch({
  headless:true,executablePath:process.env.NEXTCUE_CHROMIUM_PATH,
  // The default headless flag would hide the affordance these shots verify.
  ignoreDefaultArgs:process.argv.includes('--shots-only')?['--hide-scrollbars']:[],
})
const errors = []
const context = await browser.newContext({offline:true})
const page = await context.newPage()
page.setDefaultTimeout(4000)
page.on('pageerror',err=>{errors.push(err.message);console.error(err.message)})
page.on('request',req=>{ if (!req.url().startsWith('file:')) errors.push(req.url()) })
const turnTab='.nt-ribbon [role=tab][data-trace-turn]'
const turnsTab='.nt-ov-head [role=tab][data-home-tab=turns]'
const overviewTab='.nt-ov-head [role=tab][data-home-tab=overview]'
async function checkHome(home) {
  const selected=page.locator('.nt-ov-head [role=tablist] [role=tab][aria-selected=true]')
  assert.equal(await selected.getAttribute('data-home-tab'),home)
  assert.ok(await selected.evaluate(el=>{
    const panel=document.getElementById(el.getAttribute('aria-controls'))
    return panel?.matches('[role=tabpanel]') && panel.getAttribute('aria-labelledby')===el.id &&
      panel.getBoundingClientRect().height>0 && el.tabIndex===0
  }),'Selected home tab must identify a visible, correctly labelled panel')
  assert.equal(await page.locator('.nt-turns-page').isVisible(),home==='turns')
  assert.equal(await page.locator('.nt-session-pane').isVisible(),home==='overview')
}
async function waitForTurn(turn) {
  const active=page.locator(turnTab+'[aria-selected=true]')
  await page.waitForSelector(turnTab+'[aria-selected=true][data-trace-turn="'+turn+'"]')
  assert.ok(await active.evaluate(tab=>{
    const panel=document.getElementById(tab.getAttribute('aria-controls'))
    const bounds=tab.closest('[role=tablist]').getBoundingClientRect(),rect=tab.getBoundingClientRect()
    return panel?.matches('.nt-content[role=tabpanel]') && panel.getAttribute('aria-labelledby')===tab.id &&
      rect.width>0 && rect.left>=bounds.left-1 && rect.right<=bounds.right+1
  }),'Current tab must be fully visible and label the selected request')
}
async function pickTurn(turn) {
  await page.click(turnTab+'[data-trace-turn="'+turn+'"]')
  await waitForTurn(turn)
}
async function load(scenario,width=438,height=758,theme='dark',lang='zh') {
  await page.setViewportSize({width,height})
  const url = pathToFileURL(file)
  url.search = new URLSearchParams({bare:'1',case:scenario,lang,theme}).toString()
  await page.goto(url.href)
  const selector = scenario==='empty' ? '.nt-empty' : scenario==='reuse' ? '[data-exposure="1"]'
    : ['compact','history','wait','silent'].includes(scenario) ? '[data-flow-node=output]' : '[data-branch]'
  await page.waitForSelector(selector)
  // The action log lives in the closed request drawer. Wait for the actual
  // fixture events instead of relying on a diagnostic button being visible.
  if (['journey','wait','silent'].includes(scenario)) {
    await waitForTurn(6)
    await page.waitForSelector(scenario==='journey' ? '[data-stage=action]' : '.nt-run-log [data-stage=model]',{state:'attached'})
    await calls()
  }
  assert.equal(await page.locator('.nt-inspector').count(),0,'Opening a turn never preselects a draft or an event')
}
async function shot(name) {
  await page.screenshot({path:join(dest,name+'.png')})
}
const sizes = [[285,560],[320,660],[360,735],[390,844],[438,758],[512,760],[583,720],[584,720],[600,741],[620,720],[661,857],[690,640],[723,720],[724,720],[739,720],[740,720],[960,720]]
const report = []
async function audit(view) {
  const sample = await page.evaluate(view=>{
    const trace = document.querySelector('[data-nextcue-trace]')
    const q = sel=>trace.querySelector(sel)
    const boxes = [trace,...trace.querySelectorAll('.nt-ov-head,.nt-ov-head [role=tablist],.nt-turns-page,.nt-ov-actions,.nt-ov-expanded,.nt-ribbon,.nt-status,.nt-stats,.nt-event-tools,.nt-run-tools,.nt-run-tools .nt-inspector-head,'+
      '[data-request-meters],.nt-request-meter,.nt-request-meter dl>div,[data-request-block],[data-request-branch],.nt-request-example,'+
      '.nt-ov-grid,.nt-ov-grid section,.nt-ov-samples,.nt-ov-key,.nt-ov-jumps,[data-overview-jump],.nt-ov-cache,.nt-ov-cache>div,'+
      '.nt-phase,.nt-phase-line,.nt-operation,.nt-verdict,.nt-duration,.nt-handling,.nt-content,.nt-workbench,.nt-timeline,.nt-events,.nt-event,.nt-inspector,.nt-inspector-head,'+
      '.nt-scene-body,.nt-scene,.nt-flow,.nt-fields,.nt-option,.nt-prompt,.nt-compare,.nt-session-pane,'+
      '.nt-reader-top,.nt-reader-paper,.nt-locator,.nt-reader-arrows,[data-reader-block],'+
      '.nt-rule,.nt-facts,.nt-passage,.nt-selected-source,.nt-frame-quote,.nt-points,[data-quote-locate],'+
      '.nt-flow-node,.nt-flow-result,.nt-flow-result-label,.nt-prompt-key,[data-input-layer],.nt-input-strip,.nt-input-ratio,.nt-layer-grid,.nt-layer-legend,.nt-composition,.nt-allocation,.nt-omissions,.nt-fields, '+
      '.nt-context-map,.nt-layer,[data-layer],[data-source-layer],.nt-personal,.nt-origin-links,[data-origin],.nt-intents,'+
      '.nt-fragment,.nt-fragment-line,.nt-fragment-head,[data-role-preview],[data-role-full],'+
      '.nt-route,.nt-rules,.nt-branches,.nt-lanes,.nt-branch-detail,.nt-evolution,.nt-branch-path,.nt-branch-state,'+
      '[data-branch-section],[data-branch-section] h4,[data-retained-draft],[data-branch-source],[data-branch-fields] summary,'+
      '.nt-score-key,.nt-score-ring,.nt-lane-row button,.nt-check-strip,.nt-score-scale,.nt-mini-time,.nt-ov-flow,'+
      '.nt-wire,.nt-review,.nt-check-run,.nt-raw-return,.nt-raw-return pre,.nt-checkpoint,[data-original],'+
      '.nt-linked,.nt-ranking,.nt-lane-row,.nt-ranking button,.nt-exposure-row,.nt-follow,.nt-frame,.nt-record-timing,.nt-prompt pre')]
    const over = boxes.filter(el=>el.clientWidth && el.scrollWidth-el.clientWidth>1)
      .map(el=>(el.className || 'root')+' '+el.scrollWidth+' > '+el.clientWidth)
    const inspector = q('.nt-scene-body')
    const active = q('.nt-events :is(.nt-event,[data-branch],[data-exposure])[aria-expanded=true]')
    const viewport = q('.nt-events')?.getBoundingClientRect()
    const rect = (active?.querySelector('[data-passage][data-active=true]') ?? active?.querySelector('.nt-prompt-key') ?? active)?.getBoundingClientRect()
    const inView = !rect?.width || (rect.top>=viewport.top-1 && rect.bottom<=viewport.bottom+1)
    // Tabs select the home page or turn. Individual requests stay a continuous trace.
    const tabbed = !!q('.nt-content :is([role=tab],[role=tablist]),[data-trace-tab],.nt-tabs,.nt-versions,.nt-switch')
    const count = trace.querySelectorAll('.nt-inspector').length
    const dock = q('.nt-inspector')?.getBoundingClientRect()
    const timeline = q('.nt-timeline')?.getBoundingClientRect()
    const tools=q('.nt-run-tools[data-open=true]')?.getBoundingClientRect()
    const bench=q('.nt-workbench')?.getBoundingClientRect()
    const requestView=tools ? bench.width>=740 ? 'split' : 'page' : null
    const badRequest=!!tools && (!tools.width || !!q('[data-drawer=true],.nt-shade,[aria-modal=true]') ||
      Math.abs(bench.top-tools.top)>1 || Math.abs(bench.bottom-tools.bottom)>1 || Math.abs(bench.right-tools.right)>1 ||
      (requestView==='split'
        ? !timeline?.width || Math.abs(timeline.right-tools.left)>1 || Math.abs(timeline.left-bench.left)>1
        : !!timeline?.width || Math.abs(tools.left-bench.left)>1))
    const split = q('[data-split=true][data-expanded=false]')
    const divider = q('[data-trace-divider]')?.getBoundingClientRect()
    const expanded = q('[data-expanded=true].nt-workbench')
    const inline = count!==trace.querySelectorAll('.nt-timeline > .nt-inspector').length
    const misplaced = !!(dock?.width && (Math.abs(dock.right-timeline.right)>1 ||
      Math.abs(dock.top-timeline.top)>1 || Math.abs(dock.bottom-timeline.bottom)>1 ||
      q('[data-drawer=true],.nt-shade') ||
      (!expanded && (!split || !divider?.width || !viewport?.width || q('.nt-events[inert]') ||
        Math.abs(divider.left-viewport.right)>1 || Math.abs(divider.right-dock.left)>1)) ||
      (expanded && (divider || Math.abs(dock.left-timeline.left)>1))))
    const clutter = !!q('.nt-ribbon :is(select,.nt-pick,.nt-trigger-label,[role=combobox]),'+
      '.nt-events[data-sequence=false] :is(.nt-status,.nt-input-strip,.nt-facts,.nt-rule,.nt-verdict,.nt-check-strip,[data-check-totals],[data-stage=rank],[data-stage=display],.nt-inspector)')
    const mark = q('.nt-reader-paper [data-source-hit]') ?? q('.nt-reader-paper [data-reader-target]')
    const target = mark?.getBoundingClientRect()
    const card = q('.nt-reader-paper')?.getBoundingClientRect()
    const inner=mark?.closest('.nt-md,pre[data-prompt-message]')?.getBoundingClientRect()
    const citationVisible = !target || (card?.height>0 &&
      target.top<Math.min(card.bottom,inner?.bottom ?? Infinity) && target.bottom>Math.max(card.top,inner?.top ?? 0))
    const lines = trace.querySelectorAll('[data-branch]')
    // Verify the painted glyph, not just the value in the DOM. The score
    // must stay inside its circle, clear of the text and the outcome.
    const rings=[...trace.querySelectorAll('.nt-score-ring[data-score]')].filter(e=>e.clientWidth)
    const badDial=rings.some(ring=>{
      const row=ring.closest('[data-branch]')
      const label=ring.querySelector('span')
      const range=document.createRange()
      range.selectNodeContents(label)
      const dial=ring.getBoundingClientRect(), number=range.getBoundingClientRect()
      const offset=Math.abs((dial.left+dial.right-number.left-number.right)/2)
      // A historical receipt may have a score but no recorded cutoff.
      // Its compact dial has no action label or outcome inside a lane.
      if (!row) return !ring.closest('[data-branch-detail]') || !ring.getAttribute('aria-label') ||
        Math.abs(dial.width-dial.height)>1 || number.width+2*offset>dial.width ||
        number.top<dial.top-1 || number.bottom>dial.bottom+1
      const body=row.querySelector('bdi').getBoundingClientRect()
      const status=row.querySelector('[data-symbol]')
      const icon=status.querySelector('svg')?.getBoundingClientRect()
      if (ring.dataset.gauge==='true') {
        const outcome=status.getBoundingClientRect()
        const horizontal=getComputedStyle(row).display==='grid'
        return !icon?.width || !status.textContent.trim() || !ring.getAttribute('aria-label') ||
          dial.width<52 || number.width+offset*2>dial.width*.68 || number.bottom>dial.bottom+2 ||
          (horizontal ? dial.right>outcome.left+1 : dial.bottom>outcome.top+1)
      }
      return dial.width<30 || Math.abs(dial.width-dial.height)>1 || number.width+2*offset>dial.width-6 ||
        !ring.getAttribute('aria-label') || !icon?.width || !status.textContent.trim() || (body.left<dial.right && body.top<dial.bottom) ||
        status.getBoundingClientRect().bottom>body.top+1
    })
    const output=q('[data-flow-node=output]')
    const whole = !viewport || !output || output.getBoundingClientRect().bottom<=viewport.bottom+1
    return { view,whole,branches:lines.length,width:innerWidth,height:innerHeight,lang:document.documentElement.lang,
      theme:document.documentElement.dataset.theme,over,inView,tabbed,count,inline,misplaced,requestView,badRequest,clutter,citationVisible,rings:rings.length,badDial,
      inspector:inspector?.clientHeight,stage:q('[data-scene]')?.dataset.scene }
  },view)
  const tag = [sample.view,sample.width,sample.lang,sample.theme].join('-')
  if (['start','full-journey'].includes(sample.view) && (sample.branches!==3 ||
    (sample.lang==='zh' && (sample.width===438 || sample.width===960) && !sample.whole))) errors.push(tag+' incomplete default trace')
  if (sample.over.length) errors.push(tag+': '+sample.over.join(','))
  if (sample.badDial) errors.push(tag+' missing or overlapping score, status or draft')
  if (sample.badRequest) errors.push(tag+' request details must occupy a separate '+sample.requestView+' view')
  if (sample.tabbed || sample.inline || sample.misplaced || sample.count>1) errors.push(tag+' invalid flow or misplaced inspector')
  if (sample.clutter) errors.push(tag+' request diagnostics leaked into the main flow')
  if (!sample.citationVisible) errors.push(tag+' hidden citation')
  if (!sample.inView) errors.push(tag+' current node outside the flow viewport')
  report.push(sample)
}

async function openTools() {
  await page.click('[data-trace-tools]')
  const panel=await page.waitForSelector('.nt-run-tools[data-open=true]')
  const [label,expected]=await panel.evaluate((node,selector)=>{
    const turn=document.querySelector(selector+'[aria-selected=true]').dataset.traceTurn
    return [node.querySelector('[data-request-label]').innerText,document.documentElement.lang==='zh'?'第 '+turn+' 轮':'Turn '+turn]
  },turnTab)
  assert.equal(label,expected)
}
async function openSingleRequest() {
  await openTools()
  assert.equal(await page.locator('select[data-request-attempt]').count(),0,'A single request needs no picker')
}
async function openDiagnostics() {
  if (!await page.locator('.nt-run-tools[data-open=true]').count()) await openTools()
  const summary=page.locator('details[data-request-diagnostics]:not([open]) > summary')
  if (await summary.count()) await summary.click()
}
async function tool(selector) {
  if (!await page.locator(selector+':visible').count()) await openDiagnostics()
  await page.click(selector+':visible')
}
async function openNode(selector) {
  const node=page.locator(selector+':visible').first()
  if (await node.isVisible() && await node.getAttribute('aria-expanded')==='true') return
  if (!await node.isVisible()) await openDiagnostics()
  const summary=node.locator('[data-input-layer=current]')
  if (await summary.isVisible()) await summary.click()
  else await node.click()
}
const stage = value=>openNode('[data-stage="'+value+'"]')
async function branch(n,child='') {
  const card='[data-branch="'+n+'"]'
  const preview=await page.locator('.nt-flow-node '+card).isVisible() && !await page.locator('[data-branch-detail]').count()
  const before=await page.locator('.nt-inspector').count()
  if (child) await page.click(card+' '+child)
  else await openNode(card)
  if (preview) {
    assert.equal(await page.locator(card).getAttribute('aria-pressed'),'true')
    assert.equal(await page.locator('.nt-inspector').count(),before)
    await page.click('[data-output-inspect="'+n+'"]')
  }
  await assertLinked(n)
}
const markdownHit='[data-reader=markdown] .nt-reader-paper [data-source-hit]'
async function sourceText() {
  await page.waitForSelector(markdownHit)
  return (await page.locator(markdownHit).allTextContents()).join('')
}
async function rawSource() {
  await page.click('[data-reader=markdown] [data-reader-mode]')
  await page.waitForSelector('[data-reader=raw] pre[data-prompt-message]')
}
const calls = async ()=>assert.deepEqual(await page.evaluate(()=>window.previewCalls),['start','poll'])
async function assertLinked(n) {
  assert.equal(await page.locator('[data-branch-detail]').getAttribute('data-branch-detail'),String(n))
  assert.equal(await page.locator('[data-branch][aria-expanded=true]').getAttribute('data-branch'),String(n))
  assert.equal(await page.locator('.nt-inspector').count(),1)
}
async function checkBranchSections(n,retained=false) {
  const detail=page.locator('[data-branch-detail="'+n+'"]')
  const sections=await detail.locator('[data-branch-section]:visible').evaluateAll(nodes=>nodes.map(node=>node.dataset.branchSection))
  assert.deepEqual(sections,sections.includes('evidence')
    ? ['draft','evidence','validation','result'] : ['draft','validation','result'])
  const draft=detail.locator('[data-branch-section=draft] '+(retained?'[data-retained-draft]':'[data-original="'+n+'"]'))
  assert.equal(await draft.isVisible(),true,'A saved draft opens without another disclosure')
  assert.equal(await draft.textContent(),await page.locator('[data-output-branch="'+n+'"] bdi').textContent())
  assert.equal(await detail.locator('details[data-branch-fields]').count(),1)
  assert.equal(await detail.locator('details[data-branch-fields][open],.nt-raw-return[open]').count(),0)
  if (retained) {
    assert.equal(await detail.locator('.nt-raw-return,.nt-score-scale,[data-check]').count(),0)
    assert.equal(await detail.locator('.nt-score-ring').count(),1)
    assert.ok(await detail.locator('[data-branch-section=evidence] [data-branch-source]').count())
  }
}
async function branchShots() {
  for (const lang of ['zh','en']) {
    for (const [sample,n,width,height,theme] of [
      ['retained-paragraphs',1,907,670,'dark'],['retained-long',1,285,560,'light'],
      ['long',1,907,670,'light'],
      ['filtered',2,960,720,'dark'],['blocked',1,320,660,'light'],
    ]) {
      await load(sample,width,height,theme,lang)
      if (n===1 && sample!=='blocked') {
        const output=page.locator('[data-result-kind=primary] [data-output-inspect="1"]')
        assert.doesNotMatch(await output.locator('.nt-flow-result-label').innerText(),/继续当前任务|Continue task/)
        await output.click()
        await assertLinked(n)
      } else await branch(n)
      await checkBranchSections(n,sample.startsWith('retained-'))
      await page.mouse.move(0,0)
      await audit('branch-'+sample)
      await shot('branch-'+sample+'-'+lang)
      if (sample==='retained-paragraphs') {
        await branch(2)
        const detail=page.locator('[data-branch-detail="2"]')
        assert.equal(await detail.locator('[data-missing-draft]').isVisible(),true)
        assert.equal(await detail.locator('[data-retained-draft],.nt-score-scale,[data-check],.nt-raw-return').count(),0)
        await audit('branch-missing-draft')
      }
      await calls()
    }
  }
}
async function displayLinks(width,height,theme,lang) {
  await load('reuse',width,height,theme,lang)
  async function assertView(index,actions) {
    assert.deepEqual(await page.evaluate(()=>[
      document.activeElement.matches('[data-exposure][aria-expanded=true]'),
      document.querySelector('[data-exposure][aria-expanded=true]')?.dataset.exposure,
      document.querySelectorAll('.nt-legacy-branch [data-follow-event]').length,
      document.querySelectorAll('.nt-event[data-stage=action][data-related=true]').length,
    ]),[true,String(index),actions+1,actions])
  }
  // Follow a recorded action in the request drawer. Exercise keyboard
  // navigation through the separate display and its views on the timeline.
  await stage('action')
  await page.click('[data-return-view]')
  await assertView(1,3)
  await audit('picker-reuse')
  await tool('[data-timed]')
  await page.click('[data-expand-scene]')
  await page.waitForSelector('.nt-legacy-branch')
  await audit('picker-expanded')
  await page.keyboard.press('Escape')
  await assertView(1,3)
  await page.keyboard.press('ArrowUp')
  await assertView(0,0)
  await audit('picker-other')
  await page.keyboard.press('ArrowLeft')
  assert.ok(await page.locator('.nt-events [data-stage=display][aria-expanded=true]').count())
  assert.ok(await page.evaluate(()=>document.activeElement.matches('[data-stage=display]')))
  await page.keyboard.press('ArrowRight')
  await assertView(0,0)
  await page.keyboard.press('ArrowDown')
  await assertView(1,3)
  await tool('[data-timed]')
  await page.click('[data-exposure="0"]')
  await assertView(0,0)
  assert.equal(await page.locator('[data-all-views]').count(),1)
  await audit('original-inline')
  await page.click('[data-all-views]')
  assert.equal(await page.locator('[data-linked=feedback] .nt-log>div').count(),5)
  await audit('candidate-displays')
  await page.click('[data-exposure="1"]')
  await assertView(1,3)
  assert.equal(await page.locator('[data-linked]').count(),0)
  assert.deepEqual(await page.evaluate(()=>window.previewCalls),[])
}
const studies=['revision','resume','scoped','evidence','failed','task','mismatch','missing','paragraphs']

async function checkRequestSources(width,height,theme,lang) {
  for (const key of studies) {
    await load(key,width,height,theme,lang)
    const state=await page.evaluate(()=>{
      const q=sel=>document.querySelector(sel)
      const nodes=sel=>[...document.querySelectorAll(sel)]
      // Start on the first verified match in each scrollable message.
      // Additional occurrences are reached with the reader arrows.
      const clipped=nodes('[data-evidence=quote][data-spot="0"]').filter(el=>{
        const box=el.closest('bdi').getBoundingClientRect()
        const range=document.createRange()
        range.selectNodeContents(el)
        const rects=[...range.getClientRects()].filter(r=>r.width>0 && r.height>0)
        return !rects.length || rects.some(r=>r.top<box.top-1 || r.bottom>box.bottom+1 ||
          r.left<box.left-1 || r.right>box.right+1)
      })
      return {
        clipped:clipped.length,
        raw:nodes('pre[data-prompt-message]').length,
        sources:nodes('[data-passage]').map(node=>node.dataset.passage),
        quotes:nodes('[data-evidence=quote]').map(node=>node.textContent),
        facts:nodes('.nt-facts>span').length,
        frame:nodes('[data-frame-source]').map(el=>el.dataset.frameSource),
        steps:nodes('[data-flow-node]').map(el=>el.dataset.flowNode),
        active:q('[data-selected-source]')?.dataset.selectedSource,
      }
    })
    assert.equal(state.raw,0)
    if (state.clipped) errors.push([key,width,lang,theme].join('-')+' hidden input quote')
    assert.equal(state.active,undefined)
    assert.ok(state.quotes.length,lang+' '+key+' needs its submitted evidence')
    assert.deepEqual(state.steps,['context','choice','output'],key+' visible steps')
    await audit('context-'+key)
    if(key==='resume') assert.deepEqual(state.sources,['U1','A1','U2','A2'])
    if(key==='task') assert.deepEqual(state.sources,['T1','T2'])
    if(key==='failed') assert.equal(state.facts,3)
    if(key==='paragraphs') {
      assert.equal(await page.locator('[data-branch]').count(),3)
      assert.equal(await page.locator('[data-cutoff]').getAttribute('data-cutoff'),'0.6')
      assert.deepEqual(await page.locator('[data-score]').allTextContents(),['72','50','45'])
      assert.equal(await page.locator('[data-low=true]').count(),2)
      assert.deepEqual(await page.locator('[data-checked-branch]').evaluateAll(nodes=>nodes.map(n=>n.dataset.tone)),['mint','gold','gold'])
      assert.equal(await page.locator('[data-stage=rank]').count(),1)
    }
    if(key==='evidence') assert.deepEqual(state.frame,['U1','A2','A2'])
    if(key==='revision') {
      assert.equal(await page.locator('[data-evidence=before]').textContent(),'2024')
      assert.equal(await page.locator('[data-evidence=after]').textContent(),'2025')
      await page.click('[data-passage=U1] [data-evidence=before]')
      assert.equal(await sourceText(),'2024')
      await page.waitForSelector('[data-passage=U1][data-reader-focus]')
      await audit('before-edit')
      await page.click('[data-passage=U2] [data-evidence=after]')
      assert.equal(await sourceText(),'2025')
      await page.waitForSelector('[data-passage=U2][data-reader-focus]')
      await audit('after-edit')
      await rawSource()
      await page.waitForSelector('mark strong')
      assert.equal(await page.locator('mark strong').textContent(),'2025')
      await audit('edit-origin')
      await page.keyboard.press('Escape')
      await page.waitForSelector('[data-linked=prompt]',{state:'detached'})
      await page.click('[data-close-scene]')
      assert.equal(await page.locator('.nt-inspector').count(),0)
      for(const name of ['checks','rank','display']){
        await stage(name)
        await page.waitForSelector('[data-scene='+name+']')
        await audit('direct-'+name)
      }
    }
    if(['evidence','failed','task','paragraphs'].includes(key)){
      const quote=page.locator('[data-passage] [data-evidence=quote]').last()
      const part=await quote.evaluate(el=>el.closest('[data-passage]').dataset.passage)
      await quote.click()
      await page.waitForSelector('[data-passage='+part+'][data-reader-focus]')
      assert.equal(await sourceText(),state.quotes.at(-1))
      await audit('point-'+key)
      await rawSource()
      await page.waitForSelector('mark strong')
      assert.equal(await page.locator('mark strong').textContent(),state.quotes.at(-1))
      await audit('cited-'+key)
    }
    await calls()
  }
}

async function activeLayer(key) {
  const panel=page.locator('[data-focused-layer='+key+'] [data-layer='+key+'][aria-expanded=true] + [data-source-layer='+key+']')
  await panel.waitFor()
  assert.deepEqual(await page.locator('[data-source-layer]:visible').evaluateAll(nodes=>nodes.map(n=>n.dataset.sourceLayer)),[key])
  assert.ok(await panel.evaluate(body=>{
    const header=body.previousElementSibling
    const gap=body.getBoundingClientRect().top-header.getBoundingClientRect().bottom
    return body.id && header.getAttribute('aria-controls')===body.id && Math.abs(gap)<=1
  }),key+' content must open directly below its control')
  return panel
}

async function checkRole(panel,role) {
  const row=panel.locator('.nt-fragment:has([data-role-preview='+role+'])').first()
  const preview=row.locator('[data-role-preview]')
  const body=row.locator('[data-role-full='+role+']')
  const stacked=()=>preview.evaluate(button=>{
    const head=button.querySelector('.nt-fragment-head')
    const body=button.closest('.nt-fragment').querySelector('bdi,[data-role-full]')
    return head && body && !/[UAT]\d/u.test(head.textContent) &&
      head.getBoundingClientRect().bottom<=body.getBoundingClientRect().top
  })
  assert.equal(await preview.getAttribute('aria-expanded'),'true')
  assert.equal(await body.isVisible(),true)
  assert.equal(await preview.getAttribute('aria-controls'),await body.getAttribute('id'))
  assert.equal(await preview.locator('code').innerText(),role)
  assert.ok(await stacked(),role+' text must follow its strip')
  const original=await body.textContent()
  await preview.click()
  assert.equal(await preview.getAttribute('aria-expanded'),'false')
  assert.equal(await body.isVisible(),false)
  assert.ok(await stacked(),role+' preview must follow its strip')
  const snippet=(await preview.locator('bdi').textContent()).trim().replace(/…$/u,'')
  assert.ok(snippet)
  await preview.click()
  await body.waitFor()
  assert.equal(await preview.getAttribute('aria-expanded'),'true')
  assert.equal(await preview.getAttribute('aria-controls'),await body.getAttribute('id'))
  assert.ok(await stacked(),role+' text must follow its strip')
  assert.equal(await body.textContent(),original)
  assert.ok(original.includes(snippet))
  return body
}

async function checkTextBox(body,long,maximum=200) {
  const state=await body.evaluate(el=>{
    const css=getComputedStyle(el)
    const pane=el.closest('.nt-reader-paper,.nt-scene-body,.nt-events')
    const head=el.closest('.nt-fragment,.nt-passage,.nt-message,[data-reader-role],.nt-flow-result')
      .querySelector('.nt-fragment-head,:scope>span,.nt-row,header,.nt-flow-result-label')
    const before=pane.scrollTop, top=head.getBoundingClientRect().top, start=el.scrollTop
    el.scrollTop=el.scrollHeight
    const end=el.scrollTop
    const stable=pane.scrollTop===before && head.getBoundingClientRect().top===top
    const complete=end+el.clientHeight>=el.scrollHeight-1
    el.scrollTop=start
    return {overflow:css.overflowY,limit:parseFloat(css.maxHeight),height:el.clientHeight,end,stable,complete}
  })
  assert.equal(state.overflow,'auto')
  assert.ok(state.height>0 && state.height<=state.limit+1 && state.limit<=maximum,'Limit the height of each message')
  assert.ok(state.stable,'Reading a message must leave its header and the outer inspector in place')
  assert.ok(state.complete,'A long message must be readable through the final line')
  if (long) assert.ok(state.end>0,'Long messages must scroll independently')
  else if (long===false) assert.ok(state.end===0 && state.height<state.limit,'Short messages must fit their content')
}

async function revealExchange() {
  const panel=await activeLayer('current')
  assert.deepEqual(await panel.locator('[data-role-preview]').evaluateAll(els=>els.map(e=>e.dataset.rolePreview)),['user','assistant'])
  assert.equal(await panel.locator('[data-role-full]:visible').count(),2)
  await checkTextBox(await checkRole(panel,'user'),false)
  await checkRole(panel,'assistant')
  assert.equal(await panel.locator('[data-role-full]:visible').count(),2)
}

async function checkContextMap(width,height,theme,lang) {
  await load('sources',width,height,theme,lang)
  const q=s=>page.locator(s)
  const keys=['rules','history','current','plan','personal','execution','trajectory','policy']
  assert.deepEqual(await q('[data-flow-node=context] [data-input-layer]').evaluateAll(els=>els.map(e=>e.dataset.inputLayer)),keys)
  assert.equal(await q('[data-source-status]:visible').count(),0)
  await openDiagnostics()
  assert.equal(await q('[data-input-overview=prompt] [data-source-status]').count(),3)
  const positions=await q('[data-source-status]').evaluateAll(nodes=>nodes.map(node=>node.getBoundingClientRect().top))
  assert.ok(Math.max(...positions)-Math.min(...positions)<3,'Source status must fit on one line')
  assert.equal(await q('[data-input-overview] .nt-input-cite').count(),1)
  await audit('source-strip')
  await page.click('[data-source-status=memory]')
  await page.waitForSelector('[data-context-map=prompt]')
  await activeLayer('personal')
  assert.equal(await q('[data-context-profile=absent]').count(),1)
  assert.equal(await q('[data-context-memory="3"] [data-intent-count]').count(),2)
  await audit('source-map')
  const {usage,promptTrace}=fixtures[lang].sources
  const total=usage.inputTokens+usage.cacheReadTokens+usage.cacheWriteTokens
  const layers=await q('[data-layer]').evaluateAll(nodes=>Object.fromEntries(nodes.map(node=>[node.dataset.layer,Number(node.dataset.tokens)])))
  const chart=await q('[data-input-layer]').evaluateAll(nodes=>Object.fromEntries(nodes.map(node=>[node.dataset.inputLayer,Number(node.dataset.inputSize)])))
  assert.deepEqual(Object.keys(layers),keys)
  assert.deepEqual(layers,chart)
  assert.equal(Object.values(layers).reduce((a,b)=>a+b,0),total)
  assert.equal(await q('[data-input-tokens]').getAttribute('data-input-tokens'),String(total))
  assert.equal(await q('[data-context-tokens]').getAttribute('data-context-tokens'),String(total))
  assert.equal(await q('[data-cache-read]').getAttribute('data-cache-read'),String(usage.cacheReadTokens))
  for(const layer of ['current','history','plan','execution','rules','trajectory','policy','personal']){
    await q('[data-layer='+layer+']').click()
    const panel=await activeLayer(layer)
    if (layer==='history') {
      assert.equal(await q('[data-history-sent="4"] [data-history-cited="1"]').isVisible(),true)
      assert.equal(await q('[data-context-group=history] [data-origin]:visible').count(),4)
      assert.equal(await panel.locator('[data-role-preview][aria-expanded=true]').count(),4)
      assert.equal(await panel.locator('[data-role-full]:visible').count(),4)
      assert.equal(await q('[data-origin=U2] [data-ref-branch]').count(),0)
    }
    if (layer==='rules') {
      const system=promptTrace.messages[0].role==='system'
      const role=system?'system':'instructions'
      assert.equal(await panel.locator('[data-role-preview]:not([data-role-preview='+role+'])').count(),0)
      const body=await checkRole(panel,role)
      if (system) await checkTextBox(body,true)
      const original=promptTrace.messages.at(system?0:-1).content[0].text
      if (system) assert.equal(await body.textContent(),original)
      else assert.ok((await body.textContent()).split('\n').every(line=>original.includes(line)))
      await audit('system-instructions')
      await panel.locator('[data-role-preview='+role+']').first().click()
      await body.waitFor({state:'hidden'})
    }
    if (layer==='policy' && promptTrace.messages[0].role==='system') {
      const body=await checkRole(panel,'policy')
      assert.ok(promptTrace.messages.at(-1).content[0].text.includes(await body.textContent()))
    }
    if (layer==='trajectory' && layers.trajectory) {
      const preview=panel.locator('[data-role-preview=trajectory]')
      assert.equal(await preview.getAttribute('aria-expanded'),'false')
      assert.doesNotMatch(await preview.textContent(),/U\d|planTurns/)
      await preview.click()
      const body=panel.locator('[data-role-full=trajectory]')
      assert.ok(promptTrace.messages.at(-1).content[0].text.includes(await body.textContent()))
    }
    await audit('context-'+layer)
  }
  await q('[data-layer=personal]').click()
  assert.equal(await q('[data-source-layer]:visible').count(),0)
  await q('[data-layer=personal]').click()
  await activeLayer('personal')
  await q('[data-input-details] > summary').click()
  await q('[data-omitted] summary').click()
  await audit('input-selection')
  await q('[data-omitted] summary').click()
  await q('[data-input-details] > summary').click()
  await q('[data-context-profile] summary').focus()
  await page.keyboard.press('Enter')
  await page.waitForSelector('[data-context-profile][open] p')
  await audit('profile-scope')
  await page.click('[data-memory-locate]')
  await page.waitForSelector('[data-reader=markdown] [data-reader-target]')
  await rawSource()
  await page.waitForSelector('pre mark')
  assert.equal(await q('pre mark').textContent(),'"priorAcceptedIntents":["verify-result","compare-options","verify-result"]')
  await audit('memory-origin')
  await page.click('[data-close-prompt]')
  await q('[data-layer=current]').click()
  await page.click('[data-origin=A3] [data-input-quote="1"]')
  assert.equal(await sourceText(),lang==='zh'?'同时写入时重复刷新':'refreshes twice under concurrent writes')
  await rawSource()
  await page.waitForSelector('pre mark strong')
  assert.equal(await q('pre mark strong').textContent(),lang==='zh'?'同时写入时重复刷新':'refreshes twice under concurrent writes')
  await page.click('[data-close-prompt]')
  await q('[data-layer=history]').click()
  await page.click('[data-origin=U1] [data-ref-branch="1"]')
  await page.waitForSelector('[data-branch-detail="1"]')
  await audit('source-to-branch')
  await tool('[data-timed]')
  await stage('input')
  assert.match(await q('[data-stage=input] .nt-event-value').textContent(),lang==='zh'
    ? /历史 2 轮.*记忆 3 条.*档案 未传/ : /Past 2 turns.*Memory 3.*Profile None/)
  await page.waitForSelector('[data-origin=A3] [data-ref-branch="2"]')
  await audit('source-timeline')
  await calls()
}

async function checkDrilldown(width,height,theme,lang) {
  await load('journey',width,height,theme,lang)
  const q=selector=>page.locator(selector)
  await branch(2)
  await page.click('[data-branch-source="A2"]')
  const original=await sourceText()
  assert.ok(original)
  assert.equal(await q('[data-branch-detail]').isVisible(),false)
  assert.equal(await q('[data-prompt-source=current]').isVisible(),false)
  await q(overviewTab).click()
  await checkHome('overview')
  assert.equal(await q('.nt-content').isVisible(),false)
  await q('.nt-session-pane .nt-ov-expanded > :last-child').scrollIntoViewIfNeeded()
  await page.keyboard.press('Escape')
  await checkHome('turns')
  assert.equal(await q(turnsTab+':focus').count(),1)
  assert.equal(await sourceText(),original)
  await audit('return-from-overview')
  await page.click('[data-close-prompt]')
  await assertLinked(2)
  assert.equal(await page.evaluate(()=>document.activeElement.dataset.branchSource),'A2')
  await page.click('[data-branch-feedback]')
  await page.waitForSelector('[data-linked=feedback]')
  assert.equal(await q('[data-branch-detail]').isVisible(),false)
  await page.click('[data-linked=feedback] [data-candidate-source="A2"]')
  await page.waitForSelector('[data-linked=prompt]')
  assert.equal(await q('[data-linked=feedback]').isVisible(),false)
  await audit('feedback-citation')
  await page.keyboard.press('Escape')
  assert.equal(await q('[data-linked=feedback]').isVisible(),true)
  await page.keyboard.press('Escape')
  await assertLinked(2)
  assert.equal(await q('[data-branch-feedback]:focus').count(),1)
  await tool('[data-compare]')
  assert.equal(await q('.nt-timeline').isVisible(),false)
  assert.equal(await q('.nt-compare table').isVisible(),true)
  await page.keyboard.press('Escape')
  await assertLinked(2)
  await tool('[data-trace-replay]')
  await page.click(overviewTab)
  await page.click(turnsTab)
  assert.equal(await q('[data-trace-replay]').getAttribute('aria-label'),lang==='zh'?'继续':'Resume')
  await page.click('[data-stop-replay]')
  await stage('prompt')
  await page.click('[data-request-prompt]')
  await page.waitForSelector('[data-reader=markdown] [data-reader-role=user]')
  await page.click('.nt-source-details > summary')
  assert.equal(await q('[data-prompt-source=current]').isVisible(),true)
  assert.equal(await q('details[data-prompt-source][open]').count(),0)
  await audit('prompt-sources')
  await rawSource()
  assert.equal(await q('[data-reader-role=user]').first().isVisible(),false)
  assert.equal(await q('pre[data-prompt-message]').first().isVisible(),true)
  await page.click('[data-reader-mode]')
  assert.equal(await q('[data-reader-role=user]').first().isVisible(),true)
  assert.equal(await q('[data-prompt-source=current]').isVisible(),true)
  await calls()
}

// Opening the inspector narrows only the chart. Keep its shares visible
// across that change, including the single placeholder for an empty layer.
async function checkLegend(compact) {
  const legend=page.locator('.nt-prompt-key')
  const rows=legend.locator('[data-input-layer]')
  const populated=await legend.locator('[data-input-layer][data-empty=false]').count()
  assert.ok(populated>0)
  assert.equal(await legend.locator('strong:visible').count(),compact ? 0 : await rows.count())
  assert.equal(await legend.locator('[data-input-share]:visible').count(),compact ? await rows.count() : populated)
  if (compact) {
    for (const row of await rows.all()) {
      const key=await row.getAttribute('data-input-layer')
      const share=await row.locator('[data-input-share]').innerText()
      if (await row.getAttribute('data-empty')==='true') assert.equal(share,'—')
      else {
        assert.equal(share,await page.locator('[data-layer='+key+'] small').innerText())
        assert.ok((await row.getAttribute('title')).includes('≈'))
      }
    }
  }
}

// Moving from one column into a split view can put a new swatch under
// the pointer. Keep the spotlight on the actual inspector selection.
async function checkLayerFocus(theme) {
  await load('sources',600,760,theme)
  const input=key=>page.locator('[data-input-layer='+key+']')
  const lit=()=>page.locator('[data-layer-bar]').evaluateAll(nodes=>nodes
    .filter(node=>getComputedStyle(node).opacity==='1').map(node=>node.dataset.layerBar))
  await checkLegend(false)
  await input('history').hover()
  assert.deepEqual(await lit(),['history'])
  assert.equal(await page.locator('.nt-inspector').count(),0)
  await input('current').click()
  await page.waitForSelector('[data-split=true] [data-focused-layer=current]')
  await checkLegend(true)
  await input('history').hover()
  assert.deepEqual(await lit(),['current'])
  await page.click('[data-layer=personal]')
  assert.deepEqual(await lit(),['personal'])
  await page.click('[data-close-scene]')
  await checkLegend(false)
  await page.mouse.move(0,0)
  assert.equal((await lit()).length,await page.locator('[data-layer-bar]').count())
  await calls()
}

async function checkDivider() {
  await load('paragraphs',600,741)
  const rail=page.locator('.nt-events')
  const divider=page.locator('[data-trace-divider][role=separator][aria-orientation=vertical]')
  const value=async (attr='now')=>Number(await divider.getAttribute('aria-value'+attr))
  assert.equal(await divider.count(),0)
  await page.locator('[data-passage] [data-evidence=quote]').last().click()
  const hit=await sourceText()
  const left=await value()
  assert.equal(await divider.getAttribute('aria-controls'),await rail.getAttribute('id'))
  assert.ok(left>240 && left<300)
  const resized=async px=>{
    assert.equal(await value(),px)
    assert.ok(Math.abs((await rail.boundingBox()).width-px)<=1)
    assert.equal(await sourceText(),hit)
    await audit('resize-divider')
  }
  await divider.press('ArrowLeft')
  await resized(left-12)
  await divider.press('Home')
  await resized(await value('min'))
  await divider.press('End')
  await resized(await value('max'))
  await divider.press('Enter')
  await resized(left)
  const {x,y,width,height}=await divider.boundingBox()
  await page.mouse.move(x+width/2,y+height/2)
  await page.mouse.down()
  await page.mouse.move(x+width/2+28,y+height/2,{steps:4})
  await page.mouse.up()
  await resized(left+28)
  await page.click('[data-expand-scene]')
  assert.equal(await divider.count(),0)
  await page.click('[data-expand-scene]')
  await resized(left+28)
  await divider.dblclick()
  await resized(left)
  await page.click('[data-close-scene]')
  assert.equal(await divider.count(),0)
  await calls()
}

async function checkSession() {
  const q=sel=>page.locator(sel)
  const header=q('.nt-ov-head')
  const turns=q('.nt-ribbon')
  await checkHome('turns')
  assert.deepEqual(await header.locator('[role=tablist] [role=tab]').evaluateAll(tabs=>tabs.map(el=>el.dataset.homeTab)),['turns','overview'])
  assert.equal(await q('[data-overview-history],.nt-history,[data-session-summary],[data-overview-total]').count(),0)
  assert.equal(await header.locator('[data-session-version]').innerText(),'v'+version)
  assert.equal(await header.locator('[data-trace-settings]').isVisible(),true)
  assert.equal(await turns.locator('[data-trace-tools]').isVisible(),true)
  assert.equal(await turns.locator('select,[role=combobox]').count(),0)
  await waitForTurn(6)
  assert.deepEqual(await q(turnTab).evaluateAll(nodes=>nodes.map(el=>Number(el.dataset.traceTurn))),[6,5,4,3,2,1])
  const [top,nav,gear,ribbon,content]=await Promise.all([header,header.locator('[role=tablist]'),
    header.locator('[data-trace-settings]'),turns,q('.nt-content')].map(node=>node.boundingBox()))
  assert.ok(top.height>0 && top.y+top.height<=ribbon.y+1 && ribbon.y+ribbon.height<=content.y+1,
    'Home navigation, turn tabs and request trace must appear in this order')
  assert.ok(nav.x+nav.width<=gear.x && gear.x>top.width/2 && Math.abs(gear.y+gear.height/2-nav.y-nav.height/2)<4,
    'Settings must sit to the right of the two tabs in the same row')
}
async function checkTurnSwitch() {
  const q=sel=>page.locator(sel)
  const {width}=page.viewportSize()
  const [lang,theme]=await page.evaluate(()=>[document.documentElement.lang,document.documentElement.dataset.theme])
  const capture=theme==='dark' && [285,438,960].includes(width)
  await q(turnsTab).press('ArrowRight')
  await checkHome('overview')
  assert.equal(await q(overviewTab+':focus').count(),1)
  assert.equal(await q('.nt-ribbon:visible,.nt-content:visible,[data-trace-tools]:visible').count(),0)
  const panel=q('.nt-session-pane')
  const usage=panel.locator('.nt-ov-usage')
  const cache=usage.locator('.nt-ov-cache')
  await cache.waitFor()
  assert.equal(await panel.locator('.nt-ov-detail,.nt-archive,[data-clear-session]').count(),0)
  const [top,body]=await Promise.all([q('.nt-ov-head').boundingBox(),panel.boundingBox()])
  assert.ok(top.y+top.height<=body.y+1 && Math.abs(body.width-top.width)<=1,'Overview must replace the turn page at every width')
  const [uncached,read,write,output]=await page.evaluate(()=>{
    const calls=JSON.parse(localStorage.getItem('dsh-cue.ledger.v2'))
      .filter(row=>row.event==='model-call' && !row.cached)
    return ['inputTokens','cacheReadTokens','cacheWriteTokens','outputTokens']
      .map(field=>calls.reduce((sum,row)=>sum+row.usage[field],0))
  })
  const input=uncached+read+write
  for (const [key,n] of Object.entries({uncached,read,write})) {
    const cell=cache.locator('[data-overview-'+key+']')
    assert.ok(await cell.isVisible())
    assert.equal(await cell.innerText(),n.toLocaleString('en-US'))
  }
  assert.equal(await usage.locator('[data-overview-input]').innerText(),input.toLocaleString('en-US'))
  assert.equal(await usage.locator('[data-overview-output]').innerText(),output.toLocaleString('en-US'))
  assert.equal(await usage.locator('[data-overview-total]').innerText(),(input+output).toLocaleString('en-US'))
  assert.deepEqual(await panel.locator('.nt-ov-flow > div > b').allTextContents(),['3','2','2','2'])
  assert.match(await panel.locator('[data-overview-latency]').innerText(),/\d.*\/.*\d/)
  if (capture) await shot('overview-'+lang+'-'+width)
  await audit('session-details')
  await panel.locator('.nt-ov-expanded > :last-child').scrollIntoViewIfNeeded()
  assert.deepEqual(await q('.nt-ov-head').boundingBox(),top,'Scrolling overview must keep the home tabs fixed')
  await audit('session-metrics')
  await page.keyboard.press('Escape')
  await checkHome('turns')
  assert.equal(await q(turnsTab+':focus').count(),1)
  await waitForTurn(1)
  await pickTurn(4)
  // Turn 4 has an invalid request followed by a successful retry. Check
  // the output itself as well as the selected index after each navigation.
  const checkRequest=async index=>{
    await waitForTurn(4)
    assert.equal(await q('.nt-ribbon').getAttribute('data-current-attempt'),String(index))
    assert.equal(await q('.nt-run-tools:visible,.nt-ribbon select').count(),0)
    assert.equal(await q('[data-flow-node=output] [data-result-kind]').getAttribute('data-result-kind'),index===0?'empty':'shown')
  }
  await checkRequest(1)
  await openTools()
  const attempt=q('.nt-run-tools[data-open=true] select[data-request-attempt]')
  assert.equal(await attempt.isVisible(),true)
  assert.equal(await attempt.inputValue(),'1')
  assert.deepEqual(await attempt.locator('option').evaluateAll(options=>options.map(o=>[o.value,o.textContent])),
    ['0','1'].map(value=>[value,(lang==='zh'?'请求 ':'Request ')+(Number(value)+1)]))
  await attempt.selectOption('0')
  assert.equal(await attempt.isVisible(),true,'Changing requests must keep the detail panel open')
  assert.equal(await attempt.inputValue(),'0')
  await page.click('[data-close-tools]')
  await checkRequest(0)
  await q(turnsTab).press('End')
  await q(overviewTab).click()
  await checkHome('overview')
  await q(overviewTab).press('Home')
  await checkRequest(0)
  await audit('retry')
  await openTools()
  assert.equal(await attempt.inputValue(),'0','Leaving a page must not lose the pinned request')
  assert.equal(await attempt.evaluate(el=>document.activeElement===el),true)
  await audit('retry-tools')
  await page.keyboard.press('Escape')
  assert.equal(await page.locator('[data-trace-tools]:focus').count(),1)
  await q(overviewTab).click()
  await q('[data-overview-sample="4"]').last().click()
  await checkRequest(1)
  await q(overviewTab).click()
  await q('[data-overview-sample="4"]').first().click()
  await checkRequest(0)
  await q(overviewTab).click()
  await q('[data-overview-state=shown]').click()
  await checkHome('turns')
  assert.equal(await q(turnsTab+':focus').count(),1)
  await waitForTurn(6)
  assert.equal(await page.locator('.nt-inspector').count(),0)
  assert.equal(await page.locator('[data-result-kind=primary][data-output-branch="1"]').isVisible(),true)
  await branch(1)
  await audit('from-turn-tab')
  await calls()
}
async function checkFlow() {
  const q=sel=>page.locator(sel)
  const blocks=()=>q('.nt-events [data-flow-node]').evaluateAll(nodes=>nodes.map(el=>{
    const {top,width,height}=el.getBoundingClientRect()
    return [el.dataset.flowNode,top+el.closest('.nt-events').scrollTop,width,height]
  }))
  const initial=await blocks()
  assert.deepEqual(initial.map(([key])=>key),['context','choice','output'])
  assert.equal(await q('.nt-ov-cache,[data-time-mode],.nt-run-tools:visible,.nt-status:visible,.nt-event-tools:visible').count(),0)
  assert.equal(await q('[data-trace-tools]:visible').count(),1)
  await openSingleRequest()
  assert.equal(await q('.nt-run-tools .nt-status:visible').count(),1)
  assert.equal(await q('.nt-run-log [data-stage]:visible').count(),0)
  await openDiagnostics()
  const groups=await q('.nt-run-log > [data-group]').evaluateAll(els=>els.map(el=>el.dataset.group))
  assert.deepEqual(groups,['start','input','prompt','decision','filter','delivery'])
  assert.ok(await q('.nt-events [data-stage=input]').count())
  assert.deepEqual(await q('.nt-run-tools [data-direct=true] [data-stage]:visible').evaluateAll(els=>els.map(el=>el.dataset.stage)),['checks','rank','display'])
  await audit('tools')
  await page.click('[data-close-tools]')
  assert.equal(await q('.nt-run-tools:visible').count(),0)
  // Repeated inspections must leave both panes usable at every width and
  // restore the exact geometry of the three-node overview when closed.
  const step=async n=>page.click('[data-phase-open="'+n+'"]',{position:{x:10,y:12}})
  await step(1)
  await page.waitForSelector('.nt-timeline > .nt-inspector [data-scene=input] [data-context-map=prompt]')
  assert.equal(await q('.nt-workbench[data-split=true] [data-trace-divider]').count(),1)
  assert.ok((await blocks()).every((row,i)=>row[2]<initial[i][2]))
  await audit('context-dock')
  await step(1)
  assert.equal(await q('.nt-inspector').count(),0)
  assert.deepEqual(await blocks(),initial)
  await page.click('[data-open-raw]')
  await page.waitForSelector('.nt-timeline > .nt-inspector [data-scene=model]')
  await audit('raw-dock')
  await page.click('[data-close-scene]')
  await page.click('[data-open-checks]')
  await page.waitForSelector('.nt-timeline > .nt-inspector [data-scene=checks]')
  await step(3)
  await assertLinked(1)
  await stage('display')
  await page.waitForSelector('.nt-timeline > .nt-inspector [data-scene=display]')
  await page.click('[data-close-scene]')
  assert.deepEqual(await blocks(),initial)
  await page.click('[data-output-inspect] bdi')
  await page.waitForSelector('.nt-timeline > .nt-inspector [data-branch-detail="1"]')
  assert.equal(await q('.nt-flow-node .nt-inspector').count(),0)
  await page.keyboard.press('Escape')
  assert.equal(await q('.nt-inspector').count(),0)
  assert.deepEqual(await blocks(),initial)
}

async function requestMatrix() {
  for (const lang of ['zh','en']) {
    for (const scenario of ['example','filtered','journey','blocked','wait','silent','sources','reuse','ranked','multiple','compact']) {
      const theme=lang==='zh'?'dark':'light'
      await load(scenario,438,758,theme,lang)
      const initial=await page.evaluate(()=>window.previewCalls)
      assert.equal(await page.locator('[data-request-meters],[data-request-branch]').count(),0)
      await openTools()
      const panel=page.locator('.nt-run-tools[data-open=true]')
      assert.equal(await panel.locator('.nt-request-meter').count(),scenario==='wait'?0:2)
      if (scenario==='wait') {
        assert.equal(await panel.locator('[data-request-local] [data-request-tokens] strong').innerText(),'0')
        assert.equal(await panel.locator('[data-request-block]').count(),0)
      }
      assert.equal(await panel.locator('details[data-request-diagnostics][open],.nt-event:visible,.nt-tools-main:visible').count(),0)
      assert.equal(await panel.locator('.nt-request-summary :is(a,button:not([data-request-branch]))').count(),0)
      for (const [width,height] of [[438,758],[740,720],[960,720],[285,560]]) {
        await page.setViewportSize({width,height})
        await audit('details-'+scenario)
        if (['example','filtered','journey'].includes(scenario)) {
          if (width>=740) {
            await panel.locator('[data-request-review="1"]').waitFor()
            assert.equal(await panel.locator('[data-request-branch]').count(),0)
            assert.equal(await panel.locator('[data-request-preview="1"]').count(),0)
            if (scenario==='journey') {
              assert.ok(await panel.locator('[data-request-picked="2"]').isVisible())
              assert.ok(await panel.locator('[data-request-preview="2"]').isVisible())
            }
          } else await panel.locator('[data-request-branch="1"]').waitFor()
        }
        const delta=await panel.evaluate(el=>{
          const last=el.querySelector('[data-request-diagnostics] > summary')
          const gap=()=>Math.ceil(last.getBoundingClientRect().bottom-el.getBoundingClientRect().bottom)
          const before=gap()
          el.scrollTop=el.scrollHeight
          const after=gap()
          el.scrollTop=0
          return {before,after}
        })
        assert.ok(delta.after<=1,'All events must be reachable')
        if (width!==285 && delta.before>1)
          errors.push([scenario,width,lang,'below fold',delta.before].join(' '))
        report.at(-1).requestOverflow=Math.max(0,delta.before)
        if (['example','filtered','journey'].includes(scenario)) {
          await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done()))))
          await shot('details-'+scenario+'-'+lang+'-'+width)
        }
      }
      if (scenario==='filtered' || scenario==='journey') {
        const local=panel.locator('[data-request-branch][aria-pressed=true]')
        const choice=page.locator('[data-flow-node=output] [data-output-branch]')
        const before=await choice.textContent()
        assert.equal(await local.getAttribute('data-request-branch'),scenario==='journey'?'2':'1')
        for (const n of [3,2]) {
          await panel.locator('[data-request-branch="'+n+'"]').press('Enter')
          assert.equal(await local.getAttribute('data-request-branch'),String(n))
          assert.equal(await panel.locator('[data-request-preview="'+n+'"] bdi').textContent(),
            await page.locator('[data-branch="'+n+'"] bdi').textContent())
          assert.equal(await page.locator('[data-branch-detail]').count(),0)
          assert.equal(await choice.textContent(),before)
        }
        await openDiagnostics()
        assert.ok(await panel.locator('[data-stage=checks]').isVisible())
        await panel.locator('[data-request-diagnostics] > summary').click()
        assert.equal(await panel.locator('[data-stage=checks]').isVisible(),false)
        assert.equal(await local.getAttribute('data-request-branch'),'2')
      }
      await page.keyboard.press('Escape')
      assert.equal(await page.locator('[data-request-meters],[data-request-branch]').count(),0)
      assert.deepEqual(await page.evaluate(()=>window.previewCalls),initial)
    }
    for (const width of [438,960]) {
      await load('example',width,758,'dark',lang)
      const initial=await page.evaluate(()=>window.previewCalls)
      const panel=page.locator('.nt-run-tools[data-open=true]')
      await page.click('[data-branch="3"]')
      await openTools()
      if (width>=740) {
        await panel.locator('[data-request-review="3"]').waitFor()
        await page.click('[data-branch="2"]')
        await panel.locator('[data-request-review="2"]').waitFor()
        assert.equal(await panel.locator('[data-request-preview]').count(),0)
        await page.click('[data-restore-primary]')
        await panel.locator('[data-request-review="1"]').waitFor()
        await page.keyboard.press('Escape')
        assert.equal(await panel.count(),0)
      } else assert.ok(await panel.locator('[data-request-branch="3"][aria-pressed=true]').isVisible())
      await tool('[data-timed]')
      await openTools()
      await panel.locator('[data-request-meters]').waitFor()
      await tool('[data-trace-replay]')
      await page.click('[data-trace-replay][data-playing=true]')
      await openTools()
      await panel.locator('[data-scene=entry]').waitFor()
      assert.equal(await panel.locator('[data-request-meters],[data-stage=model]').count(),0)
      await panel.locator('[data-stop-replay]').click()
      await panel.locator('[data-request-meters]').waitFor()
      assert.deepEqual(await page.evaluate(()=>window.previewCalls),initial)
    }
  }
}

async function interactionMatrix(sessionOnly=false) {
  for (const lang of ['zh','en']) for (const theme of ['dark','light']) {
    for (const [width,height] of sizes) {
      await load('example',width,height,theme,lang)
      await audit('start')
      await checkSession()
      if (theme==='dark' && [285,438,960].includes(width)) await shot('turns-'+lang+'-'+width)
      if (sessionOnly) {
        await openSingleRequest()
        await audit('tools')
        if (theme==='dark' && [438,739,740,960].includes(width)) await shot('request-'+lang+'-'+width)
        await page.click('[data-close-tools]')
        await pickTurn(1)
        await checkTurnSwitch()
        continue
      }
      await checkFlow()
      for (const step of ['entry','request','input','model','checks','rank','display']) {
        await stage(step)
        await page.waitForSelector('[data-scene='+step+']')
        if (step==='input') await revealExchange()
        if (step==='checks') await page.click('[data-check-entry="0"]')
        await audit(step)
        assert.equal(await page.locator('[data-branch]').count(),3)
      }
      await page.click('[data-return-path="2"]')
      await assertLinked(2)
      await audit('backlink')
      await page.click('[data-branch-fields] summary')
      await audit('fields')
      await page.click('[data-branch-source="A2"]')
      await page.waitForSelector(markdownHit)
      await audit('quoted')
      await page.click('[data-expand-scene]')
      await audit('expanded')
      await page.click('[data-expand-scene]')
      await page.click('[data-close-prompt]')
      await assertLinked(2)
      await audit('return-source')
      await page.click('[data-branch-feedback]')
      await page.waitForSelector('.nt-option[data-open="true"]')
      await audit('feedback')
      await page.click('[data-close-feedback]')
      await stage('prompt')
      await audit('policy')
      await page.click('[data-signal-source="U1"]')
      await page.waitForSelector('[data-reader=markdown] [data-reader-target]')
      await audit('signal')
      await page.click('[data-close-prompt]')
      await stage('checks')
      await page.click('[data-check-entry="0"]')
      await page.click('[data-candidate-source="A2"]')
      await page.waitForSelector(markdownHit)
      await audit('evidence')
      await page.click('[data-close-prompt]')
      await stage('rank')
      await page.click('[data-rank-path="2"]')
      await assertLinked(2)
      await audit('rank-origin')
      await tool('[data-compare]')
      await audit('compare')
      await tool('[data-compare]')
      await assertLinked(2)
      await pickTurn(1)
      await page.click('[data-exposure]')
      await audit('legacy')
      await page.click('[data-follow-event="1"]')
      await page.waitForSelector('[data-scene="action"]')
      await audit('legacy-action')
      await tool('[data-timed]')
      await page.click('[data-timeline="spans"]')
      await audit('timing')
      await tool('[data-timed]')
      await page.waitForSelector('[data-flow-node=output]')
      await audit('return-workflow')
      assert.equal(await page.locator('.nt-scene').getAttribute('data-scene'),'action')
      await tool('[data-trace-replay]')
      await tool('[data-trace-replay]')
      await audit('paused')
      await page.click('[data-stop-replay]')
      await checkTurnSwitch()
      await displayLinks(width,height,theme,lang)
      await checkRequestSources(width,height,theme,lang)
      await checkContextMap(width,height,theme,lang)
      if (width===320 || width===960) await checkDrilldown(width,height,theme,lang)
      for (const variant of ['filtered','retracted','multiple','alternative','silent','wait','ranked','long','blocked','journey']) {
        await load(variant,width,height,theme,lang)
        if (variant==='journey') await audit('full-journey')
        if (variant==='wait'||variant==='silent') {
          assert.equal(await page.locator('[data-workflow=filter],[data-workflow=delivery]').count(),0)
          assert.equal(await page.locator('.nt-events [data-stage=input]').count(),variant==='wait'?0:1)
          await audit(variant+'-stop')
          await stage('model')
        }
        if (variant==='ranked') await stage('rank')
        if (variant==='filtered') {
          if (width===320 || width===960) {
            await pickTurn(4)
            await pickTurn(6)
            assert.equal(await page.locator('[data-result-kind=primary]').getAttribute('data-output-branch'),'1')
            assert.equal(await page.locator('[data-branch="2"] [data-symbol=block]').count(),1)
            await audit('turn-with-blocked-draft')
          }
          await branch(2,'.nt-score-ring')
          assert.equal(await page.locator('[data-checked-branch][data-selected=true]').getAttribute('data-checked-branch'),'2')
          assert.deepEqual(await page.locator('.nt-score-scale code').allTextContents(),['48','60'])
          assert.equal(await page.locator('.nt-score-scale').getAttribute('title'),'0.48 < 0.60')
        }
        if (['alternative','journey'].includes(variant)) await branch(2)
        if (variant==='alternative' || variant==='filtered') {
          await checkBranchSections(2)
          const original=await page.locator('[data-original="2"]').textContent()
          assert.equal(await page.locator('[data-branch="2"] bdi').textContent(),original)
          assert.equal(await page.locator('[data-review="2"] [data-check="score"]').count(),variant==='filtered'?0:1)
          if (variant==='filtered') {
            await audit('rejection-checks')
            await page.click('.nt-raw-return summary')
            assert.equal(JSON.parse(await page.locator('[data-raw-output] mark').textContent()),original)
            await audit('rejection-origin')
            await stage('model')
            assert.equal(JSON.parse(await page.locator('[data-raw-output]').textContent()).alternatives[0][2],original)
          }
        }
        if (variant==='blocked') {
          await branch(1)
          assert.equal(await page.locator('[data-hit-word]').textContent(),lang==='zh'?'发':'publish')
          assert.equal(await page.locator('[data-branch="1"] .nt-lane-hit').textContent(),lang==='zh'?'发':'publish')
          assert.equal(await page.locator('[data-branch="1"] [data-symbol=block]').count(),1)
          await audit('blocked-primary')
          const passes=page.locator('details[data-passed=slot]')
          const count=await passes.locator('[data-check]').count()
          assert.ok(count>3)
          assert.equal(await passes.locator('.nt-pass-marks>span').count(),count)
          assert.equal(await passes.locator('[data-check]:visible').count(),0)
          await passes.locator('summary').focus()
          await page.keyboard.press('Enter')
          assert.equal(await passes.locator('[data-check]:visible').count(),count)
          await audit('expanded-checks')
          await passes.locator('summary').click()
          assert.equal(await passes.locator('[data-check]:visible').count(),0)
          await branch(2)
          assert.equal(await page.locator('[data-check=shape]').count(),0)
          assert.equal(await page.locator('.nt-score-scale').count(),0)
          assert.equal(await page.locator('[data-branch="2"] [data-symbol=skip]').count(),1)
          assert.equal(await page.locator('[data-verdict=primary]').count(),1)
        }
        if (variant==='long') {
          await branch(1)
          await checkBranchSections(1)
          const body=page.locator('[data-output-branch="1"] bdi')
          assert.equal(await body.textContent(),await page.locator('[data-original="1"]').textContent())
          await checkTextBox(body)
          assert.equal(await page.locator('[data-original="1"]').textContent(),await page.locator('[data-branch="1"] bdi').textContent())
        }
        if (variant==='journey') {
          await page.click('[data-follow-event="2"]')
          await page.waitForSelector('[data-scene="action"]')
          assert.equal(await page.locator('[data-return-path]').getAttribute('data-return-path'),'2')
          await audit('action')
          await page.click('[data-return-path="2"]')
          await assertLinked(2)
        }
        await audit(variant)
        await calls()
      }
    }
  }
}
async function previewAndMatrix() {
  await load('compact')
  await shot('response')
  await pickTurn(1)
  await shot('edited')
  await page.click('[data-exposure]')
  await shot('legacy-view')
  await tool('[data-timed]')
  await page.click('[data-timeline="spans"]')
  await shot('client')
  await tool('[data-compare]')
  await shot('compare')
  await load('reuse',960,854)
  await stage('action')
  await page.click('[data-return-view]')
  await page.waitForSelector('[data-exposure="1"][aria-expanded=true]')
  await shot('reused-display')
  await page.setViewportSize({width:438,height:758})
  await page.waitForSelector('.nt-workbench[data-split=true]')
  await shot('reused-narrow')
  await load('example')
  await page.click(overviewTab)
  await page.waitForSelector('.nt-session-pane .nt-ov-usage .nt-ov-cache')
  await shot('session-details')
  await load('example',320,660,'light','en')
  await shot('en-small')
  await load('filtered',320,660)
  await shot('zh-small')
  await load('history')
  await shot('invalid')
  await load('example')
  await shot('flow')
  await stage('request')
  await shot('dispatch')
  await stage('prompt')
  await shot('strategy')
  await stage('model')
  await shot('decision')
  await stage('display')
  await shot('display')
  await stage('input')
  await revealExchange()
  await shot('input')
  await page.click('[data-expand-scene]')
  await shot('expanded')
  await page.click('[data-expand-scene]')
  await stage('checks')
  await shot('checks')
  await load('example',960,720,'light')
  await stage('prompt')
  await shot('wide')
  await stage('model')
  await tool('[data-timed]')
  await page.click('[data-timeline="spans"]')
  await shot('timing-wide')
  await load('branches')
  await stage('prompt')
  await shot('branch-rules')
  await branch(2)
  await shot('branch-detail')
  await page.click('[data-branch-source="A2"]')
  const excerpt=await sourceText()
  await shot('source')
  await page.setViewportSize({width:960,height:800})
  await page.waitForSelector('.nt-workbench[data-split=true]')
  assert.equal(await sourceText(),excerpt)
  await shot('wide-source')
  await page.click('[data-close-prompt]')
  await assertLinked(2)
  for (const width of [583,584,600,620,723,724,960,438,320,285,584,583]) {
    if (await page.locator('[data-close-prompt]').count()===0) await page.click('[data-branch-source="A2"]')
    await page.setViewportSize({width,height:720})
    // The host panel and the reader each use a ResizeObserver. Let the pane
    // split and the resulting text reflow settle before measuring the hit.
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))))
    await page.waitForFunction(hit=>{
      const r=document.querySelector(hit)?.getBoundingClientRect()
      const area=document.querySelector('.nt-reader-paper')?.getBoundingClientRect()
      return document.querySelector('.nt-workbench')?.dataset.split==='true' &&
        r && area && r.top>=area.top && r.bottom<=area.bottom
    },markdownHit)
    assert.equal(await sourceText(),excerpt)
    await audit('resize-reader')
    await assertLinked(2)
  }
  await page.click('[data-close-prompt]')
  await assertLinked(2)
  await load('branches',285,560,'light','en')
  await branch(2)
  await shot('branch-small-en')
  await branchShots()
  for (const name of ['multiple','filtered','silent','retracted','alternative','blocked','wait','long']) {
    await load(name)
    if (name==='alternative') {
      await branch(2)
      assert.equal(await page.locator('[data-original="2"]').count(),1)
    }
    if (name==='long') await branch(1)
    await shot(name)
    await calls()
  }
  await load('journey')
  await shot('whole')
  for(const name of studies) {
    await load(name)
    await shot(name)
  }
  await load('revision',960,720)
  await page.click('[data-passage=U2]')
  await shot('change-detail')
  await rawSource()
  await page.waitForSelector('mark strong')
  await shot('change-locate')
  await load('filtered')
  await stage('checks')
  await shot('validation')
  await load('ranked')
  await shot('order')
  await stage('rank')
  assert.deepEqual(await page.locator('[data-rank-path]').evaluateAll(els=>els.map(el=>el.dataset.rankPath)),['2','1'])
  await shot('ranked')
  await load('filtered',960,720)
  await branch(3)
  await shot('filtered-wide')
  await load('journey',960,864)
  await branch(2)
  await shot('journey')
  await page.click('[data-follow-event="2"]')
  await shot('feedback')
  await load('empty')
  await checkHome('turns')
  await shot('empty')
  await page.click(overviewTab)
  await checkHome('overview')
  await page.waitForSelector('.nt-session-pane .nt-empty')
  assert.equal(await page.locator('.nt-ribbon,[data-overview-total]').count(),0)
  await page.click('[data-trace-settings]')
  await page.click('[data-settings-back]')
  await checkHome('overview')
  await page.click(turnsTab)
  await checkHome('turns')
  await page.waitForSelector('.nt-turns-page .nt-empty')
  assert.deepEqual(await page.evaluate(()=>window.previewCalls),[])
  for (const width of [320,438,960]) {
    await load('sources',width,width===320?660:758)
    await page.mouse.move(0,0)
    await shot('sources-flow-'+width)
    await tool('[data-source-status=memory]')
    await page.waitForSelector('[data-context-memory="3"]')
    assert.equal(await page.locator('[data-history-cited="1"]').isVisible(),false)
    await page.mouse.move(0,0)
    await shot('sources-map-'+width)
    if (width===960) {
      await page.click('[data-context-profile] summary')
      await page.mouse.move(0,0)
      await shot('sources-profile')
      await page.click('[data-memory-locate]')
      await rawSource()
      await page.waitForSelector('pre mark')
      await shot('sources-memory')
    }
    await calls()
  }
  for (const lang of ['zh','en']) {
    await load('paragraphs',960,840,'dark',lang)
    const reply=page.locator('[data-passage=A2]>bdi')
    await checkTextBox(reply,true,80)
    await reply.locator('[data-evidence=quote]').first().click()
    await page.waitForSelector(markdownHit)
    await checkTextBox(page.locator('[data-reader-target]>.nt-md'))
    await checkTextBox(page.locator('[data-reader-role=system]>.nt-md,[data-reader-role=instructions]>.nt-md').first())
    await rawSource()
    const raw=page.locator('[data-prompt-message]:has([data-source-hit])')
    await checkTextBox(raw,undefined,270)
    await audit('scroll-locate')
    await calls()
    await load('paragraphs',960,840,'dark',lang)
    await page.click('[data-input-layer=current]')
    const current=await activeLayer('current')
    const answer=current.locator('[data-role-full=assistant]')
    assert.equal(await current.locator('[data-role-full]:visible').count(),2)
    await page.mouse.move(0,0)
    await audit('current-chat')
    await shot('context-current-'+lang)
    await page.setViewportSize({width:285,height:660})
    await page.waitForFunction(()=>document.querySelector('.nt-scene-body')?.clientWidth>=155)
    await checkTextBox(answer,true)
    await audit('scroll-chat')
    await current.locator('[data-input-locate=A2]').click()
    await page.waitForSelector('[data-reader=markdown] [data-reader-target][data-reader-role=assistant]')
    await page.waitForSelector('[data-passage=A2][data-reader-focus]')
    await calls()
    await load('sources',960,840,'dark',lang)
    await page.click('[data-input-layer=rules]')
    const rules=await activeLayer('rules')
    const system=fixtures[lang].sources.promptTrace.messages[0].role==='system'
    await checkRole(rules,system?'system':'instructions')
    await page.mouse.move(0,0)
    await shot('context-rules-'+lang)
    await page.click('[data-layer=trajectory]')
    await activeLayer('trajectory')
    await page.mouse.move(0,0)
    await shot('context-trajectory-'+lang)
    await page.click('[data-layer=history]')
    await activeLayer('history')
    await page.mouse.move(0,0)
    await shot('context-history-'+lang)
    await calls()
  }
  await checkDivider()
  for (const theme of ['dark','light']) await checkLayerFocus(theme)
  if (process.argv.includes('--shots-only')) {
    // Exercise the two-page transition with an open source and active replay
    // even when the full interaction matrix is not being run.
    for (const lang of ['zh','en']) {
      await checkDrilldown(320,660,'light',lang)
      await checkDrilldown(960,720,'dark',lang)
    }
  } else {
    await page.setViewportSize({width:1040,height:880})
    await page.goto(pathToFileURL(file).href)
    await page.waitForSelector('[data-branch]')
    await shot('viewer-flow')
    await page.selectOption('select[name=case]','journey')
    await page.waitForFunction(()=>JSON.parse(localStorage.getItem('dsh-cue.ledger.v2')).some(r=>r.turn===6 && r.event==='send'))
    await page.selectOption('select[name=width]','wide')
    await page.waitForFunction(()=>document.querySelector('aside')?.clientWidth===960)
    await branch(2)
    await shot('viewer')
    await interactionMatrix()
  }
}
try {
  if (process.argv.includes('--request-only')) await requestMatrix()
  else if (process.argv.includes('--session-only')) await interactionMatrix(true)
  else await previewAndMatrix()
  console.log(report.length+' layouts, '+errors.length+' errors')
  assert.deepEqual(errors.slice(0,10),[])
} finally {
  const clientSha256=createHash('sha256').update(client).digest('hex')
  writeFileSync(join(dest,'layout.json'),JSON.stringify({version,clientSha256,errors,report},null,2)+'\n')
  await browser.close()
}
