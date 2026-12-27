import { NAVIGATION_CSS } from './trace-navigation-styles.js'

export const OVERVIEW_CSS = `
[data-nextcue-trace] .nt-overview{
  --ov-slate:color-mix(in srgb,#8394b5 70%,var(--fg));--ov-faint:var(--sub);
  --ov-aqua:color-mix(in srgb,#00b8d4 65%,var(--fg));--ov-peach:color-mix(in srgb,#f58550 75%,var(--fg));
  display:flex;flex-direction:column;flex:1;min-width:0;min-height:0}
[data-nextcue-trace] .nt-ov-head{
  display:flex;align-items:center;justify-content:space-between;gap:6px;
  padding-inline:var(--pad);white-space:nowrap;color:var(--sub);border-bottom:1px solid var(--edge)}
[data-nextcue-trace] :is(.nt-home-tabs,.nt-ov-actions,.nt-ov-head button,.nt-session-title){
  display:flex;align-items:center;gap:6px}
[data-nextcue-trace] .nt-ov-head button{justify-content:center}
[data-nextcue-trace] .nt-home-tabs{gap:14px}
[data-nextcue-trace] .nt-home-tabs button{
  position:relative;min-height:38px;padding-inline:3px;font-size:13px;font-weight:550;border-radius:0}
[data-nextcue-trace] .nt-home-tabs button:hover:not(:disabled){color:var(--fg);background:none}
[data-nextcue-trace] .nt-home-tabs button[aria-selected=true]{color:var(--fg)}
[data-nextcue-trace] .nt-home-tabs [aria-selected=true] svg{color:var(--blue)}
[data-nextcue-trace] .nt-home-tabs [aria-selected=true]:after{
  content:'';position:absolute;inset:auto 0 -1px;height:2px;background:var(--blue);border-radius:2px}
[data-nextcue-trace] [data-session-version]{font:11px/1.4 var(--mono);color:var(--sub)}
[data-nextcue-trace] .nt-overview>[role=tabpanel]{min-height:0;min-width:0;flex:1}
[data-nextcue-trace] .nt-overview>[role=tabpanel][hidden]{display:none}
[data-nextcue-trace] .nt-turns-page{display:flex;flex-direction:column}
[data-nextcue-trace] .nt-ribbon{flex:none}
@container nt (max-width:355px){
  [data-nextcue-trace] .nt-home-tabs{gap:8px}
  [data-nextcue-trace] .nt-ov-actions{gap:2px}
  [data-nextcue-trace] .nt-home-tabs button{min-height:35px;font-size:12px}
  [data-nextcue-trace] .nt-home-tabs svg{display:none}
}
${NAVIGATION_CSS}
[data-nextcue-trace] .nt-session-pane{overflow:auto;overscroll-behavior:contain;scrollbar-width:thin;font-size:12px}
[data-nextcue-trace] .nt-ov-expanded{max-width:1060px;margin-inline:auto;padding:0 var(--pad) 14px}
[data-nextcue-trace] .nt-session-title{justify-content:space-between;flex-wrap:wrap;padding-block:14px 11px}
[data-nextcue-trace] .nt-session-title b{font-size:15px;line-height:1.3}
[data-nextcue-trace] .nt-ov-expanded small{color:var(--sub);font-size:11.5px;font-weight:400}
[data-nextcue-trace] .nt-ov-grid{
  display:grid;grid-template-columns:minmax(0,1fr);gap:10px}
@container nt (min-width:660px){
  [data-nextcue-trace] .nt-ov-grid{grid-template-columns:repeat(2,minmax(0,1fr))}
}
[data-nextcue-trace] .nt-ov-grid>section,[data-nextcue-trace] .nt-ov-jumps{
  background:var(--panel);border:1px solid var(--rim);border-radius:9px;min-width:0;padding:12px}
[data-nextcue-trace] .nt-ov-grid>section:last-child:nth-child(odd){grid-column:1/-1}
[data-nextcue-trace] .nt-ov-expanded h4{
  display:flex;align-items:center;gap:6px;font-size:13px;margin:0 0 9px;flex-wrap:wrap}
[data-nextcue-trace] .nt-ov-expanded h4 svg{color:var(--sub);flex:none}
[data-nextcue-trace] .nt-ov-expanded h4 small{margin-inline-start:auto}
[data-nextcue-trace] :is([data-overview-total],[data-overview-latency]){font-size:23px;line-height:1.25;overflow-wrap:anywhere}
[data-nextcue-trace] [data-overview-latency] span{font-weight:400;color:var(--sub)}
[data-nextcue-trace] .nt-ov-usage{container:ovusage / inline-size}
[data-nextcue-trace] .nt-ov-usage .nt-row{flex-wrap:wrap}
[data-nextcue-trace] .nt-ov-usage .nt-row span{display:flex;align-items:baseline;gap:5px}
[data-nextcue-trace] .nt-ov-usage .nt-row i{align-self:center;border-radius:2px;width:8px;height:8px}
[data-nextcue-trace] .nt-ov-cache{
  display:flex;justify-content:space-between;gap:6px;line-height:1.45;
  border-top:1px solid var(--edge);margin-top:8px;padding-top:7px}
[data-nextcue-trace] .nt-ov-cache dt{font-size:11.5px}
[data-nextcue-trace] .nt-ov-cache dd{font-weight:550;text-align:start}
@container ovusage (min-width:390px){
  [data-nextcue-trace] .nt-ov-cache>div{display:flex;align-items:baseline;gap:5px;flex-wrap:wrap}
}
[data-nextcue-trace] .nt-ov-meter{display:flex;gap:1px;overflow:hidden;border-radius:4px;height:7px;margin:9px 0}
[data-nextcue-trace] .nt-ov-meter span:first-child{background:var(--blue)}
[data-nextcue-trace] .nt-ov-meter span:last-child{background:var(--violet)}
[data-nextcue-trace] .nt-ov-usage p{color:var(--gold);margin-top:6px}
[data-nextcue-trace] .nt-ov-duration{display:flex;flex-direction:column}
[data-nextcue-trace] .nt-ov-samples{display:flex;align-items:end;justify-content:space-between;gap:10px;margin-top:auto;padding-top:6px}
[data-nextcue-trace] .nt-ov-samples small{white-space:nowrap}
[data-nextcue-trace] .nt-ov-samples>div{display:flex;justify-content:flex-end;flex:1}
[data-nextcue-trace] .nt-ov-samples button{display:flex;align-items:end;flex:1;max-width:24px;height:36px;padding:1px 2px}
[data-nextcue-trace] .nt-ov-samples button span{width:100%;min-height:2px;background:var(--ov-aqua);border-radius:3px 3px 1px 1px}
[data-nextcue-trace] .nt-ov-samples button:is(:focus-visible,:hover) span{background:var(--blue)}
[data-nextcue-trace] .nt-ov-flow{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:9px;color:var(--sub);font-size:11.5px}
[data-nextcue-trace] .nt-ov-flow b{display:block;font-size:19px;line-height:1.3;overflow-wrap:anywhere}
[data-nextcue-trace] .nt-ov-flow>div>div{background:var(--rim);margin-top:8px;border-radius:3px;overflow:hidden}
[data-nextcue-trace] .nt-ov-flow span{display:block;height:5px;border-radius:3px}
[data-nextcue-trace] .nt-ov-status{height:8px;margin:12px 0}
[data-nextcue-trace] .nt-ov-key{display:flex;flex-wrap:wrap;gap:5px}
[data-nextcue-trace] .nt-ov-key button{display:flex;align-items:center;gap:6px;min-height:28px;background:var(--mute);padding:4px 8px;color:var(--sub)}
[data-nextcue-trace] .nt-ov-key button:hover:not(:disabled){color:var(--fg);box-shadow:inset 0 0 0 1px var(--rim)}
[data-nextcue-trace] .nt-ov-jumps{margin-top:10px}
[data-nextcue-trace] [data-overview-jump]{display:flex;align-items:center;gap:7px;width:100%;text-align:start;padding:6px 3px;min-height:32px}
[data-nextcue-trace] [data-overview-jump] span:first-of-type{color:var(--tone)}
[data-nextcue-trace] [data-overview-jump] b{margin-inline-end:auto}
[data-nextcue-trace] [data-overview-jump] time{white-space:nowrap;color:var(--sub)}
@container nt (max-width:360px){
  [data-nextcue-trace] [data-overview-jump] small{display:none}
  [data-nextcue-trace] .nt-ov-flow{gap:5px;font-size:11px}
  [data-nextcue-trace] .nt-ov-grid>section,[data-nextcue-trace] .nt-ov-jumps{padding:9px}
}
`
