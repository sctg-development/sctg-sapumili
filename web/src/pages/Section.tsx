// Copyright (c) 2025-2026 Ronan LE MEILLAT, SCTG Development
// Licensed under the SCTG Development Non-Commercial License v2.0 (see LICENSE.md).
import { Button } from '@heroui/react'
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useParams, useSearchParams } from 'react-router-dom'
import DocumentBrowser from '../components/files/DocumentBrowser'
import { useAuth } from '../context/AuthContext'
import { useLibrary } from '../context/LibraryContext'
import { toLanguage } from '../i18n'
import { nodeTitle } from '../lib/portal'
import { flattenNodes, sectionLanguages, sectionNodes } from '../lib/tree'
import type { Language } from '../types'

/** Page of one section, that is one top-level folder of the published tree. */
export default function Section() {
  const { sectionId } = useParams()
  const { t, i18n } = useTranslation()
  const { manifest } = useLibrary()
  // Only used when the section cannot be shown.
  const { isAuthenticated, setAsking } = useAuth()
  // `null` means "same as the interface", until the reader chooses otherwise.
  const [chosen, setChosen] = useState<Language | null>(null)

  // Undefined while the manifest loads, or when a bookmark names a removed section.
  const section = manifest.tree?.tree.find((node) => node.id === sectionId)
  const languages = useMemo(() => (section ? sectionLanguages(section) : []), [section])
  // A result of the search leads to one document, which may be in another language.
  const [parameters] = useSearchParams()
  const file = parameters.get('file')
  const fileLanguage = languages.find((code) => section && flattenNodes(sectionNodes(section, code)).some((node) => node.path === file))
  const wanted = chosen ?? fileLanguage ?? toLanguage(i18n.language)
  // Not every document is translated: fall back to a language that exists.
  const language = languages.includes(wanted) ? wanted : languages[0] ?? null
  // Memoized because the browser below reacts to a change of this array.
  const nodes = useMemo(() => (section ? sectionNodes(section, language) : []), [section, language])

  // A bookmark or a shared link can lead here without a key.
  if (!section && !manifest.loading) {
    return (
      // The same text whether the section is private or does not exist: saying which one
      // would reveal the names of the private sections.
      <div className="flex flex-col items-center gap-4 py-24 px-6 text-center">
        <p>{t('files.section_missing')}</p>
        {/* Useless for someone who already gave a key. */}
        {!isAuthenticated && manifest.hasPrivatePart && <Button onPress={() => setAsking(true)}>{t('auth.login')}</Button>}
      </div>
    )
  }

  return (
    // The height is fixed so that the tree and the document scroll separately.
    <div className="h-[calc(100vh-7rem)] flex flex-col">
      {/* The title stays visible, since the document below takes the whole height. */}
      <div className="flex items-center justify-between px-6 py-3 border-b border-border">
        <h1 className="section-title">{section && nodeTitle(section, toLanguage(i18n.language))}</h1>
        {/* The switcher is useless, and confusing, with fewer than two languages. */}
        {languages.length > 1 && (
          <div role="group" aria-label={t('files.document_language')} className="flex border border-border rounded overflow-hidden">
            {languages.map((code) => (
              <button
                key={code}
                type="button"
                // Tells screen readers which language is active, as the colour does for others.
                aria-pressed={code === language}
                onClick={() => setChosen(code)}
                className={`px-3 py-1 text-xs font-mono uppercase ${code === language ? 'bg-primary text-primary-foreground' : 'text-ink-600 hover:bg-paper-200'}`}
              >
                {t(`files.lang_${code}`)}
              </button>
            ))}
          </div>
        )}
      </div>
      {/* The key resets the open document and the selection in each section, and for each
          result of a search, but not when only the language changes. */}
      <DocumentBrowser key={`${sectionId} ${file}`} nodes={nodes} initialPath={file} />
    </div>
  )
}
