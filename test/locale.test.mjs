import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { basename, join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'
import { defineMessages } from '../src/client/messages.ts'

const root = fileURLToPath(new URL('../', import.meta.url))
const files = (dir, pattern) => readdirSync(join(root, dir), { recursive:true }).filter(path => pattern.test(path)).sort()
const read = path => readFileSync(join(root, path), 'utf8')
const globalFiles = ['composer.json', 'settings.json', 'statistics.json']
const trace = ['session', 'context', 'decision', 'timeline', 'inspector', 'request']
const scopedFiles = ['protocol.json', ...trace.map(name => join('trace', name + '.json'))]
const placeholders = text => (text.match(/\{\w+\}/gu) ?? []).sort()

function catalog(path) {
  const text = read(path)
  const messages = JSON.parse(text)
  assert.ok(messages && typeof messages === 'object' && !Array.isArray(messages), path)
  // JSON.parse silently keeps only the last value of a repeated key.
  const keys = new Set()
  let previous = ''
  for (const property of ts.parseJsonText(path, text).statements[0].expression.properties) {
    const key = property.name.text
    assert.ok(key.trim() && !keys.has(key), path + ': empty or duplicate key ' + key)
    assert.ok(previous < key, path + ': expected ' + key + ' before ' + previous + ' in UTF-16 order')
    previous = key
    keys.add(key)
    assert.ok(typeof messages[key] === 'string' && messages[key].trim(), path + ': invalid translation for ' + key)
  }
  assert.ok(keys.size, path + ': empty catalog')
  return messages
}

test('English and Chinese catalogs match in paths, sorted keys and placeholder counts', () => {
  const paths = [...globalFiles, ...scopedFiles].sort()
  for (const language of ['en', 'zh']) assert.deepEqual(files('locale/' + language, /\.json$/u), paths, language)
  const owners = new Map()
  for (const path of paths) {
    const en = catalog(join('locale/en', path))
    const zh = catalog(join('locale/zh', path))
    assert.deepEqual(Object.keys(en), Object.keys(zh), path)
    for (const key of Object.keys(en)) {
      assert.deepEqual(placeholders(en[key]), placeholders(zh[key]), path + ': ' + key)
      // Only these dictionaries share the Harness namespace.
      if (!globalFiles.includes(path)) continue
      assert.ok(!owners.has(key), key + ' defined in both ' + owners.get(key) + ' and ' + path)
      owners.set(key, path)
    }
  }
})

test('language fallback and protocol labels preserve literal request values', () => {
  const messages = defineMessages(
    { title: '{count} · {text}', 'status.ready': 'Ready', 'status.unavailable': 'Unavailable' },
    { title: '{text} · {count}', 'status.ready': '就绪' },
  )
  const values = { count: 0, text: '$& {count}' }
  assert.equal(messages.t('zh')('title', values), '$& {count} · 0')
  assert.equal(messages.t('unknown')('title', values), '0 · $& {count}')
  assert.equal(messages.t('zh')('status.unavailable'), 'Unavailable')
  assert.deepEqual(messages.group('status'), {
    ready: { en: 'Ready', zh: '就绪' },
    unavailable: { en: 'Unavailable', zh: 'Unavailable' },
  })
})

const sources = files('src/client', /\.tsx?$/u).map(path =>
  ts.createSourceFile(path, read(join('src/client', path)), ts.ScriptTarget.Latest, true))

function walk(node, visit) {
  visit(node)
  ts.forEachChild(node, child => walk(child, visit))
}

test('trace and protocol calls use their own keys and pass named values', () => {
  const catalogs = new Map(scopedFiles.map(path => {
    const messages = JSON.parse(read(join('locale/en', path)))
    return [basename(path, '.json'), { messages, unused: new Set(Object.keys(messages)) }]
  }))
  for (const source of sources) {
    const imports = new Map()
    const translators = new Map()
    walk(source, node => {
      if (ts.isImportDeclaration(node) && node.moduleSpecifier.text === './catalogs.js') {
        for (const { name, propertyName } of node.importClause?.namedBindings?.elements ?? []) {
          imports.set(name.text, catalogs.get((propertyName ?? name).text))
        }
      }
      if (!ts.isCallExpression(node)) return
      const fn = node.expression
      let [key, values] = node.arguments
      const dictionary = ts.isPropertyAccessExpression(fn) ? imports.get(fn.expression.text) : translators.get(fn.text)
      if (!dictionary) return
      const { messages, unused } = dictionary
      if (ts.isPropertyAccessExpression(fn)) {
        if (fn.name.text === 't') {
          // Both const tr = messages.t(language) and messages.t(language)('key').
          if (ts.isVariableDeclaration(node.parent)) translators.set(node.parent.name.text, dictionary)
          if (!ts.isCallExpression(node.parent)) return
          key = node.parent.arguments[0]
          values = node.parent.arguments[1]
        } else if (fn.name.text === 'group') {
          // Group members are selected at runtime using protocol IDs.
          for (const name of unused) if (name.startsWith(key.text + '.')) unused.delete(name)
          return
        } else return
      }
      if (!key || !ts.isStringLiteralLike(key)) return
      const at = source.fileName + ' · ' + key.text
      assert.ok(Object.hasOwn(messages, key.text), 'unknown key ' + at)
      unused.delete(key.text)
      if (values && (!ts.isObjectLiteralExpression(values) || values.properties.some(ts.isSpreadAssignment))) return
      const supplied = values?.properties.map(p => '{' + p.name.text + '}').sort() ?? []
      assert.deepEqual(supplied, [...new Set(placeholders(messages[key.text]))], 'named values for ' + at)
    })
  }
  for (const [domain, { unused }] of catalogs) assert.deepEqual([...unused], [], 'unused keys in ' + domain)
})

test('client UI text comes from catalogs, including JSX and interpolated strings', () => {
  const hardcoded = []
  for (const source of sources) {
    const path = source.fileName
    walk(source, node => {
      if (ts.isStringLiteral(node) || ts.isTemplateLiteralToken(node) || ts.isJsxText(node)) {
        // The ordinal parser indexes a table of Chinese digits.
        if (path === 'trace-turn.ts' && node.text === ' 一二三四五六七八九' &&
            ts.isPropertyAccessExpression(node.parent) && node.parent.name.text === 'indexOf') return
        if (/\p{Script=Han}/u.test(node.text)) {
          const { line, character } = source.getLineAndCharacterOfPosition(node.getStart(source))
          hardcoded.push(path + ':' + (line + 1) + ':' + (character + 1))
        }
      }
    })
  }
  assert.deepEqual(hardcoded, [], 'move hardcoded Chinese text to the locale catalogs')
})
