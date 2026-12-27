// Keep the role, action and locator outside the scroll box. Table columns
// may scroll horizontally in Markdown, but prose and raw messages wrap.
const bodies = `[data-nextcue-trace] :where(
  .nt-passage>bdi,.nt-flow-result bdi,.nt-direction>bdi:not(.nt-sr),[data-exposure]>bdi,
  [data-reader-role]>.nt-md,[data-reader-role]>bdi,pre[data-prompt-message],[data-role-full],.nt-piece bdi,
  .nt-selected-source>bdi,[data-thread-source] bdi,[data-branch-source] bdi,[data-quote-locate] bdi,
  [data-candidate-source] bdi,.nt-excerpt bdi,[data-branch-section=draft]>bdi,.nt-declared bdi,
  .nt-option>button>bdi,.nt-preview bdi,.nt-group-block code,.nt-checkpoint[data-verdict=controls]>code,
  .nt-fields>dl,.nt-log,.nt-action-log,pre[data-raw-output])`

export const SCROLL_CSS = `
${bodies}{
  min-width:0;max-height:var(--text-limit,clamp(100px,28cqh,176px));
  white-space:pre-wrap;overflow-wrap:anywhere;tab-size:2;user-select:text;
  overflow:auto;scrollbar-width:thin;scrollbar-color:var(--sub) transparent}
[data-nextcue-trace] :is(.nt-fields>dl,.nt-log,.nt-action-log){white-space:normal;--text-limit:clamp(132px,38cqh,260px)}
[data-nextcue-trace] .nt-passage>bdi{--text-limit:3lh;white-space:break-spaces}
[data-nextcue-trace] .nt-flow-result bdi{--text-limit:clamp(3lh,20cqh,6lh)}
[data-nextcue-trace] :is(.nt-direction>bdi,[data-exposure]>bdi){--text-limit:3lh}
[data-nextcue-trace] :is([data-branch-source],[data-quote-locate],[data-candidate-source],[data-thread-source]) bdi,
[data-nextcue-trace] .nt-declared bdi{--text-limit:5lh}
[data-nextcue-trace] :is(pre[data-prompt-message],pre[data-raw-output]){--text-limit:clamp(124px,40cqh,270px)}
@container tracebody (max-height:580px){
  [data-nextcue-trace] .nt-passage>bdi{--text-limit:2lh}
}
/* Overlay scrollbars on macOS normally hide the fact there is more text. */
@supports selector(::-webkit-scrollbar){
  ${bodies}{scrollbar-width:auto;scrollbar-color:auto}
  ${bodies}::-webkit-scrollbar{width:6px;height:6px}
  ${bodies}::-webkit-scrollbar-thumb{border-radius:4px;background:color-mix(in srgb,var(--sub) 64%,transparent)}
  ${bodies}::-webkit-scrollbar-thumb:hover{background:var(--sub)}
}
`
