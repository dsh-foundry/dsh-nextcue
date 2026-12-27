// Self-contained synthetic records for the shipped sidebar. No existing storage,
// session, prompts or provider are used, even when opened in a regular browser.
export function initPreview(fixtures,sampleFeedback) {
  const params = new URLSearchParams(location.search)
  const lang = params.get('lang') === 'en' ? 'en' : 'zh'
  const tr = (zh,en) => lang==='zh' ? zh : en
  const theme = params.get('theme') === 'light' ? 'light' : 'dark'
  const scenario = params.get('case') || 'branches'
  const automatic = ['alternative','ranked','wait','resume','scoped'].includes(scenario)
  const record = fixtures[lang][scenario==='branches' || scenario==='journey' ? 'example' : scenario]
  const page = document.documentElement
  page.lang = lang
  page.dataset.theme = theme
  if (params.has('bare')) page.dataset.bare = ''
  const form = document.querySelector('form')
  for (const name of ['lang','case','theme','width']) {
    const control = form.elements[name]
    if (params.has(name)) control.value = params.get(name)
  }
  if (lang==='en') {
    form.querySelector('span').textContent = form.querySelector('span').textContent.replace('离线示例','Offline sample')
    const names = ['Decision paths','Follow feedback','Validation filter','Multiple responses','Automatic alternative','Personalization','Abstention','Retracted stream','Long suggestion','Local wait','Primary blocked','Old records','Repeated displays','Drafts & sources','History & retries','Empty session','Changed year','Resume after aside','Current step only','Different citations','Failing tests','Task only','Conflicting reply','Missing example','Citation after blank lines','History, memory & profile','Sidebar','Wide','Dark','Light']
    form.querySelectorAll('option').forEach((option,i)=>{ if (names[i]) option.textContent = names[i] })
  }
  page.style.setProperty('--width',params.get('width') === 'wide' ? '960px' : '438px')
  form.addEventListener('change',()=>form.requestSubmit())

  const slots = new Map(), memory = new Map()
  // Keep the offline demo in memory, separate from real trace history.
  Object.defineProperty(window,'indexedDB',{value:undefined})
  Object.defineProperty(window,'localStorage',{value:{
    getItem:key=>memory.get(key)??null, setItem:(key,value)=>memory.set(key,String(value)),
    removeItem:key=>memory.delete(key), clear:()=>memory.clear(),
  }})
  const sessionId = 'sample'
  const rows = []
  const mode = { automatic:false,firstOnly:false,foreground:true,inputBusy:false,running:false,fatigued:false,ready:true }
  const summary = { userTurns:2,assistantTurns:2,taskItems:1,toolResults:2,restrictions:1,preferences:0,
    truncated:false,lengthPolicy:'standard',lengthSignal:'default',draftLanguage:lang }
  function addTurn(turn,outcome,manual,attempt=1) {
    const stamp = new Date(2026,11,21,15,8+turn,2).getTime() + 4000*attempt
    const trigger = manual ? 'manual' : 'auto'
    const id = turn + '-' + attempt
    const base = { turn,sessionId,opportunityId:sessionId+':'+turn,turnKey:sessionId+':turn:'+turn,trigger }
    const slateId = 'choices'+id, attemptId = 'request'+id
    const add = (event,n,data={}) => rows.push({ ...base,ts:stamp+n,event,...data })
    if (attempt===1) add('opportunity',-20,{trigger:'auto',endedAt:stamp-60,posture:'idle-after-answer',
      modelEligible:true,eligible:true,conditions:{...mode,automatic:!manual,inputBusy:outcome==='skip'},
      ...(manual ? {gateReason:'manual-only'} : outcome==='skip' ? {gateReason:'draft'} : {})})
    if (outcome === 'skip') return
    if (manual) add('manual-request',0,{slateId,clickState:attempt===1?'new':'retry'})
    add('model-attempt',2,{attemptId,contextMode:'compact',estimatedTokens:14000})
    const valid = outcome === 'accepted'
    const usage = { inputTokens:valid ? 804:928,cacheReadTokens:valid?248:425,cacheWriteTokens:0,outputTokens:valid?53:31 }
    const duration = valid ? 1062 : outcome==='invalid' ? 1690 : 797
    add('model-call',duration,{
      attemptId,requestId:'response'+id,modelOutcome:outcome,assessment:valid||outcome==='invalid'?'open':'complete',
      actionScope:'text',modelLatencyMs:duration-11,prepareMs:7,firstTextMs:valid?536:776,
      validatedCount:valid?2:0,inputSummary:summary,contextMode:'compact',usage,rejections:{},
      ...(valid ? {firstCandidateMs:828,selection:manual?'original':'reordered'} : {}),
      ...(outcome==='invalid' ? {rejections:{evidence:1,repeat:1},evidenceIssue:'current'} : {}),
    })
    if (!valid) return
    const entry = {candidateId:'draft'+id,exposureId:'view'+id,slateId,position:0,intent:'continue-task'}
    add('impression',duration+16,{...entry,attemptId,delivery:'live',draftChars:48,validatedRank:manual?1:2,matchedRole:'assistant',
      ...(manual?{}:{turnDisplayMs:duration+76,firstDisplayMs:duration+14})})
    if (scenario==='reuse') {
      // One candidate displayed twice. Only the second display led to an edit.
      const picker = {attemptId,slateId:'reused',trigger:'manual'}
      const repeat = {...entry,...picker,exposureId:'chosen-again',position:1}
      add('manual-request',duration+320,{...picker,clickState:'ready'})
      add('impression',duration+348,{...picker,exposureId:'new',position:0,candidateId:'alternative',
        intent:'verify-result',validatedRank:1,delivery:'reuse',draftChars:26})
      add('impression',duration+349,{...repeat,validatedRank:2,delivery:'reuse',draftChars:48,matchedRole:'assistant'})
      add('accept',duration+733,repeat)
      add('edit',duration+1049,repeat)
      add('send',duration+2164,{...repeat,edited:true})
      return
    }
    add('accept',duration+733,entry)
    add('edit',duration+1049,entry)
    if (scenario!=='compact') add('send',duration+2164,{...entry,edited:true})
  }
  if (scenario==='reuse') addTurn(1,'accepted',false)
  else if (scenario!=='empty') {
    addTurn(1,'accepted',false)
    addTurn(2,'abstained',true)
    if (scenario!=='compact') {
      addTurn(3,'skip',false)
      addTurn(4,'invalid',true)
      addTurn(4,'accepted',true,2)
      addTurn(5,'invalid',false)
    }
  }
  if (scenario==='ranked') rows.push(...sampleFeedback('verify-result','send',new Date(2026,11,21,15,14,6).getTime()))
  localStorage.setItem('dsh-cue.settings.v1',JSON.stringify({modelAuto:automatic,modelFirstOnly:false}))
  if (scenario==='sources') localStorage.setItem('dsh-cue.memory.v1',JSON.stringify(
    ['verify-result','compare-options','verify-result'].map(intent=>({intent}))))
  localStorage.setItem('dsh-cue.ledger.v2',JSON.stringify(rows))
  const turn = 6
  const view = {sessionId,turn,opportunityId:sessionId+':'+turn,lang,open:false,hardSilence:false,modelEligible:true,posture:'idle-after-answer'}
  const calls = []
  const realTime = Date.now
  let offset = new Date(2026,11,21,15,14,6).getTime() - realTime()
  Date.now = () => realTime() + offset
  const mock = {requestId:'example',turn,opportunityId:view.opportunityId}
  const nextCueSuggestions = {
    async start(){ calls.push('start');return {ok:true,value:{...mock,supportsWait:true}} },
    async poll(){
      calls.push('poll')
      offset += scenario==='wait'?3:887
      const value = structuredClone(record)
      for (const cue of value.suggestions) cue.createdAt=Date.now()
      return {ok:true,value}
    },
    async cancel(){ calls.push('cancel') },
  }
  const noop = ()=>{}
  const t = key=>key==='meta.lang'?lang:key
  const ctx = {locale:{register:()=>noop,bind:()=>t},remote:{$mount:async()=>{},nextCueSuggestions},
    sidebarRightTabs:{register:()=>noop},sidebarRight:{openTab:noop},get:name=>ctx[name],inject:(_,fn)=>fn(ctx),
    slots:{inject:(_,fn)=>fn(),register(slot,component){slots.set(slot.id??slot.name,component);return noop}},
    effect:fn=>fn()}
  window.__ModuleLoader__={load:({factory})=>factory(()=>window.React).apply(ctx)}
  window.runPreview = () => {
    const props = {sessionId,t,useProjection:()=>view,useInput:read=>read({draft:'',phase:'plain',queue:[],attachmentIds:[]}),
      useSession:read=>read({running:false,pendingSubmissions:[]}),inputActions:{captureInsertion:()=>({start:0,end:0,draftRev:1}),insertText:()=>true},
      useTabInfo:()=>({tab:{visible:true,navigation:{revision:1}}})}
    const h = React.createElement
    if (record) {
      const composer = ReactDOM.createRoot(document.querySelector('main'))
      ReactDOM.flushSync(()=>composer.render(h(React.Fragment,null,...['ghost','trigger','picker'].map(key =>
        h(slots.get('dsh-nextcue-'+key),{...props,key})))))
      if (!automatic) document.querySelector('[data-nextcue-trigger]').click()
    }
    const root = ReactDOM.createRoot(document.querySelector('aside'))
    root.render(h(slots.get('sidebar.right.pane.tab'),props))
    window.previewCalls = calls
    if (scenario==='journey') {
      // Select the second real picker item against a simulated composer.
      // Add an edit and send to this synthetic view only, keyed by exposure.
      const play = ()=>{
        const choice = document.querySelectorAll('[role=option]')[1]
        if (!choice) return
        observer.disconnect()
        offset+=651
        choice.click()
        const key='dsh-cue.ledger.v2'
        const records=JSON.parse(localStorage.getItem(key))
        const accepted=records.findLast(row=>row.turn===turn&&row.event==='accept')
        if (!accepted) throw Error('Missing simulated insertion')
        records.push({...accepted,event:'edit',ts:accepted.ts+336},
          {...accepted,event:'send',edited:true,ts:accepted.ts+1275})
        const newValue=JSON.stringify(records)
        localStorage.setItem(key,newValue)
        window.dispatchEvent(new StorageEvent('storage',{key,newValue}))
      }
      const observer=new MutationObserver(play)
      observer.observe(document.body,{childList:true,subtree:true})
      play()
    }
  }
}
