// The archive belongs to this Harness profile. Keep large request snapshots
// separate so opening a history list never reads the full prompt corpus.
export type ArchiveEntry = {
  id: string
  sessionId: string
  row: Record<string, unknown>
  example?: unknown
}

type EntryRecord = { entry: ArchiveEntry; sequence: number; bytes: number; promptBytes: number }
type Totals = { bytes: number; events: number; prompts: number }
type Guard = () => boolean
const empty = (): Totals => ({ bytes: 0, events: 0, prompts: 0 })
const EVENTS = 'events', PROMPTS = 'prompts', TOTALS = 'totals'
let connection: Promise<IDBDatabase> | undefined

function open() {
  if (connection) return connection
  const pending = new Promise<IDBDatabase>((resolve, reject) => {
    const request = window.indexedDB.open('dsh-nextcue.trace.v1', 1)
    let blocked = false
    request.onupgradeneeded = () => {
      const db = request.result
      // Primary keys [sessionId, sequence] sort by insertion within a session.
      // Ids are stable across retries and gate updates.
      db.createObjectStore(EVENTS).createIndex('id', 'entry.id', { unique: true })
      db.createObjectStore(PROMPTS).createIndex('id', 'id', { unique: true })
      db.createObjectStore(TOTALS)
    }
    request.onblocked = () => {
      blocked = true
      reject(new Error('Trace archive upgrade blocked'))
    }
    request.onerror = () => reject(request.error)
    request.onsuccess = () => {
      const db = request.result
      if (blocked) { db.close(); return }
      db.onclose = db.onversionchange = () => {
        if (connection === pending) connection = undefined
        db.close()
      }
      resolve(db)
    }
  })
  connection = pending
  pending.catch(() => { if (connection === pending) connection = undefined })
  return pending
}

function result<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

// Only await IDB requests inside work. A put may succeed and still be rolled
// back by another write or quota failure. Report success on commit only.
async function transact<T>(db: IDBDatabase, mode: IDBTransactionMode, work: (tx: IDBTransaction) => Promise<T>) {
  const tx = db.transaction([EVENTS, PROMPTS, TOTALS], mode)
  const done = new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve()
    tx.onabort = () => reject(tx.error ?? new Error('Trace archive write aborted'))
  })
  try {
    const [value] = await Promise.all([work(tx), done])
    return value
  } catch (error) {
    try { tx.abort() } catch { /* Already aborted. */ }
    throw error
  }
}

function sessionRange(sessionId: string) {
  return IDBKeyRange.bound([sessionId, 1], [sessionId, Number.MAX_SAFE_INTEGER])
}

function measure(value: unknown) {
  // Estimated payload size, excluding storage-engine indexes and compression.
  return new TextEncoder().encode(JSON.stringify(value)).byteLength
}

export async function readEntries(sessionId: string): Promise<ArchiveEntry[]> {
  return transact(await open(), 'readonly', async tx => {
    const rows: EntryRecord[] = await result(tx.objectStore(EVENTS).getAll(sessionRange(sessionId)))
    return rows.map(record => record.entry)
  })
}

export async function readPrompt(id: string): Promise<unknown> {
  return transact(await open(), 'readonly', async tx => {
    const record = await result(tx.objectStore(PROMPTS).index('id').get(id))
    return record?.body
  })
}

export async function archiveStats(sessionId?: string): Promise<Totals> {
  return transact(await open(), 'readonly', async tx => {
    const totals: Totals[] = await result(tx.objectStore(TOTALS).getAll(sessionId))
    return totals.reduce((sum, row) => ({
      bytes: sum.bytes + row.bytes,
      events: sum.events + row.events,
      prompts: sum.prompts + row.prompts,
    }), empty())
  })
}

export async function putEntry(entry: ArchiveEntry, prompt?: unknown, guard?: Guard): Promise<void> {
  const db = await open()
  if (guard && !guard()) return
  await transact(db, 'readwrite', async tx => {
    const { id, sessionId } = entry
    const events = tx.objectStore(EVENTS), totals = tx.objectStore(TOTALS)
    const prev: EntryRecord | undefined = await result(events.index('id').get(id))
    if (prev && prev.entry.sessionId !== sessionId) throw new Error('Trace id conflict')
    const stats: Totals = await result(totals.get(sessionId)) ?? empty()
    if (guard && !guard()) return
    const sequence = prev?.sequence ?? ++stats.events
    const key = [sessionId, sequence]
    const next = entry.example === undefined && prev?.entry.example !== undefined
      ? { ...entry, example: prev.entry.example } : entry
    const bytes = measure(next)
    let promptBytes = prev?.promptBytes ?? 0
    stats.bytes += bytes - (prev?.bytes ?? 0)
    if (prompt !== undefined) {
      if (!promptBytes) stats.prompts++
      stats.bytes -= promptBytes
      promptBytes = measure(prompt)
      stats.bytes += promptBytes
      tx.objectStore(PROMPTS).put({ id, body: prompt }, key)
    }
    events.put({ entry: next, sequence, bytes, promptBytes }, key)
    totals.put(stats, sessionId)
  })
}

export async function removePrompt(id: string, guard?: Guard): Promise<void> {
  const db = await open()
  if (guard && !guard()) return
  await transact(db, 'readwrite', async tx => {
    const events = tx.objectStore(EVENTS), totals = tx.objectStore(TOTALS)
    const record: EntryRecord | undefined = await result(events.index('id').get(id))
    if (!record?.promptBytes) return
    const { sessionId } = record.entry
    const stats: Totals = await result(totals.get(sessionId))
    const key = [sessionId, record.sequence]
    stats.bytes -= record.promptBytes
    stats.prompts--
    tx.objectStore(PROMPTS).delete(key)
    events.put({ ...record, promptBytes: 0 }, key)
    totals.put(stats, sessionId)
  })
}

export async function removeArchive(sessionId?: string): Promise<void> {
  await transact(await open(), 'readwrite', async tx => {
    for (const name of [EVENTS, PROMPTS, TOTALS]) {
      const store = tx.objectStore(name)
      if (sessionId === undefined) store.clear()
      else store.delete(name === TOTALS ? sessionId : sessionRange(sessionId))
    }
  })
}
