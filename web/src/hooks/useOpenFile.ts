// Copyright (c) 2025-2026 Ronan LE MEILLAT, SCTG Development
// Licensed under the SCTG Development Non-Commercial License v2.0 (see LICENSE.md).
import { useCallback, useRef, useState } from 'react'
import type { DecryptState, FileNode } from '../types'

/** Document displayed on the right of the page. */
export interface OpenFile {
  node: FileNode | null
  content: Uint8Array | null
  state: DecryptState
  error: string | null
}

const NOTHING: OpenFile = { node: null, content: null, state: 'idle', error: null }

/**
 * Opens one document at a time.
 *
 * Its state is separate from the other reads (symbol index, ZIP download): otherwise a
 * background read would briefly replace the displayed document by a loading message.
 *
 * @param read - Function returning the decrypted bytes of a file.
 * @returns The current document, with the functions to open and close one.
 */
export function useOpenFile(read: (path: string) => Promise<Uint8Array>) {
  const [file, setFile] = useState<OpenFile>(NOTHING)
  // Number of the last request. When the reader clicks on two files quickly, the first
  // one may arrive last: its result must then be ignored.
  const latest = useRef(0)

  const open = useCallback(async (node: FileNode) => {
    if (!node.path) return
    const request = ++latest.current
    setFile({ node, content: null, state: 'loading', error: null })
    let next: OpenFile
    try {
      next = { node, content: await read(node.path), state: 'success', error: null }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      next = { node, content: null, state: 'error', error: message }
    }
    if (request === latest.current) setFile(next)
  }, [read])

  const close = useCallback(() => {
    // Also cancels a pending request.
    latest.current += 1
    setFile(NOTHING)
  }, [])

  return { file, open, close }
}
