// In-memory integration probe. Load the candidate from its installation and
// the Host and Client services from the selected CLI, never the owner profile.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { JSDOM, VirtualConsole } from 'jsdom'

const require = createRequire(import.meta.url)
const route = { provider: 'fixture', model: 'one' }
const frame = {
  state: 'partial', decision: 'continue', need: 'latest', scope: 'text', confidence: 0.89,
  current: 'Here are the tasks', text: 'Please include their order.',
}
const usage = { inputTokens: 100, cacheReadTokens: 40, cacheWriteTokens: 0, outputTokens: 60 }

async function mountHost(dsh, ctx, installedDir, calls) {
  const { SessionDataService, ArraySessionData } = dsh('@deepseek-ai/dsh-session-data')
  const { SessionProjectionRegistry } = dsh('@deepseek-ai/dsh-session-projection')
  const { LlmRuntime, LlmAdapter } = dsh('@deepseek-ai/dsh-llm')
  const { Peer } = dsh('@deepseek-ai/dsh-client-connection')
  const header = { id: 's', version: 4, createdAt: 1 }
  const message = (role, text) => ({ role, content: [{ type: 'text', text }] })
  const history = [
    message('user', 'List the tasks and include the order.'),
    message('assistant', 'Here are the tasks: build, test and package.'),
  ]
  const events = [
    ['turn/start', { turn: 1 }],
    ['user/message', { source: { kind: 'user' }, content: history[0].content }],
    ['assistant/message', { message: history[1] }],
    ['turn/end', { turn: 1, reason: { kind: 'completed' } }],
  ].map(([type, data], seq) => ({ type, data, seq, time: Date.now() - 100 + seq }))
  const data = new ArraySessionData({ header, events, inheritedEventCount: 0 }, new SessionDataService(ctx))
  const session = {
    id: header.id, header, requestContext: () => route, deriveMessages: () => history,
    readonlyView: () => data.readonlyView(),
  }
  const projections = new SessionProjectionRegistry(ctx)
  const llm = new LlmRuntime(ctx)
  class OfflineAdapter extends LlmAdapter {
    async *stream(options) {
      calls.push(options)
      yield { type: 'text-delta', text: JSON.stringify(frame) + '\n' }
      yield { type: 'usage', usage }
      yield { type: 'finish', reason: { kind: 'stop' } }
    }
  }
  llm.registerAdapter([route.provider], new OfflineAdapter())
  ctx.provide('agents', new Map([[header.id, { session }]]))
  ctx.provide('sessionController', {})
  for (const name of ['dsh-typert-registry', 'dsh-api-remote-access', 'dsh-api-gateway']) {
    await ctx.plugin(dsh('@deepseek-ai/' + name).default).await()
  }
  await ctx.plugin(await import(pathToFileURL(join(installedDir, 'lib/host/index.js')))).await()
  const view = projections.getProjections(session).values.nextcue
  assert.equal(view?.modelEligible, true, 'Harness did not project the completed turn')
  const peer = new Peer(ctx, { principal: { kind: 'owner' } })
  // The only simulated transport is the JSON hop between the two real gateways.
  const copy = value => JSON.parse(JSON.stringify(value))
  return { view, rpc: {
    open() { throw new Error('Unexpected stream') },
    async call(path, endpoint, payload, signal) {
      assert.equal(path, '/api')
      const [namespace, method] = endpoint.split('/')
      const value = await ctx.typertGateway.invoke({ namespace, method, args: copy(payload.args), signal, peer })
      return { ok: true, value: copy(value) }
    },
  } }
}

function mountSlots(window, dsh, ctx, installedDir) {
  // Use the project's browser fixtures for React. The slot core, registry,
  // plugin factories and contribution validators come from the actual bundles.
  for (const name of ['react', 'react-dom']) {
    window.eval(readFileSync(join(dirname(require.resolve(name)), 'umd', name + '.production.min.js'), 'utf8'))
  }
  const modules = new Map([
    ['react', window.React], ['react-dom', window.ReactDOM], ['react-dom/client', window.ReactDOM],
    ['react/jsx-runtime', require('react/jsx-runtime')], ['@deepseek-ai/cordis', dsh('@deepseek-ai/cordis')],
  ])
  window.__ModuleLoader__ = { load({ id, factory }) {
    modules.set(id, factory(name => {
      assert.ok(modules.has(name), 'Unhandled client dependency ' + name)
      return modules.get(name)
    }))
  } }
  for (const id of ['@deepseek-ai/dsh-client-ui-slots', '@deepseek-ai/dsh-client-ui-renderer']) {
    window.eval(readFileSync(dsh.resolve(id + '/client'), 'utf8'))
    modules.set(id + '/client', modules.get(id))
  }
  const { SlotRegistry } = modules.get('@deepseek-ai/dsh-client-ui-renderer')
  const slots = new SlotRegistry(ctx)
  // The surrounding shell is synthetic. Check its names against the selected
  // host's own Web bundles so a renamed slot cannot pass solely on this fixture.
  const children = {}
  function declare(owner, spec, names, methods = []) {
    const file = dsh.resolve('@deepseek-ai/dsh-client-ui-' + owner + '/client')
    const code = readFileSync(file, 'utf8')
    for (const key of [...names, ...methods]) assert.ok(code.includes(key), 'Missing Web contract: ' + key)
    for (const name of names) children[name] = spec
  }
  declare('conversation', { kind: 'list', scope: 'session' },
    ['conversation.input.overlay', 'conversation.input.right', 'conversation.composer.dock'], ['insertText', 'captureInsertion'])
  declare('settings-general', { kind: 'list', scope: 'root' }, ['settings.section', 'settings.section.icon'])
  declare('sidebar-right', { kind: 'keyed', scope: 'session' },
    ['sidebar.right.pane.tab', 'sidebar.right.pane.tab.title'], ['sidebarRightTabs', 'sidebarRight'])
  slots.register({ name: 'root', children }, () => null)
  window.eval(readFileSync(join(installedDir, 'lib/client/index.js'), 'utf8'))
  return { slots, plugin: modules.get('@dsh-foundry/dsh-nextcue') }
}

async function exercise(dsh, installedDir) {
  const { Context } = dsh('@deepseek-ai/cordis')
  const host = new Context(), client = new Context(), calls = [], errors = [], drafts = []
  const dom = new JSDOM('<div data-composer-card><div data-composer-input contenteditable="true" tabindex="0"></div><main></main></div><aside></aside><section></section>', {
    url: 'https://nextcue.invalid/', runScripts: 'outside-only', pretendToBeVisual: true,
    virtualConsole: new VirtualConsole().on('jsdomError', error => errors.push(error)),
  })
  const { window } = dom, { document, localStorage } = window
  const roots = [], keys = []
  let stage = 'host'
  try {
    const { view, rpc } = await mountHost(dsh, host, installedDir, calls)
    stage = 'client'
    const { slots, plugin } = mountSlots(window, dsh, client, installedDir)
    const noop = () => {}
    let strings, tab
    const t = key => strings?.[key] ?? key
    client.provide('locale', { register(_ns, dict) { strings = dict.en; return noop }, bind: () => t })
    client.provide('sidebarRightTabs', { register(def) { tab = def; return noop } })
    client.provide('sidebarRight', { openTab: noop })
    client.provide('connection', { interactions: 'none', isLoopback: true, rpc })
    await client.plugin(dsh('@deepseek-ai/dsh-typert-registry').default).await()
    await client.plugin(dsh('@deepseek-ai/dsh-api-gateway/client')).await()
    client.on('internal/plugin', fiber => {
      keys.push(...Object.keys(fiber.inject).filter(key => /^remote[.:]nextCueSuggestions$/.test(key)))
    })
    localStorage.setItem('dsh-cue.settings.v1', JSON.stringify({ modelAuto: true }))
    const active = client.plugin(plugin)
    await active.await()
    await new Promise(resolve => setImmediate(resolve))
    assert.equal(keys.length, 1, 'Expected exactly one Cordis RPC binding')
    assert.equal(tab?.id, 'dsh-nextcue-trace')
    const { flushSync, createRoot } = window.ReactDOM
    const props = {
      sessionId: view.sessionId, t,
      useProjection: key => key === 'modelSelection' ? { next: route } : view,
      useInput: select => select({ draft: '', phase: 'plain', queue: [], attachmentIds: [] }),
      useSession: select => select({ running: false, pendingSubmissions: [] }),
      inputActions: {
        captureInsertion: () => ({ start: 0, end: 0, draftRev: 1 }),
        insertText(text) { drafts.push(text); return true },
      },
    }
    const find = selector => document.querySelector(selector)
    function render(target, name, id) {
      const entry = slots.entries(name).find(({ options }) => (options.id ?? options.key) === id)
      assert.ok(entry, 'Unregistered contribution: ' + name)
      const root = createRoot(find(target))
      roots.push(root)
      flushSync(() => root.render(window.React.createElement(entry.component, props)))
    }
    stage = 'suggestion'
    render('main', 'conversation.input.overlay', 'dsh-nextcue-ghost')
    const ghost = 'main [data-dsh-nextcue] span[title]'
    for (let i = 0; i < 200 && !find(ghost); i++) await new Promise(resolve => window.requestAnimationFrame(resolve))
    assert.equal(find(ghost)?.title, frame.text, 'No matching model draft')
    assert.deepEqual(drafts, [])
    stage = 'insertion'
    const editor = find('[data-composer-input]')
    editor.focus()
    flushSync(() => editor.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true })))
    assert.deepEqual(drafts, [frame.text])
    stage = 'observability'
    const ledger = JSON.parse(localStorage.getItem('dsh-cue.ledger.v2'))
    assert.deepEqual(ledger.find(row => row.event === 'model-call')?.usage, usage)
    assert.ok(ledger.some(row => row.event === 'accept'))
    render('aside', 'sidebar.right.pane.tab', tab.id)
    flushSync(() => find('aside [data-trace-tools]').click())
    assert.equal(find('aside [data-request-tokens] strong').textContent, '200')
    assert.ok(find('aside [data-request-time]'))
    stage = 'settings'
    render('section', 'settings.section', 'nextcue')
    const toggle = Array.from(document.querySelectorAll('section [role=switch]'))
      .find(el => el.getAttribute('aria-label') === t('settings.modelAuto'))
    flushSync(() => toggle.click())
    assert.equal(JSON.parse(localStorage.getItem('dsh-cue.settings.v1')).modelAuto, false)
    stage = 'model'
    assert.equal(calls.length, 1)
    assert.equal(calls[0].purpose, 'nextcue-suggestion')
    assert.equal(calls[0].model, route.model)
    assert.equal(calls[0].provider, route.provider)
    assert.deepEqual(calls[0].tools, [])
    assert.ok(JSON.stringify(calls[0].messages).includes(frame.current))
    stage = 'unload'
    for (const root of roots.splice(0).reverse()) root.unmount()
    await active.dispose()
    assert.equal(client.get(keys[0]), undefined, 'Stale RPC service after plugin unload')
    return {
      harness: dsh('@deepseek-ai/dsh/package.json').version, cordis: dsh('@deepseek-ai/cordis/package.json').version,
      serviceKey: keys[0], transport: 'in-process', renderer: 'react-dom+jsdom', adapter: 'fixture', adapterCalls: calls.length,
      checks: ['projection', 'model-stream', 'ghost', 'tab-insert', 'sidebar', 'usage', 'settings', 'unload'],
    }
  } catch (cause) {
    throw Object.assign(new Error('Harness feature check failed at ' + stage, { cause }), { stage })
  } finally {
    for (const root of roots.reverse()) root.unmount()
    await Promise.all([client.fiber.dispose(), host.fiber.dispose()])
    window.close()
    assert.deepEqual(errors, [])
  }
}

export async function checkHarnessFeatures(installedDir, cli) {
  const resources = resolve(dirname(realpathSync(cli)), '../../..')
  const archive = join(resources, 'app.asar')
  if (existsSync(archive) && !process.versions.electron) {
    // Only the Desktop executable can resolve its own asar paths.
    const home = mkdtempSync(join(tmpdir(), 'nextcue-features-'))
    try {
      const binary = resolve(resources, '../MacOS/DeepSeek Harness')
      const output = execFileSync(binary, [fileURLToPath(import.meta.url), installedDir, cli], {
        env: { HOME: home, DSH_HOME: home, ELECTRON_RUN_AS_NODE: '1', DSH_TELEMETRY_DISABLED: '1' },
        timeout: 30000, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
      })
      return JSON.parse(output)
    } finally { rmSync(home, { recursive: true, force: true }) }
  }
  const manifest = existsSync(archive) ? join(archive, 'dsh/node_modules/@deepseek-ai/dsh/package.json')
    : createRequire(cli).resolve('@deepseek-ai/dsh/package.json')
  return exercise(createRequire(realpathSync(manifest)), installedDir)
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  try {
    assert.equal(process.argv.length, 4)
    console.log(JSON.stringify(await checkHarnessFeatures(...process.argv.slice(2))))
  } catch (error) {
    // Never forward CLI arguments, package paths, stack traces or Electron diagnostics.
    const stage = error.stage ?? error.stderr?.match(/Harness feature check failed at ([a-z]+)/)?.[1] ?? 'runtime'
    console.error('Harness feature check failed at ' + stage)
    process.exitCode = 1
  }
}
