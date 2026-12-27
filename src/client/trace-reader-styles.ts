export const READER_CSS = `
[data-nextcue-trace] .nt-scene-body:has(>.nt-linked>.nt-prompt){
  display:flex;flex-direction:column;overflow:hidden;padding:0;flex:1}
[data-nextcue-trace] .nt-linked:has(>.nt-prompt),[data-nextcue-trace] .nt-prompt{
  display:flex;flex-direction:column;flex:1;min-height:0;overflow:hidden}
[data-nextcue-trace] .nt-reader-top,[data-nextcue-trace] .nt-locator,
[data-nextcue-trace] .nt-reader-arrows,[data-nextcue-trace] [data-recenter],
[data-nextcue-trace] [data-reader-role] header,[data-nextcue-trace] .nt-reader-map{
  display:flex;align-items:center;min-width:0;gap:6px;font-size:12px}
[data-nextcue-trace] .nt-reader-top{padding:5px var(--pad);color:var(--sub);flex-wrap:wrap;flex:none}
[data-nextcue-trace] .nt-reader-top [data-close-prompt]{color:var(--blue);padding:2px 0;margin-right:4px}
[data-nextcue-trace] .nt-reader-top [data-prompt-raw]{margin-left:auto}
[data-nextcue-trace] .nt-reader-top small{font-size:11.5px;white-space:nowrap}
[data-nextcue-trace] .nt-reader-top button[data-reader-mode]{
  padding:3px 8px;color:var(--fg);font-size:11.5px;border:1px solid var(--edge)}
[data-nextcue-trace] .nt-locator{background:color-mix(in srgb,var(--gold) 8%,var(--surface));
  padding:5px var(--pad);color:var(--gold);border-block:1px solid color-mix(in srgb,var(--gold) 23%,var(--edge))}
[data-nextcue-trace] .nt-locator [data-recenter]{padding:3px 0;text-align:left;gap:5px;white-space:nowrap}
[data-nextcue-trace] [data-recenter] svg{flex:none}
[data-nextcue-trace] [data-recenter] b{color:inherit}
[data-nextcue-trace] [data-recenter] span{overflow:hidden;text-overflow:ellipsis;color:var(--sub);font-size:11.5px}
[data-nextcue-trace] .nt-reader-arrows{margin-left:auto;flex:none;color:var(--sub);white-space:nowrap;font-size:11px;gap:5px}
[data-nextcue-trace] .nt-reader-arrows button{font:18px/20px system-ui;padding:0;width:24px;height:24px;
  background:var(--surface);border:1px solid var(--edge);color:var(--fg)}
[data-nextcue-trace] .nt-reader-paper{flex:1;overflow:auto;scrollbar-width:thin;overscroll-behavior:contain;
  overflow-anchor:none;min-height:0;padding:var(--pad);overflow-wrap:anywhere;color:var(--fg)}
[data-nextcue-trace] [data-reader-role]{background:var(--panel);margin:0 0 11px;border-radius:7px;
  --role:var(--violet);user-select:text;min-width:0}
[data-nextcue-trace] [data-reader-role=user]{--role:var(--blue)}
[data-nextcue-trace] [data-reader-role=assistant]{--role:var(--mint)}
[data-nextcue-trace] .nt-reader-paper [data-reader-target]:focus{outline:none}
[data-nextcue-trace] [data-reader-role] header{min-height:31px;gap:7px;color:var(--sub);font-size:11.5px;flex-wrap:wrap;
  padding:5px 10px;background:var(--mute);border-radius:7px 7px 0 0}
[data-nextcue-trace] [data-reader-role][data-reader-target] header{background:color-mix(in srgb,var(--gold) 12%,transparent)}
[data-nextcue-trace] [data-reader-role] header code{color:var(--role);font-weight:600;padding:1px 5px;border-radius:4px;
  background:color-mix(in srgb,var(--role) 11%,transparent)}
[data-nextcue-trace] [data-reader-role] header button{color:var(--gold);margin-left:auto;padding:1px 2px}
[data-nextcue-trace] [data-reader-role]>bdi,[data-nextcue-trace] .nt-md{
  display:block;padding:9px 11px 11px;font-size:13px;line-height:1.8;overflow-wrap:anywhere;min-width:0}
[data-nextcue-trace] [data-reader-role]>bdi{font-size:12px;color:var(--sub);white-space:pre-wrap}
[data-nextcue-trace] .nt-md :is(p,li,ol,ul,pre,blockquote,h1,h2,h3,h4,h5,h6){margin:0;font:inherit;color:inherit}
[data-nextcue-trace] .nt-md :is(h1,h2,h3,h4,h5,h6){font-size:1.06em;font-weight:620;line-height:1.5}
[data-nextcue-trace] .nt-md :is(h1,h2){font-size:1.15em}
[data-nextcue-trace] .nt-md>*+*{margin-top:.6em}
[data-nextcue-trace] .nt-md :is(ul,ol){padding-inline-start:1.5em}
[data-nextcue-trace] .nt-md ul{list-style:disc}
[data-nextcue-trace] .nt-md ol{list-style:decimal}
[data-nextcue-trace] .nt-md code{background:var(--mute);border-radius:4px;padding:2px 4px;font:12px/1.65 var(--mono)}
[data-nextcue-trace] .nt-md :is(pre,blockquote){background:var(--mute);border-radius:5px;padding:7px 9px}
[data-nextcue-trace] .nt-md pre{background:var(--surface);white-space:pre-wrap;overflow-wrap:anywhere;font:12px/1.7 var(--mono)}
[data-nextcue-trace] .nt-md pre code{background:none;color:inherit;padding:0;font:inherit}
[data-nextcue-trace] .nt-md pre[data-language]:not([data-language=""]):before{content:attr(data-language);display:block;
  font-size:11px;color:var(--sub);margin-bottom:4px;padding-bottom:4px;border-bottom:1px solid var(--edge)}
[data-nextcue-trace] .nt-md-table{overflow:auto;scrollbar-width:thin}
[data-nextcue-trace] .nt-md table{width:100%;border-collapse:collapse;line-height:1.5;font-size:12px}
[data-nextcue-trace] .nt-md :is(th,td){text-align:start;padding:5px 7px;border-bottom:1px solid var(--edge);min-width:54px}
[data-nextcue-trace] .nt-md th{font-weight:600;background:var(--mute)}
[data-nextcue-trace] .nt-md button.nt-md-link{display:inline;vertical-align:baseline;color:inherit;font:inherit;text-align:inherit;
  user-select:text;max-width:100%;white-space:inherit;overflow-wrap:anywhere;padding:0;text-decoration:underline dotted var(--sub);text-underline-offset:4px}
[data-nextcue-trace] .nt-md mark button.nt-md-link{text-decoration:none}
[data-nextcue-trace] .nt-reader-paper [data-source-hit],[data-nextcue-trace] .nt-md button.nt-md-link:hover,
[data-nextcue-trace] .nt-flow-node .nt-passage[data-reader-focus] em[data-reader-match]{
  background:color-mix(in srgb,var(--accent-gold) 28%,var(--panel));color:var(--fg);border-radius:3px;
  box-shadow:inset 0 -1.5px var(--gold);padding:1px;box-decoration-break:clone;-webkit-box-decoration-break:clone}
[data-nextcue-trace] .nt-passage[data-reader-focus]{background:color-mix(in srgb,var(--gold) 9%,var(--panel))}
[data-nextcue-trace] .nt-reader-map{flex:none;padding:5px var(--pad) 7px;border-top:1px solid var(--edge);overflow:auto;scrollbar-width:thin}
[data-nextcue-trace] .nt-reader-map button{padding:3px 4px;min-width:52px;flex:1;color:var(--sub);font-size:11.5px;white-space:nowrap}
[data-nextcue-trace] .nt-reader-map button:after{display:block;content:'';height:3px;border-radius:5px;background:var(--edge);margin-top:5px}
[data-nextcue-trace] .nt-reader-map button[aria-current]{color:var(--gold);font-weight:600}
[data-nextcue-trace] .nt-reader-map button[aria-current]:after{background:var(--gold)}
[data-nextcue-trace] .nt-source-details summary{cursor:pointer;font-size:12px;color:var(--sub);padding:7px 0}
@container inspector (max-width:350px){
  [data-nextcue-trace] .nt-prompt{--pad:8px}
  [data-nextcue-trace] .nt-reader-top>span{display:none}
  [data-nextcue-trace] .nt-reader-arrows{gap:3px}
  [data-nextcue-trace] .nt-locator{flex-wrap:wrap;font-size:11.5px;gap:3px}
  [data-nextcue-trace] [data-reader-role] header{gap:4px;padding:5px 7px}
  [data-nextcue-trace] .nt-md{padding:8px}
}
@container inspector (max-width:268px){
  [data-nextcue-trace] .nt-reader-top small{display:none}
  [data-nextcue-trace] .nt-locator [data-recenter]{flex:1;min-width:70px}
  [data-nextcue-trace] [data-recenter] span{display:none}
  [data-nextcue-trace] .nt-reader-map button{min-width:max-content}
}
`
