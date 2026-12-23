// Copyright (c) 2025-2026 Ronan LE MEILLAT, SCTG Development
// Licensed under the SCTG Development Non-Commercial License v2.0 (see LICENSE.md).
/** Relations between documents: links of a page, sheets of a schematic. */
import type { FileNode } from '../types'

/**
 * Lists the documents with their path inside the section.
 *
 * @param nodes - Documents shown, folders included.
 * @param folder - Path of the parent folder; used by the recursion only.
 * @returns Each file by path, such as `boards/main.kicad_sch`.
 */
export function filesByPath(nodes: FileNode[], folder = ''): Map<string, FileNode> {
  return new Map(nodes.flatMap((node) => {
    const path = folder + node.name
    return node.type === 'folder' ? [...filesByPath(node.children ?? [], `${path}/`)] : [[path, node] as const]
  }))
}

/**
 * Finds the document that a relative link designates.
 *
 * @param files - Result of {@link filesByPath}.
 * @param from - Document containing the link.
 * @param link - Address as written by the author, such as `../plans/a.dxf`.
 * @returns The path and the document, or `undefined` for a web address, or for a document
 *   that this reader cannot see. The difference is not told on purpose.
 */
export function resolveLink(files: Map<string, FileNode>, from: FileNode, link: string): [string, FileNode] | undefined {
  // An address with a scheme (`https:`, `mailto:`) is never one of our documents.
  if (/^[a-z][a-z0-9+.-]*:/i.test(link) || link.startsWith('/')) return undefined
  const start = [...files].find(([, node]) => node.path === from.path)?.[0]
  if (start === undefined) return undefined
  const parts = start.split('/').slice(0, -1)
  let target: string
  try {
    // Markdown writes a space as `%20`. The part after `#` is a place in the document.
    target = decodeURIComponent(link.split('#')[0])
  } catch {
    return undefined
  }
  // Windows programs may write the other slash.
  for (const part of target.split(/[\\/]/)) {
    if (part === '..') parts.pop()
    else if (part !== '.' && part !== '') parts.push(part)
  }
  const path = parts.join('/')
  const node = files.get(path)
  return node && [path, node]
}

/**
 * Tells whether a KiCad file looks whole.
 *
 * KiCanvas shows an empty sheet for a file cut during a copy, which would look like an
 * empty design. The last parenthesis is the first thing that such a file loses.
 *
 * @param text - Content of a `.kicad_sch` or `.kicad_pcb` file.
 */
export function isWholeKicadFile(text: string): boolean {
  return /^\s*\(kicad_(sch|pcb)\s/.test(text) && text.trimEnd().endsWith(')')
}

/** Reference to another sheet, in the text of a KiCad schematic. The name changed in KiCad 7. */
const SHEET_REFERENCE = /\(property\s+"Sheet ?file"\s+"((?:[^"\\]|\\.)*)"/g

/**
 * Lists the sheets that a KiCad schematic includes.
 *
 * @param text - Content of a `.kicad_sch` file.
 * @returns File names, relative to this schematic, each of them once.
 */
export function sheetFiles(text: string): string[] {
  return [...new Set([...text.matchAll(SHEET_REFERENCE)].map((match) => match[1].replace(/\\(.)/g, '$1')))]
}
