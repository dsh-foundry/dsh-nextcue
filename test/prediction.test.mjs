import test from 'node:test'
import assert from 'node:assert/strict'
import { createSuggestionService } from '../lib/host/index.js'

const nextTick = () => new Promise(resolve => setImmediate(resolve))
const text = value => [{type:'text', text:value}]
const user = '帮我先写一句开场白，下一轮再想三个手写海报的短标题。'
const history = [{role:'user',content:text(user)}, {role:'assistant',content:text('带上种子来交换一个新春天。')}]
const draft = '请给三个适合手写海报的短标题，保留  两个空格。'
const delta = value => ({type:'text-delta',text:value})
const candidate = (value=draft, anchor='三个手写海报') =>
  delta(JSON.stringify({text:value,confidence:0.87,basis:'unfulfilled',anchor})+'\n')
const stop = {type:'finish',reason:{kind:'stop'}}

async function start(stream, options={}) {
  const messages = options.messages ?? history
  const session = { id:'demo', header:{}, deriveMessages:()=>messages, requestContext:()=>({provider:'fixture',model:'offline'}) }
  const state = { view: {turn:2,lang:'zh',opportunityId:'final',modelEligible:true,open:false,cacheReadTokens:123}, ...options.state }
  const calls = []
  const ctx = { agents:{get:()=>({session})}, llm:{stream(request){calls.push(request);return stream(request)}}, get(k){return this[k]} }
  const service = createSuggestionService(ctx,{stateOf:()=>state})
  const result = await service.start('demo',options.memory ?? [],{trigger:options.trigger ?? 'auto',contextMode:options.contextMode})
  await nextTick()
  return {calls,state,result,poll:()=>service.poll('demo',result.requestId)}
}

test('the RPC withholds even a valid draft until a successful terminal result',async()=>{
  const gate=Promise.withResolvers()
  const {poll} = await start(async function*() {
    yield candidate()
    await gate.promise
    yield stop
  })
  const staged = await poll()
  assert.equal(staged.done,false)
  assert.deepEqual(staged.suggestions,[])
  gate.resolve()
  await nextTick()
  const final=await poll()
  assert.equal(final.outcome,'accepted')
  assert.equal(final.suggestions[0].text.zh,draft)
  assert.equal(final.suggestions[0].insert.zh,draft)
})

test('incomplete streams, invalid trailing data and late failure revoke all prior candidates',async()=>{
  for (const ending of ['truncated','malformed','throw','error','max-tokens','aborted','tool-calls','after-stop']) {
    const {poll} = await start(async function*() {
      yield candidate()
      if (ending==='truncated') return
      if (ending==='throw') throw new Error('provider lost')
      if (ending==='malformed') { yield delta('{"text":'); yield stop; return }
      if (ending==='after-stop') { yield stop; yield candidate(); return }
      yield {type:'finish',reason:{kind:ending}}
    })
    const result = await poll()
    assert.ok(['error','invalid'].includes(result.outcome),ending)
    assert.deepEqual(result.suggestions,[],ending)
  }
})

test('late model abstention wins over valid earlier candidates on either path',async()=>{
  for (const trigger of ['auto','manual']) {
    const {poll} = await start(async function*() {
      yield candidate()
      yield delta('{"silent":true}')
      yield stop
    },{trigger})
    const result = await poll()
    assert.equal(result.outcome,'abstained')
    assert.deepEqual(result.suggestions,[])
  }
})

test('partial usage snapshots preserve prior counters without adding repeated totals', async () => {
  const { poll } = await start(async function*() {
    yield { type: 'usage', usage: { inputTokens: 180, cacheReadTokens: 80 } }
    yield candidate()
    yield { type: 'usage', usage: { inputTokens: 180, outputTokens: 10 } }
    yield { type: 'usage', usage: { inputTokens: null, cacheReadTokens: -1, outputTokens: '22' } }
    yield stop
  })
  const result = await poll()
  assert.equal(result.outcome, 'accepted')
  assert.deepEqual(result.usage, { inputTokens: 180, cacheReadTokens: 80, cacheWriteTokens: 0, outputTokens: 22 })
})

test('timeout aborts a stalled provider and hides any complete first frame',async t=>{
  t.mock.timers.enable({apis:['setTimeout']})
  const {poll,calls} = await start(async function*(request) {
    yield candidate()
    await new Promise(resolve=>request.signal.addEventListener('abort',resolve,{once:true}))
    yield stop
  })
  t.mock.timers.tick(10001)
  await nextTick()
  const result = await poll()
  assert.ok(calls[0].signal.aborted)
  assert.equal(result.outcome,'timeout')
  assert.deepEqual(result.suggestions,[])
})

test('unapproved assent, invisible controls and multiline messages are rejected, never edited into a valid candidate',async()=>{
  for (const line of ['开场白可以，'+draft,'我同意。'+draft,'/执行 '+draft,' '+draft,draft+'\n下一步',draft+'\u202e']) {
    const {poll} = await start(async function*(){yield candidate(line);yield stop})
    const result=await poll()
    assert.equal(result.outcome,'invalid')
    assert.deepEqual(result.suggestions,[])
  }
})

test('input carries real task and tool facts but never local hints or hidden transcript data',async()=>{
  const messages=[
    {role:'system',content:text('PRIVATE SYSTEM')},
    {role:'user',source:{kind:'automation'},content:text('PRIVATE AUTOMATION')},
    history[0],
    {role:'tool',content:text('PRIVATE OUTPUT')},
    {role:'assistant',content:[{type:'reasoning',text:'PRIVATE THOUGHT'},...history[1].content]},
  ]
  const {calls,poll}=await start(async function*(){yield candidate();yield stop},{
    messages,
    memory:[{intent:'draft-plan',label:'PRIVATE PRIOR DRAFT'},{intent:'PRIVATE LABEL'}],
    state:{goal:{objective:'种子交换',phase:'active'},todos:[{content:'写海报',status:'pending'}],
      toolResults:1,testsRan:true,testsPassed:false,testFailures:2,planActive:true,
      failure:{category:'test',exitCode:7,stderr:'PRIVATE STDERR'},userIntent:{noTools:true}},
  })
  assert.equal((await poll()).outcome,'accepted')
  assert.equal(calls.length,1)
  assert.deepEqual(calls[0].tools,[])
  const prompt=calls[0].messages[0].content[0].text
  assert.equal(calls[0].messages.length,1)
  assert.doesNotMatch(prompt,/PRIVATE|localHint|pendingAction|intentCandidates/)
  for(const fact of [user,'新春天','种子交换','写海报','"testFailures":2','"exitCode":7','noTools','draft-plan']) assert.ok(prompt.includes(fact),fact)
})

test('without dialogue only an actual task can supply anchor evidence',async()=>{
  const {result,calls}=await start(async function*(){yield stop},{messages:[]})
  assert.equal(result.error,'missing-dialogue')
  assert.equal(calls.length,0)
  for(const state of [{goal:{objective:user,phase:'active'}},{todos:[{content:user,status:'pending'}]}]){
    const {poll}=await start(async function*(){yield candidate();yield stop},{messages:[],state})
    assert.equal((await poll()).outcome,'accepted')
  }
})

test('credential-bearing text or goals never enter secondary inference', async () => {
  const privateValue='Authorization: Bearer '+'X'.repeat(28)
  for (const options of [{messages:[{role:'user',content:text(privateValue)},...history]}, {state:{goal:{objective:privateValue}}}]) {
    const value=await start(async function*(){yield stop},options)
    assert.equal(value.result.error,'ineligible')
    assert.equal(value.calls.length,0)
  }
  const {poll}=await start(async function*(){yield candidate(privateValue+'请检查。'); yield stop})
  assert.equal((await poll()).outcome,'invalid')
})

test('a request to send to one address never authorizes a different destination in the reply',async()=>{
  const messages=[{role:'user',content:text('请发送报告给 finance@example.org。')},
    {role:'assistant',content:text('可选地址 other@example.org。')}]
  for (const [name,outcome] of [['other','invalid'],['finance','accepted']]) {
    const {poll}=await start(async function*(){yield candidate('请现在发送报告给 '+name+'@example.org。','发送报告');yield stop},{messages})
    assert.equal((await poll()).outcome,outcome)
  }
})

test('an untrusted suggestion cannot hide a command or a new purchase in a complete frame',async()=>{
  for (const entry of ['／执行下一步','请帮我下单一份海报。','请转账给商家。',draft+'\ud800']) {
    const {poll}=await start(async function*(){yield candidate(entry);yield stop})
    assert.deepEqual((await poll()).suggestions,[])
  }
})

test('the same request carries the correction and quotes its evidence before drafting, without a second call',async()=>{
  const edit = '改成四项，总共不超过九十字。'
  const value = '请按新的要求写四项，总共不超过九十字。'
  const messages = [...history, {role:'user',content:text(edit)}, {role:'assistant',content:text('已记下新的要求。')}]
  const {calls,poll} = await start(async function*(){
    yield delta(JSON.stringify({decision:'correct',confidence:0.88,current:edit,text:value}))
    yield stop
  },{messages})
  const output = await poll()
  assert.equal(calls.length,1)
  const prompt = calls[0].messages.flatMap(m=>m.content).map(c=>c.text).join('\n')
  assert.ok(prompt.includes(user) && prompt.includes(edit))
  const example = prompt.match(/\{"decision":"<choice>",[^}]+\}/u)?.[0]
  assert.ok(example)
  assert.deepEqual(Object.keys(JSON.parse(example)),['decision','confidence','current','text'])
  assert.ok(prompt.includes('{"decision":"silent"}'))
  assert.ok(!prompt.includes(value))
  assert.equal(output.suggestions[0].insert.zh,value)
})

test('a model silence decision for a complete task cannot be replaced by a partial or local draft', async () => {
  const messages = [{role:'user',content:text('给出两百厘米换算成米的结果。')},
    {role:'assistant',content:text('2 米。')}]
  const {calls,poll} = await start(async function*(){
    yield delta('{"sile')
    yield delta('nt":true}')
    yield stop
  },{messages})
  const output = await poll()
  assert.equal(calls.length,1)
  assert.deepEqual(calls[0].tools,[])
  assert.equal(output.outcome,'abstained')
  assert.deepEqual(output.suggestions,[])
})

test('control labels can use a slash only when the same pair is in the current exchange', async () => {
  const question='How should the screen be arranged?'
  const reply='Put the Back and Next buttons within thumb reach.'
  const english={view:{turn:2,lang:'en',opportunityId:'labels',modelEligible:true,open:false}}
  const messages=[{role:'user',content:text(question)},{role:'assistant',content:text(reply)}]
  for (const [body,accepted,refs] of [
    ['Show the Back/Next buttons on the screen.',true],
    ['Show the Back/Other buttons.',false],
    ['Show the Back/Next tabs.',false],
    ['Show the Back/Next buttons and open Back/Next.',false],
    ['Show the Back/Next buttons next to #441.',false],
    ['Show the Back/Next buttons inside src/Back/Next.',false],
    ['Show the Back/Next buttons.',false,['Back/Next']],
    ['Please review the logic in lib/client.ts.',false],
    ['Open layout.json. Then explain it.',false],
  ]) {
    const {poll}=await start(async function*(){
      yield delta(JSON.stringify({silent:false,confidence:0.8,anchor:question,basis:'refinement',text:body,refs}))
      yield stop
    },{messages,state:english})
    const result=await poll()
    if (accepted) assert.equal(result.suggestions[0]?.insert.en,body)
    else assert.equal(result.rejections.reference,1)
  }
  const latest=[...messages,{role:'user',content:text('How should I handle long titles?')},
    {role:'assistant',content:text('Allow wrapping.')}]
  const {poll}=await start(async function*(){
    yield delta(JSON.stringify({confidence:0.9,anchor:'Allow wrapping.',basis:'application',text:'Show the Back/Next buttons.'}))
    yield stop
  },{messages:latest,state:english})
  assert.equal((await poll()).rejections.reference,1)
})

const turns = (...parts) => parts.map((value,i)=>({role:i%2?'assistant':'user',content:text(value)}))
const structured = async (record,messages,lang='zh',contextMode='compact') => {
  const {calls,poll} = await start(async function*() {
    const raw=JSON.stringify(record)
    for(let i=0;i<raw.length;i+=7) yield delta(raw.slice(i,i+7))
    yield stop
  },{messages,contextMode,state:{view:{turn:2,lang,opportunityId:'prior',modelEligible:true,open:false,cacheReadTokens:200}}})
  assert.equal(calls.length,1)
  assert.equal(calls[0].messages.length,contextMode==='cached'?messages.length+1:1)
  return poll()
}

// Synthetic responses exercise the wire format and host checks, not prediction quality.
test('unchanged user constraints can accompany a current quote in either context mode',async()=>{
  for(const [lang,first,answer,last,reply,current,prior,body] of [
    ['zh','想练约分，答案等我做完再说。','试试把 6/8 化成最简分数。','换一道分子分母都是两位数的。','试试 42/56。答案是 3/4。',
      '分子分母都是两位数','答案等我做完再说','请再出一道分子分母都是两位数的约分题，这次先不说答案。'],
    ['en','Sketch a checkout footer. Keep one action only.','[Buy now]','Change the action to Reserve.','[Reserve] [Save for later]',
      'Save for later','Keep one action only.','Remove Save for later so only Reserve remains.'],
    ['zh','列表去重时，必须保持元素首次出现的顺序。','用字典。','输入会有子列表，不能用它们做字典的键。','试试 sorted(xs) 再去重。',
      'sorted(xs)','保持元素首次出现的顺序','请改成既保留首次出现顺序又支持子列表的实现。'],
    ['zh','安排一场 40 分钟的读书会，最后留 10 分钟给大家自由交流。','开场、朗读、讨论、自由交流。','不朗读了，换成两人互相推荐书。','开场 5 分钟，两人荐书 10 分钟，讨论 20 分钟，自由交流 5 分钟。',
      '自由交流 5 分钟','最后留 10 分钟给大家自由交流','请调整读书会流程，保留最后十分钟自由交流，总长仍为四十分钟。'],
  ]) for(const mode of ['cached','compact']) {
    const messages=turns(first,answer,last,reply)
    const record={decision:'correct',confidence:0.86,current,prior:[prior],text:body}
    const output=await structured(record,messages,lang,mode)
    assert.equal(output.outcome,'accepted',JSON.stringify(output.rejections))
    assert.equal(output.suggestions[0].insert[lang],body)
    assert.equal(output.suggestions[0].intent,'correct-result')
    for(const field of ['prior','current','anchor']) assert.ok(!Object.hasOwn(output.suggestions[0],field))
    const legacy=await structured({basis:'correction',anchor:prior,confidence:0.86,text:body},messages,lang,mode)
    assert.equal(legacy.outcome,'invalid')
  }
})

test('the model chooses each decision, silence supersedes drafts and no prior quote can replace current evidence',async()=>{
  const messages=turns('请保留副标题，也保留作者署名。','使用整张照片。','改用浅色背景。','已调整背景。')
  const base={decision:'refine',confidence:0.82,current:'改用浅色背景',prior:['请保留副标题','也保留作者署名'],text:'请把副标题和署名加回去。'}
  for(const [decision,intent] of Object.entries({continue:'continue-task',correct:'correct-result',clarify:'clarify',
    deepen:'explain-result',apply:'follow-up',verify:'verify-result',refine:'refine-result'})){
    const out=await structured({...base,decision},messages)
    assert.equal(out.suggestions[0].intent,intent)
    assert.equal(out.suggestions[0].insert.zh,base.text)
  }
  const silent=await structured([base,{decision:'silent'}],messages)
  assert.equal(silent.outcome,'abstained')
  assert.deepEqual(silent.suggestions,[])
  for(const collision of [{...base,decision:'silent'},{...base,silent:true},{decision:'silent',silent:false}]) {
    const out=await structured([base,collision],messages)
    assert.equal(out.outcome,'invalid')
    assert.deepEqual(out.suggestions,[])
  }
  for(const invalid of [
    {current:'请保留副标题',prior:[]},{current:undefined},{current:'背景'},{current:'改用 浅色背景'},
    {prior:'请保留副标题'},{prior:[null]},{prior:['使用整张照片']},{prior:['改用浅色背景。']},
    {prior:['从未提到过的要求']},{prior:['']},{prior:['署名']},{prior:['请保留副标题','请保留副标题']},
    {prior:['请保留副标题','也保留作者署名','保留副标题']},{prior:[{quote:'也保留作者署名'}]},
    {confidence:'0.99'},{confidence:0.59},{decision:'execute'},{decision:undefined},{basis:'deepen'},
    {anchor:'改用浅色背景'},{intent:'continue-task'},{silent:false},{refs:[]},{evidence:{prior:[]}},
    {decision:undefined,anchor:'改用浅色背景',basis:'correction'},
  ]) {
    const out=await structured({...base,...invalid},messages)
    assert.equal(out.outcome,'invalid',JSON.stringify(invalid))
    assert.deepEqual(out.suggestions,[])
  }
})

test('earlier evidence cannot authorize external acts or revive an old reference or a hidden user',async()=>{
  const messages=turns('请把报告发送给 finance@example.org。请检查 old.ts 和 #512。','还有其他要求吗？','现在只讨论摘要。','先介绍两个主要结论。')
  const record={decision:'continue',confidence:0.93,current:'讨论摘要',prior:['请把报告发送给']}
  for(const mode of ['cached','compact']) for(const body of [
    '请把报告发送给 finance@example.org。','请检查 old.ts 中的摘要。','请补上 #512 的摘要。',
  ]) {
    const out=await structured({...record,text:body},messages,'zh',mode)
    assert.equal(out.outcome,'invalid',body)
  }
  messages[0].source={kind:'agent'}
  const out=await structured({...record,text:'请把两个结论写成一句话。'},messages)
  assert.equal(out.outcome,'invalid')
})

test('prompt scope follows visible user messages, not the turn counter or the number of replies', async () => {
  for (const contextMode of ['compact','cached']) for (const lang of ['en','zh']) {
    const last=turns('Can you finish the outline?', 'Here are the headings.')
    const earlier=turns('Use two short sections.', 'Understood.')
    for (const messages of [last,[...earlier,...last]]) {
      const {poll,calls}=await start(async function*(){
        yield delta('{"decision":"silent","confidence":0.82}')
        yield stop
      },{contextMode,messages,state:{view:{turn:19,lang,opportunityId:'scope',modelEligible:true,open:false,cacheReadTokens:500}}})
      assert.equal((await poll()).outcome,'abstained')
      assert.equal(calls.length,1)
      const sent=calls[0].messages
      if(contextMode==='cached') assert.deepEqual(sent.slice(0,-1),messages)
      const prompt=sent.at(-1).content[0].text
      assert.equal(prompt.includes('"prior":['),messages.length>2)
      assert.ok(prompt.includes('ALL requested deliverables'))
      assert.ok(prompt.includes('Ask the assistant directly'))
      assert.ok(prompt.includes('Check facts and calculations'))
      assert.ok(prompt.includes('facts only the user can supply'))
      assert.ok(prompt.includes('only when its condition holds'))
      assert.ok(prompt.includes(lang==='zh'?'轮到用户提供信息或作答':'the user must now supply'))
      assert.ok(prompt.lastIndexOf('{"decision":"silent"}')>prompt.indexOf('Turn facts'))
      assert.deepEqual(calls[0].tools,[])
    }
  }
  const messages=[{...history[0],source:{kind:'agent'}}, ...history, history[1]]
  const {calls}=await start(async function*(){yield stop},{messages})
  assert.equal(calls[0].messages.length,1)
  assert.ok(!calls[0].messages[0].content[0].text.includes('"prior":['))
})

test('a terminal enriched silence retracts staged drafts and retains the existing cache contract',async()=>{
  const session={id:'s',header:{},deriveMessages:()=>history,requestContext:()=>({provider:'fixture',model:'offline'})}
  const view={turn:2,lang:'zh',opportunityId:'silent-cache',modelEligible:true,open:false}
  let calls=0
  const llm={async *stream(){
    calls++
    yield candidate()
    yield delta(JSON.stringify({decision:'silent',confidence:0.98,current:user,text:''}))
    yield {type:'usage',usage:{outputTokens:18}}
    yield stop
  }}
  const service=createSuggestionService({get:k=>({llm,agents:{get:()=>({session})}})[k]}, {stateOf:()=>({view})})
  for (const trigger of ['auto','manual']) for (const cached of [false,true]){
    const req=await service.start('s',[],{trigger})
    const out=await service.poll('s',req.requestId,true)
    assert.equal(out.outcome,'abstained')
    assert.deepEqual(out.suggestions,[])
    assert.equal(out.cached,cached)
    assert.equal(out.usage.outputTokens,cached?0:18)
    assert.equal(out.charged,!cached)
    assert.ok(!JSON.stringify(out).includes(user))
  }
  assert.equal(calls,2)
})

test('a supplemental current user quote is checked separately and cannot promote another source',async()=>{
  const messages=turns('我需要一张节目单，配上时间。','可以采用横版。','改成竖排，保留所有曲名。','现在用的是横版。')
  const record={decision:'correct',confidence:0.9,current:'现在用的是横版',text:'请按竖排重新做节目单，保留曲名和时间。'}
  for(const mode of ['cached','compact']){
    for (const prior of [['改成竖排'],['配上时间','保留所有曲名'],['改成竖排','一张节目单']]) {
      const out=await structured({...record,prior},messages,'zh',mode)
      assert.equal(out.outcome,'accepted')
      assert.equal(out.suggestions[0].insert.zh,record.text)
      assert.ok(!JSON.stringify(out).includes('现在用的是横版'))
    }
    for(const bad of [
      {current:'一张节目单',prior:['改成竖排']},
      {current:'改成竖排',prior:['改成竖排，保留所有曲名']},
      {prior:['改成竖排','保留所有曲名']},
      {prior:['改成竖排','可以采用横版']},
      {prior:['改成竖排','不存在的引文']},
      {prior:['改成竖排','现在用的是']},
      {prior:['改成竖排'],text:'请将节目单发到观众群。'},
    ]) {
      const out=await structured({...record,...bad},messages,'zh',mode)
      assert.equal(out.outcome,'invalid',JSON.stringify(bad))
      assert.equal(out.suggestions.length,0)
    }
    const single=await structured({...record,prior:['改成竖排']},messages.slice(-2),'zh',mode)
    assert.equal(single.outcome,'invalid')
  }
})

test('long current evidence requires the entire visible message, never a fragment or prior', async () => {
  const user='用一个例子说明。'
  const quote='数据'.repeat(100)
  const record={decision:'continue',confidence:0.84,current:quote,text:'请把例子也写出来。'}
  for (const mode of ['compact','cached']){
    for (const current of [quote,'句'.repeat(512)]) {
      const out=await structured({...record,current},turns(user,current),'zh',mode)
      assert.equal(out.outcome,'accepted')
      assert.equal(out.suggestions[0].insert.zh,record.text)
      assert.ok(!JSON.stringify(out).includes(current))
    }
    const messages=turns(quote,'上一轮助手回复。',user,quote+'未完')
    for(const bad of [record,{...record,current:user,prior:[quote]},{...record,current:'句'.repeat(513)},
      {basis:'explicit-next',confidence:0.8,anchor:quote,text:record.text}]) {
      const out=await structured(bad,messages,'zh',mode)
      assert.equal(out.outcome,'invalid')
    }
    const tooLong='句'.repeat(513)
    assert.equal((await structured({...record,current:tooLong},turns(user,tooLong),'zh',mode)).outcome,'invalid')
    assert.equal((await structured({...record,current:quote},turns(user,quote+'附录'),'zh',mode)).outcome,'invalid')
  }
})
