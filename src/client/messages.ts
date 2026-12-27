export type Language = 'en' | 'zh'
export type Localized = Readonly<Record<Language, string>>
type Values = Readonly<Record<string, string | number>>
type Group<K> = K extends `${infer Prefix}.${string}` ? Prefix : never
type Member<K, P extends string> = K extends `${P}.${infer Name}` ? Name : never

// Interpolate only the template, never values supplied by a recorded request.
export function format(message: string, values?: Values) {
  if (!values) return message
  return message.replace(/\{(\w+)\}/gu, (token, name: string) =>
    Object.hasOwn(values, name) ? String(values[name]) : token)
}

// Infer keys from both languages. A missing translation fails type checking.
export function defineMessages<Key extends string>(en: Record<Key, string>, zh: Record<Key, string>) {
  const translator = (dictionary: Record<Key, string>) =>
    (key: Key, values?: Values) => format(dictionary[key] ?? en[key], values)
  const translators = { en: translator(en), zh: translator(zh) }
  const label = (key: Key): Localized => ({ en: en[key], zh: zh[key] ?? en[key] })
  return {
    en, zh,
    t: (language: Language) => Object.hasOwn(translators, language) ? translators[language] : translators.en,
    // Preserve protocol IDs for validated lookups without numeric language indexes.
    group<P extends Group<Key>>(prefix: P) {
      const start = prefix + '.'
      const entries = (Object.keys(en) as Key[]).filter(key => key.startsWith(start))
      return Object.fromEntries(entries.map(key => [key.slice(start.length), label(key)])) as
        Record<Member<Key, P>, Localized>
    },
  }
}
