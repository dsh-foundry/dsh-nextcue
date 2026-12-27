// A width-aware decision tree. Columns collapse to a vertical reading order
// inside Harness's resizable sidebar, independent of the outer window.
export const BRANCH_CSS = `
[data-nextcue-trace] .nt-tags{display:flex;gap:5px;align-items:center;flex-wrap:wrap;margin:4px 0 8px}
[data-nextcue-trace] .nt-tags>span,[data-nextcue-trace] .nt-tags button{font-size:11.5px;color:var(--sub);padding:2px 7px;background:var(--mute);border-radius:4px}
[data-nextcue-trace] .nt-tags [data-hit=true],[data-nextcue-trace] .nt-tags button{
  color:var(--blue);background:color-mix(in srgb,var(--blue) 11%,transparent)}
[data-nextcue-trace] .nt-tags [data-hit=true] button{font:11px/1.5 var(--mono);margin-left:4px;padding:0 2px;background:none}
[data-nextcue-trace] .nt-tags [data-hit=true] button:hover{text-decoration:underline}
[data-nextcue-trace] .nt-branches{
  --join:color-mix(in srgb,var(--mint) 62%,var(--edge));--fork:color-mix(in srgb,var(--violet) 63%,var(--edge));
  --in:23px;--out:17px;margin:0 12px 0 var(--rail);padding:3px 0 6px;font-size:12px;
  background:linear-gradient(var(--fork),var(--fork)) left top / 1.5px 100% no-repeat}
[data-nextcue-trace] .nt-branches[data-joined=true]{padding-bottom:3px}
[data-nextcue-trace] .nt-branches[data-joined=true]:after{content:'';display:block;height:9px;
  border-right:1.5px solid var(--join);border-bottom:1.5px solid var(--join);border-radius:0 0 9px}
[data-nextcue-trace] .nt-branches>p{padding-left:var(--in)}
[data-nextcue-trace] .nt-frame,[data-nextcue-trace] .nt-why{
  display:flex;align-items:center;flex-wrap:wrap;gap:4px 8px;color:var(--sub);font-size:11.5px}
[data-nextcue-trace] .nt-frame{position:relative;padding:2px 3px 2px var(--in);column-gap:7px}
[data-nextcue-trace] [data-split=true] .nt-frame-quote{flex-basis:110px}
[data-nextcue-trace] .nt-frame:before{position:absolute;content:'';left:-3px;top:calc(50% - 4px);background:var(--violet);
  width:8px;height:8px;border-radius:2px;transform:rotate(45deg)}
[data-nextcue-trace] .nt-return[data-has-merge=true]+.nt-return .nt-frame{border-right:1.5px solid var(--join);padding-right:var(--out)}
[data-nextcue-trace] .nt-frame>code:first-child{color:var(--violet);padding:2px 5px;border-radius:4px;
  background:color-mix(in srgb,var(--violet) 13%,transparent)}
[data-nextcue-trace] .nt-frame time{margin-left:auto}
[data-nextcue-trace] .nt-fault{color:var(--gold)}
[data-nextcue-trace] .nt-lanes{list-style:none;padding:0;margin:0}
[data-nextcue-trace] .nt-lane-row{position:relative;padding:2.5px var(--out) 2.5px var(--in)}
[data-nextcue-trace] .nt-lane-row:before{content:'';display:block;position:absolute;left:0;bottom:50%;height:15px;width:var(--in);
  border-left:1.5px solid var(--fork);border-bottom:1.5px solid color-mix(in srgb,var(--tone) 67%,var(--edge));border-radius:0 0 0 9px}
[data-nextcue-trace] .nt-lanes li[data-pass=true] .nt-lane-row:after{content:'';position:absolute;right:0;top:50%;bottom:0;width:var(--out);
  border-right:1.5px solid var(--join);border-top:1.5px solid var(--join);border-radius:0 9px 0 0}
[data-nextcue-trace] .nt-lanes [data-pass=true]~li,
[data-nextcue-trace] .nt-return[data-has-merge=true]+.nt-return li{
  background:linear-gradient(var(--join),var(--join)) right top / 1.5px 100% no-repeat}
[data-nextcue-trace] .nt-lanes li[data-pass=false] .nt-lane-row button{
  border-style:dashed;background:color-mix(in srgb,var(--tone) 4%,transparent)}
[data-nextcue-trace] .nt-branches{--dial:37px;--indent:9px}
[data-nextcue-trace] .nt-score-key{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;
  color:var(--sub);font-size:11.5px;padding:1px var(--out) 4px var(--in)}
[data-nextcue-trace] .nt-score-key span{display:flex;align-items:center;gap:4px}
[data-nextcue-trace] .nt-score-key small{font:11px var(--mono)}
[data-nextcue-trace] .nt-score-key svg{color:var(--blue)}
[data-nextcue-trace] .nt-lane-row button{display:grid;grid-template-columns:var(--dial) minmax(0,1fr) minmax(0,max-content);
  gap:1px 9px;align-items:center;padding:6px var(--indent);width:100%;text-align:start;line-height:1.45;
  background:color-mix(in srgb,var(--fg) 2.5%,transparent);border:1px solid var(--edge);border-radius:8px}
[data-nextcue-trace] .nt-lanes li[data-related=true] .nt-lane-row button{border-color:color-mix(in srgb,var(--tone) 55%,var(--edge))}
[data-nextcue-trace] .nt-lane-row button:is([aria-expanded=true],:hover:not(:disabled)){
  border-color:color-mix(in srgb,var(--tone) 76%,var(--edge));background:color-mix(in srgb,var(--tone) 7%,transparent)}
[data-nextcue-trace] .nt-lane-row button[aria-expanded=true]{box-shadow:inset 2px 0 var(--tone)}
[data-nextcue-trace] .nt-score-ring{grid-area:1/1/3/2;display:grid;place-items:center;position:relative;
  color:var(--blue);width:var(--dial);height:var(--dial);font-size:13px;line-height:1}
[data-nextcue-trace] .nt-score-ring[data-unchecked=true]{color:var(--sub)}
[data-nextcue-trace] [data-raw-index]{font-size:10.5px;line-height:1.25;min-width:14px;text-align:center;
 color:var(--sub);border-radius:4px;background:var(--mute);box-shadow:inset 0 0 0 1px var(--edge)}
[data-nextcue-trace] .nt-score-ring[data-low=true]{color:var(--gold)}
[data-nextcue-trace] .nt-score-ring svg{position:absolute;inset:0;width:100%;height:100%}
[data-nextcue-trace] .nt-score-ring>span{color:var(--fg);font-weight:630;font-variant-numeric:tabular-nums}
[data-nextcue-trace] .nt-score-ring[data-valid=false]>span{color:var(--sub)}
[data-nextcue-trace] .nt-score-ring>span[data-digits="3"]{font-size:11.5px}
[data-nextcue-trace] .nt-score-ring>span[data-digits="4"]{font-size:10.5px}
[data-nextcue-trace] .nt-direction{display:contents}
[data-nextcue-trace] .nt-direction>span{grid-area:1/2;display:flex;flex-wrap:wrap;min-width:0;align-items:baseline;gap:1px 7px}
[data-nextcue-trace] .nt-direction b{font-size:11.5px;color:var(--sub);font-weight:500}
[data-nextcue-trace] .nt-lane-verdict{font-weight:520;color:var(--tone);font-size:11.5px;overflow-wrap:anywhere}
[data-nextcue-trace] .nt-direction .nt-lane-verdict[data-valid=true]{color:var(--mint)}
[data-nextcue-trace] .nt-direction mark[data-mention]{
 color:var(--blue);background:color-mix(in srgb,var(--blue) 12%,transparent);border-radius:2px}
[data-nextcue-trace] .nt-direction bdi{grid-area:2/2/3/4;display:block;
  min-width:0;font-size:12px;color:var(--sub);line-height:1.5}
[data-nextcue-trace] .nt-direction[data-recommendation=true] bdi{color:var(--fg);font-size:13px;font-weight:520}
[data-nextcue-trace] .nt-lanes [data-tone=cyan]{--tone:color-mix(in srgb,#19acbc 70%,var(--fg))}
[data-nextcue-trace] .nt-branch-state{grid-area:1/3;display:flex;gap:4px;align-items:center;
  justify-content:end;font-size:11.5px;font-weight:530;color:var(--tone);max-width:116px;text-align:end}
[data-nextcue-trace] .nt-branch-state svg{flex:none}
[data-nextcue-trace] .nt-branch-state code{white-space:nowrap;color:var(--tone)}
[data-nextcue-trace] .nt-branch-detail{user-select:text;overflow-wrap:anywhere;container:branch / inline-size}
[data-nextcue-trace] [data-branch-section]{padding-block:11px 10px;border-bottom:1px solid var(--edge)}
[data-nextcue-trace] [data-branch-section]:first-child{padding-top:1px}
[data-nextcue-trace] [data-branch-section] h4{
  display:flex;align-items:center;flex-wrap:wrap;gap:4px 7px;font-size:12.5px;font-weight:610;
  line-height:1.45;min-height:22px;margin:0 0 6px}
[data-nextcue-trace] [data-branch-section] h4>svg{color:var(--sub);flex:none}
[data-nextcue-trace] [data-branch-section=draft] h4>svg{color:var(--blue)}
[data-nextcue-trace] [data-branch-section=evidence] h4>svg{color:var(--violet)}
[data-nextcue-trace] [data-branch-section] h4 :is(small,code),[data-nextcue-trace] .nt-recorded-score{
  color:var(--sub);line-height:1.45;font-family:inherit;font-size:11.5px;font-weight:450}
[data-nextcue-trace] [data-branch-section] h4 :is(small,button),[data-nextcue-trace] .nt-recorded-score{margin-inline-start:auto}
[data-nextcue-trace] [data-branch-section] h4 button.nt-link{font-size:11.5px;padding:2px 0;margin-block:0}
[data-nextcue-trace] [data-branch-section=draft]>bdi{
  display:block;
  background:var(--panel);border:1px solid var(--edge);border-radius:7px;padding:9px 11px;
  font-size:14px;line-height:1.65;font-weight:510;user-select:text}
[data-nextcue-trace] .nt-recorded-score{display:inline-flex;align-items:center;gap:6px;--dial:33px}
[data-nextcue-trace] .nt-legacy-check,[data-nextcue-trace] .nt-legacy-check b,[data-nextcue-trace] .nt-unshown{
  display:flex;flex-wrap:wrap;gap:4px;align-items:center;color:var(--tone);font-size:12px}
[data-nextcue-trace] .nt-legacy-check{padding:6px 8px;gap:3px 10px;background:var(--panel);border-radius:5px}
[data-nextcue-trace] .nt-legacy-check span{font-size:11px;color:var(--sub);margin-inline-start:auto}
[data-nextcue-trace] .nt-branch-detail .nt-fields{margin-top:0;border:none}
[data-nextcue-trace] .nt-branch-detail .nt-raw-return{margin:0}
[data-nextcue-trace] .nt-branch-detail :is(.nt-raw-return,.nt-fields)>summary{
  padding-block:9px;display:flex;align-items:center;gap:7px;color:var(--sub);font-size:12px;list-style:none;line-height:1.4}
[data-nextcue-trace] .nt-branch-detail .nt-raw-return summary b{font-weight:450;color:inherit}
[data-nextcue-trace] .nt-branch-detail .nt-fields summary::-webkit-details-marker{display:none}
[data-nextcue-trace] .nt-branch-detail :is(.nt-raw-return,.nt-fields)>summary:before{
  content:'';width:5px;height:5px;flex:none;transform:rotate(45deg);border:solid currentColor;border-width:1px 1px 0 0;margin-inline:2px}
[data-nextcue-trace] .nt-branch-detail :is(.nt-raw-return,.nt-fields)[open]>summary:before{transform:rotate(135deg)}
[data-nextcue-trace] .nt-branch-detail details>summary:hover{color:var(--fg)}
[data-nextcue-trace] .nt-record-timing{display:flex;flex-wrap:wrap;gap:3px 14px;font-size:11.5px;margin-bottom:6px}
[data-nextcue-trace] .nt-record-timing time{color:var(--fg);font-variant-numeric:tabular-nums}
[data-nextcue-trace] .nt-evolution{display:grid;grid-template-columns:repeat(4,1fr);color:var(--sub);margin-top:10px;
  font-size:11.5px;background:var(--mute);border-radius:6px;padding:6px 4px}
[data-nextcue-trace] .nt-evolution>span{position:relative;display:flex;align-items:center;flex-direction:column-reverse;gap:4px}
[data-nextcue-trace] .nt-evolution>span:not(:last-child):after{content:'';position:absolute;
  height:1px;background:color-mix(in srgb,var(--sub) 38%,transparent);
  left:calc(50% + 18px);width:calc(100% - 36px);top:10px}
[data-nextcue-trace] .nt-evolution b{font:600 11.5px/20px var(--mono);border-radius:5px;padding-inline:5px}
[data-nextcue-trace] .nt-evolution [data-moved=true]{color:var(--mint);background:color-mix(in srgb,var(--mint) 12%,transparent)}
[data-nextcue-trace] .nt-why{margin:7px 0}
[data-nextcue-trace] .nt-why b{color:var(--violet)}
[data-nextcue-trace] button[data-branch-source]{
  --speaker:var(--violet);display:grid;grid-template-columns:auto minmax(0,1fr) auto;align-items:start;
  gap:8px;text-align:start;width:100%;font-size:12px;line-height:1.55;padding:6px 7px;
  color:var(--sub);background:var(--mute);border-radius:5px}
[data-nextcue-trace] [data-branch-source]+[data-branch-source]{margin-top:4px}
[data-nextcue-trace] [data-branch-source][data-speaker=user]{--speaker:var(--blue)}
[data-nextcue-trace] [data-branch-source][data-speaker=assistant]{--speaker:var(--mint)}
[data-nextcue-trace] [data-branch-source][data-speaker=limit]{--speaker:var(--gold)}
[data-nextcue-trace] [data-branch-source] code{font-family:inherit;font-size:11px;
  font-weight:550;line-height:19px;border-radius:4px;padding-inline:5px;color:var(--speaker);
  background:color-mix(in srgb,var(--speaker) 12%,transparent)}
[data-nextcue-trace] [data-branch-source]:is(:hover,:focus-visible){background:color-mix(in srgb,var(--speaker) 12%,transparent);color:var(--speaker)}
[data-nextcue-trace] button[data-branch-source] bdi{color:var(--fg)}
[data-nextcue-trace] .nt-follow{display:flex;align-items:center;flex-wrap:wrap;gap:4px;color:var(--sub)}
[data-nextcue-trace] .nt-branch-detail .nt-follow button[data-follow-event]{display:inline-flex;align-items:center;gap:4px;padding:3px 6px}
@container branch (width < 235px){
  [data-nextcue-trace] button[data-branch-source]{grid-template-columns:1fr auto;gap:4px;justify-items:start}
  [data-nextcue-trace] button[data-branch-source] bdi{grid-area:2/1/3/3}
  [data-nextcue-trace] .nt-legacy-check span{margin:0}
  [data-nextcue-trace] [data-branch-section=draft]>bdi{font-size:13px;padding:7px 8px}
}
[data-nextcue-trace] button[data-follow-event],[data-nextcue-trace] button[data-return-path]{
  padding:2px 5px;color:var(--tone);font-size:11.5px;background:color-mix(in srgb,var(--tone) 9%,transparent);border-radius:4px}
[data-nextcue-trace] button[data-return-path]{color:var(--blue);margin-left:auto}
[data-nextcue-trace] .nt-follow button.nt-link{margin-left:auto;font-size:11.5px}
[data-nextcue-trace] .nt-view-meta{display:flex;align-items:center;flex-wrap:wrap;gap:4px}
[data-nextcue-trace] .nt-branch-end{padding:6px 9px;margin-bottom:7px;border-left:2px solid var(--tone);
  background:color-mix(in srgb,var(--tone) 6%,transparent);border-radius:1px 7px 7px 1px}
[data-nextcue-trace] .nt-branch-end>div:first-child{display:flex;align-items:center;gap:7px;flex-wrap:wrap;color:var(--tone)}
[data-nextcue-trace] .nt-branch-end>div:first-child code{margin-left:auto}
[data-nextcue-trace] .nt-exposures{margin:0 8px 0 var(--rail);padding:0 0 3px;
  background:linear-gradient(var(--line),var(--line)) left top / 1.5px 100% no-repeat}
[data-nextcue-trace] .nt-exposure-row{position:relative;padding:2px 0 2px 21px}
[data-nextcue-trace] .nt-exposure-row:before{content:'';position:absolute;left:0;bottom:50%;height:12px;width:21px;
  border-left:1.5px solid var(--line);border-bottom:1.5px solid var(--line);border-radius:0 0 0 9px}
[data-nextcue-trace] .nt-exposures>p{margin:3px 0 3px 22px;font-size:11px}
[data-nextcue-trace] button[data-exposure]{width:100%;display:grid;align-items:center;gap:6px;
  grid-template-columns:1fr 1.45fr auto;text-align:start;font-size:11.5px;background:var(--mute);color:var(--sub);
  padding:5px 8px;border:1px solid var(--edge)}
[data-nextcue-trace] [data-exposure]>span:last-of-type{color:var(--tone)}
[data-nextcue-trace] [data-exposure]>:is(bdi,small){grid-column:1/-1;font-size:11.5px}
[data-nextcue-trace] [data-exposure]>bdi{font-size:12.5px;color:var(--fg)}
[data-nextcue-trace] [data-exposure]:is([data-related=true],[aria-expanded=true]){border-color:var(--tone)}
[data-nextcue-trace] [data-exposure][aria-expanded=true]{box-shadow:inset 2px 0 var(--tone);color:var(--fg);
  background:color-mix(in srgb,var(--tone) 9%,transparent)}
[data-nextcue-trace] .nt-log button{padding:0;color:var(--blue);text-align:start}
[data-nextcue-trace] .nt-legacy-branch .nt-batch{margin-top:0}
[data-nextcue-trace] .nt-legacy-branch .nt-journey{border:none;margin:0;padding-bottom:0}
[data-nextcue-trace] .nt-rank-row{width:100%;display:grid;grid-template-columns:minmax(0,1fr) minmax(36px,.65fr) minmax(42px,.65fr) minmax(60px,.8fr);
  align-items:center;gap:5px;font-size:11.5px;text-align:end;padding:7px 3px;color:var(--sub);border-radius:0;border-bottom:1px solid var(--edge)}
[data-nextcue-trace] button.nt-rank-row{color:var(--fg)}
[data-nextcue-trace] .nt-rank-row>:first-child{text-align:start}
[data-nextcue-trace] .nt-ranking[data-weighted=false] .nt-rank-row{grid-template-columns:minmax(0,1fr) minmax(40px,.7fr) minmax(60px,.8fr)}
[data-nextcue-trace] .nt-rank-row [data-moved=up]{color:var(--mint);font-weight:600}
[data-nextcue-trace] .nt-rank-row [data-moved=down]{color:var(--sub)}
[data-nextcue-trace] .nt-rank-score>span{display:block;height:4px;margin-top:3px;border-radius:2px;background:var(--edge)}
[data-nextcue-trace] .nt-rank-score>span span{display:block;border-radius:inherit;height:100%;background:var(--tone)}
@container nt (max-width:397px) or ((min-width:724px) and (max-width:823px)){
  [data-nextcue-trace] .nt-branches{--in:16px;--out:12px;--indent:6px;--dial:34px;margin-right:6px}
  [data-nextcue-trace] .nt-lane-row button{gap:1px 6px;padding-block:5px}
  [data-nextcue-trace] .nt-branch-state{max-width:95px;gap:3px}
  [data-nextcue-trace] .nt-score-ring{font-size:12px}
  [data-nextcue-trace] .nt-direction>span{column-gap:5px}
  [data-nextcue-trace] .nt-direction[data-recommendation=true] bdi{font-size:12.5px}
}
@container nt (max-width:389px){
  [data-nextcue-trace] .nt-evolution{font-size:11px;padding:5px 6px}
}
@container sequence (width < 250px){
  [data-nextcue-trace] [data-split=true] .nt-frame-quote{order:1;flex-basis:100%}
  [data-nextcue-trace] .nt-branches{--in:9px;--out:6px;--indent:4px;--dial:32px;margin-right:0}
  [data-nextcue-trace] .nt-lane-row button{grid-template-columns:var(--dial) minmax(0,1fr);gap:2px 4px;overflow-wrap:anywhere}
  [data-nextcue-trace] .nt-branch-state{grid-area:2/2;flex-wrap:wrap;justify-content:start;gap:2px;text-align:start}
  [data-nextcue-trace] .nt-direction bdi{grid-area:3/2}
  [data-nextcue-trace] .nt-exposure-row{padding-left:9px}
  [data-nextcue-trace] .nt-exposure-row:before{width:9px}
  [data-nextcue-trace] button[data-exposure]{grid-template-columns:minmax(0,1fr);gap:2px;padding:4px}
}
@container flow (width < 220px){
  [data-nextcue-trace] [data-split=true] .nt-frame-quote{order:1;flex-basis:100%}
}
@container sequence (width < 150px){
  [data-nextcue-trace] :is(.nt-exposures,.nt-branches){margin:0;background:none;--in:0px;--out:0px;--indent:2px}
  [data-nextcue-trace] .nt-exposure-row{padding:2px 0}
  [data-nextcue-trace] .nt-frame:before,[data-nextcue-trace] .nt-exposure-row:before{display:none}
  [data-nextcue-trace] .nt-direction bdi{grid-area:3/1/4/3}
  [data-nextcue-trace] .nt-branch-state code{white-space:normal}
}
@container inspector (width < 255px){
  [data-nextcue-trace] .nt-rank-row{gap:2px;padding-inline:0;grid-template-columns:1fr .8fr .85fr 1.1fr;overflow-wrap:anywhere}
  [data-nextcue-trace] .nt-ranking[data-weighted=false] .nt-rank-row{grid-template-columns:1fr .8fr 1.1fr}
}
`
