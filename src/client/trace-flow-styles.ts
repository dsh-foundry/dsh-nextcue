// A single panel per stage. The side-by-side view adapts to the space
// actually left for the workflow, independently of the inspector width.
export const FLOW_CSS = `
[data-nextcue-trace] .nt-events[data-sequence=false]{container:flow / inline-size;padding:10px 12px 16px 8px}
[data-nextcue-trace] .nt-flow-node{
 --phase:var(--blue);--space:32px;--badge:22px;--gap:7px;--gutter:12px;--step:11px;--head:36px;
 position:relative;display:grid;grid-template-columns:minmax(0,1fr);margin-left:var(--space);
 background:var(--panel);border:1px solid var(--rim);border-radius:9px;padding:0 var(--gutter) 10px}
[data-nextcue-trace] [data-flow-node=choice]{--phase:var(--violet)}
[data-nextcue-trace] [data-flow-node=output]{--phase:var(--mint)}
[data-nextcue-trace] .nt-flow-node+.nt-flow-node{margin-top:var(--step)}
[data-nextcue-trace] .nt-flow-node:not(:last-child):before{content:'';position:absolute;pointer-events:none;
 left:calc(var(--badge)/2 - var(--space) - 1px);top:calc((var(--head) + var(--badge))/2 + 3px);
 height:calc(100% + var(--step) - var(--badge) - 4px);width:1px;background:var(--rim)}
[data-nextcue-trace] .nt-flow-node>*{grid-column:1/-1;min-width:0}
[data-nextcue-trace] .nt-flow-node .nt-node-head{display:flex;align-items:center;flex-wrap:wrap;
 min-height:var(--head);gap:2px 7px;margin-bottom:8px;border-bottom:1px solid var(--rim)}
[data-nextcue-trace] .nt-node-head h4{font-size:14px;font-weight:650;letter-spacing:.02em;margin-right:auto}
[data-nextcue-trace] .nt-node-head button{display:flex;align-items:center;gap:4px;padding:2px 3px;line-height:1.5}
[data-nextcue-trace] .nt-node-head h4 button{padding:0;min-height:28px;margin-left:calc(-1 * (var(--space) + var(--gutter) + 1px))}
[data-nextcue-trace] .nt-node-head h4 button:disabled{opacity:1}
[data-nextcue-trace] .nt-node-head h4 button>span{font:600 11px/1 var(--mono);color:var(--sub);width:var(--badge);height:var(--badge);
 margin-right:calc(var(--space) + var(--gutter) - var(--badge) - 3px);display:grid;place-items:center;border-radius:50%;
 border:1px solid var(--rim);background:var(--panel)}
[data-nextcue-trace] .nt-node-head h4 button>svg{color:var(--sub);flex:none}
[data-nextcue-trace] .nt-node-head h4 button>svg:first-of-type{margin-right:3px}
[data-nextcue-trace] .nt-node-head h4 button:is(:hover:not(:disabled),[aria-expanded=true]){color:var(--phase);background:transparent}
[data-nextcue-trace] .nt-node-head h4 button:is(:hover:not(:disabled),[aria-expanded=true])>span{
 color:var(--phase);border-color:var(--phase);background:color-mix(in srgb,var(--phase) 14%,var(--panel))}
[data-nextcue-trace] .nt-node-head [data-open-raw]{color:var(--sub);font-size:12px;gap:5px}
[data-nextcue-trace] .nt-node-head [data-open-raw]:hover{color:var(--violet)}
[data-nextcue-trace] .nt-node-head [data-linked-turn]{color:var(--blue);font-size:12px}
[data-nextcue-trace] .nt-node-head .nt-score-key{padding:0;gap:4px;font-size:12px}
[data-nextcue-trace] .nt-node-head .nt-score-key svg{display:none}
[data-nextcue-trace] .nt-flow-node .nt-operation .nt-event[data-stage=input]{gap:4px;padding:1px 0;background:none;box-shadow:none}
[data-nextcue-trace] .nt-flow-node .nt-operation [data-stage=input]:focus-visible{outline:1px solid var(--blue);outline-offset:3px}
[data-nextcue-trace] .nt-flow-node .nt-operation [data-stage=input]:after{content:none}
[data-nextcue-trace] .nt-input-summary:has(+.nt-passage){padding-bottom:10px;border-bottom:1px solid var(--rim);margin-bottom:3px}
[data-nextcue-trace] .nt-flow-node .nt-passage{padding:1px 3px;border-radius:4px}
[data-nextcue-trace] .nt-flow-node .nt-passage:is(:hover,[data-active=true]){background:var(--mute)}
[data-nextcue-trace] .nt-flow-node .nt-passage[data-role=user] bdi{font-size:13.5px;font-weight:570;line-height:1.55}
[data-nextcue-trace] .nt-passage em:is([data-evidence=focus],[data-evidence=after]){background:color-mix(in srgb,var(--tone) 10%,transparent)}
[data-nextcue-trace] .nt-flow-node .nt-branches{background:none;margin:0;padding:0}
[data-nextcue-trace] .nt-flow-node .nt-branches:after{display:none}
[data-nextcue-trace] .nt-flow-node .nt-frame{border:0;padding:2px 3px}
[data-nextcue-trace] .nt-flow-node .nt-frame:before{display:none}
[data-nextcue-trace] .nt-flow-node .nt-return+.nt-return{margin-top:6px}
[data-nextcue-trace] .nt-flow-node .nt-lanes{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:var(--gap);padding:0}
[data-nextcue-trace] .nt-flow-node [data-options="2"]{grid-template-columns:repeat(2,minmax(0,1fr))}
[data-nextcue-trace] .nt-flow-node [data-options="1"]{grid-template-columns:1fr}
[data-nextcue-trace] .nt-flow-node .nt-lanes li{display:flex;position:relative;background:none;min-width:0}
[data-nextcue-trace] .nt-flow-node .nt-lane-row{width:100%;padding:0}
[data-nextcue-trace] .nt-flow-node .nt-lane-row:before,[data-nextcue-trace] .nt-flow-node .nt-lane-row:after{display:none}
[data-nextcue-trace] .nt-flow-node .nt-lanes li .nt-lane-row button{
 --gauge:clamp(58px,17cqi,86px);display:flex;flex-direction:column;align-items:center;justify-content:space-between;
 height:100%;width:100%;gap:5px;padding:7px 3px;line-height:1.35;text-align:center;color:var(--fg);
 background:var(--surface);border:1px solid var(--edge);border-radius:6px;box-shadow:none}
[data-nextcue-trace] .nt-flow-node .nt-direction>span{order:-1;align-items:center;justify-content:center;gap:3px}
[data-nextcue-trace] .nt-flow-node .nt-direction b{color:var(--fg);font-size:13px;font-weight:600}
[data-nextcue-trace] .nt-flow-node .nt-direction .nt-lane-verdict{display:none}
[data-nextcue-trace] .nt-flow-node .nt-branch-state{max-width:100%;justify-content:center;text-align:center;font-size:11.5px}
[data-nextcue-trace] .nt-flow-node .nt-branch-state>span:not(.nt-sr){overflow-wrap:anywhere;text-wrap:balance}
[data-nextcue-trace] .nt-flow-node .nt-lanes [data-primary=true] .nt-branch-state{color:var(--mint)}
[data-nextcue-trace] .nt-flow-node .nt-lanes li[data-primary=true]{--phase:var(--mint)}
[data-nextcue-trace] .nt-flow-node .nt-lanes [data-preview=true] .nt-lane-row button{
 background:color-mix(in srgb,var(--phase) 11%,var(--panel));border-color:color-mix(in srgb,var(--phase) 68%,var(--rim))}
[data-nextcue-trace] .nt-flow-node .nt-lanes li .nt-lane-row button:focus-visible{outline-offset:1px}
[data-nextcue-trace] .nt-flow-node .nt-lanes li .nt-lane-row button:hover{border-color:var(--phase)}
[data-nextcue-trace] .nt-score-ring[data-gauge=true]{width:var(--gauge);height:calc(var(--gauge) * .55556);color:var(--tone);align-items:end}
[data-nextcue-trace] .nt-lanes [data-pass=true] [data-gauge=true]{color:var(--accent-mint)}
[data-nextcue-trace] .nt-lanes li[data-tone=gold] [data-gauge=true][data-valid=true][data-unchecked=false]{color:var(--accent-gold)}
[data-nextcue-trace] [data-gauge=true]:is([data-valid=false],[data-unchecked=true]){color:var(--sub)}
[data-nextcue-trace] [data-gauge=true] span[data-digits]{font-size:calc(var(--gauge) * .253);font-weight:620;padding-bottom:1px}
[data-nextcue-trace] [data-gauge=true] span[data-digits="3"]{font-size:calc(var(--gauge) * .21)}
[data-nextcue-trace] [data-gauge=true] span[data-digits="4"]{font-size:calc(var(--gauge) * .164)}
[data-nextcue-trace] .nt-flow-node .nt-lanes[data-options="1"] li .nt-lane-row button{display:grid;grid-template-columns:auto minmax(0,1fr) fit-content(38%);gap:8px;text-align:left;padding:6px 11px;--gauge:62px}
[data-nextcue-trace] .nt-flow-node [data-options="1"] .nt-direction>span{order:0;justify-content:start}
[data-nextcue-trace] .nt-flow-node [data-options="1"] .nt-score-ring{grid-row:1}
[data-nextcue-trace] .nt-flow-node [data-options="1"] .nt-lane-row .nt-branch-state{max-width:100%;justify-self:end}
[data-nextcue-trace] .nt-flow-node [data-options="1"] li:not([data-tone=gold]) .nt-lane-verdict{display:inline;font-weight:400}
[data-nextcue-trace] .nt-flow-node .nt-flow-result{position:relative;margin:0;padding:0 2px}
[data-nextcue-trace] .nt-flow-node>.nt-node-head+p{margin:0}
[data-nextcue-trace] .nt-flow-result [data-output-inspect]{display:block;width:100%;padding:0;text-align:start}
[data-nextcue-trace] .nt-flow-result [data-output-inspect]:hover{background:transparent}
[data-nextcue-trace] .nt-flow-result [data-output-inspect]:hover .nt-flow-result-label b{text-decoration:underline;text-underline-offset:3px}
[data-nextcue-trace] .nt-flow-result-label,[data-nextcue-trace] .nt-flow-result [data-restore-primary]{
 display:flex;align-items:center;gap:2px 6px;flex-wrap:wrap;font-size:12px;color:var(--tone)}
[data-nextcue-trace] .nt-flow-result-label{min-height:20px;margin-bottom:4px;line-height:1.4}
[data-nextcue-trace] .nt-flow-result[data-result-kind=preview] .nt-flow-result-label{padding-right:86px}
[data-nextcue-trace] .nt-flow-result-label b{color:var(--tone)}
[data-nextcue-trace] .nt-flow-result-label span{color:var(--sub)}
[data-nextcue-trace] .nt-flow-result [data-restore-primary]{color:var(--mint);position:absolute;right:0;top:-2px}
[data-nextcue-trace] .nt-flow-result bdi{display:block;font-size:14px;font-weight:480;line-height:1.65;white-space:pre-wrap;user-select:text}
[data-nextcue-trace] .nt-flow-result mark{color:var(--gold);background:color-mix(in srgb,var(--gold) 20%,transparent)}
[data-nextcue-trace] .nt-flow-result-label .nt-flow-result-reason{color:var(--tone);margin-right:auto;font-weight:550;font-size:12px}
[data-nextcue-trace] .nt-flow-result-empty{color:var(--sub)}
[data-nextcue-trace] .nt-flow-node .nt-branch-state code,[data-nextcue-trace] .nt-flow-node .nt-direction [data-raw-index]{display:none}
@container flow (max-width:410px){
 [data-nextcue-trace] .nt-node-head [data-open-raw] span{display:none}
 [data-nextcue-trace] .nt-node-head [data-open-raw]{min-height:26px;padding-inline:5px}
}
@container flow (max-width:325px){
 [data-nextcue-trace] .nt-node-head .nt-score-key:has([data-cutoff])>span:first-child{display:none}
 [data-nextcue-trace] .nt-node-head .nt-score-key [data-cutoff]:before{content:none}
 [data-nextcue-trace] .nt-flow-node .nt-node-head{column-gap:2px}
}
@container flow (max-width:300px){
 [data-nextcue-trace] .nt-flow-node .nt-flow-result-label{font-size:11px;gap:2px 5px}
 [data-nextcue-trace] .nt-flow-node .nt-flow-result-label>span:nth-of-type(2):not(.nt-flow-result-reason){display:none}
 [data-nextcue-trace] .nt-flow-node .nt-lanes[data-options="1"] li .nt-lane-row button{padding-inline:5px;gap:5px;--gauge:54px}
}
@container flow (max-width:375px){
 [data-nextcue-trace] .nt-flow-node{--space:27px;--badge:21px;--gap:4px;--gutter:6px;--head:32px;--step:8px}
 [data-nextcue-trace] .nt-flow-node .nt-direction b{font-size:12px}
 [data-nextcue-trace] .nt-flow-node .nt-branch-state{gap:2px;font-size:11px}
 [data-nextcue-trace] .nt-flow-node .nt-branch-state svg{width:12px;height:12px}
 [data-nextcue-trace] .nt-node-head h4 button>svg:first-of-type{display:none}
 [data-nextcue-trace] .nt-node-head h4{font-size:13px}
 [data-nextcue-trace] .nt-node-head .nt-score-key{font-size:11px}
 [data-nextcue-trace] .nt-flow-node .nt-passage{padding:0}
 [data-nextcue-trace] .nt-flow-node .nt-passage[data-role=user] bdi{font-size:12.5px}
}
@container tracebody (max-height:735px){
 [data-nextcue-trace] .nt-flow-node{padding-bottom:8px;--head:32px;--step:8px}
 [data-nextcue-trace] .nt-flow-node .nt-node-head{margin-bottom:6px}
 [data-nextcue-trace] .nt-input-summary:has(+.nt-passage){padding-bottom:6px}
 [data-nextcue-trace] .nt-flow-node .nt-operation .nt-event[data-stage=input]{row-gap:2px}
 [data-nextcue-trace] .nt-flow-node .nt-lanes li .nt-lane-row button{--gauge:clamp(56px,16cqi,74px);gap:4px;padding-block:6px}
 [data-nextcue-trace] .nt-flow-node .nt-flow-result bdi{font-size:13.5px;line-height:1.53}
}
@container flow (width < 255px){
 [data-nextcue-trace] [data-split=true] .nt-flow-node{--space:0px;--gutter:6px}
 [data-nextcue-trace] [data-split=true] .nt-flow-node:before{display:none}
 [data-nextcue-trace] [data-split=true] .nt-node-head h4 button{margin:0}
 [data-nextcue-trace] [data-split=true] .nt-node-head h4 button>span{margin-right:1px}
 [data-nextcue-trace] .nt-flow-node .nt-lanes li .nt-lane-row button{--gauge:54px;padding-inline:2px}
 [data-nextcue-trace] .nt-flow-node .nt-lanes li .nt-direction b{font-size:11.5px}
 [data-nextcue-trace] .nt-flow-result[data-result-kind=preview] .nt-flow-result-label{padding-right:0}
 [data-nextcue-trace] .nt-flow-result [data-restore-primary]{position:static;padding-inline:0}
 [data-nextcue-trace] .nt-flow-node .nt-passage bdi{font-size:12px}
 [data-nextcue-trace] .nt-flow-node .nt-flow-result bdi{font-size:12.5px}
}
@container flow (width < 218px){
 [data-nextcue-trace] .nt-flow-node .nt-lanes[data-options]{grid-template-columns:minmax(0,1fr)}
 [data-nextcue-trace] .nt-flow-node .nt-lanes[data-options] li .nt-lane-row button{
   display:grid;grid-template-columns:auto minmax(0,1fr);gap:2px 5px;padding:5px;--gauge:54px}
 [data-nextcue-trace] .nt-flow-node .nt-lanes[data-options] .nt-score-ring{grid-row:1/3}
 [data-nextcue-trace] .nt-flow-node .nt-lanes[data-options] .nt-direction>span{grid-area:1/2;justify-content:center}
 [data-nextcue-trace] .nt-flow-node .nt-lanes[data-options] .nt-lane-verdict{display:none}
 [data-nextcue-trace] .nt-flow-node .nt-lanes[data-options] .nt-lane-row .nt-branch-state{
   grid-area:2/2;min-width:0;justify-self:center}
 [data-nextcue-trace] .nt-flow-node .nt-passage{display:block;line-height:1.45}
 [data-nextcue-trace] .nt-flow-node .nt-passage>span{display:block;font-size:11px}
}
@container flow (width < 152px){
 [data-nextcue-trace] [data-split=true] .nt-flow-node{--gutter:3px}
 [data-nextcue-trace] [data-split=true] .nt-node-head h4 button>span{display:none}
 [data-nextcue-trace] [data-split=true] .nt-node-head h4{font-size:12px}
 [data-nextcue-trace] .nt-flow-node .nt-lanes[data-options] li .nt-lane-row button{display:flex;flex-direction:column;padding:4px 1px}
 [data-nextcue-trace] .nt-flow-node .nt-lanes[data-options] .nt-direction>span{order:-1}
}
@container flow (width < 220px){
 [data-nextcue-trace] .nt-exposures{margin:0;background:none}
 [data-nextcue-trace] .nt-exposure-row{padding-inline-start:0}
 [data-nextcue-trace] .nt-exposure-row:before{display:none}
 [data-nextcue-trace] button[data-exposure]{grid-template-columns:minmax(0,1fr);gap:2px;padding:4px}
}
`
