// Copyright (c) 2025-2026 Ronan LE MEILLAT, SCTG Development
// Licensed under the SCTG Development Non-Commercial License v2.0 (see LICENSE.md).
import { useDeferredValue, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { useLibrary } from '../context/LibraryContext'
import { useSearchIndex } from '../hooks/useSearchIndex'
import { toLanguage } from '../i18n'
import { hashFromPath } from '../lib/codeIndex'
import { filesByPath } from '../lib/links'
import { nodeTitle } from '../lib/portal'
import { searchDocuments } from '../lib/search'

/** Longer lists are not read, and would slow down the typing. */
const MAX_RESULTS = 50

/** Search in all the documents that the reader can open, whatever their section. */
export default function Search() {
  const { t, i18n } = useTranslation()
  const { manifest } = useLibrary()
  // Downloaded at the first visit of this page, then kept with the other decrypted files.
  const { indexes, failed } = useSearchIndex()
  // Kept in memory only: an address with the query would stay in the history of the browser.
  const [query, setQuery] = useState('')
  // The list may be late by a few letters, but the typing is never blocked.
  const deferred = useDeferredValue(query)

  // The index only knows the published names: this gives the title and place of each file.
  const documents = useMemo(() => {
    const language = toLanguage(i18n.language)
    return new Map((manifest.tree?.tree ?? []).flatMap((section) =>
      // A file at the root of the project is in no section, so no page can show it.
      [...filesByPath(section.children ?? [])].map(([path, node]) => [
        hashFromPath(node.path),
        { path, node, section: section.id, title: nodeTitle(section, language) },
      ] as const)))
  }, [manifest.tree, i18n.language])

  // The site can be published again while a page is open. A file that is in the index but no
  // longer in the tree could not be opened, so it is left out.
  const results = useMemo(() => searchDocuments(indexes ?? [], deferred).flatMap((result) => {
    const document = documents.get(result.file)
    return document ? [{ ...document, places: result.places }] : []
  }), [indexes, deferred, documents])

  return (
    <div className="max-w-4xl mx-auto px-6 py-10 flex flex-col gap-4">
      <h1 className="section-title">{t('search.title')}</h1>
      <input
        type="search"
        // The page has a single purpose, so the reader can type at once.
        autoFocus
        // The browser would keep the words typed, and offer them to the next person.
        autoComplete="off"
        spellCheck={false}
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        aria-label={t('search.label')}
        placeholder={t('search.placeholder')}
        className="w-full px-4 py-3 font-mono text-sm border border-border rounded bg-surface"
      />
      <p className="text-xs text-ink-600">{t('search.hint')}</p>
      {/* Announced by screen readers each time that it changes. */}
      <p role="status" className="font-mono text-sm text-ink-600">
        {failed && t('search.error')}
        {!failed && !indexes && t('search.loading')}
        {/* Nothing is said about an empty query: it is not a failure. */}
        {indexes && deferred.trim() && (results.length > 0 ? t('search.count', { count: results.length }) : t('search.none'))}
      </p>
      {/* The order is the one of the search: the best result first. */}
      <ul className="flex flex-col divide-y divide-border">
        {results.slice(0, MAX_RESULTS).map(({ path, node, section, title, places }) => (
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
      {/* Otherwise the reader would believe that the list is complete. */}
      {results.length > MAX_RESULTS && <p className="text-xs text-ink-600">{t('search.more', { count: MAX_RESULTS })}</p>}
    </div>
  )
}
