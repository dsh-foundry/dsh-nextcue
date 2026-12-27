import type { NextCueEvent } from '../types.js'
import { protocol as messages } from './catalogs.js'
import type { Language, Localized } from './messages.js'

// No free-form ledger values are interpolated into the UI.
const dictionaries = {
  outcomes: messages.group('outcomes'),
  gates: messages.group('gates'),
  assessments: messages.group('assessments'),
  scopes: messages.group('scopes'),
  postures: messages.group('postures'),
  deliveries: messages.group('deliveries'),
  order: messages.group('order'),
  lengths: messages.group('lengths'),
  signals: messages.group('signals'),
  issues: messages.group('issues'),
  contextModes: messages.group('contextModes') satisfies Record<NonNullable<NextCueEvent['contextMode']>, Localized>,
  clickStates: messages.group('clickStates') satisfies Record<NonNullable<NextCueEvent['clickState']>, Localized>,
  matchedRoles: messages.group('matchedRoles') satisfies Record<NonNullable<NextCueEvent['matchedRole']>, Localized>,
}

export function hasCaption(group: keyof typeof dictionaries, raw: unknown): raw is string {
  return typeof raw === 'string' && Object.hasOwn(dictionaries[group], raw)
}

export function caption(group: keyof typeof dictionaries, raw: unknown, language: Language) {
  const table: Record<string, Localized> = dictionaries[group]
  return hasCaption(group, raw) ? table[raw]![language] ?? '—' : '—'
}

export function tone(state: string) {
  if (['accept', 'send', 'verbatim', 'edited-send', 'edit'].includes(state)) return 'mint'
  if (['timeout', 'error', 'insert-failed', 'submit-failed'].includes(state)) return 'red'
  if (['invalid', 'dismiss', 'undo', 'withheld'].includes(state)) return 'gold'
  if (['abstained', 'empty', 'local-wait'].includes(state)) return 'violet'
  if (['shown', 'pending', 'accepted'].includes(state)) return 'blue'
  return 'dim'
}
