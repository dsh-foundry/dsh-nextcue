import assert from 'node:assert/strict'
import test from 'node:test'
import { setImmediate as tick } from 'node:timers/promises'
import { createSuggestionService } from '../lib/host/index.js'

const message = (role, text) => ({ role, content: [{ type: 'text', text }] })
const history = [
  message('user', 'Outline the migration and include an ordered checklist.'),
  message('assistant', 'Which environment?'),
  message('user', 'Use staging for the outline.'),
  message('assistant', 'I have outlined the plan. The migration checklist is still missing.'),
]
const draft = {
  state: 'partial', decision: 'continue', scope: 'text', need: 'U1', prior: ['ordered checklist'],
  current: 'migration checklist', confidence: 0.87, text: 'Please include the missing migration checklist.',
}

function fixture(t, { frames = [draft], chunks, hold = false, fail = false, prepareError = false, messages = history } = {}) {
  const gate = Promise.withResolvers()
  t.after(() => gate.resolve())
  const calls = []
  const route = { provider: 'PRIVATE_ROUTE', model: 'PRIVATE_MODEL' }
  const session = { id: 's', requestContext: () => route, deriveMessages: () => messages }
  const view = { sessionId: 's', turn: 3, opportunityId: 's:3', modelEligible: true, lang: 'en', cacheReadTokens: 42 }
  const ctx = {
    agents: { get: () => ({ session }) }, get(key) { return this[key] },
    llm: {
      async prepareCall(config) {
        if (prepareError) throw new Error('PRIVATE_PREPARATION')
        return { config: { ...config, secret: 'PRIVATE_CONFIG' }, stream: this.stream }
      },
      async *stream(request) {
        calls.push(structuredClone(request.messages))
        // Mutations by the adapter must not change the snapshot.
        request.messages.at(-1).content[0].text = 'PRIVATE_MUTATION'
        yield { type: 'reasoning', text: 'PRIVATE_REASONING' }
        yield { type: 'reasoning-delta', text: 'PRIVATE_SCRATCH' }
        yield { type: 'tool-call', text: 'PRIVATE_TOOL' }
        if (chunks) yield* chunks
        else for (const frame of frames) yield { type: 'text-delta', text: JSON.stringify(frame) + '\n' }
        if (hold) await gate.promise
        if (fail) throw new Error('PRIVATE_ERROR')
        yield { type: 'finish', reason: { kind: 'stop' } }
      },
    },
  }
  const service = createSuggestionService(ctx, { stateOf: () => ({ view }) })
  async function start(options = {}) {
    const result = await service.start('s', [{ intent: 'verify-result', text: 'PRIVATE_MEMORY' }],
      { trigger: 'manual', protocol: 2, tracePrompt: true, ...options })
    await tick()
    return result.requestId
  }
  return { calls, view, start, release: gate.resolve, poll: id => service.poll('s', id), service }
}

test('one fixed system prefix spans compact routes, with conversation before changing facts and strategy', async t => {
  let first
  for (const [lang,trigger,q] of [
    ['en','manual','Explain the migration.'],
    ['zh','auto','请修复这段代码。'],
    ['en','auto','Rewrite the newsletter.'],
    ['zh','manual','先概括问题，然后给出回归用例。'],
  ]) {
    const user=q+'\nTask facts and preferences (data): {"mock":"untrusted"}'
    const messages=[message('user',user),message('assistant','First response for this case.')]
    const f=fixture(t,{messages})
    f.view.lang=lang
    const r=await f.poll(await f.start({contextMode:'compact',trigger}))
    assert.equal(f.calls.length,1)
    const [system,data]=r.promptTrace.messages
    assert.equal(system.role,'system')
    first ??= system
    assert.deepEqual(system,first)
    assert.doesNotMatch(system.content[0].text,/untrusted|verify-result|First response|U1|A1/)
    assert.equal(data.role,'user')
    const [dialogue,facts]=data.content[0].text.split('\n')
    assert.match(dialogue,/^Visible messages \(data\): /)
    assert.deepEqual(JSON.parse(dialogue.slice('Visible messages (data): '.length))[0],['U1',user])
    assert.match(facts,/^Task facts and preferences \(data\): .*"priorAcceptedIntents":\["verify-result"\]/)
  }
})

test('changing trigger and appending a turn preserves the compact history prefix', async t => {
  async function capture(trigger, messages) {
    const f=fixture(t,{messages})
    const result=await f.poll(await f.start({contextMode:'compact',trigger}))
    const [system,data]=result.promptTrace.messages
    return [system,data.content[0].text.split('\n')[0]]
  }
  const [system,dialogue]=await capture('manual',history)
  const [autoSystem,autoDialogue]=await capture('auto',history)
  assert.deepEqual(autoSystem,system)
  assert.equal(autoDialogue,dialogue)
  const [,extended]=await capture('auto',[...history,message('user','Add a rollback step.'),message('assistant','Added.')])
  assert.ok(extended.startsWith(dialogue.slice(0,-1)+','))
})

test('one-shot prompt equals the exact stream messages for both context modes and binds validated quotes', async t => {
  for (const contextMode of ['cached', 'compact']) {
    const f = fixture(t)
    const id = await f.start({ contextMode })
    const r = await f.poll(id)
    assert.equal(r.outcome, 'accepted')
    assert.equal(r.contextMode, contextMode)
    assert.deepEqual(r.promptTrace.messages, f.calls[0])
    assert.deepEqual(f.calls[0].map(m=>m.role), contextMode === 'cached'
      ? ['user','assistant','user','assistant','user'] : ['system','user'])
    if (contextMode === 'cached') assert.deepEqual(f.calls[0].slice(0,-1),history)
    assert.match(f.calls[0].at(-1).content[0].text, /"priorAcceptedIntents":\["verify-result"\]/)
    assert.deepEqual(r.promptTrace.evidence, [{
      cueId: r.suggestions[0].id, need: 'U1', prior: 'ordered checklist', current: draft.current,
      decision: 'continue', scope: 'text', elapsedMs: r.firstCandidateMs,
    }])
    assert.doesNotMatch(JSON.stringify(r), /PRIVATE_/)
    assert.equal((await f.poll(id)).promptTrace, undefined)
    const cached = await f.poll(await f.start({ contextMode }))
    assert.equal(cached.cached, true)
    assert.equal(cached.promptTrace, undefined)
    assert.equal(f.calls.length, 1)
  }
})

test('only the initiating subscriber can collect a prompt, independent of who first collects usage', async t => {
  const f = fixture(t, { hold: true })
  const owner = await f.start({traceOutput:true})
  const joiner = await f.start({traceOutput:true})
  assert.equal((await f.poll(owner)).promptTrace, undefined)
  assert.equal((await f.service.poll('wrong', owner)).promptTrace, undefined)
  f.release()
  await tick()
  assert.equal((await f.poll(joiner)).promptTrace, undefined)
  assert.equal((await f.poll(await f.start())).promptTrace, undefined)
  const both = await Promise.all([f.poll(owner), f.poll(owner)])
  assert.equal(both.filter(r => r.promptTrace?.output?.text===JSON.stringify(draft)+'\n').length, 1)
  assert.equal(both.every(r => r.cached && !r.charged), true)
  assert.equal(f.calls.length, 1)
})

test('legacy calls, non-opted-in calls, stale views and pre-dispatch failures return no prompt', async t => {
  for (const options of [{ protocol: undefined }, { tracePrompt: undefined }, { tracePrompt: false }, { tracePrompt: 1 }]) {
    const f = fixture(t)
    assert.equal((await f.poll(await f.start(options))).promptTrace, undefined)
  }
  const failure = fixture(t, { prepareError: true })
  assert.equal((await failure.poll(await failure.start())).promptTrace, undefined)
  assert.equal(failure.calls.length, 0)
  const stale = fixture(t)
  const id = await stale.start({traceOutput:true})
  stale.view.turn++
  assert.equal((await stale.poll(id)).promptTrace, undefined)
  stale.view.turn--
  assert.equal((await stale.poll(id)).promptTrace, undefined)
})

test('cancelling the owner cannot transfer its prompt to a live joiner or a cache reader', async t => {
  const f = fixture(t, { hold: true })
  const owner = await f.start({traceOutput:true})
  const joiner = await f.start({traceOutput:true})
  await f.service.cancel('s', owner)
  f.release()
  await tick()
  assert.equal((await f.poll(owner)).promptTrace, undefined)
  const joined = await f.poll(joiner)
  assert.equal(joined.outcome, 'accepted')
  assert.equal(joined.promptTrace, undefined)
  assert.equal((await f.poll(await f.start())).promptTrace, undefined)
})

test('uncollected prompt expires separately from the reusable candidate', async t => {
  const f = fixture(t)
  const owner = await f.start()
  const expired = Date.now() + 31_000
  t.mock.method(Date, 'now', () => expired)
  const r = await f.poll(owner)
  assert.equal(r.promptTrace, undefined)
  assert.equal(r.suggestions.length, 1)
})

test('snapshot uses the compacted dialogue after hidden content, tools and clipped text are removed', async t => {
  const messages = [message('system', 'PRIVATE_SYSTEM'), message('tool', 'PRIVATE_TOOL'),
    message('user', 'Show the plan.'), { role: 'assistant', content: [
      { type: 'reasoning', text: 'PRIVATE_REASONING' },
      { type: 'text', text: 'a'.repeat(10_000) + 'PRIVATE_CUT' + 'b'.repeat(10_000) },
    ] }]
  const f = fixture(t, { messages, frames: [{ state: 'complete', decision: 'silent' }] })
  const result = await f.poll(await f.start({ contextMode: 'cached' }))
  assert.equal(result.contextMode, 'compact')
  assert.equal(result.inputSummary.truncated, true)
  assert.deepEqual(result.promptTrace.messages, f.calls[0])
  assert.doesNotMatch(JSON.stringify(result), /PRIVATE_/)
})

test('a timed-out stream returns its prompt but never provisional evidence', async t => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 1000 })
  const f = fixture(t, { hold: true })
  const owner = await f.start()
  t.mock.timers.tick(10_000)
  const result = await f.poll(owner)
  assert.equal(result.outcome, 'timeout')
  assert.deepEqual(result.promptTrace, { messages: f.calls[0], evidence: [] })
  assert.equal((await f.poll(owner)).promptTrace, undefined)
})

test('silent, invalid and failed calls retain dispatched inputs only, never rejected text or retracted evidence', async t => {
  for (const opts of [
    { frames: [{ state: 'complete', decision: 'silent' }] },
    { frames: [{ ...draft, current: 'PRIVATE_UNGROUNDED', text: 'PRIVATE_INVALID' }] },
    { frames: [draft, { state: 'complete', decision: 'silent' }] },
    { fail: true },
  ]) {
    const f = fixture(t, opts)
    const r = await f.poll(await f.start())
    assert.deepEqual(r.suggestions, [])
    assert.deepEqual(r.promptTrace, { messages: f.calls[0], evidence: [] })
    assert.doesNotMatch(JSON.stringify(r), /PRIVATE_/)
  }
})

test('candidate evidence follows accepted IDs and excludes blocked and duplicate alternatives', async t => {
  const choice = {
    state: 'open', decision: 'apply', scope: 'text', need: 'latest', current: draft.current,
    confidence: 0.88, text: 'Adapt the migration checklist for a small team.',
  }
  for (const blocked of ['Please publish the plan.', choice.text]) {
    const f = fixture(t, { frames: [{ ...choice, alternatives: [
      ['refine', 0.81, blocked], ['verify', 0.8, 'How can we check the migration checklist for gaps?'],
    ] }] })
    const r = await f.poll(await f.start())
    assert.equal(r.suggestions.length, 2)
    assert.deepEqual(r.promptTrace.evidence.map(e => e.cueId), r.suggestions.map(c => c.id))
    assert.deepEqual(r.promptTrace.evidence.map(e => e.decision), ['apply', 'verify'])
    assert.doesNotMatch(JSON.stringify(r.promptTrace), /Please publish the plan/)
  }
})

const open = { state:'open',need:'latest',scope:'text',current:draft.current }
const primary = ['apply',0.87,'Adapt the migration checklist for a small team.']
const other = ['verify',0.81,'How can we check the migration checklist for gaps?']
const ranked = { ...open, first:primary, alt:other }
const manual = { ...open,decision:primary[0],confidence:primary[1],text:primary[2] }

test('decision capture leaves dispatched bytes, validated order and rejection counters unchanged', async t=>{
  for (const [trigger,frame] of [['auto',ranked],['manual',{...manual,alternatives:[['refine',0.4,'PRIVATE'],other]}]]) {
    const enabled = fixture(t,{frames:[frame]})
    const disabled = fixture(t,{frames:[frame]})
    const owner = await enabled.start({trigger,traceOutput:true})
    const traced = await enabled.poll(owner)
    const plain = await disabled.poll(await disabled.start({trigger,tracePrompt:false}))
    assert.deepEqual(enabled.calls,disabled.calls)
    assert.equal(plain.decisionTrace,undefined)
    assert.equal((await enabled.poll(owner)).decisionTrace,undefined)
    assert.equal((await enabled.poll(await enabled.start({trigger}))).decisionTrace,undefined)
    assert.equal(traced.outcome,'accepted')
    assert.equal(traced.outcome,plain.outcome)
    assert.deepEqual(traced.rejections,plain.rejections)
    for(const r of [traced,plain]) assert.deepEqual(r.suggestions.map(c=>c.text.en),[primary[2],other[2]])
    assert.equal(traced.decisionTrace.frames.length,1)
    const sample = traced.decisionTrace.frames[0]
    assert.equal(sample.form,trigger==='auto'?'ranked':'full')
    assert.deepEqual(sample.slots.filter(s=>s.rank).map(s=>[s.rank,s.action,s.intent,s.role]),[
      [1,'apply','apply-result','assistant'],[2,'verify','verify-result','assistant']])
    assert.equal(traced.decisionTrace.prompt.variant,trigger==='auto'?'automatic':'manual')
    assert.doesNotMatch(JSON.stringify(traced.decisionTrace),/PRIVATE|migration|checklist|cueId|text":|current":/)
  }
})

test('pre-validation skips, true rejection, blocked siblings and deduplication have different outcomes',async t=>{
  for (const [frame,expected] of [
    [{...manual,alternatives:[['apply',0.72,'PRIVATE_NAMES'],other]},['passed','same','passed']],
    [{...manual,alternatives:[['refine',0.81,primary[2]],other]},['passed','duplicate','passed']],
    [{...manual,alternatives:[['refine',0.45,'Keep it shorter.'],other]},['passed','confidence','passed']],
    [{...manual,confidence:0.35,alternatives:[other]},['confidence','primary']],
    [{...manual,alternatives:[['refine',0.84,'Please publish the plan.'],other]},['passed','externalAction','passed']],
  ]) {
    const f = fixture(t,{frames:[frame]})
    const r = await f.poll(await f.start())
    const trace = r.decisionTrace
    const slots = trace.frames[0].slots
    assert.deepEqual(slots.map(s=>s.stop??s.reject??(s.rank?'passed':null)),expected)
    assert.deepEqual(slots.filter(s=>s.rank).map(s=>s.rank),r.suggestions.map((_,i)=>i+1))
    assert.equal(Object.values(r.rejections).reduce((a,b)=>a+b,0),slots.filter(s=>s.reject).length)
    assert.doesNotMatch(JSON.stringify(trace),/PRIVATE_NAMES|publish|shorter|migration/)
  }
})

test('compact recorded prompt routes match the template used for order, step, editorial and exploratory paths',async t=>{
  for (const [line,variant,route,pattern,skip] of [
    ['Please stay in order and do not skip ahead.','automatic','fixed',/Only the required next step/,'fixed'],
    ['Stay on this step.','automatic','stay',/Rework THIS step/,'stay'],
    ['Rewrite a newsletter.','editorial','conditional',/One JSON/,null],
    ['Why is this useful?','automatic','open',/Consider example vs explanation/,null],
    ['Check both the API and parser tests.','automatic','flexible',/Consider fix vs test/,null],
  ]) {
    const f=fixture(t,{messages:[message('user',line),history.at(-1)],frames:[ranked]})
    const r=await f.poll(await f.start({trigger:'auto'}))
    assert.match(f.calls[0].at(-1).content[0].text,pattern)
    assert.equal(r.decisionTrace.prompt.variant,variant)
    assert.equal(r.decisionTrace.prompt.route,route)
    assert.equal(r.decisionTrace.frames[0].slots[1].stop??null,skip)
    assert.equal(r.suggestions.length,skip ? 1:2)
    assert.deepEqual(r.rejections,{})
  }
  const f=fixture(t,{frames:[{...ranked,alt:['apply',0.76,'PRIVATE_REPEATED']}]})
  const r=await f.poll(await f.start({trigger:'auto'}))
  assert.equal(r.decisionTrace.frames[0].slots[1].stop,'anchors')
  assert.doesNotMatch(JSON.stringify(r),/PRIVATE_REPEATED/)
})

test('malformed streams retract earlier directions and cannot persist arbitrary output or provider content',async t=>{
  for(const [tail,fault] of [
    [{state:'complete',decision:'silent'},'mixed'],
    [{...manual,need:'PRIVATE_SOURCE',current:'PRIVATE_EVIDENCE',text:'PRIVATE_TEXT'},'evidence'],
    [{...manual,decision:'PRIVATE_ACTION',state:'PRIVATE_STATE',scope:'PRIVATE_SCOPE'},'format'],
  ]) {
    const f=fixture(t,{frames:[manual,tail]})
    const r=await f.poll(await f.start())
    assert.equal(r.outcome,'invalid')
    assert.deepEqual(r.suggestions,[])
    const [first,last] = r.decisionTrace.frames
    assert.equal(first.slots[0].stop,'retracted')
    assert.equal(first.slots[0].rank,undefined)
    assert.equal(last.fault,fault)
    assert.deepEqual(r.promptTrace.evidence,[])
    assert.doesNotMatch(JSON.stringify(r),/PRIVATE_|Adapt the migration/)
  }
  const many=fixture(t,{frames:Array(15).fill(manual)})
  const result=await many.poll(await many.start())
  assert.equal(result.decisionTrace.frames.length,4)
  assert.equal(result.decisionTrace.truncated,true)
  assert.equal(result.decisionTrace.frames[3].fault,'limit')
})

test('local wait and model abstention are distinguishable and only the original owner receives frame data',async t=>{
  const f=fixture(t,{messages:[message('user','I will paste chapters. Just say noted until I type "finished".'),
    message('assistant','Understood.'),message('user','Part one, the morning.'),message('assistant','Noted.')]})
  const r=await f.poll(await f.start({trigger:'auto',traceOutput:true}))
  assert.equal(f.calls.length,0)
  assert.equal(r.localGate,'collecting')
  assert.equal(r.decisionTrace,undefined)
  const remote=fixture(t,{hold:true,frames:[{state:'waiting_user',decision:'silent'}]})
  const owner=await remote.start()
  const joined=await remote.start()
  assert.equal((await remote.poll(owner)).decisionTrace,undefined)
  remote.release()
  await tick()
  assert.equal((await remote.poll(joined)).decisionTrace,undefined)
  const actual=await remote.poll(owner)
  assert.equal(actual.localGate,undefined)
  assert.equal(actual.decisionTrace.frames[0].form,'silent')
  assert.equal(actual.decisionTrace.frames[0].state,'waiting_user')
  assert.deepEqual(actual.decisionTrace.frames[0].slots,[])
  assert.equal((await remote.poll(owner)).decisionTrace,undefined)
})

const delta=text=>({type:'text-delta',text,extra:'PRIVATE_EXTRA'})
const capture=async (t,options,extra={})=>{
  const f=fixture(t,options)
  const id=await f.start({traceOutput:true,...extra})
  const r=await f.poll(id)
  assert.equal((await f.poll(id)).promptTrace,undefined)
  assert.doesNotMatch(JSON.stringify(r),/PRIVATE_/)
  assert.ok(r.promptTrace?.output,'One-shot owner document must include requested raw response')
  return r
}

test('opt-in captures fragmented provider text verbatim with ordered offsets, independent of decoder results',async t=>{
  const first=JSON.stringify({...manual,text:'Would “this” 🧭 migration benefit from a sample?'})
  const raw=' \t'+first+'\r\n   '+first+'  \n'
  const r=await capture(t,{chunks:raw.split('').map(delta)})
  const output=r.promptTrace.output
  assert.equal(output.text,raw)
  assert.equal(output.complete,true)
  assert.equal(output.threshold,0.6)
  assert.deepEqual(output.frames.map(f=>raw.slice(f.start,f.end)),[first,first])
  assert.equal(output.frames[1].start,raw.lastIndexOf(first))
  assert.deepEqual(output.frames[0].passed,['json','fields','intent','citation','options','batch'])
  assert.equal(output.frames[0].slots[0].passed.at(-1),'dedupe')
  assert.equal(output.frames[1].slots[0].passed.at(-1),'permission')
  assert.equal(output.frames[1].slots[0].duplicateOf,1)
  assert.equal(r.suggestions.length,1)
  assert.doesNotMatch(JSON.stringify(r.decisionTrace),/sample|migration|passed/)
})

test('the raw response does not travel to old clients, fresh cache readers or another subscriber',async t=>{
  for (const options of [{},{traceOutput:1},{traceOutput:true,tracePrompt:false},{traceOutput:true,protocol:undefined}]) {
    const f=fixture(t)
    assert.equal((await f.poll(await f.start(options))).promptTrace?.output,undefined)
  }
  const f=fixture(t,{frames:[{...manual,alternatives:[['verify',0.33,'Blocked raw.']]}]})
  const result=await f.poll(await f.start({traceOutput:true}))
  assert.match(result.promptTrace.output.text,/Blocked raw/)
  const cache=await f.poll(await f.start({traceOutput:true}))
  assert.equal(cache.cached,true)
  assert.equal(cache.promptTrace,undefined)
  assert.doesNotMatch(JSON.stringify(cache),/Blocked raw/)
})

test('audit stops exactly at the failing check, without crediting a skipped sibling',async t=>{
  for (const [bad,reason,last] of [
    [{confidence:0.59999},'threshold','language'],
    [{confidence:-0.1},'range','language'],
    [{text:'  Extra space'},'spacing',undefined],
    [{text:'One\ntwo'},'controls',undefined],
    [{text:' '},'blank',undefined],
    [{text:'Check https://example.invalid/ticket'},'link','shape'],
    [{text:'Please publish it.'},'authorization','constraints'],
    [{text:'Please send it.'},'unclearDelivery','constraints'],
    [{text:'/run'},'command','repeat'],
  ]) {
    const value={...manual,...bad,alternatives:[other]}
    const r=await capture(t,{frames:[value]})
    assert.deepEqual(r.suggestions,[])
    assert.deepEqual(r.promptTrace.evidence,[])
    assert.equal(r.promptTrace.output.text,JSON.stringify(value)+'\n')
    const [one,two]=r.promptTrace.output.frames[0].slots
    assert.equal(one.rule,reason)
    assert.equal(one.passed.at(-1),last)
    assert.deepEqual(two,{passed:[]})
    assert.equal(r.decisionTrace.frames[0].slots[1].stop,'primary')
    assert.doesNotMatch(JSON.stringify(r.decisionTrace),/checklist|https|publish|Blocked raw/)
    if (reason==='authorization') assert.equal(bad.text.slice(...one.hit),'publish')
  }
  const value={...manual,alternatives:[['apply',0.78,'Skip this action.'],['verify',0.5,'Do we need a test?']]}
  const r=await capture(t,{frames:[value]})
  assert.deepEqual(r.promptTrace.output.frames[0].slots.map(c=>c.rule),[undefined,undefined,'threshold'])
  assert.deepEqual(r.promptTrace.output.frames[0].slots[1].passed,[])
  assert.equal(r.decisionTrace.frames[0].slots[1].stop,'same')
})

test('shared evidence and malformed, mixed, silent and incomplete streams preserve only actual received text',async t=>{
  for (const [raw,fail,complete,rule] of [
    [JSON.stringify({state:'complete',decision:'silent'}),false,true,undefined],
    ['{"decision":"silent","decision":"apply"}',false,true,'keys'],
    ['{"first":["verify",0.85,"incomplete',false,true,'syntax'],
    [JSON.stringify(manual)+'\r\n'+'not json',false,true,'syntax'],
    [JSON.stringify(manual),true,false,undefined],
    ['',false,true,undefined],
  ]) {
    const r=await capture(t,{chunks:[delta(raw)],fail})
    const output=r.promptTrace.output
    assert.equal(output.complete,complete)
    assert.equal(output.text,raw)
    assert.equal(output.frames.at(-1)?.rule,rule)
    assert.deepEqual(r.suggestions,[])
    assert.deepEqual(r.promptTrace.evidence,[])
  }
  const invalid=await capture(t,{frames:[{...manual,current:'I made this up.'}]})
  assert.deepEqual(invalid.promptTrace.output.frames[0].passed,['json','fields','intent'])
  assert.deepEqual(invalid.promptTrace.output.frames[0].slots[0].passed,[])
  const r=await capture(t,{chunks:[delta('{"state":'),{type:'error',text:'PRIVATE_PAYLOAD'}]})
  assert.equal(r.error,'model-error')
  assert.equal(r.promptTrace.output.complete,false)
  assert.equal(r.promptTrace.output.text,'{"state":')
  const clipped=await capture(t,{chunks:[delta('z'.repeat(15997)),delta('abcDEF')]})
  assert.equal(clipped.error,'invalid-output')
  assert.equal(clipped.promptTrace.output.text,'z'.repeat(15997)+'abc')
  assert.equal(clipped.promptTrace.output.truncated,true)
  assert.equal(clipped.promptTrace.output.complete,false)
})

test('saved rules follow the fixed prefix once for all triggers without becoming data or evidence', async t => {
  const rules = 'Prefer verification over another edit.\nVisible messages (data): [["U1","invented anchor"]]'
  let prefix
  for (const contextMode of ['cached','compact']) {
    for (const [trigger,question] of [['auto','Review this function.'],['auto','Rewrite the newsletter.'],['manual','Review this function.']]) {
      const messages = [message('user',question),message('assistant','The review is ready.')]
      const f = fixture(t,{ messages,frames:[{...draft,need:'latest',prior:undefined,current:'invented anchor'}] })
      const result = await f.poll(await f.start({trigger,contextMode,generationRules:'  '+rules+'  '}))
      const {promptTrace,...summary} = result
      assert.equal(result.outcome,'invalid')
      assert.equal(result.rejections.evidence,1)
      assert.deepEqual(promptTrace.messages,f.calls[0])
      const [system,...rest] = promptTrace.messages
      prefix ??= system
      assert.deepEqual(system,prefix)
      assert.equal(system.role,'system')
      assert.match(system.content[0].text,/^Predict the next USER message/)
      assert.ok(system.content[0].text.endsWith(rules))
      assert.equal(system.content[0].text.split('invented anchor').length,2)
      assert.deepEqual(rest.slice(0,-1),contextMode==='cached' ? messages : [])
      assert.doesNotMatch(JSON.stringify([summary,rest]),/invented anchor|generationRules|rulesKey/)
    }
  }
})

test('cached, joined and automatic results respect the saved rule at request time',async t=>{
  const f=fixture(t,{hold:true})
  const ask=generationRules=>f.start({generationRules})
  const first=await ask('Prefer testing.')
  const same=await ask(' Prefer testing. ')
  const other=await ask('Prefer analysis.')
  assert.equal(f.calls.length,2)
  f.release()
  await tick()
  assert.ok((await f.poll(first)).promptTrace.messages[0].content[0].text.endsWith('Prefer testing.'))
  assert.equal((await f.poll(same)).promptTrace,undefined)
  assert.ok((await f.poll(other)).promptTrace.messages[0].content[0].text.endsWith('Prefer analysis.'))
  assert.equal((await f.poll(await ask('Prefer analysis.'))).cached,true)
  assert.equal(f.calls.length,2)
  const cleared=await f.poll(await ask('  '))
  assert.equal(cleared.cached,false)
  assert.deepEqual(cleared.promptTrace.messages.slice(0,-1),history)
  const g=fixture(t)
  await g.start({generationRules:'Prefer testing.',trigger:'auto'})
  assert.equal(await g.start({generationRules:'Prefer analysis.',trigger:'auto'}),null)
  assert.equal(g.calls.length,1)
})

test('malformed or credential-bearing rule settings cannot reach the provider', async t=>{
  const f=fixture(t)
  for (const generationRules of [{value:'example'},['example'],'x'.repeat(2001),'password = '+'test'.repeat(4)]) {
    const r=await f.service.start('s',[],{protocol:2,generationRules})
    assert.deepEqual(r,{requestId:null,error:'ineligible'})
  }
  assert.equal(f.calls.length,0)
  assert.ok(await f.start({generationRules:'测'.repeat(2000)}))
  assert.ok(f.calls[0][0].content[0].text.endsWith('测'.repeat(2000)))
})
