// Copyright (c) 2025-2026 Ronan LE MEILLAT, SCTG Development
// Licensed under the SCTG Development Non-Commercial License v2.0 (see LICENSE.md).
/** Lookup of symbols in the index computed by `rencrypt` at publication time. */

/** Place where a symbol is defined. Field names are those of the Rust structure. */
export interface SymbolLocation {
  /** Name of the published file, without folder and extension. */
  file_hash: string
  original_path: string
  /** Counted from 1, as in the editor. */
  line: number
  column: number
  kind: string
}

/** Part of the index holding the symbols that share their first two letters. */
export interface CodeIndexChunk {
  symbols: Record<string, SymbolLocation[]>
}

/** Kinds that hold code, used by "go to implementation". */
export const IMPLEMENTATION_KINDS: ReadonlySet<string> = new Set([
  'function', 'method', 'class', 'struct', 'trait',
])

/**
 * Computes the name of the chunk that holds a symbol.
 *
 * It must give the same result as `symbol_prefix` in `rencrypt/src/code_index.rs`:
 * otherwise lookups find nothing, without any error message.
 *
 * @param symbol - Identifier under the cursor.
 * @returns Two lower-case characters, or `misc` for shorter names.
 */
export function symbolPrefix(symbol: string): string {
  const prefix = symbol.replace(/[^A-Za-z0-9_]/g, '').toLowerCase().slice(0, 2)
  return prefix.length === 2 ? prefix : 'misc'
}

/**
 * Finds the definitions of a symbol inside a chunk.
 *
 * @param chunk - Decrypted chunk.
 * @param symbol - Identifier to search for.
 * @returns Every known definition; overloads and homonyms are all kept. An exact
 *   match is preferred, then a match that ignores the case.
 */
export function findSymbol(chunk: CodeIndexChunk, symbol: string): SymbolLocation[] {
  // `Object.hasOwn` matters: a symbol may be named `constructor` or `toString`.
  if (Object.hasOwn(chunk.symbols, symbol)) return chunk.symbols[symbol]
  const wanted = symbol.toLowerCase()
  const key = Object.keys(chunk.symbols).find((name) => name.toLowerCase() === wanted)
  return key ? chunk.symbols[key] : []
}

/**
 * Extracts the name used by the symbol index from the path of a published file.
 *
 * @param path - Path such as `encrypted/<64 hexadecimal digits>.age`.
 * @returns The 64 digits, or `null` for any other path.
 */
export function hashFromPath(path: string | undefined): string | null {
  return path?.match(/^(?:encrypted|open)\/([a-f0-9]{64})\.(?:age|bin)$/)?.[1] ?? null
}
