// Copyright (c) 2025-2026 Ronan LE MEILLAT, SCTG Development
// Licensed under the SCTG Development Non-Commercial License v2.0 (see LICENSE.md).
import { useEffect, useMemo, useRef, useState } from 'react'
import model from 'virtual:search-model'
import { useSearchModel } from '../context/SearchModelContext'
import { closestDocuments, readPassages, type PassageIndex } from '../lib/meaning'
import type { SearchResult } from '../lib/search'
import { openEmbedder, type Embedder } from '../services/embedding'
import { usePublishedIndexes } from './useSearchIndex'

/** Time without typing before the model works, in milliseconds. */
const PAUSE = 300
/** Suggestions are less and less relevant: a longer list would hide the good ones. */
const MAX_SUGGESTIONS = 10

/** Result of {@link useMeaningSearch}. */
export interface MeaningSearch {
  /** Documents close to the last query, the best one first. Empty until they are ready. */
  results: SearchResult[]
  /** True when the model or the vectors cannot be used. */
  failed: boolean
}

/**
 * Tells whether a query has a meaning for the model.
 *
 * A reference such as `010.300-01` has none: the model would suggest any other number.
 */
export function hasMeaning(query: string): boolean {
  return /\p{Alphabetic}{3}|[\u4e00-\u9fff]{2}/u.test(query)
}

/**
 * Searches by meaning, once the model is on the disk of the reader.
 *
 * The query stays in the browser, like for the search of words.
 *
 * @param query - Text typed by the reader.
 */
export function useMeaningSearch(query: string): MeaningSearch {
  const ready = useSearchModel().state === 'ready'
  // Downloaded only with the model, without which they are useless.
  const { indexes, failed: unreadable } = usePublishedIndexes<PassageIndex>('vectors', ready)
  const passages = useMemo(() => readPassages(indexes ?? [], model.id), [indexes])
  const embedder = useRef<Embedder | null>(null)
  const [answer, setAnswer] = useState<{ query: string; vector: Float32Array | null } | null>(null)

  useEffect(() => {
    if (!ready) return
    // Opened with the page: the first query then waits less.
    const opened = openEmbedder(model)
    embedder.current = opened
    return () => {
      // The memory is given back as soon as the reader opens a document.
      opened.close()
      embedder.current = null
      setAnswer(null)
    }
  }, [ready])

  // After the effect above, which opens the model: React runs them in this order.
  useEffect(() => {
    const opened = embedder.current
    if (!ready || !opened || !hasMeaning(query)) return
    let cancelled = false
    const finish = (vector: Float32Array | null) => { if (!cancelled) setAnswer({ query, vector }) }
    const timer = window.setTimeout(() => {
      opened.embed(query).then(finish, () => finish(null))
    }, PAUSE)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [ready, query])

  // Suggestions of a former query would look like answers to the new one.
  const vector = answer?.query === query ? answer.vector : null
  const results = useMemo(() => vector ? closestDocuments(passages, vector, MAX_SUGGESTIONS) : [], [passages, vector])
  return { results, failed: unreadable || (answer !== null && answer.vector === null) }
}
