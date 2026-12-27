// Local structure for each inspector. All layouts fit the attached narrow
// view as well as the same inspector docked to the right of the workflow.
export const DETAIL_CSS = `
[data-nextcue-trace] .nt-scene-actions{display:flex;justify-content:space-between;gap:3px 12px;flex-wrap:wrap}
[data-nextcue-trace] .nt-flags [data-gate=true] :is(dt,dd){font-weight:550;color:var(--gold)}
[data-nextcue-trace] .nt-policy{border-top:1px solid var(--edge);padding-top:7px}
[data-nextcue-trace] .nt-source-pair{margin-bottom:10px;padding-bottom:8px;border-bottom:1px solid var(--edge)}
[data-nextcue-trace] [data-thread-source]{
 display:grid;align-items:baseline;grid-template-columns:auto minmax(0,1fr) max-content;gap:8px;
 text-align:start;padding:5px 0;width:100%;font-size:12px}
[data-nextcue-trace] [data-thread-source] :is(span,code){font-size:11.5px;color:var(--sub)}
[data-nextcue-trace] [data-thread-source] bdi{overflow-wrap:anywhere}
[data-nextcue-trace] [data-thread-source]:last-of-type span,[data-nextcue-trace] [data-thread-source] code{color:var(--blue)}
[data-nextcue-trace] [data-unmatched]{color:var(--gold);font-size:11.5px}
[data-nextcue-trace] .nt-more-actions{font-size:11.5px;color:var(--sub);margin-top:8px}
[data-nextcue-trace] .nt-more-actions summary{cursor:pointer}
[data-nextcue-trace] .nt-prompt-map dl{grid-template-columns:auto minmax(0,1fr);align-items:baseline;gap:7px 12px}
[data-nextcue-trace] .nt-prompt-map dd{display:flex;flex-wrap:wrap;gap:3px 9px;text-align:start;color:var(--sub)}
[data-nextcue-trace] .nt-prompt-map dd.nt-tags{margin:0;gap:4px}
[data-nextcue-trace] .nt-prompt-map :is([data-emitted-actions],[data-allowed-actions]) [data-hit=true]{
  color:var(--violet);background:color-mix(in srgb,var(--violet) 10%,transparent)}
[data-nextcue-trace] .nt-route-key{font-size:11px;color:var(--sub);text-align:end;margin-top:4px}
[data-nextcue-trace] .nt-prompt-map>.nt-row{margin-top:8px;border-top:1px solid var(--edge);padding-top:3px;flex-wrap:wrap}
[data-nextcue-trace] .nt-response-values>div:first-child b{color:var(--tone)}
[data-nextcue-trace] .nt-response-values{border-bottom:1px solid var(--edge);padding-bottom:8px}
[data-nextcue-trace] .nt-token-use{margin-top:7px}
[data-nextcue-trace] .nt-token-use>div:nth-child(2){display:flex;gap:1px;border-radius:2px;overflow:hidden;margin:4px 0}
[data-nextcue-trace] .nt-token-use>div:nth-child(2) i{width:0;min-width:2px;height:4px;border-radius:0}
[data-nextcue-trace] .nt-token-use>div:last-child{display:flex;gap:3px 12px;flex-wrap:wrap;font-size:11.5px;color:var(--sub)}
[data-nextcue-trace] .nt-token-use span{display:flex;align-items:center;gap:5px}
[data-nextcue-trace] .nt-validation>button,[data-nextcue-trace] .nt-validation>div:not(.nt-evidence){
  display:grid;align-items:center;grid-template-columns:minmax(0,1.3fr) minmax(0,1.7fr) auto 10px;
  width:100%;text-align:start;border-top:1px solid var(--edge);border-radius:0;padding:6px 0;gap:5px;
  font-size:11.5px;color:var(--sub)}
[data-nextcue-trace] .nt-group-block{display:grid;gap:4px;color:var(--gold);font-size:12px;
 padding:6px 8px;border-inline-start:2px solid var(--gold);background:color-mix(in srgb,var(--gold) 6%,transparent);margin-bottom:7px}
[data-nextcue-trace] .nt-group-block code{color:var(--sub);overflow-wrap:anywhere;min-width:0}
[data-nextcue-trace] .nt-rule-summary summary{font-size:11.5px;cursor:pointer;color:var(--sub);padding:5px 0}
[data-nextcue-trace] .nt-validation b [data-raw-index]{display:inline-block;margin-inline-end:6px}
[data-nextcue-trace] .nt-check-state{display:inline-flex;align-items:center;gap:3px;color:var(--tone)}
[data-nextcue-trace] .nt-validation :is(button,div)>span:nth-child(2){overflow-wrap:anywhere}
[data-nextcue-trace] .nt-validation>button span:last-child{color:var(--blue)}
[data-nextcue-trace] .nt-validation .nt-evidence{border:0;margin:0 0 5px;padding:6px 8px;background:var(--mute)}
[data-nextcue-trace] .nt-validation [data-candidate-source]{text-align:start;width:100%}
`
