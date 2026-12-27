export const OUTPUT_CSS = `
[data-nextcue-trace] .nt-model-notes{display:flex;gap:12px;align-items:center;width:100%;min-width:0}
[data-nextcue-trace] .nt-model-notes .nt-score-key{font-size:11px;gap:6px;padding:0;white-space:nowrap;flex:none}
[data-nextcue-trace] .nt-score-key[data-compact=true]>span+span:before{content:'·';color:var(--sub)}
[data-nextcue-trace] .nt-model-notes .nt-wire{flex:1;gap:5px;padding:1px 5px}
[data-nextcue-trace] .nt-model-notes .nt-wire>span:first-child{white-space:nowrap}
[data-nextcue-trace] .nt-operation .nt-event[data-stage=model]{container:nt-verdict / inline-size;flex-basis:100%}
@container nt-verdict (max-width:307px){
  [data-nextcue-trace] .nt-model-notes{gap:5px}
  [data-nextcue-trace] .nt-model-notes .nt-score-key svg{display:none}
  [data-nextcue-trace] .nt-model-notes .nt-score-key{flex:0 1 auto;gap:2px;justify-content:start}
  [data-nextcue-trace] .nt-model-notes .nt-wire{min-width:min(48%,100px);gap:3px}
}
[data-nextcue-trace] .nt-wire{display:grid;grid-template-columns:auto minmax(0,1fr) auto;align-items:center;
  gap:8px;width:100%;min-width:0;font:11.5px/1.55 system-ui;color:var(--violet);
  background:color-mix(in srgb,var(--violet) 7%,transparent);padding:3px 7px;border-radius:4px}
[data-nextcue-trace] .nt-wire code{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--sub)}
[data-nextcue-trace] .nt-wire>span:last-child{font:16px/1 system-ui}
[data-nextcue-trace] .nt-checkpoint,
[data-nextcue-trace] .nt-raw-return summary{display:flex;align-items:baseline;gap:3px 8px;flex-wrap:wrap;font-size:11.5px}
[data-nextcue-trace] .nt-checkpoint{background:color-mix(in srgb,var(--tone) 9%,var(--surface));
  border-radius:5px;color:var(--fg);font-size:12px;padding:7px 8px;margin-bottom:7px;align-items:center}
[data-nextcue-trace] .nt-checkpoint b{color:var(--tone);display:inline-flex;align-items:center;gap:4px}
[data-nextcue-trace] .nt-checkpoint code{overflow-wrap:anywhere}
[data-nextcue-trace] .nt-score-scale{display:flex;flex-wrap:wrap;align-items:center;gap:6px 9px;width:100%;min-width:0;
  color:var(--sub);font-size:11.5px;margin-top:2px}
[data-nextcue-trace] .nt-score-scale code{color:var(--fg);font:inherit;font-size:12px;font-weight:600;max-width:100%}
[data-nextcue-trace] .nt-score-bar{position:relative;flex:1;min-width:35px;height:5px;border-radius:3px;
  background:color-mix(in srgb,var(--sub) 25%,transparent)}
[data-nextcue-trace] .nt-score-bar>span:first-child{display:block;height:100%;border-radius:inherit;background:var(--blue)}
[data-nextcue-trace] [data-below=true] .nt-score-bar>span:first-child{background:var(--accent-gold)}
[data-nextcue-trace] .nt-score-bar>span+span{position:absolute;top:-3px;width:2px;height:11px;border-radius:1px;
  background:var(--fg);transform:translateX(-1px)}
[data-nextcue-trace] .nt-check-run{display:grid;grid-template-columns:4.1em minmax(0,1fr);gap:9px;align-items:center;
  min-height:26px;font-size:11.5px;line-height:1.5;color:var(--sub);padding-inline:2px}
[data-nextcue-trace] summary.nt-check-run{grid-template-columns:4.1em minmax(0,1fr) auto 9px;cursor:pointer;border-radius:4px}
[data-nextcue-trace] summary.nt-check-run:hover{background:var(--mute)}
[data-nextcue-trace] summary.nt-check-run::-webkit-details-marker{display:none}
[data-nextcue-trace] summary.nt-check-run:after{content:'';width:5px;height:5px;border:solid var(--sub);
  border-width:1px 1px 0 0;transform:rotate(45deg)}
[data-nextcue-trace] .nt-check-group[open] summary:after{transform:rotate(135deg)}
[data-nextcue-trace] .nt-pass-marks{display:flex;gap:3px;align-items:center}
[data-nextcue-trace] .nt-pass-marks>span{flex:0 1 9px;height:7px;border-radius:2px;background:var(--accent-mint)}
[data-nextcue-trace] .nt-passed-steps{display:flex;flex-wrap:wrap;gap:2px 8px;color:var(--fg);font-size:11.5px}
[data-nextcue-trace] details>.nt-passed-steps{border-inline-start:1px solid var(--edge);
  margin:1px 0 5px 4px;padding:3px 6px;gap:5px 10px}
[data-nextcue-trace] .nt-passed-steps [data-check]{display:inline-flex;gap:2px;align-items:center}
[data-nextcue-trace] .nt-passed-steps svg{color:var(--mint);flex:none}
[data-nextcue-trace] .nt-declared{font-size:11.5px;color:var(--sub);margin:5px 0;overflow-wrap:anywhere}
[data-nextcue-trace] .nt-declared bdi{color:var(--fg)}
[data-nextcue-trace] .nt-raw-return{margin:9px 0 5px;border-top:1px solid var(--edge);min-width:0}
[data-nextcue-trace] .nt-raw-return summary{cursor:pointer;color:var(--sub);padding:7px 0 3px}
[data-nextcue-trace] .nt-raw-return summary b{font-size:12px}
[data-nextcue-trace] .nt-raw-return summary::-webkit-details-marker{display:none}
[data-nextcue-trace] .nt-raw-return summary:before{content:'›';font:15px/1 system-ui;color:var(--violet)}
[data-nextcue-trace] .nt-raw-return[open] summary:before{transform:rotate(90deg)}
[data-nextcue-trace] .nt-raw-return summary>span{margin-inline-start:auto}
[data-nextcue-trace] .nt-raw-return pre{font:11.5px/1.6 var(--mono);background:var(--mute);
  word-break:break-word;color:var(--fg);border-radius:5px;margin:5px 0;padding:8px;tab-size:2}
[data-nextcue-trace] .nt-raw-return summary{flex-wrap:wrap;gap:5px}
[data-nextcue-trace] .nt-raw-return summary small{font-size:11px;color:var(--sub)}
[data-nextcue-trace] .nt-raw-return pre button[data-raw-branch]{display:inline;box-sizing:content-box;
 padding:0;margin:0;min-height:0;border:0;border-radius:2px;white-space:inherit;text-align:inherit;
 word-break:inherit;font:inherit;color:var(--fg);background:color-mix(in srgb,var(--tone) 10%,transparent);
 text-decoration:underline var(--tone);text-underline-offset:3px;user-select:text}
[data-nextcue-trace] .nt-raw-return pre button[data-raw-branch]:is(:hover,:focus-visible){
 background:color-mix(in srgb,var(--tone) 22%,transparent)}
[data-nextcue-trace] .nt-raw-return mark,[data-nextcue-trace] .nt-lane-hit,[data-nextcue-trace] [data-hit-word]{color:var(--fg);background:color-mix(in srgb,var(--gold) 33%,transparent);
  text-decoration:underline var(--gold);text-underline-offset:3px}
[data-nextcue-trace] .nt-raw-return p{color:var(--gold)}
@container tracebody (max-width:350px) and (max-height:580px){
 [data-nextcue-trace] .nt-wire{padding-block:1px}
 [data-nextcue-trace] .nt-operation [data-stage=model]{row-gap:2px}
 [data-nextcue-trace] .nt-operation .nt-duration{padding-block:1px 0}
 [data-nextcue-trace] .nt-lanes .nt-lane-row:has([data-generated]){padding-block:2px}
}
`
