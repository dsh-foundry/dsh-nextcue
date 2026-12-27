// A separate, fictional session with four unmistakeable prior outcomes.
export function sampleFeedback(intent, action, before) {
  const entries=[]
  for(let turn=1;turn<=4;turn++) {
    const ts=before-30000+turn*100
    const base={ts,build:'0.1.0-beta.1',turn,sessionId:'earlier',turnKey:'earlier:turn:'+turn,
      opportunityId:'earlier:'+turn,trigger:'auto',attemptId:'before-'+turn}
    const cue={...base,source:'model.followup',kind:'next',intent,carrier:'ghost',position:0,
      cueId:'cue.'+turn,slateId:'slate.'+turn,candidateId:'option.'+turn,exposureId:'view.'+turn}
    entries.push({...base,event:'model-call',modelOutcome:'accepted',requestId:'call.'+turn},
      {...cue,ts:ts+1,event:'impression'})
    if(action==='send') entries.push({...cue,ts:ts+2,event:'accept'})
    entries.push({...cue,ts:ts+3,event:action,edited:false})
  }
  return entries
}
