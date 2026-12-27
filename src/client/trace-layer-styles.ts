import { LAYER_KEYS } from './trace-layers.js'

// The ring and the inspector are independent views of the same sources.
// Trace the hovered slice across both panes without changing the open layer
// or rebuilding the SVG. Once open, keep the inspected row lit even if
// resizing moved another source under the pointer.
const highlights=LAYER_KEYS.map(key=>`
[data-nextcue-trace] .nt-timeline:has(.nt-layer-grid [data-layer=${key}][aria-expanded=true]) .nt-input-ratio,
[data-nextcue-trace] .nt-timeline:not(:has(.nt-layer-grid)) .nt-input-ratio:has([data-ink=${key}]:hover){
  & [data-input-layer=${key}]{background:color-mix(in srgb,var(--ink) 17%,transparent);color:var(--fg)}
  & [data-layer-bar]:not([data-layer-bar=${key}]){opacity:.4}
}
`).join('')

export const LAYER_CSS = `
[data-nextcue-trace] [data-ink=current]{--ink:#3488ff}
[data-nextcue-trace] [data-ink=history]{--ink:#9961ef}
[data-nextcue-trace] [data-ink=plan]{--ink:#f59c10}
[data-nextcue-trace] [data-ink=execution]{--ink:#ed518b}
[data-nextcue-trace] [data-ink=personal]{--ink:#02b6a0}
[data-nextcue-trace] [data-ink=rules]{--ink:#7081ce}
[data-nextcue-trace] [data-ink=trajectory]{--ink:#22b5d2}
[data-nextcue-trace] [data-ink=policy]{--ink:#99a2b7}
[data-nextcue-trace] .nt-input-summary{
  width:100%;min-width:0;display:grid;grid-template-columns:minmax(0,1fr);container:inputsummary / inline-size}
[data-nextcue-trace] .nt-input-ratio{
  display:grid;grid-template-columns:clamp(74px,22cqi,98px) minmax(0,1fr);align-items:center;
  gap:clamp(10px,3.4cqi,26px);color:var(--fg);font-size:12.5px;line-height:1.3;font-variant-numeric:tabular-nums}
[data-nextcue-trace] .nt-prompt-pie{position:relative;aspect-ratio:1;width:100%}
[data-nextcue-trace] .nt-prompt-pie svg{display:block;width:100%;height:100%}
[data-nextcue-trace] .nt-prompt-pie>span{position:absolute;inset:0;display:flex;flex-direction:column;color:var(--sub);
  align-items:center;justify-content:center;white-space:nowrap;font-size:10.5px;line-height:1.35;pointer-events:none}
[data-nextcue-trace] .nt-input-ratio .nt-prompt-pie strong{color:var(--fg);font-weight:650;
  font-size:clamp(14px,4.5cqi,19px);letter-spacing:-.025em}
[data-nextcue-trace] .nt-input-ratio .nt-prompt-pie strong[data-long=true]{font-size:clamp(12px,3.6cqi,15px)}
[data-nextcue-trace] .nt-prompt-key{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:2px clamp(8px,2.4cqi,24px)}
[data-nextcue-trace] [data-input-layer]{display:grid;align-items:center;grid-template-columns:9px minmax(0,1fr) auto;
  gap:5px;padding:2px 4px;min-height:23px;border-radius:4px;white-space:nowrap;text-align:start}
[data-nextcue-trace] [data-input-layer]>span{white-space:normal;text-wrap:balance;overflow-wrap:anywhere;min-width:0}
[data-nextcue-trace] :is([data-input-layer],.nt-layer-label):before{
  content:'';display:block;width:9px;height:9px;background:var(--ink);border-radius:2px}
[data-nextcue-trace] .nt-input-ratio [data-input-layer] :is(strong,[data-input-share]){
  font-size:inherit;font-weight:580;color:var(--fg);text-align:end}
[data-nextcue-trace] .nt-input-ratio [data-input-layer][data-empty=true],
[data-nextcue-trace] .nt-input-ratio [data-input-layer][data-empty=true] :is(strong,[data-input-share]){color:var(--sub);font-weight:400}
[data-nextcue-trace] [data-input-layer][data-empty=true]:before{background:transparent;box-shadow:inset 0 0 0 1.5px var(--ink)}
/* Use the actual chart width so zooming and dragging the divider behave alike. */
@container inputsummary (width < 485px){
  [data-nextcue-trace] [data-input-layer] strong{display:none}
}
@container inputsummary (width >= 485px){
  [data-nextcue-trace] [data-input-layer]{grid-template-columns:9px minmax(0,1fr) auto 3.5em}
  [data-nextcue-trace] .nt-input-ratio [data-input-layer] [data-input-share]{color:var(--sub);font-size:11.5px;font-weight:400}
  [data-nextcue-trace] [data-input-layer][data-empty=true] [data-input-share]{visibility:hidden}
}
@container inputsummary (width < 430px){
  [data-nextcue-trace] .nt-prompt-pie>span{font-size:10px;line-height:1.15}
  [data-nextcue-trace] .nt-prompt-pie>span>span{display:contents}
  [data-nextcue-trace] .nt-prompt-pie>span>span>span{order:-1}
  [data-nextcue-trace] .nt-input-ratio{font-size:11.5px;gap:8px}
  [data-nextcue-trace] [data-input-layer]{gap:4px;padding-inline:2px}
}
@container inputsummary (width < 339px){
  [data-nextcue-trace] .nt-prompt-key{gap:2px 6px}
  [data-nextcue-trace] [data-input-layer]{grid-template-columns:9px minmax(0,1fr);grid-template-rows:1fr auto;
    gap:1px 4px;line-height:1.15;align-items:start}
  [data-nextcue-trace] [data-input-layer]:before{margin-top:2px}
  [data-nextcue-trace] .nt-input-ratio [data-input-layer] [data-input-share]{grid-column:2;text-align:start}
}
@container inputsummary (width < 261px){
  [data-nextcue-trace] .nt-input-ratio{grid-template-columns:70px minmax(0,1fr);gap:6px}
  [data-nextcue-trace] .nt-prompt-pie{width:70px;max-width:100%;justify-self:center}
  [data-nextcue-trace] .nt-prompt-key{grid-template-columns:minmax(0,1fr);gap:0}
  [data-nextcue-trace] [data-input-layer]{grid-template-columns:8px minmax(0,1fr) auto;grid-template-rows:auto;align-items:center;
    min-height:20px;padding:3px 0;gap:3px;line-height:1.2;font-size:11px}
  [data-nextcue-trace] .nt-input-ratio [data-input-layer] [data-input-share]{grid-column:auto}
}
@container inputsummary (width < 191px){
  [data-nextcue-trace] .nt-input-ratio{grid-template-columns:minmax(0,1fr)}
}
@container inputsummary (width < 103px){
  [data-nextcue-trace] [data-input-layer]{grid-template-columns:8px minmax(0,1fr);row-gap:1px;padding-block:2px}
  [data-nextcue-trace] .nt-input-ratio [data-input-layer] [data-input-share]{grid-column:2;white-space:normal}
}
${highlights}
[data-nextcue-trace] .nt-context-map .nt-composition-head{min-height:24px;flex-wrap:wrap;gap:2px 8px}
[data-nextcue-trace] .nt-composition-head span{font-size:12px;color:var(--sub)}
[data-nextcue-trace] .nt-composition-head strong{font-size:17px;font-weight:640;color:var(--fg)}
[data-nextcue-trace] .nt-composition-head [data-cache-read]{font-size:11.5px;line-height:20px}
[data-nextcue-trace] .nt-composition-head [data-cache-read] b{color:var(--fg);font-weight:550}
[data-nextcue-trace] .nt-composition-head button.nt-link{margin:0;padding:2px 0}
@container context-map (width < 370px){
  [data-nextcue-trace] .nt-composition-head [data-cache-read]{order:1;flex-basis:100%}
}
[data-nextcue-trace] .nt-layer-grid{display:grid;grid-template-columns:minmax(0,1fr);gap:10px;padding-block:5px 9px}
[data-nextcue-trace] .nt-layer-bar{display:flex;overflow:hidden;border-radius:3px;height:7px;background:var(--edge)}
[data-nextcue-trace] .nt-layer-bar span{height:100%;background:var(--ink)}
[data-nextcue-trace] .nt-layer-bar span+span{box-shadow:inset 1px 0 var(--panel)}
[data-nextcue-trace] .nt-layer-legend{display:grid;gap:5px;grid-template-columns:minmax(0,1fr)}
[data-nextcue-trace] .nt-layer{
  border:1px solid color-mix(in srgb,var(--ink) 24%,var(--edge));border-radius:7px;
  background:color-mix(in srgb,var(--ink) 8%,var(--panel))}
[data-nextcue-trace] .nt-layer [data-layer]{
  display:grid;width:100%;grid-template-columns:7px minmax(0,1fr) auto 3.65em;align-items:center;gap:8px;
  padding:6px 10px;min-height:33px;font-size:12.5px;text-align:start;line-height:1.4;color:var(--fg)}
[data-nextcue-trace] .nt-layer [data-layer]:before,[data-nextcue-trace] .nt-fragment-head:after{
  content:'';width:5px;height:5px;border:solid var(--sub);border-width:1.5px 1.5px 0 0;transform:rotate(45deg)}
[data-nextcue-trace] .nt-layer:has(>[aria-expanded=true]){border-color:color-mix(in srgb,var(--ink) 60%,var(--edge))}
[data-nextcue-trace] .nt-layer [data-layer][aria-expanded=true]{background:color-mix(in srgb,var(--ink) 12%,transparent);border-radius:6px 6px 0 0}
[data-nextcue-trace] .nt-layer [data-layer][aria-expanded=true]:before,
[data-nextcue-trace] [data-role-preview][aria-expanded=true] .nt-fragment-head:after{transform:rotate(135deg);border-color:var(--fg)}
[data-nextcue-trace] .nt-layer-label{display:flex;align-items:center;gap:7px;overflow-wrap:anywhere;font-weight:550}
[data-nextcue-trace] .nt-layer-label:before{flex:none}
[data-nextcue-trace] .nt-layer [data-layer] b{font-weight:570;text-align:end}
[data-nextcue-trace] .nt-layer [data-layer] small{font-size:11.5px;text-align:end;color:var(--sub)}
[data-nextcue-trace] .nt-layer[data-empty=true]{background:none;border-color:transparent}
[data-nextcue-trace] .nt-layer[data-empty=true] [data-layer]{grid-template-columns:7px minmax(0,1fr) auto;min-height:25px;padding-block:2px;color:var(--sub)}
[data-nextcue-trace] .nt-layer[data-empty=true] .nt-layer-label:before{
  background:none;box-shadow:inset 0 0 0 1.5px var(--ink)}
[data-nextcue-trace] .nt-layer [data-source-layer]{
  border-radius:0 0 6px 6px;min-width:0;padding:4px 7px;background:var(--surface)}
[data-nextcue-trace] .nt-layer [data-source-layer][hidden]{display:none}
@container context-map (width < 270px){
  [data-nextcue-trace] .nt-layer [data-layer]{font-size:11.5px;gap:5px;padding-inline:6px}
  [data-nextcue-trace] .nt-layer [data-source-layer]{padding-inline:4px}
}
@container context-map (width < 200px){
  [data-nextcue-trace] .nt-layer [data-layer]{grid-template-columns:7px minmax(0,1fr) auto;gap:2px 5px}
  [data-nextcue-trace] .nt-layer [data-layer] small{grid-column:3}
  [data-nextcue-trace] .nt-layer [data-layer] .nt-layer-label{grid-row:span 2}
  [data-nextcue-trace] .nt-layer[data-empty=true] [data-layer] .nt-layer-label{grid-row:auto}
  [data-nextcue-trace] .nt-fragment-head{gap:3px;padding-inline:3px 30px;flex-wrap:wrap}
}
[data-nextcue-trace] .nt-fields .nt-omissions{border-block:1px solid var(--edge);padding:3px 0;color:var(--sub);font-size:11.5px}
[data-nextcue-trace] .nt-omissions summary{cursor:pointer;line-height:23px;list-style:none;display:flex;align-items:center;gap:6px}
[data-nextcue-trace] .nt-omissions summary b{margin-left:auto;font-weight:450}
[data-nextcue-trace] .nt-omissions summary:after{content:'';border:solid currentColor;border-width:0 1px 1px 0;
  width:5px;height:5px;margin-right:4px;transform:rotate(-45deg)}
[data-nextcue-trace] .nt-omissions[open] summary:after{transform:rotate(45deg)}
[data-nextcue-trace] .nt-omissions summary::-webkit-details-marker{display:none}
[data-nextcue-trace] .nt-omissions .nt-row{min-height:22px;padding:0 9px}
[data-nextcue-trace] .nt-omissions .nt-row b{font-weight:500;text-align:right;color:var(--fg)}
[data-nextcue-trace] .nt-context-map p{color:var(--sub);font-size:11.5px;line-height:1.5;margin:4px 0}
[data-nextcue-trace] .nt-task-origin{color:var(--sub);font-size:11.5px}
`
