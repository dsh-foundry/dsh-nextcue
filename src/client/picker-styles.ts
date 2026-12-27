// Render in the host theme, including when Chrome promotes the overlay to its top layer.
export const PICKER_CSS = `
[data-nextcue-picker], [data-nextcue-preview] {
  --nc-fg: var(--dsw-alias-label-primary, CanvasText);
  --nc-dim: var(--dsw-alias-label-secondary, GrayText);
  --nc-blue: var(--dsw-alias-state-business-primary, #5089ec);
  --nc-line: var(--dsw-alias-border-l2, #8883);
  position: absolute; inset: auto 0 8px auto; z-index: 100;
  margin: 0; padding: 0; box-sizing: border-box; width: min(448px, 100%);
  border: 1px solid var(--nc-line); border-radius: 14px;
  box-shadow: 0 8px 32px #0002, 0 2px 8px #0001;
  background: var(--dsw-alias-bg-layer-1, var(--dsw-alias-bg-layer-2, Canvas));
  color: var(--nc-fg); font-family: inherit; font-size: 13px;
  line-height: 1.5; text-align: start; pointer-events: auto;
  white-space: normal; overflow: auto; overscroll-behavior: contain;
}
[data-nextcue-picker] button, [data-nextcue-preview] button {
  display: flex; align-items: center; border: 0; background: transparent;
  font: inherit; color: inherit; cursor: pointer; margin: 0; box-sizing: border-box;
}
[data-nextcue-picker] button:focus-visible, [data-nextcue-preview] button:focus-visible {outline: 2px solid var(--nc-blue); outline-offset: -2px}
[data-nextcue-expand] {
  position: absolute; top: 21px; right: 24px; display: inline-flex; align-items: center; gap: 2px;
  pointer-events: auto; cursor: pointer; padding: 0 4px; height: 19px;
  font: inherit; font-size: 11px; line-height: 16px;
  color: var(--dsw-alias-state-business-primary, #5089ec);
  background: transparent; border: 0; border-radius: 5px;
}
[data-nextcue-expand]:hover, [data-nextcue-expand][aria-expanded=true] {
  background: color-mix(in srgb, currentColor 10%, transparent);
}
[data-nextcue-preview] .nc-preview-bar {
  position: sticky; top: 0; display: flex; align-items: center; gap: 6px;
  padding: 8px 12px 8px 16px; border-bottom: 1px solid var(--nc-line);
  background: inherit;
}
[data-nextcue-preview] strong {margin-inline-end: auto; font-weight: 600}
[data-nextcue-preview] button {
  padding: 4px 9px; font-size: 12px; color: var(--nc-dim); border-radius: 6px;
}
[data-nextcue-preview] [data-nextcue-fill], [data-nextcue-preview] button:hover {
  color: var(--nc-blue); background: color-mix(in srgb, var(--nc-blue) 12%, transparent);
}
[data-nextcue-preview] .nc-preview-body {
  padding: 12px 16px 16px; font-size: 14px; line-height: 1.6; white-space: pre-wrap; overflow-wrap: anywhere;
}
[data-nextcue-picker] {display: flex; flex-direction: column}
[data-nextcue-picker] > :not([role=listbox]) {flex: none}
[data-nextcue-picker] .nc-heading {
  display: flex; justify-content: space-between; align-items: center;
  padding: 9px 10px 5px 16px;
}
[data-nextcue-picker] strong {font-size: 13px; font-weight: 600}
[data-nextcue-picker] [data-nextcue-trace-open] {
  margin-inline-start: auto; margin-inline-end: 5px; height: 25px; padding: 0 7px;
  border-radius: 6px; font-size: 12px; color: var(--nc-blue);
}
[data-nextcue-picker] [data-nextcue-trace-open]:hover {background: color-mix(in srgb,var(--nc-blue) 10%,transparent)}
[data-nextcue-picker] [data-nextcue-close] {
  height: 25px; width: 25px; padding: 0; justify-content: center;
  border-radius: 6px; color: var(--nc-dim);
}
[data-nextcue-picker] [data-nextcue-close]:hover {background: color-mix(in srgb,var(--nc-fg) 7%,transparent)}
[data-nextcue-picker] [role=listbox] {
  padding: 0 6px 6px; display: grid; gap: 2px; grid-template-columns: minmax(0,1fr);
  min-height: 48px; grid-auto-rows: max-content; overflow-y: auto; overscroll-behavior: contain;
}
[data-nextcue-picker] [role=option] [dir=auto] {white-space: pre-wrap; min-width: 0}
[data-nextcue-picker] [role=option] {
  display: grid; grid-template-columns: 20px minmax(0,1fr) 15px; gap: 10px;
  padding: 10px; width: 100%; min-height: 42px; text-align: start;
  font-size: 14px; line-height: 21px; border-radius: 8px; overflow-wrap: anywhere;
}
[data-nextcue-picker] .nc-number, [data-nextcue-picker] kbd {
  display: inline-flex; align-items: center; justify-content: center; box-sizing: border-box;
  font: inherit; font-size: 11px; line-height: 16px; font-variant-numeric: tabular-nums;
  border: 1px solid var(--nc-line); border-radius: 5px; color: var(--nc-dim);
}
[data-nextcue-picker] .nc-number {align-self: start; width: 20px; height: 20px; font-weight: 550}
[data-nextcue-picker] [role=option] svg {visibility: hidden; color: var(--nc-blue)}
[data-nextcue-picker] [role=option][aria-selected=true] {
  background: color-mix(in srgb, var(--nc-blue) 18%, transparent);
}
[data-nextcue-picker] [aria-selected=true] .nc-number {
  color: var(--nc-blue); border-color: color-mix(in srgb, var(--nc-blue) 42%, transparent);
  background: color-mix(in srgb, var(--nc-blue) 8%,transparent);
}
[data-nextcue-picker] [aria-selected=true] svg {visibility: visible}
[data-nextcue-picker] .nc-keys, [data-nextcue-picker] .nc-keys span,
[data-nextcue-picker] .nc-message {display: flex; align-items: center; color: var(--nc-dim)}
[data-nextcue-picker] .nc-keys {
  flex-wrap: wrap; gap: 5px 16px; padding: 9px 16px; font-size: 11px;
  border-top: 1px solid var(--nc-line); user-select: none;
}
[data-nextcue-picker] .nc-keys span {gap: 3px}
[data-nextcue-picker] kbd {min-width: 17px; padding: 0 4px; border-radius: 4px}
[data-nextcue-picker] kbd:last-child {margin-inline-end: 3px}
[data-nextcue-picker] .nc-message {gap: 10px; padding: 6px 16px 16px}
[data-nextcue-picker] [data-nextcue-retry] {
  flex-shrink: 0; padding: 4px 10px; border-radius: 6px; color: var(--nc-blue);
  background: color-mix(in srgb,var(--nc-blue) 10%,transparent);
}
[data-nextcue-picker] .nc-spinner {
  width: 12px; height: 12px; border-radius: 50%; border: 2px solid var(--nc-line);
  border-top-color: var(--nc-blue); animation: nc-turn .8s linear infinite;
}
@keyframes nc-turn {to {transform: rotate(1turn)}}
@media (prefers-reduced-motion: reduce) {
  [data-nextcue-picker] .nc-spinner {animation: none}
}
@media (pointer: coarse) {
  [data-nextcue-picker] .nc-keys {display: none}
  [data-nextcue-picker] [role=option] {min-height: 46px}
}
`
