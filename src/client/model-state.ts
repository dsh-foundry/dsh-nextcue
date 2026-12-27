import * as React from 'react'
import type { NextCue, SuggestionApi, Trigger } from '../types.js'

type RpcReply<T> = Promise<{ ok: true, value: T } | { ok: false, value?: never }>

export type SuggestionRpc = {
  [K in keyof SuggestionApi]: (...args: Parameters<SuggestionApi[K]>) => RpcReply<Awaited<ReturnType<SuggestionApi[K]>>>
}

export interface ModelRun {
  opportunityId: string
  trigger: Trigger
  requestId: string | null
  cancelled: boolean
  cancelSent?: boolean
  rpc: SuggestionRpc
  cached?: boolean
}

// Categorical UI feedback only. Never render model text or RPC errors as status.
export type ManualNotice = 'complete' | 'waiting' | 'withdrawn' | 'uncertain' | 'joined' | 'invalid'
  | 'timeout' | 'failed' | 'cancelled' | 'route' | 'provider' | 'session' | 'dialogue' | 'busy'

interface ModelResult {
  opportunityId: string
  trigger: Trigger
  cues: readonly NextCue[]
  done: boolean
  withholdAuto?: boolean
  invalidated?: boolean
  retryable?: boolean
  notice?: ManualNotice
  attemptId?: string
  startedAt?: number
  endedAt?: number | null
  delivery?: 'unknown' | 'live' | 'cached'
}

export const modelCues = new Map<string, ModelResult>()
export const modelInflight = new Map<string, ModelRun>()
export let modelRpc: SuggestionRpc | null = null
const modelListeners = new Set<() => void>()

function subscribe(listener: () => void) {
  modelListeners.add(listener)
  return () => { modelListeners.delete(listener) }
}

export function notifyModel() {
  for (const listener of modelListeners) listener()
}

export function setModelRpc(rpc: SuggestionRpc | null) {
  modelRpc = rpc
  notifyModel()
}

function modelStatus() {
  return modelRpc === null ? 'unavailable' : 'ready'
}

export function useModelStatus() {
  return React.useSyncExternalStore(subscribe, modelStatus, () => 'unavailable')
}

export function useModelResult(sessionId: string, opportunityId: string | null) {
  const snapshot = React.useCallback(() => {
    const value = modelCues.get(sessionId)
    return value?.opportunityId === opportunityId ? value : null
  }, [sessionId, opportunityId])
  return React.useSyncExternalStore(subscribe, snapshot, snapshot)
}

// A cleared ledger must stay cleared even if a superseded request is still
// waiting for its start or poll reply outside the current inflight map.
let revision = 0, lastReset = 0
const revoked = new Map<string,number>()

export function historyGeneration(sessionId:string) {
  return revoked.get(sessionId) ?? lastReset
}

export function invalidateModelHistory(sessionId?:string) {
  if (sessionId) {
    revoked.set(sessionId,++revision)
    clearModelCue(sessionId)
    modelInflight.delete(sessionId)
    return
  }
  lastReset=++revision
  revoked.clear()
  for (const [id, run] of modelInflight) cancelRun(id, run)
  modelInflight.clear()
  modelCues.clear()
  notifyModel()
}

// Local withdrawal can precede the start reply. Detach exactly once when
// the handle arrives, including on a mismatched or expired start response.
export function cancelRemote(sessionId: string, run: ModelRun) {
  if (run.requestId === null || run.cancelSent) return
  run.cancelSent = true
  try {
    void Promise.resolve(run.rpc.cancel?.(sessionId, run.requestId)).catch(() => {})
  } catch {
    // The remote may already have disconnected. Invalidate local state regardless.
  }
}

function cancelRun(sessionId: string, run: ModelRun) {
  run.cancelled = true
  cancelRemote(sessionId, run)
}

export function clearModelCue(sessionId: string) {
  const run = modelInflight.get(sessionId)
  if (run !== undefined) cancelRun(sessionId, run)
  if (modelCues.delete(sessionId)) notifyModel()
}
