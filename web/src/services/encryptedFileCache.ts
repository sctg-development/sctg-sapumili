// Copyright (c) 2025-2026 Ronan LE MEILLAT, SCTG Development
// Licensed under the SCTG Development Non-Commercial License v2.0 (see LICENSE.md).
/** IndexedDB database name used for encrypted file caching. */
const DB_NAME = 'sapumili-encrypted-cache'
/** IndexedDB schema version. */
const DB_VERSION = 1
/** Object store name for encrypted file records. */
const STORE_NAME = 'encrypted-files'
/** Maximum cache budget for encrypted payloads (300 MiB). */
const CACHE_LIMIT_BYTES = 300 * 1024 * 1024
/** Required free headroom when checking global origin quota (10 MiB). */
const STORAGE_HEADROOM_BYTES = 10 * 1024 * 1024

/** What is stored for each file. The content is always the encrypted one. */
interface EncryptedCacheRecord {
  url: string
  data: ArrayBuffer
  size: number
  // Renewed at each reading, to know which files to remove first.
  lastAccessedAt: number
}

/** Figures shown to the reader about the cache. */
export interface EncryptedCacheStats {
  entries: number
  sizeBytes: number
  limitBytes: number
}

// One connection for the whole page: opening a database is slow.
let dbPromise: Promise<IDBDatabase> | null = null
// Some browsers ask the user: the question must not come back at each file.
let persistAttempted = false

/** Gives a real error: IndexedDB reports `null` when a transaction is simply aborted. */
function toError(error: DOMException | null): Error {
  return error ?? new Error('IndexedDB operation aborted')
}

/** Wraps an IndexedDB request in a promise. */
function waitRequest<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(toError(request.error))
  })
}

/** Resolves when a transaction completes or rejects if it aborts/fails. */
function waitTransaction(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve()
    transaction.onabort = () => reject(toError(transaction.error))
    transaction.onerror = () => reject(toError(transaction.error))
  })
}

/** Opens (or reuses) the IndexedDB database used by the encrypted file cache. */
function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise

  dbPromise = new Promise((resolve, reject) => {
    // Private windows of some browsers have no database at all.
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is not available in this environment'))
      return
    }

    const request = indexedDB.open(DB_NAME, DB_VERSION)

    // Only called at the first visit, or when DB_VERSION increases.
    request.onupgradeneeded = () => {
      const db = request.result
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: 'url' })
        store.createIndex('lastAccessedAt', 'lastAccessedAt', { unique: false })
      }
    }

    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(toError(request.error))
  })

  return dbPromise
}

/** Best-effort request for persistent storage to reduce eviction risk under storage pressure. */
async function requestPersistentStorageOnce(): Promise<void> {
  if (persistAttempted) return
  persistAttempted = true

  try {
    if (typeof navigator === 'undefined' || !navigator.storage?.persist) return
    await navigator.storage.persist()
  } catch {
    // Best effort only: cache must continue to work if persist is denied or unsupported.
  }
}

/**
 * Checks whether the origin appears to have enough global free space for a new cache write.
 * Uses StorageManager estimates as a conservative guardrail.
 */
async function hasEnoughGlobalHeadroom(incomingBytes: number): Promise<boolean> {
  try {
    if (typeof navigator === 'undefined' || !navigator.storage?.estimate) return true
    const estimate = await navigator.storage.estimate()
    // Without figures, try anyway: a failed write is harmless.
    if (typeof estimate.quota !== 'number' || typeof estimate.usage !== 'number') return true
    return estimate.quota - estimate.usage > incomingBytes + STORAGE_HEADROOM_BYTES
  } catch {
    return true
  }
}

/** Recovers all records in the cache store. */
function getAllRecords(store: IDBObjectStore): Promise<EncryptedCacheRecord[]> {
  return waitRequest(store.getAll() as IDBRequest<EncryptedCacheRecord[]>)
}

/**
 * Persists encrypted payloads in IndexedDB and evicts least-recently-used entries
 * to stay under a fixed cache budget.
 */
export const encryptedFileCache = {
  /**
   * Reads encrypted bytes from the persistent cache.
   * @param url - Canonical encrypted file URL.
   * @returns Encrypted bytes, or `null` if not found/unavailable.
   */
  async get(url: string): Promise<Uint8Array | null> {
    try {
      const db = await openDb()
      // Writable, although it is a reading, because the date of last use is updated.
      const tx = db.transaction(STORE_NAME, 'readwrite')
      const store = tx.objectStore(STORE_NAME)
      const record = await waitRequest(store.get(url) as IDBRequest<EncryptedCacheRecord | undefined>)

      if (!record) {
        await waitTransaction(tx)
        return null
      }

      const now = Date.now()
      record.lastAccessedAt = now
      store.put(record)
      await waitTransaction(tx)
      return new Uint8Array(record.data)
    } catch {
      return null
    }
  },

  /**
   * Writes encrypted bytes to persistent cache.
   * Evicts least-recently-used entries when needed.
   * @param url - Canonical encrypted file URL.
   * @param bytes - Encrypted payload to persist.
   */
  async set(url: string, bytes: Uint8Array): Promise<void> {
    try {
      // Such a file would evict all the others, then still not fit.
      if (bytes.byteLength > CACHE_LIMIT_BYTES) return
      if (!(await hasEnoughGlobalHeadroom(bytes.byteLength))) return

      await requestPersistentStorageOnce()

      const db = await openDb()
      const tx = db.transaction(STORE_NAME, 'readwrite')
      const store = tx.objectStore(STORE_NAME)

      const now = Date.now()
      // Read and write in the same transaction: another tab cannot change the total meanwhile.
      const all = await getAllRecords(store)
      const existing = all.find((record) => record.url === url)

      let total = all.reduce((sum, record) => sum + record.size, 0)
      // Its old size must not count twice, since it is about to be replaced.
      if (existing) total -= existing.size

      const candidates = all
        .filter((record) => record.url !== url)
        .sort((a, b) => a.lastAccessedAt - b.lastAccessedAt)

      let idx = 0
      // Remove the files unused for the longest time, and no more than needed.
      while (total + bytes.byteLength > CACHE_LIMIT_BYTES && idx < candidates.length) {
        const victim = candidates[idx]
        store.delete(victim.url)
        total -= victim.size
        idx += 1
      }

      const record: EncryptedCacheRecord = {
        url,
        // Copied: `bytes` may be a view on a much larger buffer.
        data: new Uint8Array(bytes).buffer,
        size: bytes.byteLength,
        lastAccessedAt: now,
      }
      store.put(record)

      await waitTransaction(tx)
    } catch {
      // Best effort only: app behavior must not depend on persistence success.
    }
  },

  /**
   * Clears all entries from the encrypted file cache.
   */
  async clear(): Promise<void> {
    try {
      const db = await openDb()
      const tx = db.transaction(STORE_NAME, 'readwrite')
      tx.objectStore(STORE_NAME).clear()
      await waitTransaction(tx)
    } catch {
      // Best effort only.
    }
  },

  /**
   * Returns the figures of the cache, or zeros when it cannot be used.
   */
  async getStats(): Promise<EncryptedCacheStats> {
    let entries = 0
    let sizeBytes = 0

    try {
      const db = await openDb()
      const tx = db.transaction(STORE_NAME, 'readonly')
      const store = tx.objectStore(STORE_NAME)
      const all = await getAllRecords(store)
      await waitTransaction(tx)
      entries = all.length
      sizeBytes = all.reduce((sum, record) => sum + record.size, 0)
    } catch {
      // Keep zeroed cache metrics on failure.
    }

    // The limit is given with the figures, so that the page does not need to know it.
    return {
      entries,
      sizeBytes,
      limitBytes: CACHE_LIMIT_BYTES,
    }
  },
}
