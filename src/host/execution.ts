/** Pure extractors shared by live session events and offline replay. */
import type { CommandFlags, FailureCategory, FileCategory, FileCounts, FileEdit } from './state.js'

export function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object'
}

export function isTextBlock(value: unknown): value is { type: 'text', text: string } {
  return isObject(value) && value.type === 'text' && typeof value.text === 'string'
}

const MAX_FILES = 50
const MAX_PATHS_PER_CALL = 20

export const FILE_TOOLS = new Set(['edit', 'write', 'apply_patch', 'multi_edit', 'create_file'])
export const SHELL_TOOLS = new Set(['bash', 'pwsh', 'shell', 'exec_command'])
const PATCH_PATH = /\*\*\* (?:Update|Add|Delete) File:\s*([^\n\r]+)/g

/** Last `limit` characters of one content array's text blocks. */
export function tailText(content: unknown, limit = 2000) {
  if (!Array.isArray(content)) return ''
  let tail = ''
  for (const block of content) {
    if (!isTextBlock(block)) continue
    tail = (tail + block.text).slice(-limit)
  }
  return tail
}

/** Stable identity for an input that should not be retained in plain text. */
export function fingerprint(command: string) {
  if (typeof command !== 'string' || command === '') return ''
  let hash = 2166136261
  for (let index = 0; index < command.length; index += 1) {
    hash = Math.imul(hash ^ command.charCodeAt(index), 16777619)
  }
  return (hash >>> 0).toString(16)
}

/** Conversation language from the latest human prompt; null keeps the previous one. */
export function langOf(text: string) {
  if (typeof text !== 'string' || text.trim() === '') return null
  if (/[\u3400-\u9fff]/u.test(text)) return 'zh'
  if (/[A-Za-z]/u.test(text)) return 'en'
  return null
}

/** Follow the Harness shell contract: a separate final line, never stdout examples. */
export function exitCodeOf(text: string) {
  if (typeof text !== 'string') return undefined
  const match = /\n\[exit code: (-?\d+)\]$/u.exec(text)
  if (!match) return undefined
  const value = Number(match[1])
  return Number.isSafeInteger(value) ? value : undefined
}

// A job handle or an interrupted process has no confirmed completion.
// Its eventual status is reported separately by job/settled.
export const UNFINISHED_SHELL = /(?:^started background job [^\n]+|(?:^|\n)\[(?:still running after \d+ms; moved to background job [^\]\n]+|timed out after \d+ms|stopped: [^\]\n]+|killed by signal: [^\]\n]+|exit code: null)\](?:\n\[exit code: -?\d+\])?)$/u

/** Read a job's `detail` exit code, which is written without square brackets. */
export function jobExitCodeOf(text: string) {
  if (typeof text !== 'string') return undefined
  const match = /exit code:\s*(-?\d+)/i.exec(text)
  if (match === null) return undefined
  const value = Number(match[1])
  return Number.isSafeInteger(value) ? value : undefined
}

/** Bound a parsed test-failure count to a sane range. */
function countOf(value: string | number | undefined) {
  const number = Number(value)
  if (!Number.isSafeInteger(number) || number < 0) return 0
  return Math.min(number, 999)
}

/**
 * Parse a test failure count from output tails.
 * Covers Jest/Vitest ("Tests: 3 failed", "3 failed"), Mocha ("3 failing"),
 * and Go ("--- FAIL: TestX").
 */
export function parseTestFailures(text: string) {
  if (typeof text !== 'string') return 0
  let count = 0
  for (const pattern of [
    /Tests?\s*[: ]\s*(\d+)\s+failed/gi,
    /(\d+)\s+failed\b/gi,
    /(\d+)\s+failing\b/gi,
  ]) {
    for (const match of text.matchAll(pattern)) count = Math.max(count, countOf(match[1]))
  }
  const goFailures = (text.match(/---\s*FAIL:/g) ?? []).length
  return Math.max(count, countOf(goFailures))
}

/** Read the raw command text from a tool-call arguments JSON string. */
export function commandOf(args: unknown) {
  if (typeof args !== 'string' || args.trim() === '') return ''
  try {
    const parsed: unknown = JSON.parse(args)
    if (isObject(parsed)) {
      if (typeof parsed.command === 'string') return parsed.command
      if (typeof parsed.cmd === 'string') return parsed.cmd
    }
  } catch {
    // Non-JSON arguments belong to other tools; no command to classify.
  }
  return ''
}

/** Turn a command into a small set of turn-level facts; the command itself is dropped. */
export function commandFlags(command: string): CommandFlags {
  if (typeof command !== 'string' || command.trim() === '') return {}
  // The exit status of a pipeline, illustrative echo, or dry run is
  // insufficient evidence that the command it mentions actually succeeded.
  command = command.trim()
  if (/[;&|\n]/u.test(command) || /(?:^|\s)(?:--dry-run|--help|--version)(?:$|\s)/u.test(command)) return {}
  const flags: CommandFlags = {}
  if (/^(?:(?:npm|pnpm|yarn|bun)\s+(?:run\s+)?(?:test|t)|(?:npx\s+)?(?:vitest|jest|pytest|mocha|ava|tap|phpunit)|(?:go|cargo|dotnet)\s+test|(?:mvn|gradle)\b[^\n]*\btest)\b/i.test(command)) {
    flags.test = true
  }
  if (/^(?:(?:npm|pnpm|yarn|bun)\s+(?:run\s+)?build|(?:vite|webpack|rollup|esbuild|cargo|go)\s+build|tsc(?!.*--noEmit))\b/i.test(command)) {
    flags.build = true
  }
  if (/^(?:tsc|vue-tsc|mypy|(?:npm|pnpm|yarn|bun)\s+(?:run\s+)?(?:typecheck|check))\b/i.test(command)) {
    flags.typecheck = true
  }
  if (/^(?:eslint|oxlint|biome|ruff|pylint|(?:npm|pnpm|yarn|bun)\s+(?:run\s+)?lint)\b/i.test(command)) {
    flags.lint = true
  }
  if (/^git\s+commit\b/i.test(command)) flags.gitCommit = true
  if (/^git\s+diff\b/i.test(command)) flags.gitDiff = true
  if (/^git\s+push\b/i.test(command) && !/(?:^|\s)-n(?:$|\s)/u.test(command)) flags.gitPush = true
  return flags
}

/** Bound and deduplicate file edits without saving contents or raw paths. */
export function pathsOf(name: string, args: unknown): FileEdit[] {
  if (!FILE_TOOLS.has(name) || typeof args !== 'string') return []
  const paths = new Set<string>()
  const add = (value: unknown) => {
    if (typeof value === 'string' && value.trim() && paths.size < MAX_PATHS_PER_CALL) paths.add(value.trim())
  }
  let parsed: unknown
  try { parsed = JSON.parse(args) } catch { /* raw patch */ }
  const patches: string[] = []
  if (isObject(parsed)) {
    for (const key of ['file_path', 'path', 'file', 'target_file']) add(parsed[key])
    for (const key of ['input', 'patch', 'content_patch']) {
      if (typeof parsed[key] === 'string') patches.push(parsed[key])
    }
  } else if (name === 'apply_patch') {
    patches.push(typeof parsed === 'string' ? parsed : args)
  }
  for (const patch of patches) {
    for (const match of patch.matchAll(PATCH_PATH)) {
      add(match[1])
      if (paths.size >= MAX_PATHS_PER_CALL) break
    }
  }
  return [...paths].map(path => ({ key: fingerprint(path), category: categoryOfFile(path) }))
}

/** Categorize one workspace path for the execution summary. */
export function categoryOfFile(path: string): FileCategory {
  const value = String(path).replaceAll('\\', '/').toLowerCase()
  if (/(^|\/)(__tests__|tests?|spec|testdata)\//u.test(value) || /\.(test|spec)\.[^/]+$/u.test(value)) return 'test'
  if (/(^|\/)docs?\//u.test(value) || /\.(md|mdx|rst|txt)$/u.test(value)) return 'doc'
  if (/(^|\/)(package\.json|tsconfig\.json|vite\.config|webpack\.config|rollup\.config|eslint\.config|biome\.json)/u.test(value)
    || /\.(json|ya?ml|toml|ini|env)$/u.test(value)) return 'config'
  return 'code'
}

/** Merge one call's paths into the turn map and return the new map plus its counts. */
export function mergeFiles(files: Record<string, FileCategory>, paths: FileEdit[]): [Record<string, FileCategory>, FileCounts | null] {
  let next = files
  let changed = false
  for (const { key, category } of paths) {
    if (Object.hasOwn(next, key)) continue
    if (Object.keys(next).length >= MAX_FILES) break
    if (!changed) next = { ...files }
    next[key] = category
    changed = true
  }
  return changed ? [next, fileCounts(next)] : [files, null]
}

/** Count files by category. */
export function fileCounts(files: Record<string, FileCategory>): FileCounts {
  let code = 0
  let test = 0
  let doc = 0
  let config = 0
  for (const category of Object.values(files)) {
    if (category === 'test') test += 1
    else if (category === 'doc') doc += 1
    else if (category === 'config') config += 1
    else code += 1
  }
  return {
    editedFileCount: code + test + doc + config,
    codeFileCount: code,
    testFileCount: test,
    docFileCount: doc,
    configFileCount: config,
  }
}

/** Classify one failed tool result for the execution summary. */
export function classifyFailure(flags: CommandFlags, tool: string, text: string, exitCode: number | undefined): FailureCategory {
  if (exitCode === 127) return 'command-not-found'
  if (exitCode === 126 || /permission denied|EACCES|operation not permitted/i.test(text)) return 'permission'
  if (flags.test) return 'tests'
  if (flags.typecheck) return 'typecheck'
  if (flags.build) return 'build'
  if (flags.lint) return 'lint'
  if (tool === 'read' || tool === 'grep' || tool === 'glob') return 'lookup'
  if (tool === 'write' || tool === 'edit' || tool === 'apply_patch') return 'write'
  if (/No such file|ENOENT|not found|missing script/i.test(text)) return 'not-found'
  if (/error TS\d+/i.test(text)) return 'typecheck'
  if (/Build failed|compilation failed|failed to compile/i.test(text)) return 'build'
  return 'command'
}
