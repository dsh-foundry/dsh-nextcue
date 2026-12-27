/** The subset of the Harness plugin context used by dsh-nextcue. Host APIs stay external. */
import type { NextCue, StartOptions, StartResult, SuggestionApi, TokenUsage, Trigger } from '../types.js'
import type { Dialogue } from './history.js'
import type { nextCueProjectionDefinition } from './projection.js'
import type { NextCueState } from './state.js'

interface Route {
  provider: string
  model: string
}

interface Session {
  id: string
  header?: { origin?: string, delegationDepth?: number }
  requestContext?(): Route | undefined
  requestHeader?(): { config?: Route } | undefined
  deriveMessages?(): unknown
}

export interface Agent {
  session: Session
  model?: { current?(): Readonly<Route> | undefined }
}

export interface ProjectionHandle {
  stateOf(session: Session): NextCueState | null | undefined
}

interface ModelInfo {
  reasoning?: { efforts?: { id: string }[] }
}

interface Controls {
  maxTokens: number
  temperature: number
  reasoningEffort?: string
}

type CallConfig = Route & Controls

export interface ModelMessage {
  role: Dialogue['role'] | 'system'
  content: { type: 'text', text: string }[]
}

interface StreamOptions extends CallConfig {
  messages: ModelMessage[]
  tools: []
  sessionId: string
  purpose: 'nextcue-suggestion'
  signal: AbortSignal
}

interface StreamChunk {
  type: string
  text?: unknown
  reason?: { kind: string }
  usage?: Partial<Record<keyof TokenUsage, unknown>>
}

interface ModelStream {
  stream(options: StreamOptions): AsyncIterable<StreamChunk>
}

interface PreparedCall extends ModelStream {
  config: CallConfig
}

interface Llm extends ModelStream {
  prepareCall?(config: CallConfig, signal: AbortSignal, configure: (controls: Controls, info: ModelInfo) => Controls): Promise<PreparedCall>
  resolveModelInfo?(provider: string, model: string, signal: AbortSignal): Promise<ModelInfo>
}

export interface ServiceContext {
  get(key: 'agents'): { get(id: string): Agent | undefined } | undefined
  get(key: 'llm'): Llm | undefined
  get(key: 'sessionController'): { resolveAgent(id: string): Promise<{ agent?: Agent } | undefined> } | undefined
}

export interface HostContext extends ServiceContext {
  sessionProjections: {
    register(definition: typeof nextCueProjectionDefinition): ProjectionHandle | Promise<ProjectionHandle>
  }
  provide(key: 'nextCueSuggestions', service: SuggestionService): void
}

export interface SuggestionMethods extends SuggestionApi {
  // Older local callers can omit options. Always validate incoming memory.
  start(sessionId: string, memory?: unknown, options?: StartOptions): Promise<StartResult>
  suggest(sessionId: string, memory?: unknown): Promise<{ turn: number, suggestions: NextCue[] } | null>
}

export interface SuggestionService extends SuggestionMethods {
  typertRemote: { service: SuggestionService, serviceKey: 'nextCueSuggestions', namespace: 'nextCueSuggestions' }
}

function supportsOff(modelInfo: ModelInfo) {
  return Array.isArray(modelInfo?.reasoning?.efforts)
    && modelInfo.reasoning.efforts.some(effort => effort?.id === 'off')
}

/** Select lightweight controls on the exact route without changing the conversation. */
export async function auxiliaryCall(
  llm: Llm, route: Route, request: { trigger: Trigger, controller: AbortController },
): Promise<PreparedCall> {
  const config: CallConfig = {
    provider: route.provider,
    model: route.model,
    maxTokens: request.trigger === 'auto' ? 320 : 512,
    temperature: 0,
  }
  const signal = request.controller.signal
  if (typeof llm.prepareCall === 'function') {
    return llm.prepareCall(config, signal, (controls, info) => supportsOff(info)
      ? { ...controls, reasoningEffort: 'off' }
      : controls)
  }
  // Older hosts may expose capability resolution without a prepared-call
  // handle. If metadata is unavailable, keep the provider's own defaults.
  if (typeof llm.resolveModelInfo === 'function') {
    try {
      const info = await llm.resolveModelInfo(route.provider, route.model, signal)
      if (supportsOff(info)) config.reasoningEffort = 'off'
    } catch {
      signal.throwIfAborted()
    }
  }
  return { config, stream: options => llm.stream(options) }
}
