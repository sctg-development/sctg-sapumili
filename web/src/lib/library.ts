// Copyright (c) 2025-2026 Ronan LE MEILLAT, SCTG Development
// Licensed under the SCTG Development Non-Commercial License v2.0 (see LICENSE.md).
/** Gathers the public list and those that the key opens into a single tree. */
import type { FileNode, FileTree, GroupList, Manifest } from '../types'
import { flattenNodes } from './tree'

/** Compares names like `rencrypt`, by character code, so that the order never changes. */
function compareNames(left: FileNode, right: FileNode): number {
  return left.name < right.name ? -1 : left.name > right.name ? 1 : 0
}

/**
 * Merges folders that exist in several lists.
 *
 * A folder may hold a public file and a private one: the reader must see a single folder.
 * Files never need it, since each of them belongs to one list only.
 *
 * @param trees - Nodes of each list, for the same folder.
 * @returns Folders first, then files, each in alphabetical order.
 */
function mergeNodes(trees: FileNode[][]): FileNode[] {
  const folders = new Map<string, FileNode[]>()
  const files: FileNode[] = []
  for (const node of trees.flat()) {
    if (node.type !== 'folder') files.push(node)
    else folders.set(node.name, [...(folders.get(node.name) ?? []), node])
  }
  const merged = [...folders.values()].map((same) =>
    // A folder found once is kept as it is, which also keeps its object identity.
    same.length === 1 ? same[0] : { ...same[0], children: mergeNodes(same.map((node) => node.children ?? [])) }
  )
  return [...merged.sort(compareNames), ...files.sort(compareNames)]
}

/**
 * Builds the tree shown to the reader.
 *
 * @param library - Public list.
 * @param groups - Lists of the groups that the key opens.
 * @returns A single tree. The symbol index keeps the chunks of every list.
 */
export function mergeManifests(library: Manifest, groups: GroupList[]): FileTree {
  const lists = [library, ...groups]
  // Kept by file for the same reason as below: a file is only encrypted for its group.
  const keys = new Map(groups.flatMap(({ key, tree, codeIndexes, search, vectors }) =>
    [...flattenNodes(tree).flatMap((node) => node.path ?? []), ...Object.values(codeIndexes ?? {}), search ?? [], vectors ?? []].flat()
      .map((path) => [path, key] as const)))
  // All the groups use the same ranks. Folders absent from `portal.yaml` come last.
  const order = new Map(lists.flatMap((list) => Object.entries(list.sectionOrder ?? {})))
  const rank = (node: FileNode) => order.get(node.name) ?? Number.MAX_SAFE_INTEGER
  const codeIndexes: Record<string, string[]> = {}
  for (const [name, path] of lists.flatMap((list) => Object.entries(list.codeIndexes ?? {}))) {
    codeIndexes[name] = [...(codeIndexes[name] ?? []), path]
  }
  // Sites published without any index simply have nothing here.
  const search = lists.flatMap((list) => list.search ?? [])
  const vectors = lists.flatMap((list) => list.vectors ?? [])
  // Kept by document: once merged, nothing tells from which list a file comes.
  const aiDenied = new Set(lists.filter((list) => list.aiDenied)
    .flatMap((list) => flattenNodes(list.tree).flatMap((node) => node.path ?? [])))
  // A list alone is already in the chosen order, and has no ranks.
  if (lists.length === 1) return { tree: library.tree, codeIndexes, search, vectors, keys, aiDenied }
  return {
    // `sort` is stable, so nodes of equal rank keep the alphabetical order.
    tree: mergeNodes(lists.map((list) => list.tree)).sort((left, right) => rank(left) - rank(right)),
    codeIndexes,
    search,
    vectors,
    keys,
    aiDenied,
  }
}
