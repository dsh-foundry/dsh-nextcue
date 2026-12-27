import assert from 'node:assert/strict'
import { createSuggestionService } from '../../lib/host/index.js'
import { traceContextCases } from './trace-context.mjs'

// Exercise the packaged host's actual prompt templates, decoder, gates and
// evidence binder. Only the dialogue, provider records and timings are samples.
export async function previewReplies({generationRules}={}) {
  const fixtures = {}
  for (const lang of ['zh','en']) {
    const tr = (zh,en)=>lang==='zh'?zh:en
    const lines = [
      tr('先定位登录超时，再给修复建议，不改代码。','First isolate the sign-in timeout, then suggest a fix without editing code.'),
      tr('已定位到并发登录请求。','I isolated concurrent sign-in requests.'),
      tr('先别改接口，也想知道怎么复现。','Actually, also explain how to reproduce it.'),
      tr('复现了两个失败用例，登录超时只在并发请求时出现。','Two tests failed. The sign-in timeout occurs only under concurrent load.'),
    ]
    const current = tr('登录超时只在并发请求时出现','only under concurrent load')
    const texts = [
      tr('给出不改接口的最小修复方案。','Suggest the smallest fix that keeps the interface intact.'),
      tr('怎么稳定复现并发登录超时？','How do I reliably reproduce the concurrent sign-in timeout?'),
      tr('为什么单个请求没有触发超时？','Why does a single request avoid the timeout?'),
    ]
    const studies=traceContextCases(tr)
    const view = { sessionId:'sample', turn:6, opportunityId:'sample:6', lang, open:false, hardSilence:false, modelEligible:true }
    const waiting = [tr('我分几段发，等我说“发完”再分析，中间只回收到。','I will paste chapters. Just say noted until I type "finished".'),
      tr('收到。','Understood.'),tr('第一段，现有实现。','Part one, the morning.'),tr('收到。','Noted.')]
      .map((text,i)=>({role:i%2?'assistant':'user',content:[{type:'text',text}]}))
    fixtures[lang] = {}
    for (const kind of ['example','filtered','multiple','alternative','ranked','silent','retracted','long','wait','blocked',...Object.keys(studies),...(generationRules?['rules']:[])]) {
      const study=studies[kind]
      const messages = (study?.lines ?? lines).map((text,i)=>({role:i%2?'assistant':'user',content:[{type:'text',text}]}))
      const auto = study?.auto || kind==='alternative' || kind==='ranked' || kind==='wait'
      const session = { id:view.sessionId, deriveMessages:()=>kind==='wait'?waiting:messages,
        requestContext:()=>({provider:'fixture',model:'demo'}) }
      const base = { state:'open',need:'latest',scope:'text',current }
      const first = { ...base,decision:'continue',confidence:0.94,text:texts[0] }
      if(kind==='blocked') first.text=tr('先沿着并发登录请求的时间线，把两条失败用例里出现超时的位置和触发条件放进同一张表，标出单个请求与并发请求最早出现分歧的环节，暂时不要改动接口。','Please publish the plan.')
      if(kind==='long') first.text=tr('请把这两个失败用例整理成一份对照清单，按时间顺序标注超时位置、起始条件、最早出现差异的环节和各自需要核对的证据。',
        'Compare the two failing tests in one table, including the first timeout, the conditions leading to it, where concurrent requests start to differ from a single request, and the evidence still needed to confirm the cause.')
      const last = { ...base,decision:'deepen',confidence:0.82,text:texts[2] }
      const silent = {state:'complete',decision:'silent'}
      const frames = study ? study.frames : kind==='multiple' ? [first,last] : kind==='silent' ? [silent] : kind==='retracted' ? [first,silent]
        : auto ? [{ ...base,first:['continue',kind==='ranked'?0.84:0.94,texts[0]],alt:['verify',kind==='ranked'?0.79:0.88,texts[1]] }]
        : [{...first,alternatives:[['verify',kind==='filtered'?0.48:0.88,texts[1]],['deepen',0.82,texts[2]]]}]
      const ctx = {
        get(key) {return this[key]}, agents:{get:()=>({session})},
        llm:{async *stream() {
          for(const frame of frames) yield {type:'text-delta',text:JSON.stringify(frame)+'\n'}
          yield {type:'usage',usage:{inputTokens:952,cacheReadTokens:152,cacheWriteTokens:0,outputTokens:132}}
          yield {type:'finish',reason:{kind:'stop'}}
        }},
      }
      const custom=kind==='rules'
      const service = createSuggestionService(ctx,{stateOf:()=>({view:custom?{...view,cacheReadTokens:152}:view,...study?.state})})
      const started = await service.start('sample',study?.memory ?? [],{protocol:2,tracePrompt:true,traceOutput:true,traceContext:true,trigger:auto?'auto':'manual',
        ...custom ? {contextMode:'cached',generationRules} : {contextMode:'compact'}})
      const result = await service.poll('sample',started.requestId,true)
      if(kind==='wait') {
        assert.equal(result.localGate,'collecting')
        assert.equal(result.charged,false)
        assert.equal(result.promptTrace,undefined)
        fixtures[lang][kind]={...result,requestId:'example',latencyMs:2}
        continue
      }
      const expected = study ? study.expected : kind==='example'||kind==='long'||custom?3:kind==='silent'||kind==='retracted'||kind==='blocked'?0:2
      if (study?.route) assert.equal(result.decisionTrace?.prompt.route,study.route,lang+' '+kind)
      if(kind==='blocked') {
        assert.equal(result.rejections.externalAction,1)
        assert.equal(result.decisionTrace.frames[0].slots[1].stop,'primary')
      }
      assert.equal(result.suggestions.length,expected,JSON.stringify([lang,kind,result.outcome,result.rejections,result.decisionTrace]))
      assert.equal(result.decisionTrace.frames.length,frames.length)
      for (const [i,frame] of result.decisionTrace.frames.entries()) frame.elapsedMs=frames.length===1?845:604+i*240
      for (const [i,item] of result.promptTrace.evidence.entries()) item.elapsedMs=frames.length===1?846+i:605+i*240
      for (const cue of result.suggestions) cue.createdAt=0
      result.requestId='example'
      result.latencyMs=864
      result.prepareMs=12
      result.firstTextMs=415
      result.firstCandidateMs=result.promptTrace.evidence[0]?.elapsedMs??null
      fixtures[lang][kind]=result
    }
  }
  return fixtures
}
