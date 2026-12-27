#!/usr/bin/env node
// Read the Git working tree only. Never log filenames, matching text or git errors.
import { execFileSync } from 'node:child_process'
import { lstatSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const cwd = fileURLToPath(new URL('../', import.meta.url))
const rules = [
  // Public artifacts must be usable without access to sibling projects.
  ['external project', /\bdsh-foundry\/(?!dsh-nextcue(?:\.git)?(?:$|[^\w.-]))[\w.-]+|(?:\.\.\/){2,}dsh-[\w.-]+/iu],
  ['home path', /(?:\/(?:Users|home|root|private\/tmp|private\/var\/folders|var\/folders)\/|[a-z]:[\\/]+Users[\\/]+)[^\s/\\]+/iu],
  ['private key', /-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY-----/u],
  ['token', /\b(?:(?:sk-|gh[pousr]_|github_pat_|xox[baprs]-)[\w-]{16,}|npm_[a-zA-Z0-9]{20,}|(?:AKIA|ASIA)[A-Z0-9]{16}|Bearer\s+[\w+./=-]{20,})/u],
  ['credential', /(?:_authToken|api[_-]?key|access[_-]?token|client[_-]?secret|password)\b['"]?\s*[:=]\s*['"]?[\w./+=-]{12,}|https?:\/\/[^\s/:@]+:[^\s/@]+@/iu],
  ['shared chat', /https:\/\/(?:chatgpt|chat\.openai|chat\.deepseek)\.com\/(?:share|c|a\/chat)\//iu],
]

function readWorkingFile(name) {
  let path = cwd
  for (const piece of name.split('/')) {
    path = join(path, piece)
    const stat = lstatSync(path, { throwIfNoEntry: false })
    if (!stat) return // Deleted in the working tree.
    if (stat.isSymbolicLink() || !(stat.isDirectory() || stat.isFile())) return null
  }
  return readFileSync(path, 'utf8')
}

function check(name, read) {
  const leaf = name.split('/').at(-1)
  if (/^(?:\.env(?:\..*)?|\.npmrc|id_(?:rsa|ed25519)|.+\.(?:pem|p12|key|tgz|bundle))$/iu.test(leaf)
      && leaf !== '.env.example') return 'private file'
  if (/^benchmarks\/runs\/|(?:^|\/)scored\//u.test(name)
      || /^(?:dsh-(?:next)?cue-(?:summary|ledger).*|packet|private|(?:ballot|progress)-.*|[a-f0-9]{24})\.json$/iu.test(leaf)
      || /^(?:observations|reviews|provider|host|disagreements|requests|observed|audit|jobs|(?:devgpt|mtbench)-.*|blind-predictions.*)\.jsonl$/iu.test(leaf)
      || (leaf === 'manifest.jsonl' && name !== 'benchmarks/holdout-v1/manifest.jsonl')) return 'local data'

  let body = read(name)
  if (body === undefined) return
  if (body === null) return 'unsupported entry'
  // Exempt only the two intentional, literal negative-test values.
  if (name === 'test/verify-package.test.mjs') {
    body = body.replace('/' + 'Users/DO_NOT_PRINT/test', '').replace('sk-' + 'DO_NOT_PRINT00000000000', '')
  }
  for (const [label, pattern] of rules) {
    if (pattern.test(name) || pattern.test(body)) return label
  }
  // Catch renamed exports and blind-review packets without parsing large JSON files.
  if (/"legacyRows"\s*:/u.test(body) || (/"exportedAt"\s*:/u.test(body) && /"rows"\s*:/u.test(body))) return 'ledger'
  if (/"packetPins"\s*:/u.test(body) || (/"packetId"\s*:/u.test(body) && /"(?:cards|ratings)"\s*:/u.test(body))) return 'review material'
  if (/\.jsonl?$/iu.test(name)
      && /"history"\s*:/u.test(body) && /"boundary"\s*:/u.test(body)) return 'evaluation prefix'
}

export function privacyFindings(names, read = readWorkingFile) {
  const found = []
  for (const [i, name] of names.entries()) {
    const reason = check(name, read)
    if (reason) found.push({ index: i + 1, reason })
  }
  return found
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const names = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '-z'],
      { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).split('\0').filter(Boolean)
    if (!names.length) throw new Error()
    for (const { index, reason } of privacyFindings(names)) {
      console.error('Privacy check blocked file #' + index + ' (' + reason + ')')
      process.exitCode = 1
    }
    if (!process.exitCode) console.log('Privacy check passed for ' + names.length + ' Git paths.')
  } catch {
    console.error('Privacy check incomplete. Run inside a readable Git checkout.')
    process.exitCode = 2
  }
}
