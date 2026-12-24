// Copyright (c) 2025-2026 Ronan LE MEILLAT, SCTG Development
// Licensed under the SCTG Development Non-Commercial License v2.0 (see LICENSE.md).
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import type { FileNode } from '../../types'

/** Document found, with what is needed to show it. */
export interface FoundDocument {
  /** Path inside its section, with its folders. */
  path: string
  node: FileNode
  /** Identifier and title of the section. */
  section: string
  title: string
  /** Pages or sheets concerned, empty for the other formats. */
  places: string[]
}

/** List of the documents found, the best one first. Both kinds of search use it. */
export default function SearchResults({ results }: { results: FoundDocument[] }) {
  const { t } = useTranslation()
  return (
    <ul className="flex flex-col divide-y divide-border">
      {results.map(({ path, node, section, title, places }) => (
        <li key={node.path}>
          {/* A real link, so that it can be opened in a new tab. The name of the file is
              opaque: the address says nothing about a private document. */}
          <Link to={`/section/${encodeURIComponent(section)}?file=${encodeURIComponent(node.path ?? '')}`} className="block px-2 py-3 hover:bg-paper-200">
            {/* Superseded documents are grey, as in the tree. */}
            <span className={`font-mono text-sm ${node.isOld ? 'text-ink-600' : ''}`}>{node.name}</span>
            <span className="block text-xs text-ink-600">
              {/* The folders tell apart the versions and languages of the same document. */}
              {[title, ...path.split('/').slice(0, -1)].join(' / ')}
              {places.length > 0 && ` — ${t('search.place', { places: places.slice(0, 5).join(', ') + (places.length > 5 ? '…' : '') })}`}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  )
}
