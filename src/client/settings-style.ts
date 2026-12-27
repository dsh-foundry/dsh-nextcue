// Scope rules to the slot. Its two host surfaces have independent scroll
// parents and very different widths even when the window is the same.
import { SESSION_ARCHIVE_CSS } from './trace-session-archive-styles.js'
export const SETTINGS_CSS = `
${SESSION_ARCHIVE_CSS}
[data-nextcue-settings-page] {
  display: flex; flex-direction: column; box-sizing: border-box;
  min-width: 0; min-height: 0; height: 100%; width: 100%;
  color: var(--dsw-alias-label-primary, CanvasText);
  background: var(--dsw-alias-bg-layer-1, Canvas);
}
[data-nextcue-settings-page] > header {
  display: flex; flex: none; align-items: center; gap: 12px; padding: 8px 12px;
  border-bottom: 1px solid var(--dsw-alias-border-l2, #8884);
}
[data-nextcue-settings-page] [data-settings-back] {
  display: inline-flex; align-items: center; gap: 5px; padding: 5px 7px;
  font: inherit; font-size: 12px; font-weight: 500; line-height: 18px; color: inherit;
  border: 1px solid var(--dsw-alias-border-l2, #8885); border-radius: 7px;
  background: color-mix(in srgb,currentColor 4%,transparent); cursor: pointer;
}
[data-nextcue-settings-page] [data-settings-back]:hover { background: color-mix(in srgb,currentColor 10%,transparent); }
[data-nextcue-settings-page] [data-settings-back]:focus-visible { outline: 2px solid var(--dsw-alias-state-business-primary,#3973ed); }
[data-nextcue-settings-page] > header h3 { font-size: 14px; line-height: 20px; font-weight: 620; margin: 0; }
[data-nextcue-settings-page] > header span {
  margin-inline-start: auto; font-size: 11px; color: var(--dsw-alias-label-secondary,GrayText);
}
.nextcue-settings-scroll { overflow: auto; flex: 1; min-height: 0; scrollbar-width: thin; padding: 0 12px 14px; }
.nextcue-settings-scroll [data-dsh-nextcue-settings] {
  --cue-surface: var(--dsw-alias-bg-layer-1, Canvas); margin-inline: auto;
}
[data-dsh-nextcue-settings] {
  --cue-text: var(--dsw-alias-label-primary, CanvasText);
  --cue-muted: var(--dsw-alias-label-secondary, GrayText);
  --cue-accent: var(--dsw-alias-state-business-primary, #3973ed);
  --cue-line: var(--dsw-alias-border-l2, #8883);
  --cue-faint: var(--dsw-alias-border-l1, #8882);
  --cue-surface: var(--dsw-alias-bg-layer-2, Canvas);
  --cue-soft: color-mix(in srgb, var(--cue-text) 3%, transparent);
  --cue-neutral: color-mix(in srgb, #7a90b5 62%, var(--cue-surface));
  --cue-active: color-mix(in srgb, var(--cue-accent) 82%, var(--cue-text));
  --cue-danger: color-mix(in srgb, #e65450 78%, var(--cue-text));
  color: var(--cue-text);
  container: cue / inline-size;
  max-width: 840px;
  min-width: 0;
  line-height: 1.45;
  font-size: 13px;
  font-variant-numeric: tabular-nums;
  overflow-wrap: anywhere;
}
[data-dsh-nextcue-settings] * { box-sizing: border-box; }
[data-dsh-nextcue-settings] :is(button,select) {
  font: inherit; color: inherit; border: 0; padding: 0; margin: 0; cursor: pointer;
  background: none; display: inline-flex; align-items: center; justify-content: center; gap: 6px;
}
[data-dsh-nextcue-settings] :is(button,select,[role=tabpanel]):focus-visible {
  outline: 2px solid var(--cue-accent); outline-offset: -2px; border-radius: 6px;
}
[data-dsh-nextcue-settings] button:disabled { opacity: .48; cursor: default; }
[data-dsh-nextcue-settings] :is(h3,dl,dd,dt) { margin: 0; padding: 0; }
[data-dsh-nextcue-settings] [role=tablist] {
  display: flex; position: sticky; top: 0; z-index: 2; background: var(--cue-surface);
  box-shadow: inset 0 -1px var(--cue-line); gap: 4px;
}
[data-dsh-nextcue-settings] [role=tab] {
  position: relative; min-height: 42px; min-width: 0; flex: 1 auto;
  color: var(--cue-muted); font-weight: 500; padding: 6px 4px 8px;
}
[data-dsh-nextcue-settings] [role=tab]:hover { color: var(--cue-text); background: var(--cue-soft); }
[data-dsh-nextcue-settings] [role=tab][aria-selected=true] { color: var(--cue-active); font-weight: 600; }
[data-dsh-nextcue-settings] [role=tab][aria-selected=true]::after {
  content: ''; position: absolute; bottom: 0; left: 4px; right: 4px; height: 2px;
  border-radius: 2px; background: var(--cue-accent);
}
[data-dsh-nextcue-settings] [role=tabpanel]:not([hidden]) {
  --pad: 14px; display: grid; grid-template-columns: minmax(0,1fr); gap: 12px;
  padding: 13px 1px 4px; outline-offset: 1px; scroll-margin-top: 44px;
}
.nextcue-box {
  border: 1px solid var(--cue-line); background: var(--dsw-alias-settings-card-fill, var(--cue-soft));
  min-width: 0; padding: 0 var(--pad); border-radius: 9px;
}
.nextcue-heading, .nextcue-option, .nextcue-controls, .nextcue-source, .nextcue-rate, .nextcue-legend dt {
  display: flex; align-items: center; gap: 7px;
}
.nextcue-heading, .nextcue-option { justify-content: space-between; gap: 12px; }
.nextcue-heading { flex-wrap: wrap; padding: 11px 0 8px; }
.nextcue-heading h3, .nextcue-label > div { font-size: 13px; font-weight: 600; line-height: 20px; }
.nextcue-muted, .nextcue-empty { color: var(--cue-muted); font-size: 12px; line-height: 17px; }
.nextcue-empty { padding: 6px 0 15px; }
.nextcue-box > .nextcue-muted { display: block; padding: 9px 0 12px; }
.nextcue-box > .nextcue-heading:not(:first-child) { border-top: 1px solid var(--cue-faint); }
.nextcue-option { padding: 10px 0; min-height: 44px; flex-wrap: wrap; }
.nextcue-option:has(.nextcue-controls > :is(.nextcue-switch,select):only-child) { flex-wrap: nowrap; }
.nextcue-group-title { display: flex; align-items: center; gap: 7px; font-size: 13.5px; font-weight: 600; }
.nextcue-group-title svg { color: var(--cue-active); flex: none; }
.nextcue-shortcuts { display: inline-flex; align-items: center; gap: 5px; margin-top: 3px; }
.nextcue-shortcuts kbd {
  font: 500 11px/16px ui-monospace, monospace; padding: 0 4px;
  color: var(--cue-text); background: var(--cue-soft); border: 1px solid var(--cue-line);
  border-radius: 4px; box-shadow: 0 1px var(--cue-line);
}
.nextcue-shortcuts kbd + kbd { margin-inline-start: 6px; }
.nextcue-language [role=alert] { display: block; color: var(--cue-danger); }
.nextcue-language .nextcue-segment { border: 1px solid var(--cue-line); }
.nextcue-language .nextcue-segment button { flex: 1 0 auto; }
.nextcue-language .nextcue-segment button:hover { color: var(--cue-text); background: var(--cue-soft); }
.nextcue-language .nextcue-segment button[aria-pressed=true] { background: var(--cue-text); color: var(--cue-surface); }
.nextcue-rules .nextcue-heading { padding-bottom: 2px; gap: 3px 10px; }
.nextcue-rules > .nextcue-muted { padding: 0; }
.nextcue-rules [data-rules-status=rulesActive] { color: var(--cue-active); font-weight: 550; }
.nextcue-rules textarea {
  display: block; width: 100%; min-width: 0; margin: 8px 0; padding: 7px 9px;
  font: inherit; line-height: 1.5; color: var(--cue-text); background: var(--cue-surface);
  min-height: 4lh; max-height: clamp(5lh, 25vh, 10lh); resize: vertical;
  overflow: auto; overflow-wrap: anywhere; scrollbar-width: thin;
  border: 1px solid var(--cue-line); border-radius: 7px;
}
.nextcue-rules textarea::placeholder { color: var(--cue-muted); }
.nextcue-rules textarea:focus { outline: 2px solid var(--cue-accent); outline-offset: -1px; }
.nextcue-rules textarea[aria-invalid=true] { border-color: var(--cue-danger); outline-color: var(--cue-danger); }
.nextcue-rules .nextcue-controls { justify-content: flex-end; padding-bottom: 10px; }
.nextcue-rules .nextcue-controls > span { margin-inline-end: auto; }
[data-dsh-nextcue-settings] [data-rules-save]:enabled {
  background: color-mix(in srgb, var(--cue-accent) 12%, transparent);
  border-color: color-mix(in srgb, var(--cue-accent) 36%, transparent);
  color: var(--cue-active); font-weight: 550;
}
[data-dsh-nextcue-settings] [data-rules-save]:enabled:hover { background: color-mix(in srgb, var(--cue-accent) 20%, transparent); }
[data-dsh-nextcue-settings] details { min-width: 0; border-top: 1px solid var(--cue-faint); }
[data-dsh-nextcue-settings] summary { cursor: pointer; padding: 10px 0; font-size: 12px; font-weight: 500; color: var(--cue-active); }
[data-dsh-nextcue-settings] summary:focus-visible { outline: 2px solid var(--cue-accent); outline-offset: -2px; }
.nextcue-auto[open] > summary { padding-bottom: 4px; }
.nextcue-auto .nextcue-option { margin-inline-start: 12px; }
.nextcue-label .nextcue-track { height: 3px; margin-top: 7px; max-width: 260px; }
.nextcue-extra[open] .nextcue-details { padding-inline-start: 12px; }
.nextcue-option + .nextcue-option { border-top: 1px solid var(--cue-faint); }
.nextcue-label { flex: 1 1 215px; min-width: 0; }
.nextcue-label > div { font-weight: 500; }
.nextcue-label > .nextcue-muted { display: block; margin-top: 1px; }
.nextcue-option[data-archive-status] { flex-wrap: nowrap; align-items: flex-start; }
.nextcue-option[data-archive-status] .nextcue-switch { flex: none; }
.nextcue-option:is([data-archive-status=error],[data-archive-status=unavailable]) .nextcue-muted,
.nextcue-option[data-archive-status] [role=alert] { color: var(--cue-danger); font-size: 12px; }
.nextcue-storage { display: flex; gap: 3px 10px; flex-wrap: wrap; align-items: center; margin-top: 6px;
  color: var(--cue-muted); font-size: 11.5px; }
.nextcue-storage b { color: var(--cue-text); background: var(--cue-faint); padding: 2px 6px;
  font-weight: 550; border-radius: 5px; }
.nextcue-controls { flex: 0 1 auto; flex-wrap: wrap; }
.nextcue-controls > .nextcue-muted { font-size: 11px; }
[data-dsh-nextcue-settings] .nextcue-switch {
  width: 36px; height: 21px; padding: 2px; border-radius: 14px; justify-content: flex-start;
  background: color-mix(in srgb, var(--cue-text) 24%, transparent);
}
.nextcue-switch > span { width: 17px; height: 17px; border-radius: 50%; background: #fff; box-shadow: 0 1px 3px #0002; }
[data-dsh-nextcue-settings] .nextcue-switch[aria-checked=true] { background: var(--cue-accent); justify-content: flex-end; }
.nextcue-segment { display: inline-flex; background: var(--cue-faint); padding: 3px; border-radius: 8px; gap: 2px; }
.nextcue-segment button { color: var(--cue-muted); font-size: 12px; min-height: 25px; padding: 3px 10px; border-radius: 6px; }
.nextcue-segment button[aria-pressed=true] { background: var(--cue-surface); color: var(--cue-active); box-shadow: 0 1px 4px #0002; font-weight: 600; }
[data-dsh-nextcue-settings] :is(.nextcue-action,select) {
  font-size: 12px; padding: 5px 10px; border-radius: 7px; border: 1px solid var(--cue-line); max-width: 100%;
}
[data-dsh-nextcue-settings] select { background: var(--cue-surface); }
[data-dsh-nextcue-settings] .nextcue-action svg { width: 14px; height: 14px; }
[data-dsh-nextcue-settings] .nextcue-danger { color: var(--cue-danger); }
[data-dsh-nextcue-settings] :is(.nextcue-action,select):hover, .nextcue-segment button[aria-pressed=false]:hover { background: var(--cue-faint); }
.nextcue-kpis {
  display: grid; grid-template-columns: repeat(4,minmax(0,1fr)); gap: 8px;
}
.nextcue-kpis > div {
  display: flex; flex-direction: column; justify-content: space-between; padding: 6px 12px;
  gap: 4px; min-width: 0;
}
.nextcue-kpis[data-count="1"] { grid-template-columns: minmax(0,1fr); }
.nextcue-kpis[data-count="2"] { grid-template-columns: repeat(2,minmax(0,1fr)); }
.nextcue-kpis[data-count="3"] { grid-template-columns: repeat(3,minmax(0,1fr)); }
@container cue (min-width: 416px) {
  .nextcue-kpis > div + div { border-inline-start: 1px solid var(--cue-line); }
  .nextcue-kpis > div:first-child { padding-inline-start: 4px; }
}
.nextcue-kpis dt { font-size: 12px; line-height: 17px; color: var(--cue-muted); }
.nextcue-kpis dd { font-size: 21px; line-height: 27px; font-weight: 600; letter-spacing: -.45px; }
.nextcue-box > .nextcue-kpis { margin-bottom: 14px; }
.nextcue-box > .nextcue-kpis dd { font-size: 18px; }
.nextcue-track, .nextcue-stack { display: flex; height: 5px; border-radius: 5px; overflow: hidden; background: var(--cue-faint); }
.nextcue-track > i { background: var(--cue-accent); border-radius: inherit; }
.nextcue-stack { height: 7px; gap: 2px; background: transparent; }
.nextcue-stack:empty { background: var(--cue-faint); }
.nextcue-breakdown { padding: 2px 0 12px; }
.nextcue-dot { display: inline-block; flex: none; width: 8px; height: 8px; border-radius: 3px; }
[data-dsh-nextcue-settings] .nextcue-legend { display: flex; justify-content: space-between; gap: 5px 12px; flex-wrap: wrap; padding-top: 9px; }
.nextcue-legend > div { display: flex; align-items: baseline; gap: 6px; font-size: 12px; }
.nextcue-legend dt { color: var(--cue-muted); gap: 5px; }
.nextcue-legend dd { font-weight: 600; }
.nextcue-days { display: grid; grid-template-columns: repeat(7,minmax(0,1fr)); padding: 17px 0 9px; }
.nextcue-day { text-align: center; min-width: 0; }
.nextcue-day:hover { background: var(--cue-soft); }
.nextcue-column {
  height: 63px; display: flex; flex-direction: column; justify-content: end; align-items: center; gap: 3px;
  border-bottom: 1px solid var(--cue-line); margin-bottom: 5px;
  background: linear-gradient(to bottom, var(--cue-faint) 1px, transparent 1px) 0 0/100% 50%;
}
.nextcue-column > b { font-weight: 500; font-size: 11px; line-height: 13px; color: var(--cue-muted); }
.nextcue-column > div { width: min(44%,38px); display: flex; flex: none; flex-direction: column-reverse; border-radius: 4px 4px 0 0; overflow: hidden; }
.nextcue-day .nextcue-muted { font-size: 11px; }
.nextcue-box table { width: 100%; border-collapse: collapse; font-size: 12px; font-variant-numeric: tabular-nums; }
.nextcue-box table:last-child { margin-bottom: 5px; }
.nextcue-box :is(td,th) { text-align: right; padding: 7px 6px; font-weight: 500; }
.nextcue-box tr > :first-child { text-align: left; padding-left: 0; width: 38%; }
.nextcue-box tr > :last-child { padding-right: 0; }
.nextcue-box thead th { color: var(--cue-muted); font-size: 11px; font-weight: 500; padding-block: 0 7px; }
.nextcue-box tbody tr, .nextcue-details > div { border-top: 1px solid var(--cue-faint); }
.nextcue-box tbody tr:hover { background: var(--cue-soft); }
.nextcue-box tr[data-metric=total] > * { font-weight: 650; }
.nextcue-box td { white-space: nowrap; }
.nextcue-rate { justify-content: flex-end; white-space: nowrap; }
.nextcue-rate .nextcue-track { width: 42%; min-width: 25px; margin-right: auto; }
.nextcue-details > div, .nextcue-counts > div {
  display: flex; align-items: center; justify-content: space-between; gap: 12px;
  font-size: 12px; padding: 9px 0;
}
.nextcue-details dt, .nextcue-counts dt { color: var(--cue-muted); }
.nextcue-details dd, .nextcue-counts dd { font-weight: 600; white-space: nowrap; }
.nextcue-pair { display: grid; grid-template-columns: repeat(2,minmax(0,1fr)); gap: 12px; align-items: start; }
.nextcue-counts > div { padding: 6px 0; }
.nextcue-counts > div:last-child { padding-bottom: 12px; }
.nextcue-counts dd { display: flex; gap: 9px; align-items: center; justify-content: flex-end; width: 42%; }
.nextcue-counts .nextcue-track { flex: 1; margin-right: auto; }
@container cue (max-width: 515px) {
  [data-dsh-nextcue-settings] [role=tab] { font-size: 12px; padding-inline: 1px; }
  [data-dsh-nextcue-settings] [role=tab] svg { display: none; }
  [data-dsh-nextcue-settings] [role=tabpanel]:not([hidden]) { --pad: 11px; gap: 10px; padding-top: 12px; }
  [data-dsh-nextcue-settings] .nextcue-legend { display: grid; grid-template-columns: repeat(2,minmax(0,1fr)); }
  .nextcue-legend > div { justify-content: space-between; }
  .nextcue-counts .nextcue-track, .nextcue-rate .nextcue-track { display: none; }
  .nextcue-counts dd { width: auto; }
  .nextcue-box :is(td,th) { padding-inline: 4px; }
  .nextcue-kpis > div { padding: 8px; }
  .nextcue-kpis dd { font-size: 18px; }
}
@container cue (max-width: 415px) {
  .nextcue-language :is(.nextcue-controls,.nextcue-segment) { width: 100%; }
  .nextcue-kpis, .nextcue-kpis[data-count="3"] { grid-template-columns: repeat(2,minmax(0,1fr)); gap: 6px; }
  .nextcue-kpis > div { background: var(--cue-soft); border-radius: 7px; }
  .nextcue-kpis > div { flex-direction: row; align-items: center; gap: 6px; }
  .nextcue-kpis dd, .nextcue-box > .nextcue-kpis dd { font-size: 16px; }
  .nextcue-box tr > :first-child { width: auto; }
  .nextcue-box thead th { line-height: 14px; overflow-wrap: normal; }
  .nextcue-box tbody th { overflow-wrap: normal; }
  .nextcue-box :is(td,th) { padding-inline: 3px; }
  .nextcue-day .nextcue-muted { font-size: 10px; }
  .nextcue-option { gap: 7px; }
  .nextcue-label { flex-basis: 175px; }
}
@container cue (max-width: 355px) {
  [data-dsh-nextcue-settings] [role=tablist] { gap: 0; }
  [data-dsh-nextcue-settings] [role=tab] { font-size: 11px; }
  .nextcue-pair { grid-template-columns: minmax(0,1fr); }
  .nextcue-legend > div { font-size: 11px; }
  .nextcue-kpis > div { flex-direction: column; align-items: start; }
  .nextcue-box :is(td,th) { padding-inline: 2px; }
  .nextcue-box table { font-size: 11px; }
}
`
