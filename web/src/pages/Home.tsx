// Copyright (c) 2025-2026 Ronan LE MEILLAT, SCTG Development
// Licensed under the SCTG Development Non-Commercial License v2.0 (see LICENSE.md).
import { ChevronRight, Folder } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import Markdown from 'react-markdown'
import { Link } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import portal from 'virtual:portal'
import { useLibrary } from '../context/LibraryContext'
import { toLanguage } from '../i18n'
import { localize, nodeTitle } from '../lib/portal'

/** Home page: presents the site and gives one card per section. */
export default function Home() {
  const { t, i18n } = useTranslation()
  const language = toLanguage(i18n.language)
  const { isAuthenticated } = useAuth()
  const { manifest } = useLibrary()
  // A section is a top-level folder. Files left at the root have no page of their own.
  const sections = (manifest.tree?.tree ?? []).filter((node) => node.type === 'folder')

  return (
    // Narrower than the document pages: long lines of text are hard to read.
    <div className="max-w-5xl mx-auto px-4 sm:px-8 py-12 space-y-16">
      <section className="grid grid-cols-1 md:grid-cols-2 gap-8 items-center">
        <div className="space-y-4">
          {/* These texts belong to the project: they come from its `portal.yaml`. */}
          <h1 className="text-4xl sm:text-5xl font-bold leading-tight tracking-tight">
            {localize(portal.title, language)}
          </h1>
          {/* Optional: an empty line is left when the project gives none. */}
          <p className="font-mono text-ink-600 text-sm">{localize(portal.tagline, language)}</p>
          {/* Raw HTML in the Markdown is shown as text, so it can never run a script. */}
          <div className="markdown text-ink-700"><Markdown>{localize(portal.home, language)}</Markdown></div>
        </div>
        {/* The logo is large here, as it is the only picture of the page. */}
        <div className="tech-corner border border-border/60 bg-paper-50 p-10">
          {/* The height is limited because the shape of the logo is unknown. No alternative
          text: the title of the page is just beside it. */}
          <img src={import.meta.env.BASE_URL + portal.logo} alt="" className="w-full max-h-64" />
        </div>
      </section>

      <section className="space-y-4">
        <h2 className="section-title border-b border-border/50 pb-2">{t('home.sections')}</h2>
        {/* Names of private sections are confidential too: only their existence is told. */}
        {!isAuthenticated && manifest.hasPrivatePart && <p className="font-mono text-sm text-ink-600">{t('home.sign_in')}</p>}
        {/* Network or server problem. A wrong key is reported by the sign-in window. */}
        {manifest.error && <p role="alert" className="font-mono text-sm text-tech-red">{t('files.error_load')}</p>}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          {/* Same order as in the menu, chosen in `portal.yaml`. */}
          {sections.map((section) => (
            <Link
              key={section.id}
              // Folder names may contain spaces, accents or slashes once encoded.
              to={`/section/${encodeURIComponent(section.id)}`}
              className="tech-corner border border-border hover:border-tech-red/60 bg-surface p-5 flex items-center gap-3"
            >
              <Folder className="size-5 shrink-0 text-ink-400" />
              {/* Folder name and no description when `portal.yaml` does not list the section. */}
              <span className="space-y-1">
                <span className="block font-mono text-sm">{nodeTitle(section, language)}</span>
                <span className="block text-xs text-ink-600">{localize(section.description, language)}</span>
              </span>
              {/* Suggests that the card is a link, since it has no underlined text. */}
              <ChevronRight className="size-3 ml-auto text-ink-400" />
            </Link>
          ))}
        </div>
      </section>
    </div>
  )
}
