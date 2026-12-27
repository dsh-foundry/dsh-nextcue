import { composer, settings, statistics } from './catalogs.js'
import type { Language } from './messages.js'

export type Translate = (key: string) => string

// Approximate payload size, excluding database indexes and filesystem overhead.
export function archiveSize(bytes: number) {
  if (!Number.isFinite(bytes) || bytes < 0) return '—'
  if (bytes < 1000) return bytes + ' B'
  const power = Math.min(4,Math.floor(Math.log10(bytes) / 3))
  const size = bytes / (1000 ** power)
  return '≈ ' + size.toLocaleString('en-US',{maximumFractionDigits:1}) + ' ' + ['B','KB','MB','GB','TB'][power]
}

// Harness registers only its shared namespace. Feature-local and protocol
// labels are looked up directly by the components that own them.
function dictionary(language: Language) {
  return { ...composer[language], ...settings[language], ...statistics[language] }
}

export type InterfaceCopy = ReturnType<typeof dictionary>
export const dictionaries = {
  zh: dictionary('zh'),
  en: dictionary('en'),
} satisfies Record<Language, InterfaceCopy>

export const languages = Object.keys(dictionaries) as Language[]

export function isLanguage(value: unknown): value is Language {
  return typeof value === 'string' && Object.hasOwn(dictionaries, value)
}

export function hostLanguage(t?: Translate, projected?: unknown): Language {
  if (isLanguage(projected)) return projected
  const language = t?.('meta.lang')
  return isLanguage(language) ? language : 'en'
}

// Resolve controls even in sidebar seats that expose only a language code.
export function interfaceCopy(language: Language): Translate {
  const strings = dictionaries[language]
  return key => Object.hasOwn(strings, key) ? strings[key as keyof InterfaceCopy] : key
}
