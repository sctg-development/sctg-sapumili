// Copyright (c) 2025-2026 Ronan LE MEILLAT, SCTG Development
// Licensed under the SCTG Development Non-Commercial License v2.0 (see LICENSE.md).
import { useEffect, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import portal from 'virtual:portal'
import { useSignIn } from '../../hooks/useSignIn'
import { toLanguage } from '../../i18n'
import { localize } from '../../lib/portal'
import AuthModal from '../auth/AuthModal'
import AppNavbar from './AppNavbar'
import ModelProgress from './ModelProgress'

/**
 * Frame common to every page: navigation, content, footer and sign-in window.
 *
 * @param props.children - Page to display.
 */
export default function Layout({ children }: { children: ReactNode }) {
  const { t, i18n } = useTranslation()
  const { contact } = portal
  const { isOpen } = useSignIn()
  const title = localize(portal.title, toLanguage(i18n.language))

  useEffect(() => {
    // The name of the tab follows the language, like the rest of the page.
    document.title = title
  }, [title])

  return (
    <>
      {/* Disabled while the window is open, but not the rest of the document: password managers
          add their menu there (see `AuthModal`). */}
      <div className="min-h-screen flex flex-col tech-grid-bg" inert={isOpen}>
        <AppNavbar />
        <main className="flex-1">{children}</main>
        <footer className="border-t border-border py-3 px-6 flex items-center justify-between">
          {/* The logo of the viewer, whatever the project shown. Most readers cannot
              pronounce this word: the alternative text gives it in Latin letters. */}
          <img src={`${import.meta.env.BASE_URL}logo.svg`} alt="Sapumili" className="h-3" />
          <ModelProgress />
          <span className="coord-marker flex gap-4">
            {/* The web address comes first: an e-mail address shown here attracts spam. */}
            {contact && (contact.url ? <a href={contact.url}>{contact.name}</a> : <span>{contact.name}</span>)}
            {/* Written by the build only, so the development server does not have it. */}
            {import.meta.env.PROD && <a href={`${import.meta.env.BASE_URL}licenses.txt`} target="_blank" rel="noreferrer">{t('nav.licenses')}</a>}
            {contact?.email && <a href={`mailto:${contact.email}`}>{contact.email}</a>}
          </span>
        </footer>
      </div>
      <AuthModal />
    </>
  )
}
