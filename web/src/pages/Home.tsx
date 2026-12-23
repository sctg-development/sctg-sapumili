// Copyright (c) 2025-2026 Ronan LE MEILLAT, SCTG Development
// Licensed under the SCTG Development Non-Commercial License v2.0 (see LICENSE.md).
import { ChevronRight, Folder } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { useLibrary } from '../context/LibraryContext'

/** Home page: presents the site and gives one card per section. */
export default function Home() {
  const { t } = useTranslation()
  const { isAuthenticated } = useAuth()
  const { manifest } = useLibrary()
  // A section is a top-level folder. Files left at the root have no page of their own.
  const sections = (manifest.tree?.tree ?? []).filter((node) => node.type === 'folder')

  return (
    // Narrower than the document pages: long lines of text are hard to read.
    <div className="max-w-5xl mx-auto px-4 sm:px-8 py-12 space-y-16">
      <section className="grid grid-cols-1 md:grid-cols-2 gap-8 items-center">
        <div className="space-y-4">
          {/* All these texts come from the translation files, never from this code. */}
          <p className="section-title">{t('home.brand')}</p>
          <h1 className="text-4xl sm:text-5xl font-bold leading-tight tracking-tight">
            {t('home.title')}
          </h1>
          <p className="font-mono text-ink-600 text-sm">{t('home.tagline')}</p>
          <p className="text-ink-700">{t('home.welcome')}</p>
        </div>
        {/* The logo is large here, as it is the only picture of the page. */}
        <div className="tech-corner border border-border/60 bg-paper-50 p-10">
          {/* The logo is a picture of a word most readers cannot pronounce: the
              alternative text gives it in Latin letters. */}
          <img src={`${import.meta.env.BASE_URL}logo.svg`} alt={t('home.brand')} className="w-full" />
        </div>
      </section>

      <section className="space-y-4">
        <h2 className="section-title border-b border-border/50 pb-2">{t('home.sections')}</h2>
        {/* Names of sections are confidential too: nothing is listed before sign-in. */}
        {!isAuthenticated && <p className="font-mono text-sm text-ink-600">{t('home.sign_in')}</p>}
        {/* The usual cause is a key that does not match this site. */}
        {manifest.error && <p role="alert" className="font-mono text-sm text-tech-red">{t('files.error_load')}</p>}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          {/* Same order as in the menu, which is the order of the folders. */}
          {sections.map((section) => (
            <Link
              key={section.id}
              // Folder names may contain spaces, accents or slashes once encoded.
              to={`/section/${encodeURIComponent(section.id)}`}
              className="tech-corner border border-border hover:border-tech-red/60 bg-surface p-5 flex items-center gap-3"
            >
              <Folder className="size-5 text-ink-400" />
              <span className="font-mono text-sm">{section.name}</span>
              {/* Suggests that the card is a link, since it has no underlined text. */}
              <ChevronRight className="size-3 ml-auto text-ink-400" />
            </Link>
          ))}
        </div>
      </section>
    </div>
  )
}
