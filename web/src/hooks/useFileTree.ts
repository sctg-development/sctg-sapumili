// Copyright (c) 2025-2026 Ronan LE MEILLAT, SCTG Development
// Licensed under the SCTG Development Non-Commercial License v2.0 (see LICENSE.md).
import { useCallback, useEffect, useMemo, useState } from 'react'
import { mergeManifests } from '../lib/library'
import { ageDecrypt, fetchBytes, isWrongKey } from '../services/ageDecrypt'
import type { FileTree, Manifest } from '../types'

/** Public list written by `rencrypt encrypt`. It leads to everything else. */
const PUBLIC_LIST = 'files.json'

/** Format understood by this viewer. */
const SUPPORTED_VERSION = 2

/** Result of {@link useFileTree}. */
export interface FileTreeState {
  /** Documents that this reader can open. Public ones stay visible in all cases. */
  tree: FileTree | null
  loading: boolean
  /** Technical message when the lists cannot be read. */
  error: string | null
  /** True when the key opens no part of this site. */
  wrongKey: boolean
  /** True when the site has parts that need a key. */
  hasPrivatePart: boolean
  reload: () => void
}

/** Outcome of one download, tagged with the request it answers. */
interface Outcome<T> {
  request: string
  value: T | null
  error: string | null
}

/** Parses a list and refuses the formats that would be shown wrongly. */
function parseList(bytes: Uint8Array): Manifest {
  const list = JSON.parse(new TextDecoder().decode(bytes)) as Manifest
  if (list.version !== SUPPORTED_VERSION) throw new Error(`Unsupported list version ${list.version}`)
  return list
}

/**
 * Runs a download again each time its request changes.
 *
 * The state is derived from the tag of the request rather than stored in a `loading`
 * variable: a result that answers an older request can then never be displayed.
 *
 * @param request - Identifies the download, or `null` when there is nothing to do.
 * @param run - Stable function doing the work.
 */
function useDownload<T>(request: string | null, run: () => Promise<T>) {
  const [outcome, setOutcome] = useState<Outcome<T> | null>(null)
  useEffect(() => {
    if (request === null) return
    let cancelled = false
    const finish = (value: T | null, error: string | null) => {
      if (!cancelled) setOutcome({ request, value, error })
    }
    run().then(
      (value) => finish(value, null),
      (error: unknown) => finish(null, error instanceof Error ? error.message : String(error))
    )
    return () => { cancelled = true }
  }, [request, run])
  const current = outcome?.request === request ? outcome : null
  return { value: current?.value ?? null, error: current?.error ?? null, loading: request !== null && !current }
}

/**
 * Downloads the list of public documents, then those that the key can open.
 *
 * The site does not say which list belongs to which group, so each one is tried.
 *
 * @param privateKey - Identity of the reader, or `null` before the sign-in.
 */
export function useFileTree(privateKey: string | null): FileTreeState {
  const [revision, setRevision] = useState(0)

  const loadPublic = useCallback(() => fetchBytes(PUBLIC_LIST, 'no-cache').then(parseList), [])
  const open = useDownload(String(revision), loadPublic)
  const library = open.value

  const loadPrivate = useCallback(async () => {
    const lists = await Promise.all((library?.groups ?? []).map(async (path) => {
      const bytes = await fetchBytes(path)
      try {
        return parseList(await ageDecrypt(bytes, privateKey ?? ''))
      } catch (error) {
        // The list of another group. Any other problem must be reported.
        if (isWrongKey(error)) return null
        throw error
      }
    }))
    return lists.filter((list) => list !== null)
  }, [library, privateKey])
  // A site without private part ignores the key.
  const wanted = library?.groups?.length && privateKey !== null
  const locked = useDownload(wanted ? `${revision}:${library.generated}:${privateKey}` : null, loadPrivate)

  const reload = useCallback(() => setRevision((value) => value + 1), [])
  const lists = locked.value
  const tree = useMemo(() => (library ? mergeManifests([library, ...(lists ?? [])]) : null), [library, lists])

  return useMemo(() => ({
    tree,
    loading: open.loading || locked.loading,
    error: open.error ?? locked.error,
    wrongKey: lists?.length === 0,
    hasPrivatePart: Boolean(library?.groups?.length),
    reload,
  }), [tree, open.loading, open.error, locked.loading, locked.error, lists, library, reload])
}
