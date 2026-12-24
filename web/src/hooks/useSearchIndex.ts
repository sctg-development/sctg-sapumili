// Copyright (c) 2025-2026 Ronan LE MEILLAT, SCTG Development
// Licensed under the SCTG Development Non-Commercial License v2.0 (see LICENSE.md).
import { useEffect, useState } from 'react'
import { useLibrary } from '../context/LibraryContext'
import { parseIndex, type SearchIndex } from '../lib/search'

/** Result of {@link usePublishedIndexes}. */
export interface PublishedIndexes<Index> {
  /** Indexes open to this reader, or `null` until they are ready. */
  indexes: Index[] | null
  /** True when an index cannot be read. */
  failed: boolean
}

/**
 * Loads one kind of index, from all the lists of the reader.
 *
 * They are only downloaded by the search page: most visits are made to read one document, and
 * do not need them. They are decrypted in memory, like any document.
 *
 * @param kind - `search` for the words, `vectors` for the meaning.
 * @param enabled - False while the page has no use for them.
 */
export function usePublishedIndexes<Index>(kind: 'search' | 'vectors', enabled = true): PublishedIndexes<Index> {
  const { manifest, files } = useLibrary()
  const paths = enabled ? manifest.tree?.[kind] : undefined
  const { read } = files
  // Tagged with the list that they answer: after a sign-out, the indexes of the former reader
  // must not be used even once.
  const [loaded, setLoaded] = useState<{ paths: string[]; indexes: Index[] | null } | null>(null)

  useEffect(() => {
    if (!paths) return
    let cancelled = false
    const finish = (indexes: Index[] | null) => {
      if (!cancelled) setLoaded({ paths, indexes })
    }
    // All or nothing: a partial search would look like a complete one.
    Promise.all(paths.map(async (path) => parseIndex<Index>(await read(path))))
      .then(finish, () => finish(null))
    return () => {
      cancelled = true
      // Words of private documents must not stay in memory after the sign-out.
      setLoaded(null)
    }
  }, [paths, read])

  const current = loaded?.paths === paths ? loaded : null
  return { indexes: current?.indexes ?? null, failed: current !== null && current?.indexes === null }
}

/** Loads the indexes of the words. */
export function useSearchIndex(): PublishedIndexes<SearchIndex> {
  return usePublishedIndexes('search')
}
