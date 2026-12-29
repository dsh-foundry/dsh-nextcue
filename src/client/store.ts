import * as React from 'react'
import type { NextCueConfig, NextCueSourceGroup, ModelOutcome, Rejection } from '../types.js'
import { version } from '../../package.json'
import { generationRulesOf } from '../host/preferences.js'
import { protocol } from './catalogs.js'
import { isLanguage } from './locale.js'
import type { Language, Localized } from './messages.js'

export { containsCredential, GENERATION_RULES_LIMIT } from '../host/preferences.js'
export type { Translate } from './locale.js'

/** Locale namespace owned by this plugin. */
export const NS = 'nextcue'
export const PLUGIN_NAME = 'dsh-nextcue'
export const BUILD = version
// Stable storage keys preserve opt-outs, limits and history.
export const SETTINGS_KEY = 'dsh-cue.settings.v1'
const LANGUAGE_KEY = 'dsh-nextcue.interface-language.v1'
export const LEDGER_KEY = 'dsh-cue.ledger.v2'
export const LEGACY_LEDGER_KEY = 'dsh-cue.ledger.v1'
export const DISMISSED_KEY = 'dsh-cue.dismissed.v1'
export const FATIGUE_KEY = 'dsh-cue.fatigue.v1'
export const FATIGUE_LIMIT = 5
export const FATIGUE_SILENCE_MS = 30 * 60 * 1000
// Retain the legacy groups exclusively for local ledger history.
export const SOURCE_GROUPS = ['model', 'failures', 'workspace', 'questions', 'turns', 'jobs', 'manual', 'context'] as const satisfies readonly NextCueSourceGroup[]
export const MODEL_SOURCES = new Set(['model.followup', 'model.request'])
export const AUTO_BUDGETS = { '100k': 100000, '500k': 500000, unlimited: Infinity }
export const AUTO_BUDGET_IDS = ['100k', '500k', 'unlimited'] as const satisfies readonly NextCueConfig['autoBudget'][]
export const MODEL_RPC_DEADLINE_MS = 13000
export const AUTO_MAX_AGE_MS = 15 * 60 * 1000
export const MODEL_OUTCOME_IDS = ['accepted', 'abstained', 'invalid', 'timeout', 'cancelled', 'error', 'empty'] as const satisfies readonly ModelOutcome[]

// Preserve the diagnostic order independently of sorted translations. Older
// local records may include the additional scope check.
type RejectionId = Rejection | 'scope'
const REJECTION_ORDER = [
  'format', 'reference', 'language', 'intent', 'confidence', 'evidence', 'repeat',
  'scope', 'constraint', 'personalFact', 'externalAction',
] as const satisfies readonly RejectionId[]
export const REJECTION_LABELS = protocol.group('rejections') satisfies Record<RejectionId, Localized>

export function rejectionCounts(value: unknown): Record<string, number> {
  const counts: Record<string, number> = {}
  if (!isRecord(value)) return counts
  for (const key of REJECTION_ORDER) {
    const count = value[key]
    if (typeof count === 'number' && Number.isSafeInteger(count) && count > 0) counts[key] = count
  }
  return counts
}

export const MODEL_OUTCOME_SET: ReadonlySet<string> = new Set(MODEL_OUTCOME_IDS)
export const LEDGER_LIMIT = 2000
export const DISMISSED_LIMIT = 200

// ---- storage helpers -------------------------------------------------

export function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

export function readJSON(key: string, fallback: unknown): unknown {
  try {
    const raw = window.localStorage.getItem(key)
    if (raw === null) return fallback
    return JSON.parse(raw)
  } catch {
    return fallback
  }
}

export function writeJSON(key: string, value: unknown) {
  try {
    window.localStorage.setItem(key, JSON.stringify(value))
    return true
  } catch {
    return false
  }
}

export function removeKey(key: string) {
  try {
    window.localStorage.removeItem(key)
    return window.localStorage.getItem(key) === null
  } catch {
    return false
  }
}

// UI-only preference. Never invalidate an active suggestion, consent or
// model configuration by changing the display language.
export type InterfaceLanguage = 'auto' | Language
const languageListeners = new Set<() => void>()
let language: InterfaceLanguage = 'auto'

function refreshLanguage() {
  try {
    const raw = window.localStorage.getItem(LANGUAGE_KEY)
    const next = isLanguage(raw) ? raw : 'auto'
    if (language !== next) {
      language = next
      for (const notify of languageListeners) notify()
    }
    return raw
  } catch { return undefined }
}

export function setInterfaceLanguage(next: InterfaceLanguage) {
  try {
    if (next === 'auto') window.localStorage.removeItem(LANGUAGE_KEY)
    else window.localStorage.setItem(LANGUAGE_KEY, next)
    return refreshLanguage() === (next === 'auto' ? null : next)
  } catch { return false }
}

function subscribeLanguage(listener: () => void) {
  languageListeners.add(listener)
  return () => { languageListeners.delete(listener) }
}

export function getInterfaceLanguage() { return language }
export function useInterfaceLanguage() {
  return React.useSyncExternalStore(subscribeLanguage, getInterfaceLanguage)
}

// ---- shared settings store ------------------------------------------

const listeners = new Set<() => void>()
let unsaved: NextCueConfig | null = null
let storageFailed = false
export let settingsState = normalizeSettings({})

function normalizeSettings(value: unknown): NextCueConfig {
  const record = isRecord(value) ? value : {}
  const generationRules = generationRulesOf(record.generationRules)
  return {
    ...(generationRules && { generationRules }),
    ...(record.phrasing === 'direct' || record.phrasing === 'polite' ? { phrasing: record.phrasing } : {}),
    enabled: record.enabled !== false,
    showTrigger: record.showTrigger !== false,
    modelSuggestions: record.modelSuggestions !== false,
    // Older clients grouped model drafts under context / next. Honor
    // opt-outs when retiring those switches, even on the first launch.
    modelAuto: record.modelAuto === true
      && !(Array.isArray(record.disabledGroups) && record.disabledGroups.includes('context'))
      && !(Array.isArray(record.disabledKinds) && record.disabledKinds.includes('next')),
    modelFirstOnly: record.modelFirstOnly === true,
    autoBudget: AUTO_BUDGET_IDS.find(id => id === record.autoBudget) ?? '100k',
    fatigue: record.fatigue !== false,
  }
}

function readSettings(): NextCueConfig | null {
  let raw: string | null
  try {
    raw = window.localStorage.getItem(SETTINGS_KEY)
  } catch {
    return null
  }
  try {
    return normalizeSettings(raw === null ? {} : JSON.parse(raw))
  } catch {
    // Damaged JSON carries no opt-in. A subsequent explicit edit can repair it.
    return normalizeSettings({})
  }
}

// Failed writes must never grant new permissions. Keep local opt-outs in
// force even if a later event still points at an older, more permissive value.
function restricted(current: NextCueConfig, next: NextCueConfig): NextCueConfig {
  return {
    ...(current.generationRules && { generationRules: current.generationRules }),
    enabled: current.enabled && next.enabled,
    showTrigger: current.showTrigger && next.showTrigger,
    modelSuggestions: current.modelSuggestions && next.modelSuggestions,
    modelAuto: false,
    modelFirstOnly: current.modelFirstOnly || next.modelFirstOnly,
    autoBudget: AUTO_BUDGETS[current.autoBudget] < AUTO_BUDGETS[next.autoBudget] ? current.autoBudget : next.autoBudget,
    fatigue: current.fatigue || next.fatigue,
  }
}

function sameSettings(a: NextCueConfig, b: NextCueConfig) {
  return Object.keys(a).length === Object.keys(b).length &&
    (Object.keys(a) as (keyof NextCueConfig)[]).every(key => a[key] === b[key])
}

export function preferencesAvailable() { return !storageFailed }

function publishSettings(next: NextCueConfig, failed: boolean) {
  if (storageFailed === failed && sameSettings(next, settingsState)) return
  settingsState = next
  storageFailed = failed
  for (const listener of listeners) listener()
}

function effectiveSettings(stored: NextCueConfig | null) {
  const current = stored ?? { ...settingsState, modelAuto: false, phrasing: undefined, generationRules: undefined }
  return unsaved ? restricted(current, unsaved) : current
}

// Other windows' events can still be queued when a request is about to start.
export function refreshSettings(): NextCueConfig {
  const stored = readSettings()
  publishSettings(effectiveSettings(stored), stored === null || unsaved !== null)
  return settingsState
}

refreshSettings()

export function updateSettings(patch: Partial<NextCueConfig>) {
  const rules = patch.generationRules
  if (rules !== undefined && (typeof rules !== 'string' || (rules.trim() && !generationRulesOf(rules)))) return false
  const stored = readSettings()
  const current = effectiveSettings(stored)
  const next = normalizeSettings({ ...current, ...patch })
  const saved = stored && writeJSON(SETTINGS_KEY, next) ? readSettings() : null
  if (saved && sameSettings(saved, next)) {
    unsaved = null
    publishSettings(next, false)
    return true
  } else {
    // Editing a text preference alone grants no permissions. On failure keep
    // the last readable rules and the user's existing automation settings.
    if (rules !== undefined && Object.keys(patch).length === 1) {
      refreshSettings()
      return false
    }
    unsaved = restricted(current, next)
    publishSettings(saved ? restricted(saved, unsaved) : unsaved, true)
    return false
  }
}

export function mountSettingsSync(onRemoteClear: () => void, onGenerationChanged: () => void) {
  let rules = settingsState.generationRules
  let phrasing = settingsState.phrasing
  const unsubscribe = subscribe(() => {
    if (settingsState.generationRules === rules && settingsState.phrasing === phrasing) return
    rules = settingsState.generationRules
    phrasing = settingsState.phrasing
    onGenerationChanged()
  })
  function sync(event: StorageEvent) {
    try {
      if (event.storageArea && event.storageArea !== window.localStorage) return
    } catch {
      refreshSettings()
      return
    }
    if (event.key === SETTINGS_KEY || event.key === null) refreshSettings()
    if (event.key === LANGUAGE_KEY || event.key === null) refreshLanguage()
    if (event.key === null || (event.key === LEDGER_KEY && event.newValue === null)) onRemoteClear()
  }
  window.addEventListener?.('storage', sync)
  refreshLanguage()
  refreshSettings()
  return () => {
    unsubscribe()
    window.removeEventListener?.('storage', sync)
  }
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

export function useSettings() {
  return React.useSyncExternalStore(subscribe, () => settingsState)
}

export function useSettingsFailure() {
  return React.useSyncExternalStore(subscribe, () => storageFailed)
}

// ---- fatigue --------------------------------------------------------

const fatigueListeners = new Set<() => void>()
let fatigueState = normalizeFatigue(readJSON(FATIGUE_KEY, {}))

function normalizeFatigue(value: unknown) {
  const record = isRecord(value) ? value : {}
  const ignores = typeof record.ignores === 'number' && Number.isSafeInteger(record.ignores) && record.ignores >= 0
    ? Math.min(record.ignores, 99)
    : 0
  const until = typeof record.until === 'number' && Number.isSafeInteger(record.until) && record.until > 0 ? record.until : 0
  return { ignores, until }
}

function writeFatigue() {
  writeJSON(FATIGUE_KEY, fatigueState)
  for (const listener of fatigueListeners) listener()
}

export function noteDismiss() {
  if (!settingsState.fatigue) return
  const now = Date.now()
  let ignores = fatigueState.ignores
  let until = fatigueState.until
  if (until !== 0 && until <= now) {
    ignores = 0
    until = 0
  }
  ignores += 1
  if (ignores >= FATIGUE_LIMIT) until = now + FATIGUE_SILENCE_MS
  fatigueState = { ignores, until }
  writeFatigue()
}

export function noteAccept() {
  if (fatigueState.ignores === 0 && fatigueState.until === 0) return
  fatigueState = { ignores: 0, until: 0 }
  writeFatigue()
}

export function resetFatigue() {
  fatigueState = { ignores: 0, until: 0 }
  writeFatigue()
}

export function forgetFatigue() {
  fatigueState = { ignores: 0, until: 0 }
  for (const listener of fatigueListeners) listener()
}

export function useFatigue() {
  const [value, setValue] = React.useState(fatigueState)
  React.useEffect(() => {
    const listener = () => setValue(fatigueState)
    fatigueListeners.add(listener)
    return () => { fatigueListeners.delete(listener) }
  }, [])
  return value
}
