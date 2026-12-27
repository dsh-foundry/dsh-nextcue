// Scoped to the optional sidebar. Follow Harness theme tokens and pane width,
// which can change independently of the viewport when panes are split.
import { SCROLL_CSS } from './trace-scroll-styles.js'
import { OVERVIEW_CSS } from './trace-overview-styles.js'
import { BRANCH_CSS } from './trace-branch-styles.js'
import { PROCESS_CSS } from './trace-process-styles.js'

import { DETAIL_CSS } from './trace-detail-styles.js'
import { WORKFLOW_CSS } from './trace-workflow-styles.js'
import { OUTPUT_CSS } from './trace-output-styles.js'
import { SOURCE_CSS } from './trace-source-styles.js'
import { FLOW_CSS } from './trace-flow-styles.js'
import { LAYER_CSS } from './trace-layer-styles.js'
import { READER_CSS } from './trace-reader-styles.js'
import { REQUEST_CSS } from './trace-request-styles.js'
import { REQUEST_METERS_CSS } from './trace-request-meters-styles.js'

export const TRACE_CSS = `
[data-nextcue-trace] {
  --pad:14px;--mono:ui-monospace,SFMono-Regular,Menlo,monospace;
  --fg:var(--dsw-alias-label-primary,CanvasText);--sub:var(--dsw-alias-label-secondary,GrayText);
  --blue:var(--dsw-alias-state-business-primary,#5687e8);
  --edge:var(--dsw-alias-border-l2,#80808036);
  --surface:var(--dsw-alias-bg-layer-1,Canvas);
  --panel:color-mix(in srgb,var(--fg) 5.5%,var(--surface));
  --rim:color-mix(in srgb,var(--fg) 16%,var(--surface));
  --mute:color-mix(in srgb,var(--fg) 5%,transparent);
  --mint:color-mix(in srgb,#00a98a 61%,var(--fg));
  --accent-mint:color-mix(in srgb,#00b69b 77%,var(--fg));
  --accent-gold:color-mix(in srgb,#f79807 76%,var(--fg));
  --violet:color-mix(in srgb,#8963ed 68%,var(--fg));
  --gold:color-mix(in srgb,#ed9816 53%,var(--fg));
  --red:color-mix(in srgb,#f35041 63%,var(--fg));--tone:var(--sub);
  height:100%;min-height:0;width:100%;display:flex;flex-direction:column;container:nt / inline-size;
  color:var(--fg);overflow:auto;scrollbar-width:thin;overscroll-behavior:contain;font-family:inherit;
  font-size:13px;line-height:1.55;text-align:start;font-variant-numeric:tabular-nums;
}
[data-nextcue-trace][hidden]{display:none}
[data-nextcue-trace] *{box-sizing:border-box}
[data-nextcue-trace] [data-tone=blue]{--tone:var(--blue)}
[data-nextcue-trace] [data-tone=mint]{--tone:var(--mint)}
[data-nextcue-trace] [data-tone=red]{--tone:var(--red)}
[data-nextcue-trace] [data-tone=violet]{--tone:var(--violet)}
[data-nextcue-trace] [data-tone=gold]{--tone:var(--gold)}
[data-nextcue-trace] [data-tone=dim]{--tone:var(--sub)}
[data-nextcue-trace] button,[data-nextcue-trace] select{appearance:auto;font:inherit;color:inherit;margin:0;padding:3px 6px;border:0;border-radius:6px;background:transparent;cursor:pointer}
[data-nextcue-trace] button:hover:not(:disabled){background:var(--mute)}
[data-nextcue-trace] button:disabled{opacity:.35;cursor:default}
[data-nextcue-trace] :focus-visible{outline:2px solid var(--blue);outline-offset:-2px}
[data-nextcue-trace] b,[data-nextcue-trace] h4{margin:0;font-weight:550;color:var(--fg)}
[data-nextcue-trace] p{font-size:12px;line-height:1.6;color:var(--sub);margin:3px 0 0;overflow-wrap:anywhere}
[data-nextcue-trace] .nt-row{display:flex;justify-content:space-between;align-items:center;gap:7px;color:var(--sub);font-size:12px}
[data-nextcue-trace] i{display:block;flex:none;width:6px;height:6px;border-radius:50%;background:var(--tone)}
[data-nextcue-trace] code,[data-nextcue-trace] time{font:11px/1.45 var(--mono)}
[data-nextcue-trace] .nt-status{flex:1;min-width:0;justify-content:start;flex-wrap:wrap;gap:3px 12px;min-height:24px}
[data-nextcue-trace] .nt-badge{display:inline-flex;align-items:center;gap:5px;color:var(--tone);font-weight:550}
[data-nextcue-trace] .nt-stats{display:flex;align-items:baseline;gap:4px 12px;flex-wrap:wrap}
[data-nextcue-trace] .nt-stats>div{display:flex;align-items:baseline;gap:4px;overflow-wrap:anywhere;flex-wrap:wrap;line-height:1.2}
[data-nextcue-trace] .nt-stats>div+div{border-inline-start:1px solid var(--edge);padding-inline-start:12px}
[data-nextcue-trace] .nt-stats small{font-size:11.5px}
[data-nextcue-trace] .nt-stats strong{font-size:13px;color:var(--fg);font-weight:550}
[data-nextcue-trace] .nt-content{flex:1 0 0;min-height:258px;padding:0;container:tracebody / size;overflow:visible}
[data-nextcue-trace] .nt-batch{margin-top:6px;border-radius:7px;overflow:hidden;background:color-mix(in srgb,var(--blue) 5%,transparent);
  border:1px solid color-mix(in srgb,var(--blue) 23%,transparent)}
[data-nextcue-trace] .nt-preview{display:grid;width:100%;grid-template-columns:auto minmax(0,1fr) auto;align-items:baseline;
  padding:8px 10px;gap:7px;text-align:start;line-height:1.48;font-size:12.5px;border-radius:0}
[data-nextcue-trace] .nt-preview+.nt-preview{border-top:1px solid var(--edge)}
[data-nextcue-trace] .nt-preview span{color:var(--blue);font-weight:550;font-size:11.5px}
[data-nextcue-trace] .nt-preview span:last-child{color:var(--sub);font-size:15px;line-height:1}
[data-nextcue-trace] bdi{display:block;white-space:pre-wrap;overflow-wrap:anywhere;min-width:0;text-align:start}
[data-nextcue-trace] .nt-unit{margin:0 0 15px;padding-bottom:14px;border-bottom:1px solid var(--edge)}
[data-nextcue-trace] .nt-unit h4{font-size:13px;margin:0 0 8px}
[data-nextcue-trace] dl{margin:0;display:grid;grid-template-columns:minmax(70px,2fr) minmax(0,3fr);font-size:12px;gap:7px 10px}
[data-nextcue-trace] dt{color:var(--sub)}
[data-nextcue-trace] dd{margin:0;text-align:end;overflow-wrap:anywhere}
[data-nextcue-trace] .nt-funnel{display:grid;grid-template-columns:repeat(4,1fr);gap:6px;margin-bottom:15px}
[data-nextcue-trace] .nt-funnel>div{display:grid;text-align:center;padding:6px 1px;gap:3px;background:var(--mute);border-radius:8px;color:var(--sub);font-size:11px}
[data-nextcue-trace] .nt-funnel b{font-size:19px;color:var(--blue)}
[data-nextcue-trace] .nt-funnel>div:last-child b{color:var(--mint)}
[data-nextcue-trace] .nt-option{margin:8px 0;border-radius:9px;background:var(--mute);border:1px solid transparent}
[data-nextcue-trace] .nt-option[data-open=true]{border-color:color-mix(in srgb,var(--blue) 50%,transparent)}
[data-nextcue-trace] .nt-option button{width:100%;padding:9px 11px;text-align:start}
[data-nextcue-trace] .nt-option-title{font-size:12px;display:flex;align-items:center;gap:7px;margin-bottom:4px;color:var(--sub)}
[data-nextcue-trace] .nt-option-title>span:first-child{color:var(--blue);font-weight:550}
[data-nextcue-trace] .nt-option-title small{margin-inline-start:auto;font-size:11.5px;color:var(--tone)}
[data-nextcue-trace] .nt-option bdi{font-size:13px;line-height:1.5}
[data-nextcue-trace] .nt-missing{color:var(--sub);font-size:11.5px}
[data-nextcue-trace] .nt-journey{margin:0 11px;padding:9px 0 10px;border-top:1px solid var(--edge)}
[data-nextcue-trace] .nt-journey dl{grid-template-columns:1.35fr 1fr;font-size:11.5px;gap:5px 9px;margin-bottom:9px}
[data-nextcue-trace] .nt-log{display:grid;gap:5px}
[data-nextcue-trace] .nt-log>div{display:flex;align-items:baseline;gap:6px;font-size:11.5px;line-height:1.5;flex-wrap:wrap}
[data-nextcue-trace] .nt-log i{width:6px;height:6px}
[data-nextcue-trace] .nt-log time,[data-nextcue-trace] .nt-log small{color:var(--sub);font-size:11px}
[data-nextcue-trace] .nt-log small{margin-inline-start:auto}
[data-nextcue-trace] .nt-note{font-size:11.5px;color:var(--sub)}
[data-nextcue-trace] .nt-empty{padding:45px 24px;text-align:center;margin:auto;max-width:350px}
@container nt (max-width:389px){
  [data-nextcue-trace]>*{--pad:10px}
  [data-nextcue-trace] .nt-stats,[data-nextcue-trace] .nt-status{column-gap:7px}
  [data-nextcue-trace] .nt-status time,[data-nextcue-trace] .nt-stats small span{display:none}
  [data-nextcue-trace] .nt-stats>div+div{padding-inline-start:7px}
}
${OVERVIEW_CSS}
[data-nextcue-trace] .nt-ov-actions button[data-trace-settings]{min-width:27px;min-height:27px;justify-content:center}
[data-nextcue-trace] button.nt-link{padding:5px 0;font-size:12px;color:var(--blue);overflow-wrap:anywhere}
[data-nextcue-trace] .nt-evidence{padding:7px 0;border-top:1px solid var(--edge);margin-bottom:6px;border-bottom:1px solid var(--edge)}
[data-nextcue-trace] .nt-evidence .nt-row{font-size:11.5px;flex-wrap:wrap}
[data-nextcue-trace] button[data-candidate-source]{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:1px 5px;
  padding:4px 8px;border-radius:0;border-inline-start:2px solid var(--blue);margin-top:6px;font-size:11.5px;color:var(--sub)}
[data-nextcue-trace] [data-candidate-source] bdi{grid-area:2 / 1 / 3 / 2;color:var(--fg);font-size:12.5px}
[data-nextcue-trace] [data-candidate-source] span:last-child{grid-area:1 / 2 / 3 / 3;color:var(--blue);align-self:center}
[data-nextcue-trace] .nt-prompt>[hidden]{display:none}
[data-nextcue-trace] .nt-not-sent>summary{cursor:pointer;color:var(--sub);padding:9px 0;border-top:1px solid var(--edge)}
[data-nextcue-trace] .nt-sr{position:absolute;clip-path:inset(50%);width:1px;height:1px;overflow:hidden;white-space:nowrap}
[data-nextcue-trace] .nt-scene-body:has(>.nt-linked:not([hidden])){padding-top:0}
[data-nextcue-trace] .nt-linked{min-width:0}
[data-nextcue-trace] .nt-scene-body>[hidden]{display:none}
[data-nextcue-trace] .nt-linked>.nt-row{position:sticky;top:0;z-index:1;background:var(--dsw-alias-bg-layer-1,Canvas);
  padding:4px 0;border-bottom:1px solid var(--edge);margin:0 0 9px}
[data-nextcue-trace] .nt-linked>.nt-row button{color:var(--blue)}
[data-nextcue-trace] .nt-privacy{font-size:11.5px;flex-wrap:wrap}
[data-nextcue-trace] .nt-privacy button{color:var(--blue);padding-inline:0}
[data-nextcue-trace] .nt-privacy [role=alert]{flex-basis:100%;color:var(--red)}
[data-nextcue-trace] .nt-message{margin-top:14px}
[data-nextcue-trace] .nt-message pre{font:12px/1.62 ui-monospace,monospace;color:var(--fg);padding:10px;
  border-radius:6px;margin:5px 0;white-space:pre-wrap;overflow-wrap:anywhere;user-select:text;background:var(--mute);unicode-bidi:plaintext}
[data-nextcue-trace] .nt-message mark{color:var(--fg);background:color-mix(in srgb,var(--gold) 24%,transparent);scroll-margin:16px}
[data-nextcue-trace] .nt-scope{margin-top:5px;border-top:1px solid var(--edge);padding-top:4px}
[data-nextcue-trace] .nt-mix{height:8px;border-radius:3px;display:flex;overflow:hidden;margin:4px 0 8px}
[data-nextcue-trace] [data-prompt-source=tasks],[data-nextcue-trace] .nt-mix [data-kind=tasks]{--tone:color-mix(in srgb,#14b2c4 75%,var(--fg))}
[data-nextcue-trace] [data-prompt-source=refs],[data-nextcue-trace] .nt-mix [data-kind=refs]{--tone:color-mix(in srgb,#cc64a1 75%,var(--fg))}
[data-nextcue-trace] [data-prompt-source=facts],[data-nextcue-trace] .nt-mix [data-kind=facts]{--tone:color-mix(in srgb,#e97b3a 75%,var(--fg))}
[data-nextcue-trace] .nt-mix span{flex-basis:0;min-width:1px;background:var(--tone)}
[data-nextcue-trace] .nt-message mark strong{color:var(--fg);text-decoration:underline 2px var(--gold);text-underline-offset:3px;background:color-mix(in srgb,var(--gold) 36%,transparent)}
[data-nextcue-trace] .nt-key{font-size:11.5px;padding:2px 0 5px}
[data-nextcue-trace] [data-prompt-source]{border-top:1px solid var(--edge)}
[data-nextcue-trace] [data-prompt-source] summary{cursor:pointer;display:grid;align-items:center;
  grid-template-columns:auto minmax(0,1fr) auto 36px 10px;gap:6px;padding:9px 0;font-size:12px;overflow-wrap:anywhere}
[data-nextcue-trace] [data-prompt-source] summary::-webkit-details-marker{display:none}
[data-nextcue-trace] [data-prompt-source] summary small{font-size:11.5px;color:var(--sub);text-align:end}
[data-nextcue-trace] [data-prompt-source] summary::after{content:'';width:6px;height:6px;justify-self:center;
  border:solid var(--sub);border-width:1.5px 1.5px 0 0;transform:rotate(45deg)}
[data-nextcue-trace] [data-prompt-source][open] summary::after{transform:rotate(135deg)}
[data-nextcue-trace] .nt-source-body{padding:5px 10px 9px;margin:0 0 10px;background:var(--mute);border-radius:7px;overflow-wrap:anywhere;font-size:12px}
[data-nextcue-trace] .nt-source-body code{font:11.5px ui-monospace,monospace;color:var(--sub)}
[data-nextcue-trace] .nt-piece+.nt-piece{margin-top:8px}
[data-nextcue-trace] .nt-piece button.nt-link{display:flex;font-size:11.5px;width:100%;align-items:center;justify-content:space-between;gap:5px;text-align:start;
  background:var(--mute);padding:4px 6px;margin-bottom:5px}
[data-nextcue-trace] .nt-piece button.nt-link:hover{background:var(--edge)}
[data-nextcue-trace] .nt-piece bdi{display:block;margin-inline:6px}
[data-nextcue-trace] .nt-prompt .nt-note{display:block;padding:8px 0}
[data-nextcue-trace] .nt-prompt .nt-privacy{padding-top:8px;border-top:1px solid var(--edge)}
${PROCESS_CSS}
${BRANCH_CSS}
${WORKFLOW_CSS}
${DETAIL_CSS}
${OUTPUT_CSS}
${SOURCE_CSS}
${LAYER_CSS}
${FLOW_CSS}
${READER_CSS}
${SCROLL_CSS}
${REQUEST_METERS_CSS}
${REQUEST_CSS}
`
