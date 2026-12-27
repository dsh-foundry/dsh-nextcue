// The inspector and the trace have independent scroll containers. The
// splitter consumes physical space, so it never covers a scrollbar.
export const REQUEST_SPLIT_WIDTH = 740
export const PROCESS_CSS = `
[data-nextcue-trace] .nt-diagnosis{background:color-mix(in srgb,var(--tone) 8%,transparent);font-size:12px;margin-top:5px;
  border-inline-start:3px solid var(--tone);padding:6px 9px;border-radius:2px 7px 7px 2px}
[data-nextcue-trace] .nt-diagnosis b{display:block;margin-bottom:2px}
[data-nextcue-trace] .nt-compare{font-size:12px}
[data-nextcue-trace] .nt-compare thead{position:sticky;top:0;z-index:1;background:var(--dsw-alias-bg-layer-1,Canvas)}
[data-nextcue-trace] .nt-tools-main [data-compare][aria-expanded=true] span{display:block}
[data-nextcue-trace] .nt-compare-options,[data-nextcue-trace] .nt-compare label{
  display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap;min-width:0}
[data-nextcue-trace] .nt-compare-options{margin:2px 0 8px}
[data-nextcue-trace] [data-diff-only]{font-size:11.5px;border:1px solid var(--edge)}
[data-nextcue-trace] [data-diff-only][aria-pressed=true]{color:var(--blue);background:color-mix(in srgb,var(--blue) 10%,transparent)}
[data-nextcue-trace] .nt-compare select{max-width:150px;background:var(--dsw-alias-bg-layer-1,Canvas);border:1px solid var(--edge)}
[data-nextcue-trace] .nt-compare table{border-collapse:collapse;width:100%;table-layout:fixed;font-size:11.5px;line-height:1.45}
[data-nextcue-trace] .nt-compare th,[data-nextcue-trace] .nt-compare td{
  padding:5px 6px;overflow-wrap:anywhere;text-align:end;border-top:1px solid color-mix(in srgb,var(--edge) 58%,transparent)}
[data-nextcue-trace] .nt-compare th:first-child{text-align:start;color:var(--sub);width:32%;font-weight:400}
[data-nextcue-trace] .nt-compare [data-different=true] td:last-child{background:color-mix(in srgb,var(--blue) 9%,transparent);font-weight:550}
[data-nextcue-trace] .nt-compare th.nt-compare-group{color:var(--fg);background:var(--mute);font-weight:550}
[data-nextcue-trace] .nt-compare td small{display:inline-block;margin-left:5px;font:11px/1.5 var(--mono);color:var(--sub);white-space:nowrap}
[data-nextcue-trace] .nt-compare p{font-size:11.5px;margin:6px 0 9px}
[data-nextcue-trace] .nt-workbench{position:relative;isolation:isolate;display:flex;flex-direction:column;height:100%;min-width:0;min-height:0;
  overflow-wrap:anywhere;--rail:17px;--line:color-mix(in srgb,var(--blue) 44%,var(--edge))}
[data-nextcue-trace] .nt-timeline{display:flex;flex:1;min-height:0;position:relative}
[data-nextcue-trace] .nt-event-tools,[data-nextcue-trace] .nt-event-tools b,[data-nextcue-trace] .nt-inspector-head,
[data-nextcue-trace] .nt-inspector-head>span,[data-nextcue-trace] .nt-inspector-head>div,
[data-nextcue-trace] .nt-event-tools button,[data-nextcue-trace] .nt-inspector-head button{display:flex;align-items:center;gap:5px}
[data-nextcue-trace] .nt-event-tools{padding:5px var(--pad);color:var(--sub);font-size:11.5px;flex-wrap:wrap;
  gap:3px;border-block:1px solid var(--edge);background:color-mix(in srgb,var(--fg) 2.4%,transparent)}
[data-nextcue-trace] .nt-event-tools b{font-size:12px;margin-inline-end:auto}
[data-nextcue-trace] .nt-event-tools b svg{color:var(--blue)}
[data-nextcue-trace] .nt-event-tools>span{font:11px/1.6 var(--mono);margin-right:4px}
[data-nextcue-trace] .nt-event-tools button{gap:4px;min-height:24px;line-height:1.4;padding:2px 6px;border-radius:5px}
[data-nextcue-trace] .nt-event-tools svg,[data-nextcue-trace] .nt-inspector-head svg{flex:none}
[data-nextcue-trace] button[data-trace-replay],[data-nextcue-trace] .nt-event-tools button:is([aria-expanded=true],[aria-pressed=true]){
  color:var(--blue);background:color-mix(in srgb,var(--blue) 9%,transparent)}
[data-nextcue-trace] .nt-tools-main{border-top:0;gap:3px;background:transparent}
[data-nextcue-trace] .nt-tools-main [data-trace-replay][data-playing=false]{color:var(--sub);background:transparent}
[data-nextcue-trace] .nt-tools-main [data-trace-replay][data-playing=false]:hover{background:var(--mute);color:var(--fg)}
[data-nextcue-trace] .nt-comparison{flex:1;overflow:auto;scrollbar-width:thin;padding:8px var(--pad)}
[data-nextcue-trace] .nt-comparison+.nt-timeline,[data-nextcue-trace] .nt-workbench:has(.nt-comparison) .nt-timers{display:none}
[data-nextcue-trace] .nt-comparison .nt-compare{margin:0 0 3px}
[data-nextcue-trace] .nt-diagnostics>summary{cursor:pointer;font-size:12px;color:var(--blue);padding:5px}
[data-nextcue-trace] .nt-events{flex:1;min-width:0;overflow:auto;scrollbar-width:thin;scroll-padding-block:6px;
  padding:6px calc(var(--pad) - 6px) 12px;overflow-anchor:none}
[data-nextcue-trace] [data-sequence=true] .nt-event{display:grid;width:100%;text-align:start;align-items:center;position:relative;
  grid-template-columns:23px minmax(64px,1.05fr) minmax(0,2.4fr) auto 10px;gap:8px;font-size:12.5px;line-height:1.5;
  padding:4px 6px;border-radius:5px;min-height:33px;color:var(--sub)}
[data-nextcue-trace] [data-sequence=true] .nt-event>span:first-child{color:var(--tone);display:grid;place-items:center;position:relative;
  width:23px;height:23px;border:1px solid color-mix(in srgb,var(--tone) 34%,var(--edge));border-radius:7px;
  background:color-mix(in srgb,var(--tone) 10%,transparent)}
[data-nextcue-trace] [data-sequence=true] .nt-event:is([data-stage=entry],[data-stage=action])>span:first-child{border-radius:50%}
[data-nextcue-trace] [data-sequence=true] .nt-event[data-last=false]::before,[data-nextcue-trace] [data-sequence=true] .nt-event:not(:first-child)::after{
  content:'';position:absolute;left:var(--rail);top:calc(50% + 11px);height:calc(50% - 11px);width:1.5px;background:var(--line)}
[data-nextcue-trace] [data-sequence=true] .nt-event:not(:first-child)::after{top:0}
[data-nextcue-trace] .nt-event[aria-expanded=true]{background:color-mix(in srgb,var(--tone) 10%,transparent);
  box-shadow:inset 2px 0 var(--tone);color:var(--fg)}
[data-nextcue-trace] [data-sequence=true] .nt-event[data-related=true]>span:first-child{border-color:var(--tone);background:color-mix(in srgb,var(--tone) 18%,transparent)}
[data-nextcue-trace] .nt-event[data-related=true] b,[data-nextcue-trace] .nt-event[data-related=true] .nt-event-value{color:var(--tone)}
[data-nextcue-trace] .nt-event-value{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-size:11.5px;min-width:0}
[data-nextcue-trace] .nt-event[aria-expanded=true] .nt-event-value{color:var(--tone);font-weight:550}
[data-nextcue-trace] .nt-event time{text-align:end;white-space:nowrap;font-size:11px}
[data-nextcue-trace] .nt-event time[data-derived=true]{font:11px/1.4 var(--mono);color:var(--sub)}
[data-nextcue-trace] .nt-chevron{font:16px/1 system-ui;display:grid;place-items:center}
[data-nextcue-trace] .nt-event[aria-expanded=true] .nt-chevron{color:var(--tone)}
[data-nextcue-trace] .nt-timing-key{font-size:11px;margin-left:38px}
[data-nextcue-trace] .nt-inspector{min-height:0;display:flex;flex-direction:column;min-width:0;
  --mark:color-mix(in srgb,var(--tone) 33%,var(--edge))}
[data-nextcue-trace] .nt-workbench[data-split=true] .nt-events{flex:0 0 45%;padding-inline:6px;overscroll-behavior:contain}
[data-nextcue-trace] .nt-workbench[data-split=true] .nt-events[data-sequence=true]{container:sequence / inline-size}
[data-nextcue-trace] :is(.nt-timeline,.nt-run-tools)>.nt-inspector{flex:1;container:inspector / inline-size;--pad:12px}
[data-nextcue-trace] .nt-splitter{display:grid;position:relative;place-items:center;cursor:col-resize;touch-action:none;flex:none;user-select:none}
[data-nextcue-trace] .nt-splitter:before,[data-nextcue-trace] .nt-splitter:after{content:'';position:absolute;background:var(--rim);
  width:1px;height:100%}
[data-nextcue-trace] .nt-splitter:after{width:3px;height:28px;border-radius:3px;background:var(--sub)}
[data-nextcue-trace] .nt-splitter:is(:hover,:focus-visible,:active):after{background:var(--blue)}
[data-nextcue-trace] .nt-splitter:is(:hover,:focus-visible,:active):before{background:color-mix(in srgb,var(--blue) 55%,transparent)}
[data-nextcue-trace] .nt-scene-body{overscroll-behavior:contain}
[data-nextcue-trace] .nt-workbench[data-expanded=true] :is(.nt-events,.nt-timers,.nt-run-tools[data-open=false]){display:none}
[data-nextcue-trace] .nt-workbench[data-expanded=true] .nt-inspector{border:none}
[data-nextcue-trace] :is(.nt-inspector,.nt-run-tools):focus{outline:none}
[data-nextcue-trace] .nt-workbench[data-tools=true] :is(.nt-timeline>.nt-inspector,.nt-timers){display:none}
[data-nextcue-trace] .nt-run-tools[data-open=true]{
 --pad:11px;display:flex;flex-direction:column;min-height:0;height:100%;overflow:auto;scrollbar-width:thin;overscroll-behavior:contain}
[data-nextcue-trace] .nt-run-tools [data-request-label]{font-size:11.5px;color:var(--sub)}
[data-nextcue-trace] [data-request-attempt]{
  margin-inline-end:3px;min-height:26px;padding:2px 5px;cursor:pointer;
  font:inherit;font-size:12px;line-height:1.4;color:var(--fg);background:var(--mute);border:1px solid var(--rim);border-radius:5px}
[data-nextcue-trace] [data-request-attempt]:hover{border-color:var(--sub)}
[data-nextcue-trace] [data-request-attempt]:focus-visible{outline:2px solid var(--blue);outline-offset:1px}
[data-nextcue-trace] [data-request-attempt] option{color:var(--fg);background:var(--surface)}
[data-nextcue-trace] .nt-run-tools>.nt-inspector-head{position:sticky;top:0;z-index:1}
@container tracebody (width < ${REQUEST_SPLIT_WIDTH}px){
  [data-nextcue-trace] .nt-workbench[data-tools=true] :is(.nt-timeline,.nt-comparison){display:none}
}
@container tracebody (min-width:${REQUEST_SPLIT_WIDTH}px){
  [data-nextcue-trace] .nt-workbench[data-tools=true]{
    display:grid;grid-template-columns:minmax(0,1fr) clamp(340px,43%,472px);grid-template-rows:minmax(0,1fr)}
  [data-nextcue-trace] .nt-run-tools[data-open=true]{grid-area:1/2;border-inline-start:1px solid var(--edge)}
  [data-nextcue-trace] .nt-workbench[data-tools=true] :is(.nt-timeline,.nt-comparison){grid-area:1/1;min-width:0}
}
[data-nextcue-trace] .nt-run-tools[data-open=false] .nt-run-log{display:none}
[data-nextcue-trace] [data-expand-scene][aria-pressed=true]{color:var(--blue);border-color:var(--blue)}
[data-nextcue-trace] .nt-inspector-head{gap:7px;padding:7px var(--pad);background:var(--panel);
  flex-wrap:wrap;border-bottom:1px solid var(--edge);flex:none;font-size:13px;line-height:1.4}
[data-nextcue-trace] .nt-inspector-head>span{color:var(--tone)}
[data-nextcue-trace] .nt-inspector-head code{color:var(--sub);font-size:11px}
[data-nextcue-trace] .nt-inspector-head>div{margin-inline-start:auto;gap:3px;color:var(--sub);font-size:11.5px;line-height:1}
[data-nextcue-trace] .nt-inspector-head button{padding:4px;border:1px solid var(--rim);border-radius:5px;color:var(--fg)}
[data-nextcue-trace] .nt-inspector-head button:first-child{margin-right:2px}
[data-nextcue-trace] .nt-inspector-head button[data-expand-scene]{margin-left:3px}
[data-nextcue-trace] .nt-scene-body{padding:10px var(--pad);overflow:auto;min-height:0;scrollbar-width:thin;font-size:12px;scroll-padding-block:8px;overflow-anchor:none}
[data-nextcue-trace] .nt-scene-body>button.nt-link{display:block}
[data-nextcue-trace] .nt-scene{user-select:text}
[data-nextcue-trace] .nt-scene>dl{gap:5px 8px}
[data-nextcue-trace] .nt-scene>.nt-row{flex-wrap:wrap}
[data-nextcue-trace] .nt-scene>.nt-row>span[data-tone]{color:var(--tone)}
[data-nextcue-trace] .nt-scene p{font-size:11.5px;margin-top:6px}
[data-nextcue-trace] .nt-result,[data-nextcue-trace] .nt-check-numbers,[data-nextcue-trace] .nt-policy,
[data-nextcue-trace] .nt-route{display:flex;align-items:baseline;gap:3px 10px;flex-wrap:wrap;margin-bottom:7px}
[data-nextcue-trace] .nt-result b{color:var(--tone)}
[data-nextcue-trace] .nt-response-values{display:flex;flex-wrap:wrap;gap:5px 16px;margin-bottom:8px}
[data-nextcue-trace] .nt-response-values>div{flex:auto;min-width:0;display:grid;gap:1px}
[data-nextcue-trace] .nt-response-values span{font-size:11px;color:var(--sub)}
[data-nextcue-trace] .nt-response-values code{font-size:12px}
[data-nextcue-trace] .nt-response-values>div:first-child code{color:var(--tone)}
[data-nextcue-trace] .nt-route{padding:7px;background:var(--mute);border-radius:6px;justify-content:center;color:var(--sub)}
[data-nextcue-trace] .nt-scene dl.nt-flags{grid-template-columns:repeat(2,minmax(0,1fr));gap:0 18px;margin-top:6px}
[data-nextcue-trace] .nt-flags>div{display:flex;justify-content:space-between;gap:5px;border-top:1px solid var(--edge);padding:5px 0}
[data-nextcue-trace] .nt-policy{margin:7px 0 0;color:var(--sub);font-size:11.5px;gap:3px 8px}
[data-nextcue-trace] button.nt-excerpt{display:block;text-align:start;width:100%;padding:5px 9px;margin-top:6px;
  font-size:12px;line-height:1.55;background:var(--mute)}
[data-nextcue-trace] .nt-excerpt span{font-size:11px;color:var(--blue)}
[data-nextcue-trace] .nt-flow>.nt-row{padding:1px 0 4px}
[data-nextcue-trace] .nt-flow button{display:grid;width:100%;grid-template-columns:minmax(46px,auto) minmax(26px,1fr) 62px 33px;
  padding:3px 0;align-items:center;gap:6px;font-size:11.5px;color:var(--sub);text-align:end}
[data-nextcue-trace] .nt-flow button[aria-pressed=true]{background:var(--mute)}
[data-nextcue-trace] .nt-flow button>span:first-child{text-align:start}
[data-nextcue-trace] .nt-flow b,[data-nextcue-trace] .nt-flow small{font-size:11.5px}
[data-nextcue-trace] .nt-track{display:block;height:8px;border-radius:2px;background:var(--mute);position:relative;overflow:hidden}
[data-nextcue-trace] .nt-track i{position:absolute;min-width:2px;box-shadow:-1px 0 var(--tone);max-width:100%;height:100%;border-radius:2px}
[data-nextcue-trace] .nt-phase-tip{grid-column:1/-1;color:var(--fg);text-align:start;font-size:11.5px;padding:1px 6px}
[data-nextcue-trace] .nt-check-numbers span{color:var(--sub)}
[data-nextcue-trace] .nt-check-numbers b{font-size:15px}
[data-nextcue-trace] .nt-batch>div+div{border-top:1px solid var(--edge)}
[data-nextcue-trace] .nt-batch[data-presentation=inline]{border-inline-start:3px solid var(--blue)}
[data-nextcue-trace] .nt-view-meta{padding:0 10px 7px 31px;color:var(--sub);font-size:11px}
[data-nextcue-trace] .nt-action-log{margin-top:7px}
[data-nextcue-trace] .nt-action-log>div{display:grid;align-items:center;gap:7px;grid-template-columns:8px 1fr auto minmax(65px,auto);
  padding:4px;color:var(--sub)}
[data-nextcue-trace] .nt-action-log [data-current=true]{background:var(--mute);color:var(--fg);border-radius:4px}
[data-nextcue-trace] .nt-action-log small{font-size:11px;text-align:end}
[data-nextcue-trace] .nt-fields{border-top:1px solid var(--edge);margin-top:9px;color:var(--sub)}
[data-nextcue-trace] .nt-fields summary{cursor:pointer;padding:7px 0;font-size:11.5px}
[data-nextcue-trace] .nt-fields summary span{font:11px var(--mono);margin-left:4px}
[data-nextcue-trace] .nt-fields dl{font:11.5px/1.55 var(--mono);grid-template-columns:minmax(0,1.4fr) minmax(0,1fr);
  gap:3px 8px;padding:7px 9px;background:var(--mute);border-radius:5px;user-select:text}
[data-nextcue-trace] .nt-fields dd{color:var(--fg)}
@container nt (max-width:395px) or ((min-width:724px) and (max-width:836px)){
  [data-nextcue-trace] [data-sequence=true] .nt-event{grid-template-columns:23px minmax(69px,1fr) minmax(0,1.75fr) auto 8px;gap:5px;font-size:12px}
  [data-nextcue-trace] .nt-event time{font-size:10.5px}
  [data-nextcue-trace] .nt-inspector-head code{display:none}
}
@container tracebody (max-height:542px){
  [data-nextcue-trace] [data-sequence=true] .nt-event{min-height:30px;padding-block:3px}
  [data-nextcue-trace] .nt-events{padding-block:4px}
}
@container nt (max-width:388px){
  [data-nextcue-trace] .nt-event-tools button{padding-inline:4px}
  [data-nextcue-trace] .nt-inspector-head{gap:4px}
  [data-nextcue-trace] .nt-inspector-head code{display:none}
  [data-nextcue-trace] .nt-timers button svg{display:none}
}
@container nt (max-width:323px){
  [data-nextcue-trace] .nt-timers button svg{display:none}
  [data-nextcue-trace] .nt-event-tools button{font-size:11px;padding-inline:2px}
  [data-nextcue-trace] .nt-inspector-head>span svg{display:none}
  [data-nextcue-trace] .nt-inspector-head>span{flex:1;min-width:0}
  [data-nextcue-trace] .nt-inspector-head>span b{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  [data-nextcue-trace] .nt-inspector-head button{padding:3px}
  [data-nextcue-trace] .nt-linked>.nt-row{font-size:11px;gap:4px}
  [data-nextcue-trace] .nt-linked>.nt-row button{padding-inline:1px}
}
@container nt (max-width:665px){
  [data-nextcue-trace] .nt-run-tools[data-open=false] .nt-tools-main>.nt-status time,[data-nextcue-trace] .nt-stats small span{display:none}
  [data-nextcue-trace] .nt-tools-main:has(.nt-status)>button span{display:none}
  [data-nextcue-trace] .nt-tools-main:has(.nt-status)>button{min-width:26px;min-height:26px;justify-content:center;padding:4px}
}
@container nt (max-width:400px){
  [data-nextcue-trace] .nt-tools-main:has(.nt-status){gap:1px}
  [data-nextcue-trace] .nt-tools-main .nt-row.nt-status{gap:2px 6px}
  [data-nextcue-trace] .nt-stats>div{gap:3px}
  [data-nextcue-trace] .nt-stats{gap:4px}
  [data-nextcue-trace] .nt-stats>div+div{padding-inline-start:4px}
}
@container inspector (width < 300px){
  [data-nextcue-trace] .nt-inspector :is(.nt-inspector-head,.nt-scene-body){--pad:7px}
  [data-nextcue-trace] .nt-inspector-head{gap:4px}
  [data-nextcue-trace] .nt-inspector-head code{display:none}
  [data-nextcue-trace] .nt-inspector .nt-row{flex-wrap:wrap;gap:3px 6px}
}
@container inspector (width < 240px){
  [data-nextcue-trace] .nt-inspector-head{padding-block:5px;font-size:12px}
  [data-nextcue-trace] .nt-inspector-head>span{flex:0 1 auto;max-width:100%}
  [data-nextcue-trace] .nt-inspector-head>span b{white-space:normal;overflow-wrap:anywhere}
  [data-nextcue-trace] .nt-inspector-head>div{gap:2px}
  [data-nextcue-trace] .nt-inspector-head button{padding:3px}
  [data-nextcue-trace] .nt-inspector .nt-flow button{grid-template-columns:minmax(0,1fr) minmax(0,1fr) auto;gap:3px}
  [data-nextcue-trace] .nt-inspector .nt-flow .nt-track{grid-row:2;grid-column:1/-1}
  [data-nextcue-trace] .nt-inspector .nt-scene dl.nt-flags{grid-template-columns:1fr}
  [data-nextcue-trace] .nt-inspector .nt-action-log>div{grid-template-columns:8px 1fr auto}
  [data-nextcue-trace] .nt-inspector .nt-action-log small{grid-column:2/-1}
}
@container sequence (width < 280px){
  [data-nextcue-trace] .nt-workbench [data-sequence=true] .nt-event{
    grid-template-columns:23px minmax(0,1fr) auto;gap:1px 6px;font-size:12px}
  [data-nextcue-trace] [data-sequence=true] .nt-event>span:first-child{grid-row:1/3}
  [data-nextcue-trace] [data-sequence=true] .nt-event time{grid-area:1/3}
  [data-nextcue-trace] [data-sequence=true] .nt-event :is(.nt-event-value,.nt-track){grid-column:2/-1}
  [data-nextcue-trace] [data-sequence=true] .nt-chevron{display:none}
}
@container sequence (width < 150px){
  [data-nextcue-trace] .nt-workbench [data-sequence=true] .nt-event{grid-template-columns:minmax(0,1fr);padding-inline:2px}
  [data-nextcue-trace] [data-sequence=true] .nt-event>span:first-child,
  [data-nextcue-trace] [data-sequence=true] .nt-event[data-last=false]::before,
  [data-nextcue-trace] [data-sequence=true] .nt-event:not(:first-child)::after{display:none}
  [data-nextcue-trace] [data-sequence=true] .nt-event :is(.nt-event-value,.nt-track){grid-column:1}
  [data-nextcue-trace] [data-sequence=true] .nt-event time{grid-area:auto;text-align:start;white-space:normal}
}
`
