import { checkMediaLinks, verifyMedia } from '../scripts/check-media.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const read = name => readFileSync(new URL('../' + name, import.meta.url), 'utf8')
const meta = JSON.parse(read('package.json'))

test('both READMEs use the packaged logo and the same eight Issue attachments', () => {
  assert.equal(verifyMedia().size, 8)
  assert.equal(meta.icon, 'assets/icon.svg')
  assert.ok(meta.files.includes(meta.icon))
})

const urls = Array.from({ length: 10 }, (_, i) =>
  'https://github.com/user-attachments/assets/12345678-abcd-4321-abcd-12345678901' + i)
const doc = [
  '<img src="assets/icon.svg">',
  '',
  urls[0],
  '',
  ...urls.slice(1, 8).map(url => '![Screenshot](' + url + ')'),
  '[Details](#observability) · [Contributing](CONTRIBUTING.md) · [GitHub](https://github.com/)',
].join('\n')

test('each screenshot and the architecture diagram appear once as embedded images', () => {
  const gallery = urls.slice(1, 5)
  const image = '![Screenshot](' + urls[1] + ')'
  const link = '[Details](' + urls[1] + ')'
  for (const edited of [doc.replace(image, link), doc + '\n' + link, doc + '\n' + image,
    doc.replace(urls[2], urls[1]), doc.replace(image, '')]) {
    assert.throws(() => checkMediaLinks(edited, edited, gallery), /attachment|seven Markdown images/)
  }
})

test('media checks reject stale links, signed redirects and mismatched translations', () => {
  const gallery = urls.slice(1, 5)
  assert.equal(checkMediaLinks(doc, doc, gallery).size, 8)
  for (const invalid of [
    'https://example.invalid/demo.webp',
    'https://private-user-images.githubusercontent.com/demo?jwt=example',
    urls[0] + '?token=temporary',
    urls[1],
  ]) {
    const edited = doc.replace(urls[0], invalid)
    assert.throws(() => checkMediaLinks(edited, edited, gallery), /attachment|temporary|preview/)
  }
  assert.throws(() => checkMediaLinks(doc, doc + '\n[Video](demo.mp4)', gallery), /video/)
  assert.throws(() => checkMediaLinks(doc, doc.replace(urls[7], urls[9]), gallery), /must match/)
  assert.throws(() => checkMediaLinks(doc, doc.replace('assets/', ''), gallery), /logo/)
})

test('the MP4 is a standalone URL for GitHub playback in both languages', () => {
  const gallery = urls.slice(1, 5)
  for (const replacement of ['[Demo](' + urls[0] + ')', '![Demo](' + urls[0] + ')',
    '<img src="' + urls[0] + '">', urls[0] + '\n\n' + urls[9], 'Demo\n' + urls[0]]) {
    const edited = doc.replace(urls[0], replacement)
    assert.throws(() => checkMediaLinks(edited, edited, gallery), /standalone|logo/)
  }
})

test('market screenshots must be distinct README attachments and exclude the demo', () => {
  for (const gallery of [[], [urls[1], urls[1]], [urls[0]], [urls[9]]]) {
    assert.throws(() => checkMediaLinks(doc, doc, gallery), /screenshot/)
  }
})

test('market details, README headings and UI labels use the stable plugin ID in both languages', () => {
  const pluginId = 'dsh-nextcue'
  assert.equal(meta.name, '@dsh-foundry/' + pluginId)
  for (const [lang, file] of [['en', 'README.md'], ['zh', 'README.zh-CN.md']]) {
    const { meta: locale } = JSON.parse(read('locale/' + lang + '.json'))
    assert.equal(locale.detail, file)
    assert.ok(meta.files.includes(file))
    assert.equal(locale.title, pluginId)
    assert.ok(locale.description.trim())
    assert.ok(read(file).split('\n')[0].endsWith(' ' + pluginId + '</h1>'))
    for (const [catalog, key] of [['composer', 'trigger.name'], ['settings', 'settings.label']]) {
      const messages = JSON.parse(read('locale/' + lang + '/' + catalog + '.json'))
      assert.equal(messages[key], pluginId)
    }
  }
})
