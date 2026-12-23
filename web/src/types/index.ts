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
  | 'toml' | 'json' | 'sln' | 'vcxproj' | 'html' | 'xml' | 'gerber.zip' | 'xlsx' | 'other'

/** Folder or file of the published tree. */
export interface FileNode {
  id: string
  name: string
  /** Title chosen in `portal.yaml`, only for sections. Use `nodeTitle` to display it. */
  title?: Localized
  description?: Localized
  type: FileNodeType
  /** Location of the encrypted file. Absent for folders. */
  path?: string
  /** Size of the original file, in bytes. */
  size?: number
  children?: FileNode[]
  lang?: Language
  /** True below a folder named `old`: superseded documents, shown in grey. */
  isOld?: boolean
}

/** Content of the decrypted manifest (`files.json.age`). */
export interface FileTree {
  version: number
  /** ISO 8601 date of the publication. */
  generated: string
  tree: FileNode[]
  /** Encrypted location of each chunk of the symbol index, by virtual name. */
  codeIndexes?: Record<string, string>
}

/** Identity of the reader. It must never be written to disk nor sent anywhere. */
export interface AuthSession {
  username: string
  /** AGE identity, starting with `AGE-SECRET-KEY-1`. */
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
