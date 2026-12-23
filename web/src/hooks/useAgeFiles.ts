// Copyright (c) 2025-2026 Ronan LE MEILLAT, SCTG Development
// Licensed under the SCTG Development Non-Commercial License v2.0 (see LICENSE.md).
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ageDecrypt, fetchBytes } from '../services/ageDecrypt'
import { encryptedFileCache, type EncryptedCacheStats } from '../services/encryptedFileCache'

/** localStorage key telling whether encrypted files are kept between visits. */
const CACHE_ENABLED_KEY = 'sapumili_encrypted_cache'

const EMPTY_STATS: EncryptedCacheStats = {
  entries: 0, sizeBytes: 0, limitBytes: 0,
}

/** Folder of the documents that need no key, as named by `rencrypt`. */
const OPEN_FOLDER = 'open/'

/** Figures and actions shown in the cache panel. */
export interface CacheControl extends EncryptedCacheStats {
  enabled: boolean
  hits: number
  misses: number
  setEnabled: (enabled: boolean) => void
  clear: () => Promise<void>
  refresh: () => Promise<void>
}

/** Access to the files of the site, public or encrypted. */
export interface AgeFiles {
  /** Returns the original bytes of a file. Rejects when it cannot be read. */
  read: (path: string) => Promise<Uint8Array>
  cache: CacheControl
}

/**
 * Reads the files of the site through two caches.
 *
 * Public files are simply downloaded: the browser already keeps them.
 *
 * Decrypted files are only kept in memory, and dropped when the key changes. Encrypted
 * files can be kept on disk (IndexedDB) to make the next visits faster: without the
 * key, that copy is as useless as the one on the server.
 *
 * @param keys - Key of each encrypted file, found in the lists of the reader. The key of the
 *   reader itself only opens a keyring, never a document.
 */
export function useAgeFiles(keys: ReadonlyMap<string, string>): AgeFiles {
  const [enabled, setEnabledState] = useState(() => localStorage.getItem(CACHE_ENABLED_KEY) !== '0')
  const [stats, setStats] = useState(EMPTY_STATS)
  const [counters, setCounters] = useState({ hits: 0, misses: 0 })
  // Promises are cached, not results: two components asking for the same file at the
  // same time then share a single download.
  const memory = useRef(new Map<string, Promise<Uint8Array>>())

  const refresh = useCallback(async () => setStats(await encryptedFileCache.getStats()), [])

  useEffect(() => {
    let cancelled = false
    void encryptedFileCache.getStats().then((value) => { if (!cancelled) setStats(value) })
    return () => { cancelled = true }
  }, [])

  useEffect(() => {
    const cached = memory.current
    // Runs when the key changes or at sign-out: no decrypted document must outlive the
    // session that had the right to read it.
    return () => cached.clear()
  }, [keys])

  const load = useCallback(async (path: string, key: string): Promise<Uint8Array> => {
    const stored = enabled ? await encryptedFileCache.get(path) : null
    if (stored) {
      try {
        const plain = await ageDecrypt(stored, key)
        setCounters(({ hits, misses }) => ({ hits: hits + 1, misses }))
        return plain
      } catch {
        // The copy was encrypted for older keys: the site was published again since.
        // Continue with a download, as if there were no copy.
      }
    }
    const encrypted = await fetchBytes(path)
    // Decrypt before storing, so that an error page or a truncated download is never
    // kept in the persistent cache.
    const plain = await ageDecrypt(encrypted, key)
    if (enabled) {
      setCounters(({ hits, misses }) => ({ hits, misses: misses + 1 }))
      await encryptedFileCache.set(path, encrypted)
      void refresh()
    }
    return plain
  }, [enabled, refresh])

  const read = useCallback((path: string): Promise<Uint8Array> => {
    const known = memory.current.get(path)
    if (known) return known
    let pending: Promise<Uint8Array>
    if (path.startsWith(OPEN_FOLDER)) pending = fetchBytes(path)
    else {
      const key = keys.get(path)
      // Before the sign-in, or an address that comes from another reader.
      if (key === undefined) return Promise.reject(new Error('Not signed in'))
      pending = load(path, key)
    }
    memory.current.set(path, pending)
    // Forget failures, so that the reader can try again after a network problem.
    pending.catch(() => memory.current.delete(path))
    return pending
  }, [load, keys])

  const setEnabled = useCallback((value: boolean) => {
    localStorage.setItem(CACHE_ENABLED_KEY, value ? '1' : '0')
    setEnabledState(value)
  }, [])

  const clear = useCallback(async () => {
    await encryptedFileCache.clear()
    await refresh()
  }, [refresh])

  return useMemo(
    () => ({ read, cache: { ...stats, ...counters, enabled, setEnabled, clear, refresh } }),
    [read, stats, counters, enabled, setEnabled, clear, refresh]
  )
}
