// Mount the unchanged browser contribution. This observes DOM commits, not
// native Harness UI, provider identity, or proof of a billable inference.
// The caller owns the RPC transport and must independently attest live calls.
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Script } from 'node:vm'

const LEDGER = 'dsh-cue.ledger.v2'
const client = fileURLToPath(new URL('../lib/client/index.js', import.meta.url))
const localManifest = fileURLToPath(new URL('../package.json', import.meta.url))
let runtime

// Only compiled scripts are shared. Each sample has a fresh window, React
// instance, settings, timers and plugin closure, even for identical session IDs.
export function loadClientRuntime() {
  const harness = process.env.DSH_HARNESS_ROOT
  const manifest = harness ? resolve(harness, 'apps/web/package.json') : localManifest
  if (runtime?.manifest === manifest) return runtime
  try {
    // createRequire also accepts nonexistent paths. A misspelled Harness root
    // must fail instead of resolving dsh-nextcue's own dependencies from a parent.
    if (harness) readFileSync(manifest, 'utf8')
    const web = createRequire(manifest)
    const { JSDOM, VirtualConsole } = web('jsdom')
    const compile = filename => new Script(readFileSync(filename, 'utf8'), { filename })
    const browser = name => compile(join(dirname(web.resolve(name)), 'umd', name + '.production.min.js'))
    runtime = { manifest, JSDOM, VirtualConsole, react: browser('react'), reactDOM: browser('react-dom'), cue: compile(client) }
    return runtime
  } catch (cause) {
    if (!['MODULE_NOT_FOUND', 'ENOENT'].includes(cause.code)) throw cause
    const setup = harness
      ? 'Check DSH_HARNESS_ROOT and install the Harness web dependencies.'
      : 'Run pnpm install --frozen-lockfile --ignore-scripts in dsh-nextcue.'
    throw new Error(`dsh-nextcue browser test assets are missing. ${setup} Run npm run build before testing.`, { cause })
  }
}

export async function runClient({
  sessionId, view, running = false, draft = '', rpc, settings = {}, onImpression, timeoutMs = 16000,
}) {
  const { JSDOM, VirtualConsole, react, reactDOM, cue } = loadClientRuntime()
  if (!sessionId || !view || !rpc?.start || !rpc?.poll || typeof onImpression !== 'function') {
    throw new Error('Missing validation client bindings')
  }
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) throw new Error('Invalid client timeout')
  const virtualConsole = new VirtualConsole()
  const dom = new JSDOM('<div data-composer-card><div contenteditable="true"></div><div id="slot"></div></div>', {
    url: 'https://nextcue.invalid/', runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole,
  })
  const { window } = dom
  const context = dom.getInternalVMContext()
  const disposers = [], impressions = [], candidates = []
  let root, Ghost, error, closed = false, attempted = false, startedAt, timeout
  let finish
  const done = new Promise(resolve => { finish = resolve })
  const fail = reason => { error ??= reason; finish() }
  virtualConsole.on('jsdomError', fail)

  // Only committed final suggestions may explain a DOM impression. An
  // intermediate poll or a failed stream must never supply visible text.
  const remote = {
    async start(...args) {
      const result = await rpc.start(...args)
      if (closed && result?.value?.requestId) await rpc.cancel?.(sessionId, result.value.requestId)
      if (result?.value?.cached) fail(new Error('Cached RPC cannot validate a fresh inference'))
      return result
    },
    async poll(...args) {
      const result = await rpc.poll(...args)
      const value = result?.value
      if (result?.ok && value?.done === true && value.outcome === 'accepted' && !value.error && Array.isArray(value.suggestions)) {
        candidates.push(...structuredClone(value.suggestions))
      }
      return result
    },
    cancel: (...args) => rpc.cancel?.(...args),
  }

  function observe(row) {
    if (row.sessionId !== sessionId || row.trigger !== 'auto') throw new Error('Unexpected client ledger scope')
    if (row.event === 'model-attempt') attempted = true
    if (row.event === 'model-call' || row.event === 'model-result') finish()
    if (row.event !== 'impression') return
    const model = row.source.startsWith('model.')
    const item = model ? candidates.find(item => item.id === row.cueId) : view.cue
    const span = window.document.querySelector('#slot [data-dsh-nextcue="1"] span[title]')
    const lang = view.lang === 'zh' ? 'zh' : 'en'
    if (row.carrier !== 'ghost' || row.position !== 0 || !span?.isConnected || !span.textContent ||
        !item || item.id !== row.cueId || item.source !== row.source || span.title !== item.text?.[lang] ||
        typeof item.insert?.[lang] !== 'string' || !item.insert[lang].trim() ||
        (model && item.insert[lang] !== item.text[lang])) {
      throw new Error('Exposure could not be matched to a committed dsh-nextcue candidate')
    }
    const source = model ? 'model' : 'rule'
    const text = item.insert[lang]
    impressions.push({ source, draft: text, atMs: performance.now() - startedAt })
    onImpression(source, text)
  }

  try {
    window.localStorage.setItem('dsh-cue.settings.v1', JSON.stringify(settings))
    const setItem = window.Storage.prototype.setItem
    window.Storage.prototype.setItem = function (key, value) {
      setItem.call(this, key, value)
      if (key !== LEDGER) return
      // The client intentionally catches storage errors. Propagate any
      // observation failure outside that boundary instead of scoring silence.
      try { observe(JSON.parse(value).at(-1)) } catch (reason) { fail(reason) }
    }
    react.runInContext(context)
    reactDOM.runInContext(context)
    let mounted = false
    window.__ModuleLoader__ = {
      load({ factory }) {
        factory(name => {
          if (name !== 'react') throw new Error('Unexpected browser dependency')
          return window.React
        }).apply({
          locale: { register() {} },
          remote: { async $mount() {} },
          inject(_names, fn) {
            const dispose = fn({ remote: { nextCueSuggestions: remote } })
            mounted = true
            return dispose
          },
          effect(fn) {
            const dispose = fn()
            if (typeof dispose === 'function') disposers.push(dispose)
          },
          slots: {
            inject: (_name, fn) => fn(),
            register({ name, id }, component) {
              if (name === 'conversation.input.overlay' && id === 'dsh-nextcue-ghost') Ghost = component
            },
          },
        })
      },
    }
    cue.runInContext(context)
    // Cross-realm promises need a full microtask checkpoint before render.
    await new Promise(resolve => setImmediate(resolve))
    if (!mounted || !Ghost) throw new Error('Missing dsh-nextcue remote or overlay')
    const input = { draft, phase: 'plain', attachmentIds: [], queue: [] }
    const session = { running, pendingSubmissions: [], promptError: null }
    const props = {
      sessionId, t: key => key === 'meta.lang' ? 'en' : key,
      useProjection: () => view, useInput: fn => fn(input), useSession: fn => fn(session),
      inputActions: { insertText() { throw new Error('Unexpected user action') } },
    }
    root = window.ReactDOM.createRoot(window.document.getElementById('slot'))
    startedAt = performance.now()
    timeout = setTimeout(() => fail(new Error('dsh-nextcue client observation timed out')), timeoutMs)
    window.ReactDOM.flushSync(() => root.render(window.React.createElement(Ghost, props)))
    if (attempted) await done
    // The terminal ledger write can precede the final React update. Keep
    // observing through that commit to detect any fallback after abstention.
    if (!error) await new Promise(resolve => window.requestAnimationFrame(resolve))
    if (error) throw error
    const ledger = JSON.parse(window.localStorage.getItem(LEDGER) ?? '[]')
    if (window.document.querySelector('[data-dsh-nextcue]') && !impressions.length) {
      throw new Error('Unrecorded DOM exposure')
    }
    return { ledger, impressions, elapsedMs: performance.now() - startedAt, renderer: 'react-dom+jsdom' }
  } finally {
    closed = true
    clearTimeout(timeout)
    try {
      root?.unmount()
      for (const dispose of disposers.reverse()) dispose()
    } finally {
      window.close()
    }
  }
}
