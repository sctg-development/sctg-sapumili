// Copyright (c) 2025-2026 Ronan LE MEILLAT, SCTG Development
// Licensed under the SCTG Development Non-Commercial License v2.0 (see LICENSE.md).
import { useCallback, useRef } from 'react'
import { useLibrary } from '../context/LibraryContext'
import { findSymbol, symbolPrefix, type CodeIndexChunk, type SymbolLocation } from '../lib/codeIndex'

/**
 * Finds the definitions of a symbol in the published index.
 *
 * @returns A function giving every known location of a symbol. It resolves to an empty
 *   array when the index is missing: navigation is a help, never a condition to read.
 */
export function useSymbolIndex(): (symbol: string) => Promise<SymbolLocation[]> {
  const { manifest, files } = useLibrary()
  const chunkPaths = manifest.tree?.codeIndexes
  const { read } = files
  // Parsed chunks, by encrypted path. Decrypted bytes are already cached by `read`, but
  // parsing a large chunk at each click would be noticeable.
  const parsed = useRef(new Map<string, CodeIndexChunk>())

  return useCallback(async (symbol: string) => {
    // No chunk means that no definition starts with these letters. Several chunks mean that
    // the sources belong to several groups, all open to this reader.
    const paths = chunkPaths?.[`index_${symbolPrefix(symbol)}.json`] ?? []
    const found = await Promise.all(paths.map(async (path) => {
      try {
        let chunk = parsed.current.get(path)
        if (!chunk) {
          chunk = JSON.parse(new TextDecoder().decode(await read(path))) as CodeIndexChunk
          parsed.current.set(path, chunk)
        }
        return findSymbol(chunk, symbol)
      } catch {
        return []
      }
    }))
    return found.flat()
  }, [chunkPaths, read])
}
