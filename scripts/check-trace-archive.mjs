#!/usr/bin/env node
// Real IndexedDB in a disposable, offline Chromium profile. The actual plugin
// is mounted in two renderer processes across a full browser restart.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import { mkdirSync,mkdtempSync,readFileSync,rmSync,writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join,dirname,resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { previewReplies } from './fixtures/trace-replies.mjs'

const require=createRequire(import.meta.url)
const {chromium}=require(process.env.NEXTCUE_PLAYWRIGHT || 'playwright')
const out=resolve(process.env.NEXTCUE_OUTPUT || 'dist/trace-preview')
mkdirSync(out,{recursive:true})
const temp=mkdtempSync(join(tmpdir(),'nextcue-archive-'))
const read=f=>readFileSync(f,'utf8')
const root=resolve(process.argv[2] || '.')
const version=JSON.parse(read(join(root,'package.json'))).version
const umd=n=>read(join(dirname(require.resolve(n)),'umd',n+'.production.min.js'))
const generationRules='建议只写一句话。\n修改代码后，优先建议验证结果。'
const fixtures=await previewReplies({generationRules})
const client=read(join(root,'lib/client/index.js'))
const report={version,clientSha256:createHash('sha256').update(client).digest('hex'),passed:[],errors:[],offline:true}

function setup(fixtures,generationRules,version) {
  const params=new URLSearchParams(location.search)
  const lang=params.get('lang')==='en'?'en':'zh'
  const sessionId=params.get('session'),mode=params.get('mode')
  const auto=mode==='alternative',turn=6
  const real=Date.now
  let offset=Number(params.get('days'))*86400000
  Date.now=()=>real()+offset
  window.advance=ms=>{offset+=ms}
  if (mode==='failure') Object.defineProperty(window,'indexedDB',{value:{open(){throw Error('Simulated storage failure')}}})
  if (mode==='seed') {
    // A later request may have a lower turn number. Invert the last pair to
    // catch ribbons which sort by turn ID instead of request time.
    const stamp=Date.now()-5000
    const rows=Array.from({length:2000},(_,i)=>({sessionId,ts:stamp+(i===1999?1998:i===1998?1999:i),
      turn:i+1,event:'opportunity',turnKey:sessionId+':turn:'+(i+1),build:version,private:'LEDGER_ONLY'}))
    localStorage.setItem('dsh-cue.ledger.v2',JSON.stringify(rows))
  }
  if (mode!=='read' && mode!=='seed')
    localStorage.setItem('dsh-cue.settings.v1',JSON.stringify({modelAuto:auto,...(mode==='rules' && {generationRules})}))
  const slots=new Map()
  window.calls=[]
  let dictionary={}
  const t=k=>dictionary[k]??k
  const noop=()=>{}
  const view={sessionId,turn,opportunityId:sessionId+':6',lang,open:false,hardSilence:false,
    modelEligible:true,posture:'idle-after-answer'}
  const meta={requestId:sessionId+'-call',turn,opportunityId:view.opportunityId}
  const nextCueSuggestions={
    async start(_session,_memory,options){
      if (mode==='rules' && options.generationRules!==generationRules) throw Error('Missing saved rules')
      if (options?.traceOutput!==true || options?.tracePrompt!==true || options?.traceContext!==true) throw Error('Expected output + prompt + selection capture')
      window.calls.push('start')
      return {ok:true,value:{...meta,supportsWait:true}}
    },
    async poll(){
      window.calls.push('poll')
      if (mode==='delay') await new Promise(r=>{window.release=r})
      offset+=878
      const value=structuredClone(fixtures[lang][mode==='delay'||mode==='failure'?'example':mode])
      for(const cue of value.suggestions) cue.createdAt=Date.now()
      return {ok:true,value:{...value,...meta}}
    },
    async cancel(){window.calls.push('cancel')},
  }
  const ctx={
    locale:{register:(_,dict)=>{dictionary=dict[lang];return noop},bind:()=>t},
    remote:{$mount:async()=>{},nextCueSuggestions},sidebarRightTabs:{register:()=>noop},
    sidebarRight:{openTab:noop},get:name=>ctx[name],inject:(_,fn)=>fn(ctx),
    slots:{inject:(_,fn)=>fn(),register(slot,component){if(slot.name!=='settings.section.icon')slots.set(slot.id??slot.name,component);return noop}},
    effect:fn=>fn(),
  }
  window.__ModuleLoader__={load:({factory})=>factory(()=>window.React).apply(ctx)}
  window.mount=()=>{
    const h=React.createElement
    const props={sessionId,t,useProjection:()=>view,useInput:read=>read({draft:'',phase:'plain',queue:[],attachmentIds:[]}),
      useSession:read=>read({running:false,pendingSubmissions:[]}),
      inputActions:{captureInsertion:()=>({start:0,end:0,draftRev:1}),insertText:()=>true},
      useTabInfo:()=>({tab:{visible:true,navigation:{revision:1}}})}
    if (mode!=='read' && mode!=='seed') {
      const composer=ReactDOM.createRoot(document.querySelector('main'))
      ReactDOM.flushSync(()=>composer.render(h(React.Fragment,null,...['ghost','trigger','picker'].map(key=>
        h(slots.get('dsh-nextcue-'+key),{...props,key})))))
      if (!auto) document.querySelector('[data-nextcue-trigger]').click()
    }
    ReactDOM.createRoot(document.querySelector('aside')).render(h(slots.get('sidebar.right.pane.tab'),props))
    ReactDOM.createRoot(document.querySelector('section.settings')).render(h(slots.get('nextcue'),{t}))
  }
}

const html='<!DOCTYPE html><html><meta charset="utf-8"><style>'+
  '*{box-sizing:border-box}html{color-scheme:dark;--dsw-alias-bg-layer-1:#171719;--dsw-alias-bg-layer-2:#202025;'+
  '--dsw-alias-label-primary:#f0f0f2;--dsw-alias-label-secondary:#b4b5bc;--dsw-alias-border-l2:#34353a;'+
  '--dsw-alias-state-business-primary:#84afff;background:#171719;color:#eee;font:13px -apple-system,sans-serif}'+
  'body{margin:0}aside{height:100vh}section.settings{padding:12px}body:not(.settings)>section,body.settings>aside{display:none}'+
  '[data-composer-card],[data-nextcue-picker]{position:fixed!important;top:-3000px!important;width:450px;visibility:hidden}'+
  '</style><body><div data-composer-card><div data-composer-input contenteditable="true"></div><main></main></div>'+
  '<aside></aside><section class="settings"></section>'+
  [umd('react'),umd('react-dom'),'('+setup.toString()+')(...'+JSON.stringify([fixtures,generationRules,version])+')',
    client,'Promise.resolve().then(window.mount)']
    .map(s=>'<script>'+s.replaceAll('</script','<\\/script')+'</script>').join('\n')+'</body></html>'

let ctx,page
async function restart() {
  await ctx?.close()
  ctx=await chromium.launchPersistentContext(temp,{headless:true,offline:true,
    executablePath:process.env.NEXTCUE_CHROMIUM_PATH,viewport:{width:438,height:808}})
  await ctx.route('**/*',route=>{
    const u=new URL(route.request().url())
    if (u.origin==='https://nextcue.invalid' && u.pathname==='/') return route.fulfill({contentType:'text/html',body:html})
    return route.abort()
  })
  ctx.setDefaultTimeout(4500)
  page=await newPage()
}
async function newPage(){
  const p=await ctx.newPage()
  p.on('pageerror',e=>{report.errors.push(e.message);console.error(e.message)})
  return p
}
async function visit(session,mode='read',days=0,p=page,lang='zh',status=mode==='failure'?'error':'ready') {
  await p.goto('https://nextcue.invalid/?'+new URLSearchParams({session,mode,days,lang}))
  await p.waitForSelector('[data-nextcue-trace]')
  await p.waitForSelector('section.settings [data-archive-status='+status+']',{state:'attached'})
}
async function checkDB() {
  return page.evaluate(async ()=>{
    const db=await new Promise((res,rej)=>{const q=indexedDB.open('dsh-nextcue.trace.v1');q.onsuccess=()=>res(q.result);q.onerror=()=>rej(q.error)})
    try {
      const read=name=>new Promise((res,rej)=>{
        const q=db.transaction(name).objectStore(name).getAll()
        q.onsuccess=()=>res(q.result);q.onerror=()=>rej(q.error)
      })
      const [events,prompts,totals]=await Promise.all(['events','prompts','totals'].map(read))
      const sessions=Object.create(null)
      for (const {entry} of events) sessions[entry.sessionId]=(sessions[entry.sessionId]??0)+1
      const outputs=prompts.filter(record=>record.body.output).length
      const inEvents=events.some(e=>e.entry.sessionId==='filtered' && JSON.stringify(e).includes('复现并发'))
      return {sessions,outputs,inEvents,private:events.some(e=>'private' in e.entry.row),counts:[events.length,prompts.length,totals.length]}
    } finally {db.close()}
  })
}
async function count(session,n) {
  const end=Date.now()+5000
  while (Date.now()<end) {
    const c=(await checkDB()).sessions
    if ((c[session]??0)===n) return
    await page.waitForTimeout(25)
  }
  throw Error('Incomplete archive transaction '+session+' '+n)
}
const click=(selector,p=page)=>p.locator(selector).first().click()
const shot=name=>page.screenshot({path:join(out,name+'.png')})
const settings=(v,p=page)=>p.evaluate(show=>document.body.classList.toggle('settings',show),v)
const passed=msg=>{report.passed.push(msg);console.log(msg)}
const ledger=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('dsh-cue.ledger.v2')??'[]'))
const local=()=>page.evaluate(()=>JSON.stringify(localStorage))
const slot=(n,p=page)=>p.locator('[data-branch="'+n+'"]')
const turnTabs='.nt-ribbon [role=tab][data-trace-turn]'
const sessionArchive='aside [data-nextcue-settings-page] .nt-archive'
async function openArchive(){
  await click('aside [data-trace-settings]')
  await page.locator(sessionArchive).scrollIntoViewIfNeeded()
  await page.waitForSelector(sessionArchive+' [data-clear-session]')
  assert.equal(await page.locator('section.settings .nt-archive').count(),0)
  assert.equal(await page.locator('.nt-turns-page').isVisible(),false)
}
async function returnToTurns(empty=false){
  await click('aside [data-settings-back]')
  await page.waitForSelector('.nt-turns-page[role=tabpanel] '+(empty?'.nt-empty':'.nt-ribbon'))
  assert.equal(await page.locator('[data-home-tab=turns]').getAttribute('aria-selected'),'true')
  assert.equal(await page.locator(sessionArchive).count(),0)
}
async function clearSession(expectFailure=false){
  await click(sessionArchive+' [data-clear-session]')
  await click(sessionArchive+' [data-confirm-clear-session]')
  // The ledger can empty before IndexedDB commits. Wait for the per-session
  // action to return, independently of the global settings and the trace.
  await page.waitForSelector(sessionArchive+' [data-clear-session]')
  if (expectFailure) {
    await page.waitForSelector(sessionArchive+' [role=alert]')
    return
  }
  assert.equal(await page.locator(sessionArchive+' [role=alert]').count(),0)
  await returnToTurns(true)
}
async function checkLongSession(){
  const active=page.locator(turnTabs+'[aria-selected=true]')
  const selected=async turn=>{
    await page.waitForSelector(turnTabs+'[aria-selected=true][data-trace-turn="'+turn+'"]')
    assert.equal(await active.count(),1)
    assert.equal(await active.getAttribute('aria-setsize'),'2000')
    assert.ok(await page.locator(turnTabs).count()<=25)
    assert.equal(await active.evaluate(el=>{
      const tab=el.getBoundingClientRect(),rail=el.closest('[role=tablist]').getBoundingClientRect()
      return tab.left>=rail.left-1 && tab.right<=rail.right+1
    }),true,'The selected turn must be on screen')
  }
  await selected(1999)
  assert.deepEqual(await page.locator(turnTabs).evaluateAll(nodes=>nodes.slice(0,3).map(el=>+el.dataset.traceTurn)),[1999,2000,1998])
  await active.press('ArrowRight')
  await selected(2000)
  await active.press('End')
  await selected(1)
  await active.press('Home')
  await selected(1999)
  await click('[data-turn-jump]')
  const search=page.locator('[data-turn-search]')
  await search.waitFor()
  assert.ok(await page.locator('[data-turn-option]').count()<=20)
  await search.fill('1054')
  await page.waitForSelector('[data-turn-option="1054"]')
  await shot('turn-jump')
  await search.press('Enter')
  await selected(1054)
  assert.equal(await search.isVisible(),false)
  await shot('pinned-turn')
  await openArchive()
  await page.waitForSelector(sessionArchive+' [data-archive-usage] code[title="0 条事件 · 0 份 Prompt"]')
  await returnToTurns()
  await selected(1054)
  await click('.nt-latest')
  await selected(1999)
  assert.deepEqual(await page.evaluate(()=>window.calls),[])
  passed('2,000 turns use bounded tabs, request-time order, keyboard navigation, direct jump and follow-latest without RPC')
}
async function inspect(n,p=page){
  const lane=slot(n,p)
  await lane.waitFor()
  if (await lane.getAttribute('aria-expanded')!=='true') {
    await lane.click()
    if (await lane.getAttribute('aria-expanded')!=='true') await click('[data-output-inspect="'+n+'"]',p)
  }
  await p.waitForSelector('[data-branch-detail="'+n+'"]')
}
async function citation(p=page) {
  await inspect(2,p)
  await click('[data-branch-source="A2"]',p)
  await p.waitForSelector('mark[data-source-hit]')
  assert.match(await p.locator('mark[data-source-hit]').first().textContent(),/并发请求/)
  await p.waitForFunction(()=>document.querySelector('.nt-privacy')?.textContent.includes('本机归档'))
}

async function abortNextArchiveWrite() {
  await page.evaluate(()=>{
    const start=IDBDatabase.prototype.transaction
    IDBDatabase.prototype.transaction=function(...args) {
      const tx=start.apply(this,args)
      if (tx.mode==='readwrite' && this.name==='dsh-nextcue.trace.v1') {
        IDBDatabase.prototype.transaction=start
        queueMicrotask(()=>tx.abort())
      }
      return tx
    }
  })
}

async function checkUnavailableClear() {
  await visit('retry-all','filtered')
  await count('retry-all',6)
  await visit('retry-session','filtered')
  await count('retry-session',6)
  assert.deepEqual((await checkDB()).counts,[12,2,2])
  await restart()
  await page.addInitScript(()=>{
    const db=window.indexedDB
    Object.defineProperty(window,'indexedDB',{configurable:true,value:undefined})
    window.restoreDB=()=>{Object.defineProperty(window,'indexedDB',{value:db})}
  })
  await visit('retry-session','read',1,page,'zh','unavailable')
  await openArchive()
  await clearSession(true)
  assert.ok(!(await ledger()).some(row=>row.sessionId==='retry-session'))
  await page.evaluate(()=>window.restoreDB())
  assert.deepEqual((await checkDB()).counts,[12,2,2])
  await clearSession()
  await count('retry-session',0)
  assert.deepEqual((await checkDB()).counts,[6,1,1])
  passed('session retry remains reachable when the ledger is empty and IndexedDB was unavailable')

  const peer=await newPage()
  await visit('retry-all','read',1,peer)
  await inspect(2,peer)
  await peer.waitForSelector('[data-original="2"]')
  await visit('retry-all','read',1,page,'zh','unavailable')
  await settings(true)
  await click('section.settings [data-action="clear"]')
  await click('section.settings [data-action="confirm-clear"]')
  await page.locator('section.settings [role="alert"]').filter({hasText:'重试'}).waitFor()
  assert.equal(await page.locator('section.settings').getByText('已清除',{exact:true}).count(),0)
  await page.evaluate(()=>window.restoreDB())
  assert.deepEqual((await checkDB()).counts,[6,1,1])
  await click('section.settings [data-action="clear"]')
  await click('section.settings [data-action="confirm-clear"]')
  await page.locator('section.settings').getByText('已清除',{exact:true}).waitFor()
  await peer.waitForSelector('.nt-turns-page .nt-empty:visible')
  assert.deepEqual((await checkDB()).counts,[0,0,0])
  await restart()
  await visit('retry-all','read',2)
  await page.waitForSelector('.nt-turns-page .nt-empty:visible')
  assert.deepEqual((await checkDB()).counts,[0,0,0])
  assert.deepEqual(await ledger(),[])
  passed('missing IndexedDB reports incomplete removal, same-window retry clears blocked originals across restart')
}

const pref='dsh-nextcue.keep-traces.v1'
const off='section.settings [data-archive-toggle][aria-checked=false]'
const on='section.settings [data-archive-toggle][aria-checked=true]'
async function checkPreferenceRecovery() {
  await settings(true)
  await click(on)
  assert.equal(await page.evaluate(key=>localStorage.getItem(key),pref),'false')
  await restart()
  await page.addInitScript(key=>{
    const get=Storage.prototype.getItem
    Storage.prototype.getItem=function(k) {
      if (k===key) throw new Error('Simulated preference read failure')
      return get.call(this,k)
    }
    window.restoreRead=()=>{ Storage.prototype.getItem=get }
  },pref)
  await visit('unreadable','filtered')
  await inspect(2)
  assert.match(await slot(2).textContent(),/复现并发/)
  await settings(true)
  await page.waitForSelector('section.settings [data-archive-pref-error]')
  assert.equal(await page.locator(off).isDisabled(),true)
  await page.evaluate(()=>window.restoreRead())
  await click('section.settings [data-archive-retry]')
  await page.waitForSelector(off+':enabled')
  assert.equal(await page.locator('section.settings [data-archive-pref-error]').count(),0)
  assert.equal(await page.evaluate(key=>localStorage.getItem(key),pref),'false')
  assert.deepEqual((await checkDB()).counts,[0,0,0])
  await restart()
  await visit('unreadable','read',1)
  await inspect(2)
  assert.doesNotMatch(await page.locator('aside').textContent(),/复现并发/)
  assert.deepEqual((await checkDB()).counts,[0,0,0])
  passed('unreadable opt-out pauses capture, retry and restart preserve the choice without saving drafts')

  await settings(true)
  const peer=await newPage()
  await visit('peer','read',0,peer,'en')
  await click(off)
  await peer.waitForSelector(on,{state:'attached'})
  await page.evaluate(key=>localStorage.setItem(key,'{'),pref)
  await peer.waitForSelector('section.settings [data-archive-pref-error]',{state:'attached'})
  assert.equal(await peer.locator(off).isDisabled(),true)
  await visit('corrupt','filtered',0,peer,'en')
  await inspect(2,peer)
  await settings(true,peer)
  await peer.waitForSelector('section.settings [data-archive-pref-error]')
  assert.equal(await page.evaluate(key=>localStorage.getItem(key),pref),'{')
  await click('section.settings [data-archive-retry]',peer)
  await peer.waitForSelector(off+':enabled')
  await page.waitForSelector(off+':enabled')
  assert.equal(await page.evaluate(key=>localStorage.getItem(key),pref),'false')
  assert.equal(await peer.locator('section.settings [data-archive-pref-error]').count(),0)
  await click(off)
  await peer.waitForSelector(on)
  await peer.close()
  assert.deepEqual((await checkDB()).counts,[0,0,0])
  passed('malformed preference pauses peer capture, explicit changes sync across windows without backfill')
}

try {
  await restart()
  await visit('first-run','filtered')
  await inspect(2)
  assert.match(await slot(2).textContent(),/复现并发/)
  await settings(true)
  assert.equal(await page.evaluate(key=>localStorage.getItem(key),pref),null)
  assert.deepEqual((await checkDB()).counts,[0,0,0])
  await click(off)
  assert.equal(await page.evaluate(key=>localStorage.getItem(key),pref),'true')
  passed('new profiles can inspect a live draft without persisting any traces before opt-in')
  await visit('ledger','seed')
  assert.equal((await ledger()).length,2000)
  await checkLongSession()
  assert.deepEqual((await checkDB()).counts,[0,0,0])
  passed('browsing the rolling ledger leaves the archive empty')
  await visit('manual','example')
  await page.waitForSelector('[data-branch="3"]')
  await page.locator('[role="option"]').nth(1).evaluate(el=>el.click())
  await count('manual',8)
  assert.doesNotMatch(await local(),/登录超时|接口的最小|先别改接口/)
  await citation()
  assert.deepEqual(await page.evaluate(()=>window.calls),['start','poll'])
  passed('prompt, 3 original suggestions and insertion recorded separately from runtime ledger')
  await visit('automatic','alternative')
  await count('automatic',4)
  await inspect(2)
  assert.match(await page.locator('[data-original="2"]').textContent(),/复现并发/)
  await page.evaluate(()=>window.advance(31*86400000))
  await openArchive()
  await page.waitForSelector(sessionArchive+' [data-archive-usage] code[title="4 条事件 · 1 份 Prompt"]')
  await returnToTurns()
  await page.waitForSelector('[data-original="2"]')
  assert.match(await slot(2).textContent(),/复现并发/)
  await visit('silent','silent')
  await count('silent',4)
  await visit('filtered','filtered')
  await count('filtered',6)
  const saved=await checkDB()
  assert.deepEqual(saved.counts,[22,4,4])
  assert.equal(saved.outputs,4)
  assert.equal(saved.inEvents,false)
  assert.equal(saved.private,false)
  assert.doesNotMatch(await local(),/稳定复现|先别改接口|alternatives|first\[2\]/)
  passed('automatic alternatives, abstention and filtered branches')
  await page.evaluate(()=>localStorage.setItem('dsh-cue.ledger.v2','[]'))
  await restart()
  await visit('manual','read',31)
  assert.deepEqual(await ledger(),[])
  await page.waitForSelector('[data-passage=U2]')
  assert.match(await page.locator('[data-passage=U2]').textContent(),/先别改接口/)
  assert.match(await page.locator('[data-evidence=quote]').textContent(),/只在并发请求/)
  await click('[data-passage=A2]')
  await page.waitForSelector('mark[data-source-hit]')
  assert.equal(await page.locator('mark[data-source-hit]').textContent(),'登录超时只在并发请求时出现')
  await click('[data-close-prompt]')
  assert.deepEqual(await page.evaluate(()=>window.calls),[])
  passed('main path restores real request excerpts and locates exact citations after restart')
  await citation()
  await shot('saved-prompt')
  await click('[data-close-prompt]')
  await page.waitForSelector('[data-follow-event="1"]')
  await page.waitForSelector(turnTabs+'[aria-selected=true][data-trace-turn="6"]')
  assert.match(await page.locator('[data-follow-event="1"]').textContent(),/已填入/)
  const inserted=await page.locator('[data-original="2"]').textContent()
  assert.match(inserted,/稳定复现/)
  assert.doesNotMatch(inserted,/最小修复/)
  assert.equal(await page.locator('[data-output-branch="2"] bdi').textContent(),inserted)
  await shot('inserted-draft')
  await click('[data-follow-event="1"]')
  await page.waitForSelector('[data-scene=action] [data-return-path="2"]')
  await click('[data-return-path="2"]')
  await page.waitForSelector('[data-original="2"]')
  passed('the insertion event links back to the saved second draft')
  await openArchive()
  assert.deepEqual(await page.evaluate(()=>window.calls),[])
  await page.waitForSelector(sessionArchive+' [data-archive-usage] code[title="8 条事件 · 1 份 Prompt"]')
  await shot('session-archive')
  passed('browser restart, ledger rollover, 31-day clock advance, session counts and source link without RPC')
  await click(sessionArchive+' [data-clear-session]')
  await shot('session-confirm')
  await click(sessionArchive+' [data-cancel-clear-session]')
  await returnToTurns()
  assert.equal(await page.locator('[data-original="2"]').textContent(),inserted)
  await settings(true)
  await shot('archive-settings')
  for (const width of [285,320,390,438,564,960]) {
    await page.setViewportSize({width,height:830})
    assert.equal(await page.evaluate(()=>document.querySelector('section.settings').scrollWidth<=innerWidth+1),true)
  }
  await settings(false)
  await page.setViewportSize({width:438,height:808})
  const peer=await newPage()
  await visit('manual','read',31,peer)
  await citation(peer)
  await citation()
  const beforePromptClear=(await checkDB()).counts
  await abortNextArchiveWrite()
  await click('[data-prompt-clear]')
  await page.waitForSelector('.nt-privacy [role=alert]')
  assert.deepEqual((await checkDB()).counts,beforePromptClear)
  assert.ok(await peer.locator('[data-branch-source]').count())
  passed('aborted prompt deletion keeps the original and offers retry without clearing the other window')
  await click('[data-prompt-clear]')
  await peer.waitForSelector('[data-branch-source]',{state:'detached'})
  for (const tab of [page,peer]) assert.equal(await tab.locator('[data-raw-preview],[data-generated],[data-review]').count(),0)
  assert.equal(await peer.locator('[data-passage],[data-frame-source],[data-selected-source],[data-evidence]').count(),0)
  assert.equal(await page.locator('[data-passage],[data-frame-source],[data-selected-source],[data-evidence]').count(),0)
  assert.doesNotMatch(await peer.locator('aside').textContent(),/先别改接口|登录超时只在并发请求时出现/)
  assert.match(await slot(2,peer).textContent(),/稳定复现/)
  await visit('manual','read',31)
  await inspect(2)
  assert.equal(await page.locator('[data-branch-source]').count(),0)
  assert.match(await slot(2).textContent(),/稳定复现/)
  passed('clear one prompt and citations across windows while retaining displayed text')
  await visit('automatic','read',31)
  await inspect(2)
  await page.waitForSelector('[data-original="2"]')
  assert.match(await slot(2).textContent(),/复现并发/)
  assert.match(await page.locator('[data-original="2"]').textContent(),/复现并发/)
  assert.equal(await page.locator('[data-branch-feedback]').count(),0)
  assert.deepEqual(await page.evaluate(()=>window.calls),[])
  passed('restored alternative is trace-only and is not an impression')
  await visit('silent','read',31)
  await click('[data-trace-tools]')
  await click('[data-request-diagnostics] > summary')
  await click('[data-stage=prompt]')
  await click('[data-request-prompt]')
  await page.waitForSelector('.nt-privacy')
  assert.equal(await page.locator('[data-branch]').count(),0)
  await visit('filtered','read',31)
  await slot(2).waitFor()
  const winner=page.locator('[data-result-kind=primary][data-output-branch="1"]')
  await winner.locator('bdi').waitFor()
  assert.match(await winner.textContent(),/最小修复/)
  assert.doesNotMatch(await winner.textContent(),/拦截|置信度|复现并发/)
  await shot('restored-primary')
  await inspect(2)
  await page.waitForSelector('[data-original="2"]')
  const blocked=await page.locator('[data-original="2"]').textContent()
  assert.match(blocked,/复现并发/)
  assert.doesNotMatch(blocked,/最小修复/)
  assert.equal(await page.locator('[data-result-kind=preview][data-output-branch="2"] bdi').textContent(),blocked)
  await shot('restored-blocked')
  passed('blocked branch previews its own original without borrowing the winner')
  assert.match(await slot(2).textContent(),/48.*低于门槛.*复现并发.*拦截/)
  assert.equal(await slot(2).locator('.nt-score-ring').getAttribute('data-score'),'0.48')
  assert.deepEqual(await page.locator('[data-verdict=threshold] .nt-score-scale code').allTextContents(),['48','60'])
  assert.equal(await page.locator('[data-verdict=threshold] .nt-score-scale').getAttribute('title'),'0.48 < 0.60')
  assert.equal(await page.locator('[data-verdict=threshold]').count(),1)
  assert.equal(await page.locator('[data-check=score],[data-branch-feedback]').count(),0)
  await click('.nt-raw-return summary')
  const exact=fixtures.zh.filtered.promptTrace.output.text
  assert.equal(await page.locator('[data-raw-output]').textContent(),exact)
  assert.equal(JSON.parse(await page.locator('[data-raw-output] mark').textContent()),JSON.parse(exact).alternatives[0][2])
  await click('[data-branch-source=A2]')
  await page.waitForSelector('mark[data-source-hit]')
  assert.equal(await page.locator('mark[data-source-hit]').textContent(),'登录超时只在并发请求时出现')
  assert.deepEqual(await page.evaluate(()=>window.calls),[])
  passed('31-day restart restored blocked original, threshold verdict, exact raw return and verified source')
  const blockedPeer=await newPage()
  await visit('filtered','read',31,blockedPeer)
  await inspect(2,blockedPeer)
  await blockedPeer.waitForSelector('[data-original="2"]')
  await click('[data-prompt-clear]')
  await blockedPeer.waitForSelector('[data-original="2"]',{state:'detached'})
  for (const tab of [page,blockedPeer]) {
    assert.doesNotMatch(await tab.locator('aside').textContent(),/复现并发/)
    assert.equal(await tab.locator('[data-raw-preview],[data-raw-output]').count(),0)
  }
  await blockedPeer.close()
  await visit('filtered','read',32)
  await inspect(2)
  assert.doesNotMatch(await page.locator('aside').textContent(),/复现并发/)
  assert.match(await page.locator('[data-branch-detail]').textContent(),/未保留候选原文/)
  passed('clearing the request removes raw and blocked drafts across windows, preserving metadata')
  await visit('manual','read',31)
  await openArchive()
  // Abort the real deletion transaction after its requests have been queued.
  // No window should report a committed removal until the retry succeeds.
  const beforeAbort=(await checkDB()).counts
  await abortNextArchiveWrite()
  await clearSession(true)
  assert.deepEqual((await checkDB()).counts,beforeAbort)
  assert.match(await slot(2,peer).textContent(),/稳定复现/)
  passed('aborted session deletion reports failure and preserves stored records in the other window')
  await clearSession()
  await peer.waitForSelector('.nt-turns-page .nt-empty:visible')
  await peer.close()
  await count('manual',0)
  assert.equal((await checkDB()).counts[0],14)
  passed('session removal is cross-window and preserves unrelated traces')
  await settings(true)
  await click('section.settings [data-archive-toggle]')
  await visit('paused','example')
  await inspect(2)
  assert.match(await slot(2).textContent(),/稳定复现/)
  await settings(true)
  await click('section.settings [data-archive-toggle]')
  await visit('paused','read',31)
  await inspect(2)
  assert.doesNotMatch(await slot(2).textContent(),/稳定复现/)
  await count('paused',0)
  passed('paused capture does not backfill text or events when re-enabled')
  await visit('spent','alternative')
  await count('spent',4)
  await page.evaluate(key=>localStorage.removeItem(key),pref)
  await visit('spent','read')
  await page.waitForSelector(off,{state:'attached'})
  await inspect(2)
  assert.match(await page.locator('[data-original="2"]').textContent(),/复现并发/)
  await openArchive()
  await clearSession()
  await count('spent',0)
  await settings(true)
  await click(off)
  passed('profiles without a saved preference can still read and clear existing traces')
  assert.equal((await ledger()).filter(r=>r.sessionId==='spent').length,0)
  assert.ok((await ledger()).some(r=>r.sessionId==='paused'))
  const carry=await page.evaluate(()=>JSON.parse(localStorage.getItem('dsh-nextcue.budget-carry.v1')))
  assert.deepEqual(carry,[{event:'model-call',trigger:'auto',ts:carry[0].ts,estimatedTokens:1236}])
  passed('only anonymous automatic usage survives clearing an active session')
  await visit('pending','delay')
  await page.waitForFunction(()=>!!window.release)
  await openArchive()
  await clearSession()
  await page.evaluate(()=>window.release())
  await page.waitForTimeout(125)
  await count('pending',0)
  assert.equal((await ledger()).filter(r=>r.sessionId==='pending').length,0)
  assert.equal(await page.locator('[data-nextcue-picker]').count(),0)
  passed('session clear cancels pending delivery and rejects late writes')
  await page.clock.install()
  await visit('failure','failure')
  await inspect(2)
  await click('[data-branch-source="A2"]')
  assert.match(await page.locator('.nt-privacy').textContent(),/15 分钟/)
  await page.clock.fastForward(16*60_000)
  await page.waitForSelector('.nt-privacy',{state:'detached'})
  assert.equal(await page.locator('[data-raw-preview],[data-generated],[data-review]').count(),0)
  assert.equal(await page.locator('[data-passage],[data-evidence],[data-selected-source]').count(),0)
  assert.doesNotMatch(await slot(2).textContent(),/稳定复现/)
  passed('storage failure reports degraded state and keeps short-lived fallback')
  await visit('filtered','read',31)
  await settings(true)
  await click('section.settings [data-action="clear"]')
  await click('section.settings [data-action="confirm-clear"]')
  await page.locator('section.settings').getByText('已清除',{exact:true}).waitFor()
  assert.deepEqual((await checkDB()).counts,[0,0,0])
  assert.deepEqual(await ledger(),[])
  assert.equal(await page.evaluate(()=>localStorage.getItem('dsh-nextcue.budget-carry.v1')),null)
  await restart()
  await visit('manual','read',32)
  await page.waitForSelector('.nt-turns-page .nt-empty:visible')
  assert.deepEqual((await checkDB()).counts,[0,0,0])
  passed('clear all records remains effective after a second full restart')
  await checkUnavailableClear()
  await checkPreferenceRecovery()
  await visit('sources','sources')
  await count('sources',6)
  assert.deepEqual((await checkDB()).counts,[6,1,1])
  await page.evaluate(()=>localStorage.setItem('dsh-cue.memory.v1',JSON.stringify([{intent:'explain-result'}])))
  await restart()
  await visit('sources','read',31)
  await click('[data-trace-tools]')
  await click('[data-request-diagnostics] > summary')
  await click('[data-source-status=memory]')
  await page.waitForSelector('[data-context-memory="3"] [data-intent-count="2"]')
  await page.waitForSelector('[data-layer=personal][aria-expanded=true] + [data-source-layer=personal]')
  assert.equal(await page.locator('[data-context-profile=absent]').count(),1)
  const layers=await page.locator('[data-layer]').evaluateAll(items=>items.map(item=>Number(item.dataset.tokens)))
  assert.equal(layers.length,8)
  const {inputTokens,cacheReadTokens,cacheWriteTokens}=fixtures.zh.sources.usage
  const total=inputTokens+cacheReadTokens+cacheWriteTokens
  assert.equal(layers.reduce((sum,n)=>sum+n,0),total)
  assert.equal(await page.locator('[data-input-tokens]').getAttribute('data-input-tokens'),String(total))
  assert.equal(await page.locator('[data-context-tokens]').getAttribute('data-context-tokens'),String(total))
  assert.equal(await page.locator('[data-context-tokens]').getAttribute('data-estimated'),'false')
  assert.equal(await page.locator('[data-omitted]').getAttribute('data-omitted'),'0')
  await click('[data-layer=history]')
  await page.waitForSelector('[data-layer=history][aria-expanded=true] + [data-source-layer=history]')
  assert.equal(await page.locator('[data-history-sent="4"] [data-history-cited="1"]').isVisible(),true)
  assert.equal(await page.locator('[data-memory-locate]').isVisible(),false)
  const original=page.locator('[data-origin=U1] [data-role-full=user]')
  await original.waitFor()
  assert.match(await original.textContent(),/监控指标清单/)
  await click('[data-origin=U1] [data-role-preview=user]')
  assert.equal(await original.isVisible(),false)
  await click('[data-origin=U1] [data-role-preview=user]')
  await original.waitFor()
  assert.match(await original.textContent(),/监控指标清单/)
  await click('[data-layer=personal]')
  assert.equal(await original.isVisible(),false)
  await page.waitForSelector('[data-layer=personal][aria-expanded=true] + [data-source-layer=personal]')
  passed('restart preserves original inputs, expanded messages and the recorded input token total')
  await click('[data-memory-locate]')
  await click('[data-reader-mode]')
  assert.equal(await page.locator('pre mark').textContent(),'"priorAcceptedIntents":["verify-result","compare-options","verify-result"]')
  assert.deepEqual(await page.evaluate(()=>window.calls),[])
  passed('source map follows the original request after restart and a memory change, without a new request')
  await visit('custom','rules')
  await page.waitForSelector('[data-passage]')
  await settings(true)
  await click('section.settings [data-rules-clear]')
  await click('section.settings [data-rules-save]')
  assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('dsh-cue.settings.v1')).generationRules),undefined)
  assert.ok(!JSON.stringify(await ledger()).includes('建议只写一句话'))
  await restart()
  await visit('custom','read',31)
  await page.setViewportSize({width:960,height:800})
  await click('[data-stage=input]')
  await click('[data-layer=rules]')
  assert.equal(await page.locator('[data-role-full=custom]').textContent(),generationRules)
  await shot('rules-history')
  await click('[data-input-locate=GenerationRules]')
  await page.waitForSelector('[data-reader-role=custom][data-reader-target]')
  await shot('rules-location')
  await click('[data-reader-mode]')
  assert.equal(await page.locator('pre[data-prompt-message="0"] mark').textContent(),generationRules)
  assert.deepEqual(await page.locator('pre[data-prompt-message]').allTextContents(),
    fixtures.zh.rules.promptTrace.messages.map(m=>m.content[0].text))
  assert.deepEqual(await page.evaluate(()=>window.calls),[])
  passed('original system rules and native dialogue survive a settings reset and restart without a new request')
  assert.deepEqual(report.errors,[])
  report.ok=true
} catch(err) {
  report.ok=false
  if(page&&!page.isClosed()){
    console.error(await page.evaluate(()=>({url:location.search,archive:document.querySelector('section.settings [data-archive-status]')?.dataset.archiveStatus,calls:window.calls,events:JSON.parse(localStorage.getItem('dsh-cue.ledger.v2')||'[]').slice(-10).map(e=>e.event)})).catch(()=>{}))
    await shot('archive-check-failure').catch(()=>{})
    console.error((await page.locator('body').innerText({timeout:1000}).catch(()=>'' )).slice(0,600))
  }
  throw err
} finally {
  await ctx?.close()
  rmSync(temp,{recursive:true,force:true})
  writeFileSync(join(out,'archive-check.json'),JSON.stringify(report,null,2)+'\n')
}
