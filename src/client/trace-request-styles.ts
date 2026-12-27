// The request summary is local to this pane. Timeline/compare use the
// same toolbar after navigation, outside the diagnostics disclosure.
export const REQUEST_CSS = `
[data-nextcue-trace] .nt-run-tools[data-open=true]{container:ntrequest / size;--pad:14px;--space:14px;scroll-padding-top:46px}
[data-nextcue-trace] .nt-run-tools[data-open=true]>.nt-status{flex:none;margin:11px var(--pad);gap:3px 10px;align-items:center}
[data-nextcue-trace] .nt-run-tools>.nt-status .nt-stats{margin-inline-start:auto}
[data-nextcue-trace] .nt-run-tools>.nt-status .nt-stats>div:last-child{display:none}
[data-nextcue-trace] .nt-request-summary{margin:0 var(--pad);flex:none;min-width:0;overflow-wrap:anywhere}
[data-nextcue-trace] [data-request-local]{display:flex;align-items:center;justify-content:space-between;
  gap:10px;border-radius:8px;background:var(--panel);padding:12px;margin-bottom:var(--space);font-size:12px}
[data-nextcue-trace] [data-request-local] [data-request-time]{display:grid;gap:4px}
[data-nextcue-trace] [data-request-local] span{color:var(--sub)}
[data-nextcue-trace] [data-request-local] [data-request-tokens]{flex:none}
[data-nextcue-trace] [data-request-local] strong{font-size:18px;color:var(--fg)}
[data-nextcue-trace] [data-request-block]{padding:var(--space) 0;font-size:12.5px}
[data-nextcue-trace] [data-request-block] h4{font-size:13px;line-height:19px;display:flex;align-items:baseline;justify-content:space-between;gap:6px}
[data-nextcue-trace] [data-request-block] h4 small{font-weight:400;font-size:11.5px;color:var(--sub);text-align:end}
[data-nextcue-trace] [data-request-block=context]{display:grid;gap:7px}
[data-nextcue-trace] [data-request-block=context]>div{display:grid;grid-template-columns:5em minmax(0,1fr);gap:6px}
[data-nextcue-trace] [data-request-block=context] h4{color:var(--sub);font-size:12px;font-weight:400}
[data-nextcue-trace] :is([data-request-block=review],[data-request-block=actions]){border-top:1px solid var(--edge)}
[data-nextcue-trace] [data-request-review] h4{margin-bottom:6px}
[data-nextcue-trace] [data-request-review] h4 small{display:inline-flex;align-items:center;gap:5px;color:var(--tone)}
[data-nextcue-trace] .nt-rule-stop{color:var(--gold);margin-top:5px}
[data-nextcue-trace] .nt-request-order{display:flex;gap:6px;font-size:12px;margin-top:6px;align-items:center}
[data-nextcue-trace] .nt-request-order svg{color:var(--blue);flex:none}
[data-nextcue-trace] [data-request-block=actions] ol{display:flex;align-items:baseline;flex-wrap:wrap;
  font-size:11.5px;list-style:none;margin:8px 0 0;padding:0;gap:6px;max-height:60px;overflow:auto;scrollbar-width:thin}
[data-nextcue-trace] [data-request-block=actions] li{display:flex;gap:4px;align-items:center;color:var(--sub)}
[data-nextcue-trace] [data-request-block=actions] li+li:before{content:'';width:12px;height:1px;background:var(--rim);margin-inline-end:2px}
[data-nextcue-trace] [data-request-block=actions] li:last-child{color:var(--fg)}
[data-nextcue-trace] [data-request-block=actions] svg{color:var(--mint)}
[data-nextcue-trace] [data-request-block=actions] [data-action=shown] svg{color:var(--blue)}
[data-nextcue-trace] [data-request-block=actions] [data-action=edit] svg{color:var(--gold)}
[data-nextcue-trace] [data-request-block=decision]{border-top:1px solid var(--edge);padding-bottom:0}
[data-nextcue-trace] [data-request-meters]+[data-request-block=decision]{border:0}
[data-nextcue-trace] .nt-request-branches{margin-top:7px;padding:1px 0;max-height:152px;overflow:auto;scrollbar-width:thin}
[data-nextcue-trace] [data-request-branch]{
  display:grid;grid-template-columns:minmax(58px,.8fr) minmax(28px,2fr) 38px minmax(92px,1.3fr);
  gap:7px;align-items:center;width:100%;min-height:36px;padding:5px 7px;text-align:start;font-size:12.5px;line-height:18px}
[data-nextcue-trace] [data-request-branch][aria-pressed=true]{
  background:color-mix(in srgb,var(--tone) 10%,transparent);box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--tone) 24%,transparent)}
[data-nextcue-trace] [data-request-branch][aria-pressed=true]:hover{background:color-mix(in srgb,var(--tone) 14%,transparent)}
[data-nextcue-trace] [data-request-branch] b{font-weight:500;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
[data-nextcue-trace] [data-request-branch]>strong{font-weight:600;text-align:end;font-size:14px}
[data-nextcue-trace] .nt-request-bar{height:7px;border-radius:4px;position:relative;background:var(--rim)}
[data-nextcue-trace] .nt-request-bar>span{display:block;height:100%;background:var(--tone);border-radius:inherit}
[data-nextcue-trace] .nt-request-bar>i{position:absolute;top:-3px;height:13px;width:1px;background:var(--fg);border-radius:0}
[data-nextcue-trace] .nt-request-outcome{display:flex;gap:5px;align-items:center;justify-content:end;color:var(--tone);font-size:11.5px;text-align:end}
[data-nextcue-trace] .nt-request-outcome svg{flex:none}
[data-nextcue-trace] [data-request-block=delivery] h4{color:var(--sub);font-size:12px;font-weight:400;margin-bottom:6px}
[data-nextcue-trace] :is([data-request-block=actions],[data-request-block=review])+[data-request-block=delivery]{padding-top:0}
[data-nextcue-trace] .nt-request-example{font-size:13.5px;line-height:1.65;white-space:pre-wrap;user-select:text}
[data-nextcue-trace] .nt-request-example bdi{display:block;max-height:6.6em;overflow:auto;scrollbar-width:thin}
[data-nextcue-trace] .nt-request-example mark{color:inherit;background:color-mix(in srgb,var(--gold) 29%,transparent);border-radius:3px}
[data-nextcue-trace] .nt-request-example small{display:block;margin-top:4px;color:var(--gold);font-size:12px}
[data-nextcue-trace] .nt-request-reason{margin-block:var(--space)}
[data-nextcue-trace] [data-request-diagnostics]{flex:none;min-width:0;margin:0 var(--pad);border-top:1px solid var(--edge)}
[data-nextcue-trace] [data-request-diagnostics]>summary{
  display:flex;align-items:center;gap:7px;padding:12px 0;list-style:none;color:var(--sub);cursor:pointer;font-size:12px}
[data-nextcue-trace] [data-request-diagnostics]>summary::-webkit-details-marker{display:none}
[data-nextcue-trace] [data-request-diagnostics]>summary svg:last-child{margin-inline-start:auto}
[data-nextcue-trace] [data-request-diagnostics][open]>summary svg:last-child{transform:rotate(180deg)}
[data-nextcue-trace] [data-request-diagnostics]>summary:hover{color:var(--fg)}
[data-nextcue-trace] [data-request-diagnostics] .nt-tools-main{padding:0 0 10px;gap:6px;flex-wrap:wrap;border:0}
[data-nextcue-trace] [data-request-diagnostics] .nt-tools-main>button{
  flex:1;justify-content:center;padding:4px 5px;min-height:28px;background:var(--mute)}
[data-nextcue-trace] [data-request-diagnostics] .nt-tools-main>button:hover{color:var(--blue)}
[data-nextcue-trace] .nt-run-log section{--phase:var(--blue);border-top:1px solid var(--edge);padding:8px 0}
[data-nextcue-trace] .nt-run-log h4{font-size:11.5px;font-weight:400;color:var(--sub);margin-bottom:3px}
[data-nextcue-trace] .nt-run-log .nt-operation .nt-event{padding:4px;min-height:27px;line-height:1.45;gap:2px 6px;max-width:100%}
[data-nextcue-trace] .nt-run-log .nt-operation .nt-event b{font-size:12px}
[data-nextcue-trace] .nt-run-log .nt-event[data-source-summary]{width:100%;padding-inline:0}
[data-nextcue-trace] .nt-run-log .nt-input-strip{flex-wrap:wrap}
[data-nextcue-trace] .nt-run-log .nt-operation [data-stage=prompt]{padding-inline-end:15px}
[data-nextcue-trace] .nt-run-log [data-stage=model]{width:100%}
[data-nextcue-trace] .nt-run-log .nt-verdict{display:contents}
[data-nextcue-trace] .nt-run-log .nt-model-notes{width:auto;margin-inline-start:auto}
[data-nextcue-trace] .nt-run-log .nt-model-notes .nt-wire{width:auto;flex:none}
[data-nextcue-trace] .nt-run-log .nt-phase[data-direct=true] .nt-event[data-stage=display]{margin-left:0}
[data-nextcue-trace] .nt-run-log .nt-operation .nt-event:hover{background:var(--mute)}
@container ntrequest (max-width:365px){
  [data-nextcue-trace] .nt-run-tools[data-open=true]>:is(.nt-status,.nt-request-summary,[data-request-diagnostics]){--pad:10px}
  [data-nextcue-trace] .nt-run-tools>.nt-status time{display:none}
  [data-nextcue-trace] [data-request-branch]{grid-template-columns:56px minmax(12px,1fr) 33px 93px;gap:5px;font-size:12px}
  [data-nextcue-trace] .nt-request-outcome{gap:3px}
}
@container ntrequest (max-width:315px){
  [data-nextcue-trace] [data-request-branch]{grid-template-columns:53px minmax(10px,1fr) 32px 82px;gap:4px}
  [data-nextcue-trace] .nt-request-outcome svg{display:none}
}
@container ntrequest (max-height:700px){
  [data-nextcue-trace] .nt-run-tools[data-open=true]>.nt-status{margin-block:7px}
  [data-nextcue-trace] .nt-request-summary{--space:9px}
  [data-nextcue-trace] [data-request-diagnostics]>summary{padding-block:9px}
  [data-nextcue-trace] [data-request-branch]{min-height:32px}
}
`
