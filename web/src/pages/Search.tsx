// Copyright (c) 2025-2026 Ronan LE MEILLAT, SCTG Development
// Licensed under the SCTG Development Non-Commercial License v2.0 (see LICENSE.md).
import { useCallback, useDeferredValue, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import SearchModelPanel from '../components/files/SearchModelPanel'
import SearchResults from '../components/files/SearchResults'
import { useLibrary } from '../context/LibraryContext'
import { useMeaningSearch } from '../hooks/useMeaningSearch'
import { useSearchIndex } from '../hooks/useSearchIndex'
import { toLanguage } from '../i18n'
import { hashFromPath } from '../lib/codeIndex'
import { filesByPath } from '../lib/links'
import { nodeTitle } from '../lib/portal'
import { searchDocuments, type SearchResult } from '../lib/search'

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
  const open = useCallback((found: SearchResult[]) => found.flatMap(({ file, places }) => {
    const document = documents.get(file)
    return document ? [{ ...document, places }] : []
  }), [documents])
  const results = useMemo(() => open(searchDocuments(indexes ?? [], deferred)), [open, indexes, deferred])

  // The model compares whole sentences, and works while the exact words are already shown.
  const meaning = useMeaningSearch(deferred.trim())
  const suggestions = useMemo(() => {
    // What the words already found would only make the list longer.
    const known = new Set(results.map(({ node }) => node.path))
    return open(meaning.results).filter(({ node }) => !known.has(node.path))
  }, [open, meaning.results, results])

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
      <SearchResults results={results.slice(0, MAX_RESULTS)} />
      {/* Otherwise the reader would believe that the list is complete. */}
      {results.length > MAX_RESULTS && <p className="text-xs text-ink-600">{t('search.more', { count: MAX_RESULTS })}</p>}
      {/* Apart from the exact results: a suggestion can be wrong. */}
      {suggestions.length > 0 && (
        <section aria-labelledby="suggestions" className="flex flex-col gap-2">
          <h2 id="suggestions" className="font-mono text-sm">{t('search.model.results')}</h2>
          <p className="text-xs text-ink-600">{t('search.model.hint')}</p>
          <SearchResults results={suggestions} />
        </section>
      )}
      {/* The search of words still works, so this is not shown as an error. */}
      {meaning.failed && <p className="text-xs text-ink-600">{t('search.model.error')}</p>}
      {/* Last, as it is useful once, and the results every day. */}
      <SearchModelPanel />
    </div>
  )
}
