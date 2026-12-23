// Copyright (c) 2025-2026 Ronan LE MEILLAT, SCTG Development
// Licensed under the SCTG Development Non-Commercial License v2.0 (see LICENSE.md).
import { Archive, ChevronDown, ChevronRight, File, Folder, FolderOpen } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { flattenNodes } from '../../lib/tree'
import type { FileNode, FileNodeType } from '../../types'

/** Label and colour of the badge of each file type. */
// Each colour is close to the one that developers know from their usual tools.
const BADGES: Partial<Record<FileNodeType, [label: string, color: string]>> = {
  // Formats for which the badge is missing get the neutral icon below.
  dxf: ['DXF', 'text-ink-600'],
  pdf: ['PDF', 'text-tech-red'],
  cpp: ['C++', 'text-blue-600'],
  h: ['.H', 'text-purple-600'],
  ts: ['TS', 'text-sky-600'],
  tsx: ['TSX', 'text-sky-700'],
  js: ['JS', 'text-amber-600'],
  jsx: ['JSX', 'text-amber-700'],
  rs: ['RS', 'text-orange-700'],
  yaml: ['YAML', 'text-emerald-700'],
  toml: ['TOML', 'text-indigo-700'],
  json: ['JSON', 'text-cyan-700'],
  html: ['HTML', 'text-pink-700'],
  xml: ['XML', 'text-ink-700'],
  'gerber.zip': ['GERBER', 'text-red-700'],
  xlsx: ['XLSX', 'text-green-700'],
  // Same abbreviations as the two editors of KiCad.
  kicad_sch: ['SCH', 'text-blue-800'],
  kicad_pcb: ['PCB', 'text-green-800'],
  md: ['MD', 'text-ink-700'],
  txt: ['TXT', 'text-ink-700'],
  // Pictures share one badge: their exact format does not matter to the reader.
  png: ['IMG', 'text-violet-700'],
  jpg: ['IMG', 'text-violet-700'],
  svg: ['IMG', 'text-violet-700'],
  webp: ['IMG', 'text-violet-700'],
}

/** Properties common to the tree and to each of its lines. */
interface TreeProps {
  /** Encrypted paths ticked for the ZIP download. */
  // Read-only: only the parent may change it, through `onSelect`.
  selectedPaths: ReadonlySet<string>
  /** Encrypted path of the document on display. */
  activePath?: string
  /** Called with a file, never with a folder. */
  onOpen: (node: FileNode) => void
  /** Called with one path, or with all of them by the button at the top. */
  onSelect: (paths: string[], selected: boolean) => void
}

/** Small icon telling the type of a file at a glance. */
function TypeBadge({ type }: { type: FileNodeType }) {
  const badge = BADGES[type]
  // Rare types keep a neutral icon rather than an unexplained abbreviation.
  if (!badge) return <File className="size-3 text-ink-400" />
  return (
    <span className={`text-[9px] font-mono border border-current px-0.5 rounded leading-none ${badge[1]}`}>
      {badge[0]}
    </span>
  )
}

/** One line of the tree, followed by its children when it is an open folder. */
function TreeNode({ node, depth, ...tree }: TreeProps & { node: FileNode; depth: number }) {
  const { t } = useTranslation()
  // Two levels are open at first: enough to see the structure without a long scroll.
  const [expanded, setExpanded] = useState(depth < 2)
  // Taken out of the node because folders have none, which is checked several times.
  const { path } = node
  // The manifest gives a path to files only, but the type is clearer to read.
  const isFolder = node.type === 'folder'
  const FolderIcon = expanded ? FolderOpen : Folder
  // Both icons follow the state, so that a closed folder is recognized twice.
  const Chevron = expanded ? ChevronDown : ChevronRight

  return (
    <li>
      <div
        className={`file-tree-item ${path && path === tree.activePath ? 'selected' : ''}`}
        // A style, because Tailwind cannot generate classes from a computed value.
        style={{ paddingLeft: 8 + depth * 16 }}
      >
        {path && (
          <input
            type="checkbox"
            checked={tree.selectedPaths.has(path)}
            // Only the box selects: a click on the name opens the document.
            onChange={(event) => tree.onSelect([path], event.target.checked)}
            className="size-3 accent-tech-red shrink-0"
            // Without the name, a screen reader would only say "checkbox" on every line.
            aria-label={t('files.select', { name: node.name })}
          />
        )}
        {/* A real button gives keyboard access without any extra code. */}
        <button
          type="button"
          className="flex items-center gap-2 min-w-0 flex-1 text-left"
          aria-expanded={isFolder ? expanded : undefined}
          onClick={() => (isFolder ? setExpanded(!expanded) : tree.onOpen(node))}
        >
          {isFolder && <Chevron className="size-3 text-ink-400 shrink-0" />}
          {isFolder ? <FolderIcon className="size-3 text-ink-400 shrink-0" /> : <TypeBadge type={node.type} />}
          {/* Long references are cut by the panel: the tooltip gives them in full. Old
          versions are dimmed, so that nobody builds a part from an outdated plan. */}
          <span title={node.name} className={`truncate ${node.isOld ? 'opacity-50 italic' : ''}`}>{node.name}</span>
        </button>
      </div>
      {/* Closed folders are not rendered at all: large trees stay fast. */}
      {isFolder && expanded && (
        <ul>
          {/* The component calls itself, one level deeper. */}
          {node.children?.map((child) => <TreeNode key={child.id} node={child} depth={depth + 1} {...tree} />)}
        </ul>
      )}
    </li>
  )
}

/** Tree of documents, with a button to select or deselect all of them. */
export default function FileTree({ nodes, ...tree }: TreeProps & { nodes: FileNode[] }) {
  const { t } = useTranslation()
  const allPaths = useMemo(() => flattenNodes(nodes).flatMap((node) => node.path ?? []), [nodes])
  // An empty tree is not "all selected", otherwise the button would say to deselect.
  const allSelected = allPaths.length > 0 && allPaths.every((path) => tree.selectedPaths.has(path))

  return (
    <div className="flex flex-col h-full">
      <div className="flex items-center px-3 py-2 border-b border-border text-xs font-mono">
        <button type="button" onClick={() => tree.onSelect(allPaths, !allSelected)} className="flex items-center gap-1 text-ink-600 hover:text-tech-red">
          {/* Same icon as an archive: the selection is meant to be downloaded as a ZIP. */}
          <Archive className="size-3" />
          {t(allSelected ? 'files.deselect_all' : 'files.select_all')}
        </button>
      </div>
      {/* Nested lists tell screen readers the depth of each document. */}
      <ul className="flex-1 overflow-y-auto py-1">
        {nodes.map((node) => <TreeNode key={node.id} node={node} depth={0} {...tree} />)}
      </ul>
    </div>
  )
}
