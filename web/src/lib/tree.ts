// Copyright (c) 2025-2026 Ronan LE MEILLAT, SCTG Development
// Licensed under the SCTG Development Non-Commercial License v2.0 (see LICENSE.md).
/** Pure helpers on the published tree. They hold no state, so they are easy to test. */
import type { FileNode, Language } from '../types'

/**
 * Lists every node of a tree, folders included.
 *
 * @param nodes - Top-level nodes.
 * @returns The nodes in display order (depth first).
 */
export function flattenNodes(nodes: FileNode[]): FileNode[] {
  return nodes.flatMap((node) => [node, ...flattenNodes(node.children ?? [])])
}

/**
 * Lists the languages in which a section is available.
 *
 * Convention: a section may contain one folder per language, directly below it. A
 * section without such folders is the same for everybody.
 *
 * @param section - Top-level folder of the tree.
 * @returns The languages, or an empty array for a section without languages.
 */
export function sectionLanguages(section: FileNode): Language[] {
  return (section.children ?? [])
    .filter((child) => child.type === 'folder' && child.name === child.lang)
    .map((child) => child.name as Language)
}

/**
 * Returns the nodes to show for a section in a given language.
 *
 * @param section - Top-level folder of the tree.
 * @param language - Wanted language, ignored when the section has none.
 * @returns The content of the language folder, or of the section itself.
 */
export function sectionNodes(section: FileNode, language: Language | null): FileNode[] {
  const children = section.children ?? []
  const folder = children.find((child) => child.type === 'folder' && child.name === language)
  return folder?.children ?? children
}

/**
 * Finds the same document in another language.
 *
 * @param nodes - Nodes of the new language.
 * @param current - Document currently open.
 * @returns The document with the same name and type, if it exists. Translated plans
 *   keep their reference as a name, which is what makes this reliable enough.
 */
export function findCounterpart(nodes: FileNode[], current: FileNode): FileNode | undefined {
  return flattenNodes(nodes).find(
    (node) => node.path && node.name === current.name && node.type === current.type
  )
}

/**
 * Makes a name safe to use as one component of a ZIP entry.
 *
 * Without this, a name containing `../` could write outside the folder chosen by the
 * reader when the archive is extracted.
 *
 * @param segment - File or folder name from the manifest.
 * @returns A name without separators, never empty.
 */
export function sanitizeZipSegment(segment: string): string {
  const cleaned = segment.trim().replace(/[\\/]+/g, '-').replace(/^\.+$/, '')
  return cleaned || 'file'
}

/**
 * Rebuilds the original location of an encrypted file.
 *
 * @param nodes - Nodes to search.
 * @param path - Encrypted path, the only identifier kept by the selection.
 * @param ancestors - Folders already crossed; used by the recursion only.
 * @returns A path such as `en/folder/plan.dxf`, or `undefined` when not found.
 */
export function zipEntryPath(
  nodes: FileNode[],
  path: string,
  ancestors: string[] = []
): string | undefined {
  for (const node of nodes) {
    const here = [...ancestors, sanitizeZipSegment(node.name)]
    if (node.path === path) return here.join('/')
    const found = zipEntryPath(node.children ?? [], path, here)
    if (found) return found
  }
  return undefined
}
