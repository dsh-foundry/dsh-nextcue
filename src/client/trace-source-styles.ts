// One compact line on the workflow. The attached inspector owns source
// excerpts and links. Container width follows the column, not the window.
export const SOURCE_CSS = `
[data-nextcue-trace] [data-sequence=true] [data-stage=input] .nt-event-value{white-space:normal}
[data-nextcue-trace] .nt-input-strip{
  width:100%;display:flex;align-items:center;gap:4px 0;color:var(--sub);font-size:11.5px;
  line-height:1.45;min-height:21px;margin-bottom:1px;container:origins / inline-size}
[data-nextcue-trace] [data-source-status]{display:inline-flex;gap:4px;align-items:center;white-space:nowrap}
[data-nextcue-trace] .nt-input-strip [data-source-status]+span{margin-left:10px}
[data-nextcue-trace] .nt-input-strip [data-source-status]+span:before{
  content:'';height:11px;width:1px;background:var(--edge);margin-right:6px}
[data-nextcue-trace] .nt-input-strip[data-neither=true] [data-source-status=profile]{margin-inline-start:3px}
[data-nextcue-trace] .nt-input-strip[data-neither=true] [data-source-status=profile]:before{
  content:'/';background:none;width:auto;height:auto;margin:0 1px}
[data-nextcue-trace] .nt-input-strip[data-neither=true] [data-source-status=profile] :is(svg,.nt-profile-user){display:none}
[data-nextcue-trace] .nt-operation .nt-input-strip strong,
[data-nextcue-trace] .nt-input-strip svg{color:var(--tone);flex:none}
[data-nextcue-trace] .nt-operation .nt-input-strip [data-tone=dim] strong{font-weight:400}
[data-nextcue-trace] .nt-memory-hint{color:var(--mint);font-weight:500;min-width:0;max-width:8.5em;overflow:hidden;text-overflow:ellipsis}
[data-nextcue-trace] .nt-input-cite{display:flex;align-items:center;gap:2px;--tone:var(--violet);color:var(--tone);font-size:11px}
[data-nextcue-trace] .nt-input-strip:hover [data-source-status]:first-child{color:var(--fg)}
[data-nextcue-trace] .nt-passage [data-signal]{text-decoration:underline 1px var(--blue);text-underline-offset:2px}
@container origins (width < 462px){
  [data-nextcue-trace] .nt-input-strip[data-language=en] .nt-memory-hint{display:none}
}
@container origins (width < 422px){
  [data-nextcue-trace] .nt-input-strip [data-source-status]{gap:3px}
  [data-nextcue-trace] .nt-input-strip [data-source-status]+span{margin-left:7px}
  [data-nextcue-trace] .nt-input-strip [data-source-status]+span:before{margin-right:4px}
}
@container origins (width < 355px){
  [data-nextcue-trace] .nt-input-strip .nt-memory-hint{display:none}
}
@container origins (width < 325px){
  [data-nextcue-trace] .nt-input-strip .nt-profile-user{display:none}
  [data-nextcue-trace] .nt-input-strip[data-language=en] .nt-input-cite span{display:none}
  [data-nextcue-trace] .nt-input-strip[data-language=en] [data-source-status]>svg{display:none}
}
@container origins (width < 440px){
  [data-nextcue-trace] .nt-input-strip[data-language=zh] .nt-input-cite svg{display:none}
}
@container origins (325px <= width < 440px){
  [data-nextcue-trace] .nt-input-cite svg{display:none}
}
@container origins (width < 295px){
  [data-nextcue-trace] .nt-input-strip [data-source-status]{font-size:11px;gap:3px}
  [data-nextcue-trace] .nt-input-strip [data-source-status]+span{margin-left:5px}
  [data-nextcue-trace] .nt-input-strip [data-source-status]+span:before{margin-right:2px}
  [data-nextcue-trace] .nt-input-strip [data-source-status]>svg{width:12px}
}
@container origins (width < 273px){
  [data-nextcue-trace] .nt-input-strip [data-source-status]>svg{display:none}
}
@container origins (width < 231px){
  [data-nextcue-trace] .nt-input-strip .nt-input-cite{display:none}
}
@container nt (width < 280px){
  [data-nextcue-trace] .nt-input-strip{flex-wrap:wrap}
}
@container tracebody (max-width:350px) and (max-height:580px){
  [data-nextcue-trace] .nt-input-strip{min-height:18px;margin:0}
  [data-nextcue-trace] .nt-operation .nt-passage{line-height:1.43}
  [data-nextcue-trace] .nt-events[data-sequence=false]{padding-top:2px}
  [data-nextcue-trace] .nt-phase .nt-score-key{padding-block:0 2px}
  [data-nextcue-trace] .nt-phase .nt-frame{padding-block:1px}
}
[data-nextcue-trace] .nt-context-map{container:context-map / inline-size;font-size:12px;margin:0 0 6px}
[data-nextcue-trace] .nt-personal{padding:1px 4px}
[data-nextcue-trace] .nt-personal>div{padding:2px 0 4px}
[data-nextcue-trace] .nt-personal .nt-row{flex-wrap:wrap;gap:0 8px;min-height:25px}
[data-nextcue-trace] .nt-personal b{display:inline-flex;align-items:center;gap:6px;font-weight:550;color:var(--fg)}
[data-nextcue-trace] .nt-personal .nt-row svg{color:var(--mint)}
[data-nextcue-trace] .nt-personal small{font-size:11px;font-weight:400;color:var(--sub)}
[data-nextcue-trace] .nt-personal p{font-size:11.5px;margin:3px 0 5px;line-height:1.5;color:var(--sub)}
[data-nextcue-trace] .nt-personal details{border-top:1px solid var(--edge);padding-block:3px}
[data-nextcue-trace] .nt-personal summary{display:flex;align-items:center;min-height:25px;cursor:pointer;gap:7px;color:var(--sub)}
[data-nextcue-trace] .nt-personal summary::-webkit-details-marker{display:none}
[data-nextcue-trace] .nt-personal summary>span{margin-left:auto;font-size:11.5px;text-align:end}
[data-nextcue-trace] .nt-personal summary:after{content:'';width:5px;height:5px;border:solid currentColor;border-width:1px 1px 0 0;
  transform:rotate(45deg);margin-right:3px;flex:none}
[data-nextcue-trace] .nt-personal details[open] summary:after{transform:rotate(135deg)}
[data-nextcue-trace] .nt-personal summary svg{color:var(--sub)}
[data-nextcue-trace] .nt-intents{display:flex;gap:4px 6px;flex-wrap:wrap;font-size:11.5px;margin:2px 0 4px}
[data-nextcue-trace] .nt-intents span{display:flex;align-items:center;gap:5px;padding:1px 6px;border-radius:4px;
  background:color-mix(in srgb,var(--mint) 9%,transparent);color:color-mix(in srgb,var(--mint) 92%,var(--fg))}
[data-nextcue-trace] [data-history-sent],[data-nextcue-trace] .nt-cite-total{
  display:flex;gap:8px;align-items:center;font-size:11px;color:var(--sub);padding:1px 3px}
[data-nextcue-trace] .nt-cite-total{color:var(--violet);gap:3px}
[data-nextcue-trace] [data-history-sent][hidden],
[data-nextcue-trace] .nt-fragment:has([data-role-preview][aria-expanded=false]) [data-input-signal]{display:none}
[data-nextcue-trace] .nt-fragment:has([data-role-preview][aria-expanded=false]) .nt-origin-links:not(:has(button,[data-task-state])){display:none}
[data-nextcue-trace] .nt-fragment{padding:4px 0;min-width:0}
[data-nextcue-trace] .nt-fragment-line{position:relative;min-width:0}
[data-nextcue-trace] [data-role-preview]{
  --tag:var(--ink);display:block;width:100%;text-align:start;padding:0;color:var(--fg)}
[data-nextcue-trace] button[data-role-preview]:hover:not(:disabled){background:transparent}
[data-nextcue-trace] .nt-fragment-head{
  display:flex;align-items:center;gap:7px;padding:4px 36px 4px 6px;min-height:28px;border-radius:5px;background:var(--mute)}
[data-nextcue-trace] [data-role-preview]:is(:hover,:focus-visible) .nt-fragment-head{
  background:color-mix(in srgb,var(--tag) 9%,var(--mute))}
[data-nextcue-trace] [data-role-preview=user]{--tag:var(--blue)}
[data-nextcue-trace] [data-role-preview=assistant]{--tag:var(--mint)}
[data-nextcue-trace] :is([data-role-preview=system],[data-role-preview=custom]){--tag:var(--violet)}
[data-nextcue-trace] [data-role-preview] code{
  font:540 10.5px/18px var(--mono);padding:0 5px;border-radius:4px;color:color-mix(in srgb,var(--tag) 80%,var(--fg));
  background:color-mix(in srgb,var(--tag) 13%,transparent);flex:none}
[data-nextcue-trace] .nt-fragment-head:after{flex:none;margin-left:auto}
[data-nextcue-trace] .nt-fragment-label{color:var(--sub);font-size:11.5px;line-height:16px;overflow-wrap:anywhere}
[data-nextcue-trace] [data-input-locate]{position:absolute;top:1px;right:1px;width:26px;height:26px;color:var(--sub);font-size:13px}
[data-nextcue-trace] [data-input-locate]:hover{color:var(--blue)}
[data-nextcue-trace] [data-role-preview] bdi,[data-nextcue-trace] [data-role-full]{
  margin:5px 6px 3px;font-size:12.5px;line-height:1.6;color:var(--fg);overflow-wrap:anywhere;text-align:start}
[data-nextcue-trace] [data-role-preview] bdi{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
[data-nextcue-trace] [data-role-full]{margin-inline-end:0;padding-inline-end:6px}
[data-nextcue-trace] [data-role-full]:focus-visible{outline-offset:1px;border-radius:3px}
[data-nextcue-trace] [data-role-full]:is([data-role-full=system],[data-role-full=instructions],[data-role-full=policy],[data-role-full=state]){
  font:11.5px/1.65 var(--mono)}
[data-nextcue-trace] .nt-origin-links{display:flex;flex-wrap:wrap;align-items:center;gap:3px 6px;
  font-size:11px;color:var(--sub);padding:0 5px 4px}
[data-nextcue-trace] .nt-origin-links:empty{display:none}
[data-nextcue-trace] .nt-origin-links [data-task-state]{color:var(--gold)}
[data-nextcue-trace] .nt-origin-links button{display:inline-flex;align-items:center;gap:3px;color:var(--violet);padding:1px 3px}
[data-nextcue-trace] .nt-origin-links [data-input-quote]{max-width:58%}
[data-nextcue-trace] [data-input-quote] svg{flex:none}
[data-nextcue-trace] [data-input-quote] em{font-style:normal;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
[data-nextcue-trace] [data-ref-branch]{background:color-mix(in srgb,var(--violet) 9%,transparent)}
[data-nextcue-trace] .nt-input-facts{display:flex;flex-wrap:wrap;gap:4px 9px;align-items:center;color:var(--sub);font-size:11.5px}
[data-nextcue-trace] .nt-input-facts:not(:empty){padding-top:6px;border-top:1px solid var(--edge)}
[data-nextcue-trace] .nt-input-facts button{color:var(--blue);padding:2px 3px}
[data-nextcue-trace] .nt-rank-origin{display:flex;align-items:center;gap:6px;color:var(--sub);font-size:11.5px;margin:2px 0 7px}
@container context-map (width < 265px){
  [data-nextcue-trace] .nt-personal small{display:none}
}
`
