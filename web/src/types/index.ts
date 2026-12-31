// Copyright (c) 2025-2026 Ronan LE MEILLAT, SCTG Development
// Licensed under the SCTG Development Non-Commercial License v2.0 (see LICENSE.md).
/** Types shared by the viewer. They mirror the manifest written by `rencrypt`. */

import type { Localized } from '../lib/portal'

/**
 * Kind of a manifest node.
 *
 * The strings are produced by `FileKind::as_manifest_type` in the Rust tool: a new
 * type must be added on both sides, otherwise the file is shown as "other".
 */
export type FileNodeType =
  | 'folder' | 'dxf' | 'pdf' | 'cpp' | 'h' | 'ts' | 'tsx' | 'js' | 'jsx' | 'rs' | 'yaml'
  | 'toml' | 'json' | 'sln' | 'vcxproj' | 'html' | 'xml' | 'gerber.zip' | 'xlsx' | 'fcstd'
  | 'kicad_sch' | 'kicad_pcb' | 'md' | 'txt' | 'png' | 'jpg' | 'svg' | 'webp' | 'other'

/** Folder or file of the published tree. */
export interface FileNode {
  id: string
  name: string
  /** Title chosen in `portal.yaml`, only for sections. Use `nodeTitle` to display it. */
  title?: Localized
  description?: Localized
  type: FileNodeType
  /** Published location: `open/…` needs no key, `encrypted/…` does. Absent for folders. */
  path?: string
  /** Size of the original file, in bytes. */
  size?: number
  children?: FileNode[]
  lang?: Language
  /** True below a folder named `old`: superseded documents, shown in grey. */
  isOld?: boolean
}

/** One published list: `files.json`, or the decrypted list of a group. */
export interface Manifest {
  version: number
  /** ISO 8601 date of the publication. */
  generated: string
  tree: FileNode[]
  /** Location of each chunk of the symbol index, by virtual name. */
  codeIndexes?: Record<string, string>
  /** Location of the index of the words, see `lib/search.ts`. */
  search?: string
  /** Location of the vectors of the passages, see `lib/meaning.ts`. */
  vectors?: string
  /** Files that give the keys of the groups to the readers. Only in the public list. */
  keyrings?: string[]
  /** Rank of the sections that this group can see. Only in the lists of the groups. */
  sectionOrder?: Record<string, number>
  /** True when the documents of this list must not be sent to an AI service. */
  aiDenied?: boolean
}

/** Decrypted keyring: what the readers who share the same rights can open. */
export interface Keyring {
  /** Key of each group, and path of its encrypted list. */
  groups: { key: string; list: string }[]
}

/** Decrypted list of a group, with the key that opens all its files. */
export interface GroupList extends Manifest {
  key: string
}

/** Everything that the reader can open, gathered from one or more lists. */
export interface FileTree {
  tree: FileNode[]
  /** A chunk can exist in several lists, each with the symbols of its own files. */
  codeIndexes: Record<string, string[]>
  /** Indexes of the words, one per list. */
  search: string[]
  /** Vectors of the passages, one file per list that has some. */
  vectors: string[]
  /** Key of each encrypted file, by path. It must never be stored nor sent. */
  keys: ReadonlyMap<string, string>
  /** Paths of the documents that must not be sent to an AI service. */
  aiDenied: ReadonlySet<string>
}

/** Identity of the reader. It must never be written to disk nor sent anywhere. */
export interface AuthSession {
  username: string
  /** AGE identity, starting with `AGE-SECRET-KEY-PQ-1`. */
  privateKey: string
}

/** Progress of the document being opened. */
export type DecryptState = 'idle' | 'loading' | 'success' | 'error'

/** Languages available in the interface and recognized as folder names. */
export type Language = 'fr' | 'en' | 'zh'

/** Place to reveal in a source file after a jump from another file. */
export interface FocusLocation {
  path: string
  line: number
  column: number
}
