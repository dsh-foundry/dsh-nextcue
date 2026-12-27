export const NAVIGATION_CSS = `
[data-nextcue-trace] :is(.nt-ribbon,.nt-turn-track,.nt-turns),[data-nextcue-trace] .nt-ribbon button{
  display:flex;align-items:center;gap:5px}
[data-nextcue-trace] .nt-ribbon{
  grid-column:1/-1;position:relative;z-index:2;min-width:0;padding:4px var(--pad);
  font-size:12px;white-space:nowrap;color:var(--sub);border-bottom:1px solid var(--edge)}
[data-nextcue-trace] .nt-ribbon button{flex:none;justify-content:center;min-width:26px;min-height:28px;padding:3px 5px}
[data-nextcue-trace] .nt-turn-track{min-width:0;margin-inline-end:auto;gap:0;position:relative}
[data-nextcue-trace] .nt-turn-frame{
  --step:calc(42px + var(--extra));box-sizing:content-box;display:flex;align-items:center;
  min-width:0;width:calc(var(--slots) * var(--step))}
[data-nextcue-trace] .nt-turn-frame:has(.nt-jump){padding-inline-end:26px}
[data-nextcue-trace] .nt-turns{
  flex:none;gap:0;width:100%;width:round(down,100%,var(--step));min-width:min(100%,var(--step));
  overflow-x:auto;overscroll-behavior-x:contain;scrollbar-width:none;scroll-snap-type:x mandatory}
[data-nextcue-trace] .nt-turns button{
  font:500 12px var(--mono);width:calc(var(--step) - 2px);margin-inline-end:2px;padding-inline:5px;
  scroll-snap-align:start;border-radius:5px 5px 2px 2px}
[data-nextcue-trace] .nt-turns button[aria-selected=true],
[data-nextcue-trace] .nt-turns button[aria-selected=true]:hover:not(:disabled){
  color:var(--fg);background:color-mix(in srgb,var(--blue) 16%,transparent);
  box-shadow:inset 0 -2px var(--blue);font-weight:650}
[data-nextcue-trace] .nt-ribbon :is(.nt-latest,[aria-expanded=true]){color:var(--blue);background:var(--mute)}
[data-nextcue-trace] .nt-ribbon [data-request-position]{font:600 11px var(--mono)}
[data-nextcue-trace] .nt-latest svg{transform:scaleX(-1)}
[data-nextcue-trace] .nt-jump{flex:none}
[data-nextcue-trace] .nt-turn-lookup{
  position:absolute;inset-inline-start:max(0px,100% - 254px);top:calc(100% + 3px);
  width:min(254px,100cqi - 2 * var(--pad));background:var(--surface);color:var(--fg);
  border:1px solid var(--rim);box-shadow:0 6px 22px #0002;padding:6px;border-radius:8px}
[data-nextcue-trace] .nt-turn-lookup input{
  width:100%;padding:6px 8px;border:1px solid var(--edge);border-radius:5px;
  background:var(--mute);color:inherit;font:inherit}
[data-nextcue-trace] .nt-turn-options{margin-top:4px;max-height:min(32vh,238px);overflow:auto;scrollbar-width:thin;overscroll-behavior:contain}
[data-nextcue-trace] .nt-turn-options button{width:100%;justify-content:start;gap:7px;overflow:hidden}
[data-nextcue-trace] .nt-turn-options button[aria-current=true]{background:color-mix(in srgb,var(--blue) 14%,transparent)}
[data-nextcue-trace] .nt-turn-options span{color:var(--sub);overflow:hidden;text-overflow:ellipsis}
[data-nextcue-trace] .nt-turn-options time{margin-inline-start:auto;color:var(--sub)}
[data-nextcue-trace] .nt-turn-lookup .nt-row{margin-top:4px;padding-top:4px;border-top:1px solid var(--edge)}
@container nt (max-width:385px){
  [data-nextcue-trace] .nt-ribbon [data-trace-tools]>span{display:none}
}
@container nt (max-width:440px){
  [data-nextcue-trace] .nt-ribbon{gap:3px}
}
@container nt (max-width:360px){
  [data-nextcue-trace] .nt-turn-frame{--step:calc(38px + var(--extra))}
}
`
