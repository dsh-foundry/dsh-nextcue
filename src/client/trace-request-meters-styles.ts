export const REQUEST_METERS_CSS = `
[data-nextcue-trace] [data-request-meters]{
  container:requestmeters / inline-size;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));
  padding:var(--space) 0;background:var(--panel);border-radius:9px}
[data-nextcue-trace] .nt-request-meter{
  display:flex;flex-direction:column;min-width:0;padding-inline:14px;overflow-wrap:anywhere;font-size:11.5px;line-height:17px}
[data-nextcue-trace] .nt-request-meter+.nt-request-meter{border-inline-start:1px solid var(--edge)}
[data-nextcue-trace] .nt-meter-heading{
  display:flex;align-items:center;gap:6px;font-size:12px;color:var(--sub)}
[data-nextcue-trace] .nt-meter-heading svg{flex:none}
[data-nextcue-trace] .nt-request-meter>strong{
  margin-top:4px;font-size:22px;font-weight:600;line-height:26px;color:var(--fg)}
[data-nextcue-trace] .nt-request-meter small{font-size:12px;line-height:17px;color:var(--sub);font-weight:400}
[data-nextcue-trace] .nt-meter-strip{display:flex;overflow:hidden;height:7px;border-radius:3px;margin:8px 0}
[data-nextcue-trace] .nt-meter-strip span{flex-basis:0;background:var(--tone)}
[data-nextcue-trace] .nt-request-meter dl{margin:0;display:grid;grid-template-columns:minmax(0,1fr);gap:2px;font-size:inherit}
[data-nextcue-trace] .nt-request-meter dl>div{display:flex;align-items:baseline;justify-content:space-between;gap:4px}
[data-nextcue-trace] .nt-request-meter dt{display:flex;align-items:center;gap:5px;color:var(--sub)}
[data-nextcue-trace] .nt-request-meter dt i{border-radius:1.5px}
[data-nextcue-trace] .nt-request-meter dd{margin:0;font-weight:500;text-align:end;color:var(--fg)}
@container requestmeters (max-width:349px){
  [data-nextcue-trace] .nt-request-meter{padding-inline:9px}
}
@container requestmeters (max-width:300px){
  [data-nextcue-trace] .nt-request-meter{font-size:11px;padding-inline:7px}
  [data-nextcue-trace] .nt-request-meter dt{gap:3px}
}
`
