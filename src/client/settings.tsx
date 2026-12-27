import * as React from 'react'
import type { NextCueConfig, NextCueSourceGroup } from '../types.js'
import {
  AUTO_BUDGET_IDS, AUTO_BUDGETS, BUILD, GENERATION_RULES_LIMIT, LEDGER_LIMIT, MODEL_OUTCOME_IDS, REJECTION_LABELS,
  SOURCE_GROUPS, containsCredential, resetFatigue,
  setInterfaceLanguage, updateSettings, useFatigue, useInterfaceLanguage, useSettings, useSettingsFailure,
} from './store.js'
import {
  clearAllManual, clearLocalRecords, exportRawLedger, exportSummary, useLedgerStats, type LedgerStats,
} from './ledger.js'
import { ALL_BUILDS } from './ledger-stats.js'
import { autoReserve, autoBudgetBlock, clearMemory } from './model.js'
import { formatTokens } from './composer.js'
import { format } from './messages.js'
import { archiveSize, hostLanguage, interfaceCopy, languages, type InterfaceCopy, type Translate } from './locale.js'
import { refreshArchivePreference, setArchiveEnabled, useArchivePreference, useArchiveStats } from './trace-archive.js'

export { SETTINGS_CSS } from './settings-style.js'

const TABS = ['general', 'overview', 'adoption', 'model', 'performance'] as const
type Tab = typeof TABS[number]
type Toggle = Exclude<keyof NextCueConfig, 'autoBudget'|'phrasing'|'generationRules'>
type Fatigue = ReturnType<typeof useFatigue>

// Inline paths keep the plugin independent of the host icon registry.
const ICONS = {
  language: 'M21.5 12a9.5 9.5 0 1 1-19 0 9.5 9.5 0 1 1 19 0M2.5 12h19M12 2.5c-5.4 4.5-5.4 14.5 0 19 5.4-4.5 5.4-14.5 0-19',
  suggestion: 'M3 4h18v13H9l-6 4zM7 9h10M7 13h5',
  rules: 'M4 5h11M4 10h7M4 15h3M10 20l1-4 8-8 3 3-8 8zM17 10l3 3',
  automatic: 'M14 2 4 14h7l-1 8 10-12h-7z',
  archive: 'M4 9v11h16V9M2.5 4h19v5h-19zM9 13h6',
  general: 'M4 7h4m4 0h8M4 17h9m4 0h3M8 4v6m8 4v6',
  overview: 'M4 20V10h4v10zm6 0V4h4v16zm6 0v-7h4v7z',
  adoption: 'M20 12a8 8 0 1 1-4.4-7.2M8 11.5l3.5 3.5L21 5.5',
  model: 'M12 3 3 8l9 5 9-5zM3 12l9 5 9-5M3 16l9 5 9-5',
  performance: 'M3 12h4l3-9 4 18 3-9h4',
  export: 'M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5',
  clear: 'M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7',
}

function icon(name: keyof typeof ICONS) {
  return (
    <svg aria-hidden width={16} height={16} viewBox="0 0 24 24" fill="none"
      stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
      <path d={ICONS[name]} />
    </svg>
  )
}

const OUTCOMES = [
  { key: 'accepts', label: 'accepted', color: '#37bc8a' },
  { key: 'dismissals', label: 'dismissed', color: '#f18b60' },
  { key: 'typeThrough', label: 'typeThrough', color: '#efbc43' },
  { key: 'unanswered', label: 'unanswered', color: 'var(--cue-neutral)' },
] as const

const SOURCE_COLORS: Record<NextCueSourceGroup, string> = {
  model: '#4a90e2', failures: '#e86c60', workspace: '#779cfc', questions: '#a789e8',
  turns: '#eeb748', jobs: '#40bfb8', manual: '#38ba91', context: '#f29d47',
}

const pct = (part: number, whole: number) => whole > 0 ? Math.round(part * 1000 / whole) / 10 + '%' : '—'
const fraction = (part: number, whole: number) => part + '/' + whole
const dot = (color: string) => <i aria-hidden className="nextcue-dot" style={{ background: color }} />
const hint = (value: React.ReactNode) => <span className="nextcue-muted">{value}</span>
const heading = (title: string, detail?: React.ReactNode) =>
  <div className="nextcue-heading"><h3>{title}</h3>{detail}</div>
const empty = (message: string) => <div className="nextcue-empty">{message}</div>

type MetricName = Extract<keyof InterfaceCopy, `settings.stats.${string}`> extends `settings.stats.${infer Key}` ? Key : never
type Metric = [key: MetricName, value: string | number, full?: number]
type DataRow = [key: string, label: React.ReactNode, ...values: React.ReactNode[]]
type Segment = [label: string, count: number, color: string, formatted?: string]
type CountEntry = [key: string, label: string, count: number, color: string]

// Keep labels and selectable values together, independent of color and tooltips.
function metrics(t: Translate, items: Metric[], layout: 'kpis' | 'details' = 'kpis') {
  if (!items.length) return null
  return (
    <dl className={layout === 'kpis' ? 'nextcue-kpis' : 'nextcue-details'} data-count={items.length}>
      {items.map(([key, value, full]) =>
        <div key={key} data-metric={key} title={full?.toString()}>
          <dt>{t('settings.stats.' + key)}</dt>
          <dd>{value}</dd>
        </div>
      )}
    </dl>
  )
}

function dataTable(label: string, columns: string[], rows: DataRow[]) {
  return (
    <table aria-label={label}>
      <thead><tr>{columns.map((text, i) => <th key={i} scope="col">{text}</th>)}</tr></thead>
      <tbody>
        {rows.map(([key, text, ...values]) =>
          <tr key={key} data-metric={key}>
            <th scope="row">{text}</th>
            {values.map((value, i) => <td key={i}>{value}</td>)}
          </tr>
        )}
      </tbody>
    </table>
  )
}

function track(value: number, total: number, color?: string) {
  const width = (total > 0 ? Math.min(100, 100 * value / total) : 0) + '%'
  return <span className="nextcue-track" aria-hidden><i style={{ width, background: color }} /></span>
}

function breakdown(segments: Segment[]) {
  const items=segments.filter(([,count])=>count>0)
  if (!items.length) return null
  return (
    <div className="nextcue-breakdown">
      <div className="nextcue-stack" aria-hidden>
        {items.map(([label, count, color]) => <i key={label} style={{ flex: count, background: color }} />)}
      </div>
      <dl className="nextcue-legend">
        {items.map(([label, count, color, formatted]) =>
          <div key={label} title={label + ' ' + count}>
            <dt>{dot(color)}{label}</dt>
            <dd>{formatted ?? count}</dd>
          </div>
        )}
      </dl>
    </div>
  )
}

function settingRow(label: React.ReactNode, detail: React.ReactNode, ...controls: React.ReactNode[]) {
  return (
    <div className="nextcue-option">
      <div className="nextcue-label"><div>{label}</div>{detail ? hint(detail) : null}</div>
      <div className="nextcue-controls">{controls}</div>
    </div>
  )
}

function sectionLabel(name: keyof typeof ICONS, label: string) {
  return <span className="nextcue-group-title">{icon(name)}{label}</span>
}

function LanguageControl({t}: {t: Translate}) {
  const language = useInterfaceLanguage()
  const [failed, setFailed] = React.useState(false)
  return <section className="nextcue-box nextcue-language">
    {settingRow(sectionLabel('language', t('settings.language')), <>
      {t('settings.languageHint')}
      {failed && <span role="alert" className="nextcue-danger">{t('settings.languageFailed')}</span>}
    </>, <div key="language" className="nextcue-segment" role="group" aria-label={t('settings.language')}>
      {(['auto', ...languages] as const).map(id=>
        <button key={id} type="button" data-interface-language={id} aria-pressed={language===id}
          lang={id==='auto'?undefined:id} onClick={()=>setFailed(!setInterfaceLanguage(id))}>
          {t('settings.language.' + id)}
        </button>
      )}
    </div>)}
  </section>
}

// Keep the draft at the settings-page level so switching tabs never publishes
// or discards an edit. Until edited the field follows cross-window changes.
function useGenerationRulesEditor(t: Translate, saved: string) {
  const id = React.useId()
  const [draft, setDraft] = React.useState<{ value: string; failed?: boolean } | null>(null)
  const value = draft?.value ?? saved
  const text = value.trim()
  const error = value.length > GENERATION_RULES_LIMIT ? 'rulesTooLong'
    : containsCredential(text) ? 'rulesSecret' : draft?.failed ? 'rulesFailed' : undefined
  const status = error ?? (text !== saved ? 'rulesUnsaved' : saved ? 'rulesActive' : 'rulesDefault')
  const canSave = (text !== saved || draft?.failed) && (!error || error === 'rulesFailed')
  const clear = value.length > 0
  function edit(next: string) {
    setDraft(next === saved ? null : { value: next })
  }
  function save() {
    if (canSave) setDraft(updateSettings({ generationRules: text }) ? null : { value, failed: true })
  }
  return <section className="nextcue-box nextcue-rules">
    <div className="nextcue-heading">
      <label htmlFor={id}>{sectionLabel('rules', t('settings.rules'))}</label>
      <span id={id+'-status'} aria-live="polite" data-rules-status={status}
        className={'nextcue-muted' + (error ? ' nextcue-danger' : '')}>{t('settings.'+status)}</span>
    </div>
    <div id={id+'-hint'} className="nextcue-muted">{t('settings.rulesHint')}</div>
    <textarea id={id} data-generation-rules="" rows={3} value={value}
      aria-describedby={id+'-hint '+id+'-status '+id+'-count'} aria-invalid={!!error}
      placeholder={t('settings.rulesExample')} onChange={event=>edit(event.currentTarget.value)} />
    <div className="nextcue-controls">
      <span id={id+'-count'} className="nextcue-muted">{value.length} / {GENERATION_RULES_LIMIT}</span>
      <button type="button" className="nextcue-action" data-rules-clear=""
        disabled={!clear && !draft} onClick={()=>edit(clear ? '' : saved)}>
        {t(clear || !draft ? 'settings.rulesClear' : 'settings.cancel')}
      </button>
      <button type="button" className="nextcue-action" data-rules-save="" disabled={!canSave} onClick={save}>
        {t(!text && saved ? 'settings.rulesRestore' : 'settings.rulesSave')}
      </button>
    </div>
  </section>
}

type LedgerAction = 'export' | 'export-summary' | 'raw' | 'confirm-raw' | 'cancel-export' | 'clear' | 'cancel-clear' | 'confirm-clear'

function ArchiveControl({ t }: { t: Translate }) {
  const preference = useArchivePreference()
  const enabled = preference === true
  const paused = typeof preference !== 'boolean'
  const { status, bytes, prompts, events } = useArchiveStats()
  const [failed,setFailed] = React.useState(false)
  const description = React.useId()
  const detail = status === 'unavailable' ? 'archiveUnavailable' : status === 'error' ? 'archiveError'
    : enabled ? 'archiveHint' : 'archivePaused'
  return <div className="nextcue-option" data-archive-status={status}>
    <div className="nextcue-label">
      <div>{sectionLabel('archive',t('settings.archive'))}</div>
      {paused ? <>
        <span role="alert" id={description} data-archive-pref-error="" className="nextcue-danger">
          {t(failed ? 'settings.archiveSwitchFailed' : 'settings.archiveReadFailed')}
        </span>
        <button type="button" data-archive-retry="" className="nextcue-action" onClick={()=>{
          if (preference==='invalid') setFailed(!setArchiveEnabled(false))
          else { setFailed(false); refreshArchivePreference() }
        }}>{t(preference==='invalid' ? 'settings.archiveResetOff' : 'settings.archiveRetry')}</button>
      </> : <span className="nextcue-muted" id={description}>{t('settings.'+detail)}</span>}
      {status === 'loading' && hint(t('settings.archiveLoading'))}
      {status === 'ready' && <span className="nextcue-storage" data-archive-usage="">
        <b>{archiveSize(bytes)}</b>
        <span>{format(t('settings.archiveEvents'), { count: events.toLocaleString('en-US') })}</span>
        <span>{format(t('settings.archivePrompts'), { count: prompts.toLocaleString('en-US') })}</span>
      </span>}
    </div>
    <button type="button" role="switch" data-archive-toggle="" className="nextcue-switch" aria-label={t('settings.archive')}
      aria-checked={enabled} aria-describedby={description} disabled={paused || status==='unavailable'}
      onClick={()=>setFailed(!setArchiveEnabled(!enabled))}><span/></button>
  </div>
}

function LedgerActions({ t, resetVersion }: { t: Translate; resetVersion: () => void }) {
  const [state, setState] = React.useState<'idle' | 'export' | 'raw' | 'confirm' | 'clearing' | 'cleared' | 'failed'>('idle')

  function action(id: LedgerAction, label: string, onClick: () => void, danger = false) {
    return (
      <button key={id} type="button" data-action={id} className={'nextcue-action' + (danger ? ' nextcue-danger' : '')} onClick={onClick}>
        {(id === 'clear' || id === 'export') && icon(id)}
        {t('settings.' + label)}
      </button>
    )
  }

  async function clear() {
    setState('clearing')
    try {
      const memoryCleared = clearMemory()
      const result = clearLocalRecords()
      const recordsCleared = typeof result === 'boolean' ? result : await result
      resetVersion()
      setState(memoryCleared && recordsCleared ? 'cleared' : 'failed')
    } catch {
      setState('failed')
    }
  }

  function actions() {
    const cancel = () => setState('idle')
    switch (state) {
      case 'export':
        return settingRow(t('settings.export'), t('settings.summaryHint'),
          action('export-summary', 'exportSummary', () => { exportSummary(); cancel() }),
          action('raw', 'raw', () => setState('raw')),
          action('cancel-export', 'cancel', cancel))
      case 'raw':
        return settingRow(t('settings.rawQuestion'), t('settings.rawWarning'),
          action('cancel-export', 'cancel', cancel),
          action('confirm-raw', 'confirmRaw', () => { exportRawLedger(); cancel() }, true))
      case 'confirm':
        return settingRow(t('settings.clearQuestion'), t('settings.clearWarning'),
          action('cancel-clear', 'cancel', cancel),
          action('confirm-clear', 'confirmClear', clear, true))
      case 'clearing':
        return settingRow(t('settings.ledger'), <span role="status">{t('settings.clearing')}</span>)
      default:
        return settingRow(t('settings.ledger'), <>
          {state === 'cleared' && <span role="status">{t('settings.cleared')}</span>}
          {state === 'failed' && <span role="alert">{t('settings.clearFailed')}</span>}
          {state === 'idle' && format(t('settings.ledgerHint'), { limit: LEDGER_LIMIT.toLocaleString('en-US') })}
        </>,
        action('export', 'export', () => setState('export')), action('clear', 'clear', () => setState('confirm'), true))
    }
  }

  return <section className="nextcue-box"><ArchiveControl t={t}/>{actions()}</section>
}

function fatigueStatus(t: Translate, enabled: boolean, { until, ignores }: Fatigue) {
  if (!enabled) return t('settings.off')
  if (until > Date.now()) {
    const time = new Date(until).toLocaleTimeString(hostLanguage(t), { hour: '2-digit', minute: '2-digit' })
    return format(t('settings.fatigue.silent'), { time })
  }
  if (ignores && !until) return format(t('settings.fatigue.streak'), { count: ignores })
  return t('settings.fatigue.normal')
}

function budgetNotice(t: Translate, settings: NextCueConfig, used: number | null) {
  if (used === null) return t('settings.budgetUnavailable')
  if (!settings.enabled || !settings.modelSuggestions || !settings.modelAuto) return ''
  const reserve = autoReserve(settings)
  const reason = autoBudgetBlock(used, settings.autoBudget, reserve)
  if (!reason) return ''
  const left = Math.max(0, AUTO_BUDGETS[settings.autoBudget] - used)
  return format(t('settings.' + reason), {
    left: left.toLocaleString('en-US'),
    reserve: reserve.toLocaleString('en-US'),
  })
}

function generalPage(t: Translate, settings: NextCueConfig, fatigue: Fatigue, stats: LedgerStats, rulesEditor: React.ReactNode, resetVersion: () => void) {
  function toggle(key: Toggle, name: string, disabled = false) {
    const checked = settings[key]
    function change() {
      updateSettings({ [key]: !checked })
      if (key === 'showTrigger' && checked) clearAllManual()
      if (key === 'fatigue' && checked) resetFatigue()
    }
    return (
      <button key={key} type="button" className="nextcue-switch" role="switch" aria-checked={checked}
        aria-label={t('settings.' + name)} disabled={disabled} onClick={change}>
        <span />
      </button>
    )
  }

  const budget = (
    <div key="budget" className="nextcue-segment" role="group" aria-label={t('settings.budget')}>
      {AUTO_BUDGET_IDS.map(id =>
        <button key={id} type="button" aria-pressed={settings.autoBudget === id} onClick={() => updateSettings({ autoBudget: id })}>
          {t('settings.budget.' + id)}
        </button>
      )}
    </div>
  )
  const status = fatigueStatus(t, settings.fatigue, fatigue)
  const auto = settings.modelAuto && settings.modelSuggestions
  const autoHint = !settings.modelSuggestions ? 'autoNeedsModel' : !settings.enabled ? 'autoNeedsSuggestions' : 'modelAutoHint'
  const hasFatigue = !!(fatigue.ignores || fatigue.until)
  const limit = AUTO_BUDGETS[settings.autoBudget]
  return (
    <>
      <LanguageControl t={t}/>
      <section className="nextcue-box">
        {settingRow(sectionLabel('suggestion',t('settings.enabled')), <span className="nextcue-shortcuts">
          <kbd>Tab</kbd>{t('settings.keys.insert')}<kbd>Esc</kbd>{t('settings.keys.dismiss')}
        </span>, toggle('enabled', 'enabled'))}
        {settingRow(t('settings.trigger'), settings.enabled && settings.modelSuggestions && !settings.showTrigger && !auto && t('settings.triggerOnly'), toggle('showTrigger', 'trigger'))}
        {settingRow(t('settings.model'), t('settings.modelHint'), toggle('modelSuggestions', 'model'))}
        {settingRow(t('settings.phrasing'), t('settings.phrasingHint'),
          <select key="phrasing" aria-label={t('settings.phrasing')} value={settings.phrasing ?? 'auto'}
            onChange={event=>{
              const choice=event.currentTarget.value
              updateSettings({phrasing:choice==='direct'||choice==='polite' ? choice : undefined})
            }}>
            {['auto','direct','polite'].map(key=><option key={key} value={key}>{t('settings.phrasing.'+key)}</option>)}
          </select>)}
      </section>
      {rulesEditor}
      <section className="nextcue-box">
        {settingRow(sectionLabel('automatic',t('settings.modelAuto')), t('settings.'+autoHint), toggle('modelAuto', 'modelAuto', !settings.modelSuggestions))}
        <details className="nextcue-auto" data-auto-options="" open={auto || hasFatigue}>
          <summary>{t('settings.autoOptions')}</summary>
          {settingRow(t('settings.modelFirstOnly'), settings.modelFirstOnly && t('settings.modelFirstOnlyHint'),
            toggle('modelFirstOnly', 'modelFirstOnly', !auto))}
          {settingRow(t('settings.budget'), <>
            {budgetNotice(t, settings, stats.todayAutoTokens)
              || format(t('settings.budgetHint'), { tokens: formatTokens(stats.todayAutoTokens ?? 0) })}
            {!!stats.todayAutoTokens && Number.isFinite(limit) && track(stats.todayAutoTokens,limit)}
          </>, budget)}
          {settingRow(t('settings.fatigue'), t('settings.fatigueHint'),
            hasFatigue && <span key="status" className="nextcue-muted">{status}</span>,
            hasFatigue && <button key="reset" type="button" className="nextcue-action" onClick={resetFatigue}>{t('settings.fatigueReset')}</button>,
            toggle('fatigue', 'fatigue'))}
        </details>
      </section>
      <LedgerActions t={t} resetVersion={resetVersion} />
    </>
  )
}

function dailyChart(t: Translate, days: LedgerStats['days']) {
  const max = Math.max(...days.map(day => day.impressions))
  if (!max) return empty(t('settings.chart.noData'))
  return (
    <div className="nextcue-days">
      {days.map(day => {
        const unanswered = Math.max(0, day.impressions - day.accepts - day.dismissals - day.typeThrough)
        const counts = { ...day, unanswered }
        const label = [
          day.label, t('settings.stats.impressions') + ' ' + day.impressions,
          ...OUTCOMES.map(item => t('settings.chart.' + item.label) + ' ' + counts[item.key]),
        ].join(' · ')
        return (
          <div key={day.key} className="nextcue-day" title={label} aria-label={label} role="img">
            <div className="nextcue-column">
              <b>{day.impressions}</b>
              <div style={{ height: (day.impressions / max * 100) + '%' }}>
                {OUTCOMES.map(({ key, color }) => counts[key] > 0 && <i key={key} style={{ flex: counts[key], background: color }} />)}
              </div>
            </div>
            {hint(day.label)}
          </div>
        )
      })}
    </div>
  )
}

function overviewPage(t: Translate, stats: LedgerStats) {
  const { totals, outcomes, days, groups } = stats
  const sourceRows = SOURCE_GROUPS.filter(key => groups[key].impressions)
    .sort((a, b) => groups[b].impressions - groups[a].impressions)
    .map<DataRow>(key => {
      const { impressions, accepts } = groups[key]
      const color = SOURCE_COLORS[key]
      return [key, <span className="nextcue-source">{dot(color)}{t('settings.source.' + key)}</span>,
        impressions, accepts, <span className="nextcue-rate">{track(accepts, impressions, color)}{pct(accepts, impressions)}</span>]
    })
  return (
    <>
      {metrics(t, [['impressions', totals.impressions], ['accepts', totals.accepts],
        ['acceptRate', pct(totals.accepts, totals.impressions)], ['interference', pct(totals.typeThrough, totals.impressions)]])}
      {!!totals.impressions && <section className="nextcue-box">
        {heading(t('settings.chart.usage'), hint(t('settings.allRecords')))}
        {breakdown(OUTCOMES.map(({ key, label, color }) => [t('settings.chart.' + label), outcomes[key], color]))}
        {days.some(day=>day.impressions>0) && <>
          {heading(t('settings.chart.last7'), hint(t('settings.stats.impressions')))}
          {dailyChart(t, days)}
        </>}
      </section>}
      <section className="nextcue-box">
        {heading(t('settings.chart.sources'))}
        {sourceRows.length ? dataTable(t('settings.chart.sources'),
          ['source', 'impressions', 'accepts', 'acceptRate'].map(key => t('settings.stats.' + key)), sourceRows)
          : empty(t('settings.source.empty'))}
      </section>
    </>
  )
}

function adoptionPage(t: Translate, stats: LedgerStats) {
  const { totals, byTrigger } = stats
  function channel(key: 'auto' | 'manual' | 'total', bucket: LedgerStats['byTrigger']['auto']): DataRow {
    return [key, t('settings.' + key), bucket.impressions,
      bucket.accepts, bucket.uneditedSends, pct(bucket.uneditedSends, bucket.impressions)]
  }
  function coverage(key: 'coverage' | 'modelCoverage', part: number, total: number): DataRow {
    return [key, t('settings.stats.' + key), fraction(part, total),
      <span className="nextcue-rate">{track(part, total)}{pct(part, total)}</span>]
  }
  const channels:DataRow[]=[]
  if (byTrigger.auto.impressions) channels.push(channel('auto', byTrigger.auto))
  if (byTrigger.manual.impressions) channels.push(channel('manual', byTrigger.manual))
  if (totals.impressions && (channels.length!==1 || channels[0]![2]!==totals.impressions)) channels.push(channel('total', totals))
  const covered:DataRow[]=[]
  if (totals.eligibleOpportunities) covered.push(coverage('coverage', stats.covered, totals.eligibleOpportunities))
  if (stats.modelEligibleTurns) covered.push(coverage('modelCoverage', stats.modelCovered, stats.modelEligibleTurns))
  const extra:Metric[]=[]
  if (stats.modelExposures) extra.push(['modelSent', fraction(stats.modelSent, stats.modelExposures)])
  if (totals.manual) extra.push(['manual', totals.manual])
  return (
    <>
      {metrics(t, [['sends', totals.sends], ['unchanged', totals.uneditedSends],
        ['edited', totals.editedSends], ['undo', totals.undos]])}
      <section className="nextcue-box">
        {heading(t('settings.byTrigger'), hint(t('settings.allRecords')))}
        {channels.length ? <>
          {dataTable(t('settings.byTrigger'), ['trigger', 'impressions', 'accepts', 'unchanged', 'awe'].map(key => t('settings.stats.' + key)), channels)}
          {hint(t('settings.aweHint'))}
        </> : empty(t('settings.source.empty'))}
        {metrics(t,extra,'details')}
      </section>
      <section className="nextcue-box">
        {heading(t('settings.coverageTitle'))}
        {covered.length ? dataTable(t('settings.coverageTitle'),
          [t('settings.stats.trigger'),t('settings.eligible'),t('settings.rate')],covered) : empty(t('settings.noCoverage'))}
        {!!totals.eligibleOpportunities && <details className="nextcue-extra" data-adoption-details="">
          <summary>{t('settings.perHundred')}</summary>
          {metrics(t, [['timelyAuto', stats.timelyAutoPer100 ?? '—'],
            ['firstAuto', stats.firstAutoPer100 ?? '—'],['effective', stats.effectivePer100]], 'details')}
        </details>}
        {stats.missingTime > 0 && hint(format(t('settings.missingTime'), { count: stats.missingTime }))}
      </section>
    </>
  )
}

function countList(title: string, entries: CountEntry[], noData: string) {
  const total = entries.reduce((sum, row) => sum + row[2], 0)
  return (
    <section className="nextcue-box">
      {heading(title, hint(total))}
      {total ? (
        <dl className="nextcue-counts">
          {entries.filter(([, ,count])=>count>0).map(([key, label, count, color]) =>
            <div key={key} data-metric={key}>
              <dt>{label}</dt>
              <dd>{track(count, total, color)}{count}</dd>
            </div>
          )}
        </dl>
      ) : empty(noData)}
    </section>
  )
}

const TOKEN_USAGE = [
  ['inputTokens', '#4989ed'], ['cacheReadTokens', '#39b994'],
  ['cacheWriteTokens', '#f0af4c'], ['outputTokens', '#9c83e2'],
] as const

function modelPage(t: Translate, settings: NextCueConfig, stats: LedgerStats) {
  const { totals, promptTokens, totalTokens, modelOutcomes, rejected, todayAutoTokens } = stats
  const budget = settings.autoBudget === 'unlimited' ? '∞' : settings.autoBudget
  const pause = budgetNotice(t, settings, todayAutoTokens)
  const outcomes = MODEL_OUTCOME_IDS.map<CountEntry>(id => [id, t('settings.stats.modelOutcome.' + id), modelOutcomes[id],
    id === 'accepted' ? '#37bc8a' : id === 'abstained' ? 'var(--cue-accent)' : 'var(--cue-neutral)'])
  const language = hostLanguage(t)
  const rejections = Object.entries(rejected)
    .filter((row): row is [keyof typeof REJECTION_LABELS, number] => Object.hasOwn(REJECTION_LABELS, row[0]))
    .sort((a, b) => b[1] - a[1])
    .map<CountEntry>(([key, count]) => [key, REJECTION_LABELS[key][language], count, '#e99c50'])
  return (
    <>
      {metrics(t, [['modelAttempts', stats.modelAttempts], ['model', totals.modelCalls],
        ['tokens', formatTokens(totalTokens), totalTokens], ['cache', pct(totals.cacheReadTokens, promptTokens)]])}
      <section className="nextcue-box">
        {heading(t('settings.tokensTitle'), hint(t('settings.allRecords')))}
        {breakdown(TOKEN_USAGE.map(([key, color]) => [t('settings.' + key), totals[key], color, formatTokens(totals[key])]))}
        {metrics(t, [['today', (todayAutoTokens === null ? '—' : pause ? todayAutoTokens.toLocaleString('en-US') : formatTokens(todayAutoTokens)) + ' / ' + budget]], 'details')}
        {pause && hint(pause)}
      </section>
      {(stats.modelAttempts>0 || rejections.length>0 || outcomes.some(([, ,n])=>n)) && <div className="nextcue-pair">
        {countList(t('settings.stats.modelOutcomes'), outcomes, t('settings.stats.modelOutcome.none'))}
        {countList(t('settings.rejected'), rejections, t('settings.noRejections'))}
      </div>}
      {!!rejections.length && hint(t('settings.resultsHint'))}
    </>
  )
}

function performanceHint(t: Translate, stats: LedgerStats, settings: NextCueConfig) {
  if (stats.historicalFallback) return format(t('settings.showingHistory'), { version: 'v' + BUILD })
  const current = stats.selectedBuild === BUILD || stats.selectedBuild === ALL_BUILDS
  const pause = current && budgetNotice(t, settings, stats.todayAutoTokens)
  if (stats.liveCalls) return [t(stats.firstDisplay.count ? 'settings.latencyHint' : 'settings.noDisplays'), pause].filter(Boolean).join(' ')
  if (pause) return pause
  const reason = current && (!settings.enabled || !settings.modelSuggestions || !settings.modelAuto) ? 'autoOff'
    : stats.unverifiedCalls ? 'unverifiedCalls'
    : stats.attempts ? 'attemptsOnly'
    : stats.manualCalls ? 'manualCallsOnly'
    : stats.delivery.cached || stats.delivery.reuse || stats.delivery.shared ? 'reuseOnly'
    : current && settings.modelFirstOnly ? 'firstOnly'
    : 'noLive'
  const extra = stats.hasLiveHistory ? t('settings.otherBuilds') : stats.untaggedCalls ? t('settings.legacyTiming') : ''
  return [t('settings.' + reason), extra].filter(Boolean).join(' ')
}

function performancePage(t: Translate, stats: LedgerStats, settings: NextCueConfig, changeBuild: (id: string) => void) {
  const { firstDisplay, turnDisplay, delivery, latency, builds, selectedBuild } = stats
  const ms = (value: number | null) => value == null ? '—' : value + ' ms'
  const timing = (key: MetricName, metric: LedgerStats['latency']): DataRow =>
    [key, t('settings.stats.' + key), ms(metric.p50), ms(metric.p95), metric.count]
  const timings:DataRow[]=[]
  for (const [name,metric] of [['prepare',stats.prepare],['firstText',stats.firstText],
    ['firstDisplay',firstDisplay],['turnDisplay',turnDisplay]] as const) {
    if (metric.count>0) timings.push(timing(name,metric))
  }
  const deliveryMetrics:Metric[]=[]
  if (stats.liveCalls) deliveryMetrics.push(['displayed',fraction(firstDisplay.count,stats.liveCalls)])
  for (const key of ['cached','reuse','shared'] as const) {
    if (delivery[key]) deliveryMetrics.push([key,delivery[key]])
  }
  const impressions:Metric[]=[]
  if (stats.modelImpressions) impressions.push(['modelImpressions', stats.modelImpressions])
  const other=stats.totals.impressions-stats.modelImpressions
  if (other) impressions.push(['ruleImpressions',other])
  const headers = [t('settings.stage'), 'P50', 'P95', t('settings.samples')]
  const selector = builds.length === 1 ? hint('v' + BUILD) : (
    <select aria-label={t('settings.build')} value={selectedBuild}
      onChange={event => changeBuild(event.currentTarget.value)}>
      <option value={ALL_BUILDS}>{t('settings.allBuilds')}</option>
      {builds.map(id => <option key={id} value={id}>{'v' + id + (id === BUILD ? ' · ' + t('settings.current') : '')}</option>)}
    </select>
  )
  return (
    <>
      <section className="nextcue-box">
        {heading(t('settings.delivery'), selector)}
        {metrics(t,deliveryMetrics)}
        {!!timings.length && dataTable(t('settings.latency'),headers,timings)}
        {hint(performanceHint(t, stats, settings))}
      </section>
      {(latency.count>0 || impressions.length>0) && <section className="nextcue-box">
        {heading(t('settings.parseTitle'), hint(t('settings.allRecords')))}
        {!!latency.count && dataTable(t('settings.parseTitle'), headers, [timing('firstCandidate', latency)])}
        {metrics(t,impressions,'details')}
      </section>}
    </>
  )
}

export function NextCueSettings({ t: host, sessionArchive }: { t: Translate; sessionArchive?:React.ReactNode }) {
  const language = useInterfaceLanguage()
  const t = language === 'auto' ? host : interfaceCopy(language)
  const id = React.useId()
  const tabs = React.useRef<HTMLDivElement>(null)
  const [active, setActive] = React.useState<Tab>('general')
  // Empty means follow the current build once its first live call arrives.
  const [build, setBuild] = React.useState('')
  const settings = useSettings()
  const rulesEditor = useGenerationRulesEditor(t, settings.generationRules ?? '')
  const storageFailed = useSettingsFailure()
  const fatigue = useFatigue()
  const stats = useLedgerStats(build)
  const content = {
    general: () => generalPage(t, settings, fatigue, stats, rulesEditor, () => setBuild('')),
    overview: () => overviewPage(t, stats),
    adoption: () => adoptionPage(t, stats),
    model: () => modelPage(t, settings, stats),
    performance: () => performancePage(t, stats, settings, setBuild),
  }

  function activate(index: number, focus: boolean) {
    const target = TABS[index]
    if (target === undefined) return
    const bar = tabs.current
    // A pinned tab bar must not leave the next page scrolled halfway down.
    if (bar?.parentElement && bar.parentElement.getBoundingClientRect().top < bar.getBoundingClientRect().top - 1) {
      bar.parentElement.scrollIntoView({ block: 'start', inline: 'nearest' })
    }
    setActive(target)
    if (focus) bar?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[index]?.focus({ preventScroll: true })
  }

  function navigate(event: React.KeyboardEvent<HTMLButtonElement>, index: number) {
    if (event.altKey || event.ctrlKey || event.metaKey || event.nativeEvent.isComposing) return
    const last = TABS.length - 1
    let next: number
    switch (event.key) {
      case 'ArrowLeft': next = index ? index - 1 : last; break
      case 'ArrowRight': next = index === last ? 0 : index + 1; break
      case 'Home': next = 0; break
      case 'End': next = last; break
      default: return
    }
    event.preventDefault()
    activate(next, true)
  }

  return (
    <div data-dsh-nextcue-settings="" lang={hostLanguage(t)}>
      <div role="tablist" ref={tabs} aria-label={t('settings.title')}>
        {TABS.map((key, i) =>
          <button key={key} type="button" role="tab" id={id + '-tab-' + key} data-tab={key}
            aria-controls={id + '-' + key} aria-selected={active === key} tabIndex={active === key ? 0 : -1}
            onClick={() => activate(i, false)} onKeyDown={event => navigate(event, i)}>
            {icon(key)}{t('settings.tab.' + key)}
          </button>
        )}
      </div>
      {TABS.map(key =>
        <div key={key} role="tabpanel" id={id + '-' + key} aria-labelledby={id + '-tab-' + key}
          hidden={active !== key} tabIndex={0}>
          {active === key && storageFailed && <div role="alert">{t('settings.storageFailed')}</div>}
          {active === key && content[key]()}
          {active === key && key==='general' && sessionArchive}
        </div>
      )}
    </div>
  )
}
