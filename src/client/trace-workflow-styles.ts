// Sections share a spine. A separate timing view retains every raw event.
export const WORKFLOW_CSS = `
[data-nextcue-trace] .nt-operation .nt-event{display:flex;gap:4px 10px;flex-wrap:wrap;align-items:center;text-align:start;
 min-width:0;color:var(--sub);font:inherit;font-size:12px;padding:4px 6px;line-height:1.5;min-height:28px}
[data-nextcue-trace] .nt-operation .nt-event[aria-expanded=true]{color:var(--fg);background:color-mix(in srgb,var(--phase) 10%,transparent);
 box-shadow:inset 2px 0 var(--phase)}
[data-nextcue-trace] .nt-operation .nt-event:hover b,[data-nextcue-trace] .nt-operation [data-related=true] b,
[data-nextcue-trace] .nt-operation .nt-event[aria-expanded=true] b{color:var(--phase)}
[data-nextcue-trace] .nt-operation :is([data-stage=input],[data-stage=prompt]){position:relative;padding-right:18px}
[data-nextcue-trace] .nt-operation :is([data-stage=input],[data-stage=prompt]):after{
 content:'';width:5px;height:5px;border:solid var(--sub);border-width:1px 1px 0 0;transform:rotate(45deg);
 position:absolute;right:7px;opacity:.7}
[data-nextcue-trace] .nt-operation :is([data-stage=input],[data-stage=prompt])[aria-expanded=true]:after{transform:rotate(135deg)}
[data-nextcue-trace] .nt-operation .nt-event b{font-size:13px;font-weight:580}
[data-nextcue-trace] .nt-operation .nt-event strong{color:var(--fg);font-weight:550}
[data-nextcue-trace] .nt-operation .nt-event>time{margin-left:auto;font-size:11px;white-space:nowrap}
[data-nextcue-trace] .nt-phase-line{display:flex;flex-wrap:wrap;align-items:stretch}
[data-nextcue-trace] [data-workflow=start] .nt-event{gap:6px}
[data-nextcue-trace] [data-workflow=start] .nt-event+.nt-event:before,
[data-nextcue-trace] [data-direct=true] .nt-phase-line .nt-event+.nt-event:before,
[data-nextcue-trace] .nt-handling button+button:before{content:'→';color:var(--sub);font:13px system-ui}
[data-nextcue-trace] [data-direct=true] .nt-operation .nt-event{gap:4px 6px}
[data-nextcue-trace] [data-direct=true] .nt-phase-line [data-stage=display]{flex-basis:max-content}
[data-nextcue-trace] .nt-operation .nt-event .nt-picked{color:var(--mint);font-weight:550}
[data-nextcue-trace] .nt-picked:before{content:'→';margin-right:7px;color:var(--sub)}
[data-nextcue-trace] .nt-phase-line :is([data-stage=request],[data-stage=model],[data-stage=display]){flex:1}
[data-nextcue-trace] [data-workflow=start] .nt-event[data-stage=request]{flex-basis:max-content}
[data-nextcue-trace] .nt-operation [data-stage=entry]:only-child{width:100%;justify-content:space-between}
[data-nextcue-trace] .nt-operation [data-stage=entry]:first-child:not(:only-child) span{font-size:11.5px}
[data-nextcue-trace] [data-workflow=start] .nt-operation .nt-event b{font-size:12px;font-weight:510}
[data-nextcue-trace] .nt-operation .nt-event[data-stage=request] b{color:var(--sub)}
[data-nextcue-trace] .nt-operation .nt-event[data-stage=request][aria-expanded=true] b{color:var(--blue)}
[data-nextcue-trace] .nt-operation [data-stage=input], [data-nextcue-trace] .nt-operation [data-stage=prompt]{width:100%;gap:4px 9px}
[data-nextcue-trace] .nt-passage{display:grid;grid-template-columns:40px minmax(0,1fr);gap:6px;align-items:start;
 width:100%;line-height:1.52;font-size:12.5px}
[data-nextcue-trace] .nt-passage>span{font-size:11.5px;color:var(--sub)}
[data-nextcue-trace][lang=en] .nt-passage{grid-template-columns:4.1em minmax(0,1fr)}
[data-nextcue-trace] .nt-passage[data-role=previous]>span{font-size:11px;letter-spacing:-.3px}
[data-nextcue-trace] [data-stage=input]:has([data-role=previous]) .nt-passage{grid-template-columns:50px minmax(0,1fr)}
[data-nextcue-trace] .nt-passage:hover>span,[data-nextcue-trace] .nt-passage[data-active=true]>span{text-decoration:underline;text-underline-offset:3px;color:var(--blue)}
[data-nextcue-trace] .nt-passage[data-active=true] bdi{color:var(--fg)}
[data-nextcue-trace] .nt-passage[data-role=user] bdi,[data-nextcue-trace] .nt-passage[data-role=task] bdi{
 font-size:13px;color:var(--fg);font-weight:570}
[data-nextcue-trace] .nt-passage:is([data-role=user],[data-role=task])>span{color:var(--blue)}
[data-nextcue-trace] .nt-passage em{font-style:normal;padding-block:1px;border-radius:3px;
 color:var(--tone);background:color-mix(in srgb,var(--tone) 12%,transparent)}
[data-nextcue-trace] .nt-passage em[data-evidence=before]{--tone:var(--gold)}
[data-nextcue-trace] .nt-passage em[data-evidence=source]{background:none;color:var(--fg)}
[data-nextcue-trace] .nt-passage em[data-evidence=focus]{--tone:var(--blue)}
[data-nextcue-trace] .nt-operation .nt-rule[data-attention=true] :is(b,span:first-child){color:var(--gold)}
[data-nextcue-trace] .nt-passage em[data-evidence=after]{--tone:var(--mint)}
[data-nextcue-trace] .nt-passage em[data-evidence=sequence]{--tone:var(--blue)}
[data-nextcue-trace] .nt-passage em[data-evidence=quote],[data-nextcue-trace] .nt-cited{--tone:var(--violet);color:var(--tone)}
[data-nextcue-trace] .nt-cited{display:inline-flex;gap:3px;align-items:center;font-size:11.5px}
[data-nextcue-trace] .nt-duration>span:has(time){display:flex;align-items:center;gap:4px}
[data-nextcue-trace] .nt-more-sources>summary{cursor:pointer;color:var(--blue);padding-block:5px}
[data-nextcue-trace] .nt-selected-source{margin-bottom:8px;padding:0 0 9px;border-bottom:1px solid var(--edge)}
[data-nextcue-trace] .nt-selected-source>bdi{font-size:12.5px;padding-top:4px}
[data-nextcue-trace] .nt-selected-source .nt-row{flex-wrap:wrap;background:var(--mute);border-radius:5px;padding:0 6px;min-height:28px}
[data-nextcue-trace] [data-quote-locate]{width:100%;display:grid;grid-template-columns:auto minmax(0,1fr);
  gap:8px;text-align:start;color:var(--violet);margin-block:4px 2px;background:color-mix(in srgb,var(--violet) 9%,transparent)}
[data-nextcue-trace] [data-quote-locate] bdi{white-space:pre-wrap}
[data-nextcue-trace] .nt-rule,[data-nextcue-trace] .nt-facts{display:flex;flex-wrap:wrap;gap:3px 7px;align-items:baseline;width:100%;font-size:11.5px}
[data-nextcue-trace] .nt-rule{display:grid;grid-template-columns:auto minmax(0,1fr) max-content}
[data-nextcue-trace] .nt-operation [data-brief=true]{width:auto}
[data-nextcue-trace] .nt-operation [data-brief=true]+.nt-rule{flex:1 1 max-content}
[data-nextcue-trace] .nt-rule>span:first-child{font-size:14px;line-height:1;color:var(--blue)}
[data-nextcue-trace] .nt-operation .nt-rule b{font-size:12px;font-weight:500}
[data-nextcue-trace] .nt-rule>span:last-child:not(:first-child){margin-inline-start:auto}
[data-nextcue-trace] .nt-facts>span{color:var(--sub);background:var(--mute);border-radius:3px;padding:1px 6px}
[data-nextcue-trace] .nt-operation .nt-clipped{color:var(--gold)}
[data-nextcue-trace] .nt-frame-quote{display:grid;min-width:0;flex:1;gap:3px;align-items:baseline}
[data-nextcue-trace] .nt-frame-quote>span{display:flex;min-width:0;align-items:baseline;gap:6px}
[data-nextcue-trace] .nt-frame-quote code{color:var(--violet);white-space:nowrap}
[data-nextcue-trace] .nt-frame-quote bdi{color:var(--fg);overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
[data-nextcue-trace] .nt-verdict,[data-nextcue-trace] .nt-duration{display:flex;width:100%;min-width:0;flex-wrap:wrap;align-items:center;gap:3px 12px}
[data-nextcue-trace] .nt-operation .nt-verdict>strong{margin-left:auto;color:var(--tone);font-size:12.5px}
[data-nextcue-trace] .nt-duration{font-size:11.5px;gap:4px 9px;padding:3px 0 2px}
[data-nextcue-trace] .nt-duration time{color:var(--fg)}
[data-nextcue-trace] .nt-band{height:4px;flex:1;display:flex;border-radius:2px;overflow:hidden}
[data-nextcue-trace] .nt-band span{background:var(--sub)}
[data-nextcue-trace] .nt-band span:nth-child(2){background:var(--blue)}
[data-nextcue-trace] .nt-band span:nth-child(3){background:var(--violet)}
[data-nextcue-trace] .nt-band span:nth-child(4){background:var(--mint)}
[data-nextcue-trace] [data-workflow=filter] .nt-phase-line{gap:3px 0}
[data-nextcue-trace] [data-workflow=filter] .nt-event{flex:1 1 max-content;gap:2px 7px}
[data-nextcue-trace] [data-workflow=filter] .nt-event+.nt-event{border-left:1px solid var(--edge);border-radius:0 5px 5px 0;padding-left:12px}
[data-nextcue-trace] [data-workflow=filter] .nt-event b{font-size:12.5px;font-weight:520}
[data-nextcue-trace] .nt-check-strip,[data-nextcue-trace] .nt-check-strip span,[data-nextcue-trace] .nt-step-label{
 display:inline-flex;flex-wrap:wrap;align-items:center;gap:4px}
[data-nextcue-trace] .nt-check-strip{gap:3px}
[data-nextcue-trace] .nt-check-strip span{color:var(--tone);border-radius:4px;padding:2px;
 background:color-mix(in srgb,var(--tone) 12%,transparent)}
[data-nextcue-trace] .nt-step-label svg{flex:none;color:var(--tone)}
[data-nextcue-trace] .nt-operation [data-stage=rank][data-tone=gold] b{color:var(--gold)}
[data-nextcue-trace] .nt-check-strip [data-selected=true]{box-shadow:inset 0 0 0 1px var(--tone)}
[data-nextcue-trace] .nt-phase[data-direct=true] .nt-phase-line{gap:2px 3px;align-items:center}
[data-nextcue-trace] .nt-phase[data-direct=true] .nt-operation .nt-event{flex:0 1 auto;min-height:28px;gap:5px;font-size:11.5px}
[data-nextcue-trace] .nt-phase[data-direct=true] .nt-event b{font-size:12px;font-weight:500}
[data-nextcue-trace] .nt-phase[data-direct=true] .nt-event[data-stage=display]{margin-left:auto}
[data-nextcue-trace] .nt-phase[data-direct=true] .nt-phase-line [data-stage=display]:before{content:none}
[data-nextcue-trace] [data-direct=true] .nt-phase-line .nt-event[data-stage=rank]:before{content:'·'}
[data-nextcue-trace] [data-direct=true] .nt-operation [data-stage=rank] b{color:var(--sub)}
[data-nextcue-trace] .nt-handling{display:flex;gap:1px;flex-wrap:wrap;align-items:center;line-height:1.4;font-size:12px}
[data-nextcue-trace] .nt-handling>span{margin:0 4px 0 6px;color:var(--sub)}
[data-nextcue-trace] .nt-handling .nt-event{gap:7px;padding:3px 4px}
[data-nextcue-trace] .nt-handling .nt-event b{font-size:12px;color:var(--tone)}
[data-nextcue-trace] .nt-handling .nt-step-label{flex-wrap:nowrap}
[data-nextcue-trace] .nt-handling .nt-event:before{margin-right:1px}
[data-nextcue-trace] .nt-handling .nt-event:not(:first-of-type):before{content:'';width:10px;height:1px;background:var(--edge)}
[data-nextcue-trace] .nt-passage em[data-evidence=before]{text-decoration:line-through}
[data-nextcue-trace] .nt-passage em[data-evidence=after]{text-decoration:underline;text-underline-offset:2px}
[data-nextcue-trace] .nt-timers{justify-content:flex-end;border-top:0;background:none}
[data-nextcue-trace] .nt-timers>span{margin-right:auto}
[data-nextcue-trace] .nt-events[data-sequence=false] .nt-branches[data-single=true] .nt-return .nt-frame:not(:has(.nt-fault)){display:none}
[data-nextcue-trace] .nt-events[data-sequence=false] .nt-branches[data-single=true] .nt-return:not(:has(.nt-lanes,.nt-fault)){display:none}
[data-nextcue-trace] .nt-events[data-sequence=false] .nt-branches:not(:has(.nt-lanes,.nt-fault,.nt-return+.nt-return)){display:none}
@container nt (max-width:350px) {
 [data-nextcue-trace] .nt-check-strip span{padding:1px}
 [data-nextcue-trace] .nt-check-strip{gap:2px}
 [data-nextcue-trace] .nt-operation .nt-event{padding:2px 4px;min-height:25px}
 [data-nextcue-trace] .nt-operation .nt-event[data-stage=prompt]{padding-right:15px}
 [data-nextcue-trace] .nt-operation .nt-event[data-stage=input]{padding-right:13px;gap:2px}
 [data-nextcue-trace] .nt-passage[data-role=user] bdi{font-size:12.5px}
 [data-nextcue-trace] .nt-handling .nt-event{padding-inline:2px;gap:3px}
}
@container nt (max-width:375px) or ((min-width:724px) and (max-width:794px)){
 [data-nextcue-trace] .nt-operation .nt-event{column-gap:7px}
 [data-nextcue-trace] .nt-operation .nt-event b{font-size:12px}
 [data-nextcue-trace] .nt-passage{grid-template-columns:37px minmax(0,1fr);gap:5px;font-size:12px}
 [data-nextcue-trace] .nt-verdict{column-gap:7px}
 [data-nextcue-trace] .nt-handling .nt-step-label svg{display:none}
 [data-nextcue-trace] .nt-operation .nt-event[data-stage=request]{flex-basis:max-content}
}
`
