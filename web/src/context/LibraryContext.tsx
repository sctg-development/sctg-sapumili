// Copyright (c) 2025-2026 Ronan LE MEILLAT, SCTG Development
// Licensed under the SCTG Development Non-Commercial License v2.0 (see LICENSE.md).
/** The published documents: their tree, and the means to read them. */
import { createContext, useContext, useMemo, type ReactNode } from 'react'
import { useAgeFiles, type AgeFiles } from '../hooks/useAgeFiles'
import { useFileTree, type FileTreeState } from '../hooks/useFileTree'
import { useAuth } from './AuthContext'

/** Tree and file access, gathered because almost every page needs both. */
interface Library {
  manifest: FileTreeState
  files: AgeFiles
}

/** Used before the lists arrive. A constant, so that it does not look like a change of keys. */
const NO_KEYS: ReadonlyMap<string, string> = new Map()

const LibraryContext = createContext<Library | null>(null)

/**
 * Loads the tree once for the whole application.
 *
 * It lives above the pages, so that moving from one section to another neither
 * downloads the manifest again nor loses the files already decrypted.
 */
export function LibraryProvider({ children }: { children: ReactNode }) {
  const { session } = useAuth()
  const manifest = useFileTree(session?.privateKey ?? null)
  const files = useAgeFiles(manifest.tree?.keys ?? NO_KEYS)
  const value = useMemo(() => ({ manifest, files }), [manifest, files])
  return <LibraryContext.Provider value={value}>{children}</LibraryContext.Provider>
}

/**
 * Gives access to the documents.
 *
 * @throws Error when used outside {@link LibraryProvider}.
 */
export function useLibrary(): Library {
  const context = useContext(LibraryContext)
  if (!context) throw new Error('useLibrary must be used inside <LibraryProvider>')
  return context
}
