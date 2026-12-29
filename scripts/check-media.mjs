import assert from 'node:assert/strict'
import { lstatSync, readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

const read = name => readFileSync(new URL('../' + name, import.meta.url), 'utf8')
const icon = 'assets/icon.svg'
const attachment = /^https:\/\/github\.com\/user-attachments\/assets\/[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/u
const mediaLink = /user-attachments\/|\.(?:webp|svg|png)\b/iu

// Both READMEs use the demo, the four-view overview, six screenshots and the architecture diagram.
// Check the permanent URLs offline, never the temporary signed redirects.
function references(body, name) {
  assert.doesNotMatch(body, /\.(?:mp4|webp)\b|<video\b|private-user-images\.|github-production-user-asset|[?&](?:jwt|X-Amz-Signature)=/iu,
    'unexpected video, preview or temporary media URL in ' + name)
  const images = []
  for (const [, tag, src] of body.matchAll(/<(img|a)\b[^>]*?\s(?:src|href)=["']([^"']+)["']/giu)) {
    if (tag.toLowerCase() === 'img' || mediaLink.test(src)) images.push(src)
  }
  assert.deepEqual(images, [icon], 'expected only the bundled logo as an HTML image in ' + name)
  // GitHub renders a video player when the attachment URL is its own paragraph.
  const links = body.split(/\r?\n(?:[ \t]*\r?\n)+/u).filter(value => attachment.test(value))
  assert.equal(links.length, 1, 'expected one standalone video attachment in ' + name)
  for (const [, image, url] of body.matchAll(/(!?)\[[^\]\n]*\]\(([^)\s]+)/gu)) {
    if (image) links.push(url)
    else assert.doesNotMatch(url, mediaLink, 'embed the image instead of linking to an attachment in ' + name)
  }
  assert.equal(links.length - 1, 8, 'expected exactly eight Markdown images in ' + name)
  for (const url of links) assert.match(url, attachment, 'invalid attachment URL in ' + name)
  assert.ok(!links.slice(1).includes(links[0]), 'video attachment reused as an image in ' + name)
  assert.equal(new Set(links).size, 9, 'expected nine distinct attachments in ' + name)
  return links
}

export function checkMediaLinks(en, zh, screenshots) {
  const links = references(en, 'README.md')
  assert.deepEqual(references(zh, 'README.zh-CN.md'), links, 'README media must match in both languages')
  assert.ok(Array.isArray(screenshots) && screenshots.length >= 1 && screenshots.length <= 8, 'invalid screenshot list')
  assert.equal(new Set(screenshots).size, screenshots.length, 'duplicate screenshot')
  for (const url of screenshots) {
    assert.ok(url !== links[0] && links.includes(url), 'expected a README screenshot in screenshots.json')
  }
  return new Set(links)
}

export function verifyMedia() {
  assert.ok(lstatSync(new URL('../' + icon, import.meta.url)).isFile(), 'expected a regular icon file')
  assert.match(read(icon), /^<svg\b[\s\S]*<\/svg>\s*$/u, 'invalid icon')
  return checkMediaLinks(read('README.md'), read('README.zh-CN.md'), JSON.parse(read('screenshots.json')))
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  console.log('Verified the bundled icon and ' + verifyMedia().size + ' README attachment URLs.')
}
