// Copyright (c) 2025-2026 Ronan LE MEILLAT, SCTG Development
// Licensed under the SCTG Development Non-Commercial License v2.0 (see LICENSE.md).
/** Decides when the language model of the search is downloaded, and shows its progress. */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import model from 'virtual:search-model'
import { downloadModel, modelSize, removeModel, sparesData, storedSize } from '../lib/searchModel'
import { useLibrary } from './LibraryContext'

/**
 * State of the model.
 *
 * - `none`: no document was published for it, or the browser is too old;
 * - `waiting`: the connection is slow or limited, so the reader must ask for the download;
 * - `paused`: the reader stopped it, now or during an earlier visit;
 * - `failed`: the connection was lost, or the disk is full.
 */
export type ModelState = 'none' | 'waiting' | 'downloading' | 'paused' | 'failed' | 'ready'

/** State and actions, shared by the bar at the bottom of the site and by the search page. */
interface SearchModelControl {
  state: ModelState
  /** Bytes already on the disk of the reader, and total. */
  bytes: number
  total: number
  /** Starts or continues, at the request of the reader. */
  start: () => void
  pause: () => void
  /** Frees the disk, and does not download the model again without a request. */
  remove: () => void
}

/** `localStorage` key telling that the reader does not want the model for now. */
const REFUSED_KEY = 'sapumili_search_model_refused'
/** Lets the page and the first document use the whole connection, in milliseconds. */
const DELAY = 3000
const TOTAL = modelSize(model)

const SearchModelContext = createContext<SearchModelControl | null>(null)

/** Downloads the model in the background, whatever the page shown. */
export function SearchModelProvider({ children }: { children: ReactNode }) {
  const { manifest } = useLibrary()
  // A visitor without a key may have nothing to search: 50 MB would then be wasted. The browser
  // only offers this store on a secure connection.
  const needed = (manifest.tree?.vectors.length ?? 0) > 0 && 'caches' in window && 'DecompressionStream' in window
  const [state, setState] = useState<Exclude<ModelState, 'none'>>('waiting')
  const [bytes, setBytes] = useState(0)
  const download = useRef<AbortController | null>(null)

  const run = useCallback(async (wanted: boolean) => {
    // Two downloads at the same time would write the same fragments.
    download.current?.abort()
    const control = new AbortController()
    download.current = control
    const { signal } = control
    setState('downloading')
    try {
      const complete = await downloadModel(model, { signal, wanted, onProgress: setBytes })
      if (!signal.aborted) setState(complete ? 'ready' : 'waiting')
    } catch {
      // A pause is an interruption too, but its state is already set.
      if (!signal.aborted) setState('failed')
    }
  }, [])

  useEffect(() => {
    if (!needed) return
    let timer: number | undefined
    let cancelled = false
    void storedSize(model).then((stored) => {
      if (cancelled) return
      setBytes(stored)
      if (stored === TOTAL) setState('ready')
      else if (localStorage.getItem(REFUSED_KEY)) setState(stored > 0 ? 'paused' : 'waiting')
      else if (!sparesData()) timer = window.setTimeout(() => void run(false), DELAY)
    // Private windows of some browsers refuse this store.
    }).catch(() => { if (!cancelled) setState('failed') })
    return () => {
      cancelled = true
      window.clearTimeout(timer)
      download.current?.abort()
    }
  }, [needed, run])

  const start = useCallback(() => {
    localStorage.removeItem(REFUSED_KEY)
    void run(true)
  }, [run])

  const pause = useCallback(() => {
    localStorage.setItem(REFUSED_KEY, '1')
    download.current?.abort()
    setState('paused')
  }, [])

  const remove = useCallback(() => {
    localStorage.setItem(REFUSED_KEY, '1')
    download.current?.abort()
    void removeModel().then(() => {
      setBytes(0)
      setState('waiting')
    })
  }, [])

  const value = useMemo(
    () => ({ state: needed ? state : 'none' as const, bytes, total: TOTAL, start, pause, remove }),
    [needed, state, bytes, start, pause, remove]
  )
  return <SearchModelContext.Provider value={value}>{children}</SearchModelContext.Provider>
}

/**
 * Gives access to the state of the model.
 *
 * @throws Error when used outside {@link SearchModelProvider}.
 */
export function useSearchModel(): SearchModelControl {
  const context = useContext(SearchModelContext)
  if (!context) throw new Error('useSearchModel must be used inside <SearchModelProvider>')
  return context
}
