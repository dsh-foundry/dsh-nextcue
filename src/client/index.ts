/** Harness injects React and the slot registry when the client factory runs. */
import type { ComponentType } from 'react'
import { type ComposerProps, NextCueGhost, NextCueTrigger, NextCueHint, NextCueSettingsIcon } from './composer.js'
import { NextCuePicker, PICKER_CSS } from './picker.js'
import { mountTrace, type TraceContext } from './trace-mount.js'
import { TRACE_CSS } from './trace-styles.js'
import { mountArchive } from './trace-archive.js'
import { clearPrompts, forgetPrompt } from './trace-prompt.js'
import { clearExamples } from './trace-examples.js'
import { NextCueSettings, SETTINGS_CSS } from './settings.js'
import { NS, PLUGIN_NAME, mountSettingsSync } from './store.js'
import { dictionaries, type Translate } from './locale.js'
import { clearAllManual, resetRecordState } from './ledger.js'
import { clearModelCue, modelCues, modelRpc, setModelRpc, type SuggestionRpc } from './model-state.js'

type Dispose = () => void
type RemoteKey = 'remote:nextCueSuggestions' | 'remote.nextCueSuggestions'
type RemoteWatcher = Dispose | { dispose(): void } | undefined

interface SlotProps {
  'conversation.input.overlay': ComposerProps
  'conversation.input.right': ComposerProps
  'conversation.composer.dock': ComposerProps
  'settings.section': { t: Translate }
  'settings.section.icon': { size?: number }
}

type Slot<K extends keyof SlotProps> = {
  name: K
  id: string
  order?: number
  locale?: string
  label?: string
}

type ClientContext = TraceContext & {
  locale: { register(name: string, locales: typeof dictionaries): Dispose }
  remote: { $mount(descriptor: typeof contribution): Promise<unknown> }
  get?(name: RemoteKey): unknown
  inject(names: [RemoteKey], bind: (scope: { remote: { nextCueSuggestions?: SuggestionRpc } }) => Dispose): RemoteWatcher
  effect(setup: () => Dispose, name: string): void
  slots: {
    inject(name: keyof SlotProps, register: () => Dispose): void
    register<K extends keyof SlotProps>(slot: Slot<K>, component: ComponentType<SlotProps[K]>): Dispose
  }
}

const stringCodec = {
  mode: 'strict',
  typeSymbol: 'dsh-nextcue#String',
  create: () => ({
    parse(value: unknown) {
      if (typeof value !== 'string') throw new Error('expected string')
      return value
    },
  }),
  jsonSchema: { type: 'string' },
}
const jsonCodec = {
  mode: 'strict',
  typeSymbol: 'dsh-nextcue#SuggestionResult',
  create: () => ({ parse: (value: unknown) => value }),
  jsonSchema: {},
}

const waitCodec = {
  mode: 'strict',
  typeSymbol: 'dsh-nextcue#WaitForCompletion',
  create: () => ({
    parse(value: unknown) {
      if (value !== undefined && typeof value !== 'boolean') throw new Error('expected boolean')
      return value
    },
  }),
  jsonSchema: { type: 'boolean' },
}

function parameter(name: string, codec: typeof stringCodec | typeof jsonCodec | typeof waitCodec) {
  return { name, wire: name, source: 'json', codec }
}

// Harness checks JS argument count before omitting undefined wire fields.
// Even an optional host argument needs a slot in the mounted descriptor.
type RpcParameters<T extends unknown[]> = {
  [I in keyof T]-?: ReturnType<typeof parameter> & (undefined extends T[I] ? { acceptsUndefined: true } : {})
}
const parameters = {
  start: [parameter('sessionId', stringCodec), parameter('memory', jsonCodec), parameter('options', jsonCodec)],
  poll: [parameter('sessionId', stringCodec), parameter('requestId', stringCodec),
    { ...parameter('waitForCompletion', waitCodec), acceptsUndefined: true }],
  cancel: [parameter('sessionId', stringCodec), parameter('requestId', stringCodec)],
} satisfies { [K in keyof SuggestionRpc]: RpcParameters<Parameters<SuggestionRpc[K]>> }

const methods = ['start', 'poll', 'cancel'] as const satisfies readonly (keyof SuggestionRpc)[]
const contribution = {
  package: 'dsh-nextcue',
  descriptors: methods.map(method => ({
    id: 'dsh-nextcue#nextCueSuggestions/' + method,
    service: 'nextCueSuggestions',
    namespace: 'nextCueSuggestions',
    method,
    invocation: { kind: 'direct' },
    parameters: parameters[method],
    result: jsonCodec,
  })),
}

// $mount has installed the namespace by the time it resolves. Probe only then:
// newer Cordis normalizes both spellings, so two watchers would bind twice.
function remoteKey(ctx: ClientContext): RemoteKey {
  try {
    if (ctx.get?.('remote:nextCueSuggestions')) return 'remote:nextCueSuggestions'
  } catch { /* Older contexts may reject unknown service keys. */ }
  return 'remote.nextCueSuggestions'
}

function mountRemote(ctx: ClientContext): Dispose {
  let disposed = false
  let watcher: RemoteWatcher
  const disconnect = () => {
    clearPrompts()
    for (const id of modelCues.keys()) clearModelCue(id)
    clearAllManual()
    setModelRpc(null)
  }
  void (async () => {
    try {
      await ctx.remote.$mount(contribution)
      if (disposed) return
      watcher = ctx.inject([remoteKey(ctx)], scope => {
        if (disposed) return () => {}
        const rpc = scope.remote.nextCueSuggestions ?? null
        if (rpc !== modelRpc && modelRpc !== null) disconnect()
        setModelRpc(rpc)
        return () => {
          if (modelRpc === rpc) disconnect()
        }
      })
    } catch {
      if (!disposed) disconnect()
    }
  })()
  return () => {
    disposed = true
    clearExamples()
    disconnect()
    if (typeof watcher === 'function') watcher()
    else watcher?.dispose()
  }
}

function mountStyles(): Dispose {
  const style = document.createElement('style')
  style.setAttribute('data-dsh-nextcue-style', '')
  style.textContent = '[data-composer-card][data-dsh-nextcue-host] [data-composer-placeholder]{opacity:0!important;}' + PICKER_CSS + SETTINGS_CSS + TRACE_CSS
  document.head.append(style)
  return () => style.remove()
}

export default {
  name: 'dsh-nextcue',
  inject: ['slots', 'locale', 'remote'],
  apply(ctx: ClientContext) {
    ctx.effect(() => ctx.locale.register(NS, dictionaries), 'dsh-nextcue: dictionaries')
    ctx.effect(() => mountSettingsSync(resetRecordState, () => {
      // Withdraw old drafts synchronously, even if a key handler runs before
      // the next render. Let cancelled calls settle for usage accounting.
      for (const id of modelCues.keys()) clearModelCue(id)
      clearAllManual()
    }), 'dsh-nextcue: storage synchronization')
    ctx.effect(() => mountArchive(resetRecordState, forgetPrompt), 'dsh-nextcue: local history')
    ctx.effect(() => mountRemote(ctx), 'dsh-nextcue: suggestion remote')
    ctx.effect(mountStyles, 'dsh-nextcue: placeholder handoff')
    ctx.effect(() => mountTrace(ctx), 'dsh-nextcue: session trace')

    function register<K extends keyof SlotProps>(slot: Slot<K>, component: ComponentType<SlotProps[K]>) {
      ctx.slots.inject(slot.name, () => ctx.slots.register(slot, component))
    }
    register({ name: 'conversation.input.overlay', id: 'dsh-nextcue-ghost', order: 20, locale: NS }, NextCueGhost)
    register({ name: 'conversation.input.right', id: 'dsh-nextcue-trigger', order: -10, locale: NS }, NextCueTrigger)
    register({ name: 'conversation.input.overlay', id: 'dsh-nextcue-picker', order: 25, locale: NS }, NextCuePicker)
    register({ name: 'conversation.composer.dock', id: 'dsh-nextcue-hint', order: 50, locale: NS }, NextCueHint)
    register({ name: 'settings.section', id: 'nextcue', order: 30, label: PLUGIN_NAME, locale: NS }, NextCueSettings)
    register({ name: 'settings.section.icon', id: 'nextcue' }, NextCueSettingsIcon)
  },
}
