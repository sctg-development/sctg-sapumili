// Copyright (c) 2025-2026 Ronan LE MEILLAT, SCTG Development
// Licensed under the SCTG Development Non-Commercial License v2.0 (see LICENSE.md).
import { useCallback, useEffect, useMemo, useState } from 'react'
import { ageDecrypt, fetchBytes } from '../services/ageDecrypt'
import type { FileTree } from '../types'

/** Manifest written by `rencrypt encrypt`. */
const MANIFEST_PATH = 'files.json.age'

/** Result of {@link useFileTree}. */
export interface FileTreeState {
  tree: FileTree | null
  loading: boolean
  error: string | null
  reload: () => void
}

/** Outcome of one download, tagged with the request it answers. */
interface Outcome {
  request: string
  tree: FileTree | null
  error: string | null
}

/**
 * Downloads and decrypts the list of documents.
 *
 * @param privateKey - Identity of the reader, or `null` before the sign-in.
 * @returns The tree, the loading state and a function to load it again.
 */
export function useFileTree(privateKey: string | null): FileTreeState {
  const [revision, setRevision] = useState(0)
  const [outcome, setOutcome] = useState<Outcome | null>(null)

  // The state is derived from this tag rather than stored in a `loading` variable: a
  // result that answers an older request can then never be displayed.
  const request = privateKey === null ? null : `${revision}:${privateKey}`

  useEffect(() => {
    if (privateKey === null || request === null) return
    let cancelled = false
    const finish = (tree: FileTree | null, error: string | null) => {
      if (!cancelled) setOutcome({ request, tree, error })
    }
    fetchBytes(MANIFEST_PATH)
      .then((bytes) => ageDecrypt(bytes, privateKey))
      .then((bytes) => finish(JSON.parse(new TextDecoder().decode(bytes)) as FileTree, null))
      .catch((error: unknown) => finish(null, error instanceof Error ? error.message : String(error)))
    return () => { cancelled = true }
  }, [privateKey, request])

  const reload = useCallback(() => setRevision((value) => value + 1), [])

  return useMemo(() => {
    const current = outcome !== null && outcome.request === request ? outcome : null
    return {
      tree: current?.tree ?? null,
      error: current?.error ?? null,
      loading: request !== null && current === null,
      reload,
    }
  }, [outcome, request, reload])
}
