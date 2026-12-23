// Copyright (c) 2025-2026 Ronan LE MEILLAT, SCTG Development
// Licensed under the SCTG Development Non-Commercial License v2.0 (see LICENSE.md).
import type { FileNodeType } from '../../types'

/**
 * Syntax colouring used for each text format.
 *
 * Only the light grammars of the editor are bundled, not its language servers, which
 * weigh several megabytes. JSON has no light grammar: JavaScript is a superset of it.
 */
const LANGUAGES: Partial<Record<FileNodeType, string>> = {
  cpp: 'cpp',
  h: 'cpp',
  ts: 'typescript',
  tsx: 'typescript',
  js: 'javascript',
  jsx: 'javascript',
  json: 'javascript',
  rs: 'rust',
  yaml: 'yaml',
  // INI is the closest grammar to TOML in the editor.
  toml: 'ini',
  html: 'html',
  xml: 'xml',
  vcxproj: 'xml',
  sln: 'plaintext',
  txt: 'plaintext',
}

/**
 * Returns the editor language of a file type.
 *
 * @param type - Type found in the manifest.
 * @returns The language, or `null` when the file is not a text to show in the editor.
 */
export function codeLanguage(type: FileNodeType): string | null {
  return LANGUAGES[type] ?? null
}
