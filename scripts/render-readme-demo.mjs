// Optional documentation tool. Run with FFmpeg (including ffprobe) on PATH
// and sharp 0.35.6 available locally or on NODE_PATH.
import { execFileSync, spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { once } from 'node:events'

// Optional silent WebP export for local previews. Issue #1 uses the original MP4.
const [input, output] = process.argv.slice(2)
if (!input || !output || !/\.webp$/iu.test(output) || resolve(input) === resolve(output)) {
  throw new Error('Usage: node scripts/render-readme-demo.mjs <source-video> <output.webp>')
}
const sharp = createRequire(import.meta.url)('sharp')
const width = 1120
const height = 630
const frameMs = 80
const source = resolve(input)
const seconds = Number(execFileSync('ffprobe', [
  '-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=duration',
  '-of', 'default=nw=1:nk=1', source,
], { encoding: 'utf8' }))
const frames = Math.round(seconds * 1000 / frameMs)
if (!Number.isSafeInteger(frames) || frames < 2) throw new Error('Invalid demo duration')

// Decode the entire demo into one buffer. At 12.5 fps the 50-second clip
// already uses over 1 GiB, so avoid keeping an extra copy of the raw frames.
const pixels = Buffer.allocUnsafe(width * height * frames * 3)
const decoder = spawn('ffmpeg', [
  '-v', 'error', '-i', source, '-an',
  '-vf', 'fps=' + 1000 / frameMs + ',scale=' + width + ':' + height + ':flags=lanczos',
  '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-',
], { stdio: ['ignore', 'pipe', 'inherit'] })
const done = once(decoder, 'close')
let offset = 0
for await (const chunk of decoder.stdout) {
  pixels.set(chunk, offset)
  offset += chunk.length
}
const [code] = await done
if (code !== 0 || offset !== pixels.length) throw new Error('Incomplete demo preview')

await sharp(pixels, {
  raw: { width, height: height * frames, channels: 3, pageHeight: height },
  limitInputPixels: width * height * frames,
})
  .webp({ quality: 82, effort: 4, loop: 0, delay: Array(frames).fill(frameMs), mixed: true, smartSubsample: true })
  .toFile(resolve(output))
