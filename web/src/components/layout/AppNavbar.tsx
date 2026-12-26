// Copyright (c) 2025-2026 Ronan LE MEILLAT, SCTG Development
// Licensed under the SCTG Development Non-Commercial License v2.0 (see LICENSE.md).
import { Button } from '@heroui/react'
import { LogOut, Search, Settings } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { NavLink, useNavigate } from 'react-router-dom'
import { useAi } from '../../context/AiContext'
import { useAuth } from '../../context/AuthContext'
import { useLibrary } from '../../context/LibraryContext'
import portal from 'virtual:portal'
import { changeLanguage, LANGUAGES, toLanguage } from '../../i18n'
import { localize, nodeTitle } from '../../lib/portal'

/** Navigation bar: sections of the site, interface language and sign-out. */
export default function AppNavbar() {
  const { t, i18n } = useTranslation()
  const { session, logout, setAsking } = useAuth()
  const { manifest } = useLibrary()
  const { openSettings } = useAi()
  const navigate = useNavigate()
  // The browser may announce `fr-CA`, while our texts are only sorted by language.
  const current = toLanguage(i18n.language)

  // The menu follows the published folders: before sign-in, only the public ones.
  const links = [
    { to: '/', label: t('nav.home') },
    ...(manifest.tree?.tree ?? [])
      // Files at the root of the project have no section, so they are not in the menu.
      .filter((node) => node.type === 'folder')
      .map((node) => ({ to: `/section/${encodeURIComponent(node.id)}`, label: nodeTitle(node, current) })),
  ]

  /** Signs out, then leaves the page, whose address names a section. */
  function handleLogout() {
    logout()
    void navigate('/')
  }

  return (
    // Always visible: documents are long, and the menu is the only way out of them.
    <header className="border-b border-border bg-paper-50/80 backdrop-blur-sm sticky top-0 z-50">
      {/* On small screens the links scroll sideways instead of taking several lines. */}
      <nav className="flex items-center gap-4 px-4 sm:px-8 h-14 overflow-x-auto">
        {/* Logo of the project; the one of the viewer is at the bottom of the page. */}
        <img src={import.meta.env.BASE_URL + portal.logo} alt={localize(portal.title, current)} className="h-6 shrink-0" />
        {/* Takes the free space, which pushes the other controls to the right. */}
        <div className="flex items-center gap-1 flex-1">
          {links.map(({ to, label }) => (
            <NavLink
              // The address is unique, whereas two folders could have similar names.
              key={to}
              to={to}
              // Without `end`, the home link would look active on every page.
              end={to === '/'}
              className={({ isActive }) =>
                // The active link is also underlined, for readers who do not see the colour.
                `px-3 py-2 text-xs font-mono whitespace-nowrap ${isActive ? 'text-tech-red border-b-2 border-tech-red' : 'text-ink-600 hover:text-ink-800'}`
              }
            >
              {label}
            </NavLink>
          ))}
        </div>
        {/* Absent from the sites published without an index: it would find nothing. */}
        {(manifest.tree?.search.length ?? 0) > 0 && (
          // An icon is enough here, and leaves the room to the sections.
          <NavLink to="/search" aria-label={t('search.title')} title={t('search.title')} className="p-2 text-ink-600 hover:text-ink-800 shrink-0">
            <Search className="size-4" />
          </NavLink>
        )}
        {/* Flags would be simpler to spot, but a language is not a country. */}
        <div className="flex border border-border rounded overflow-hidden shrink-0">
          {LANGUAGES.map(({ code, label }) => (
            <button
              key={code}
              type="button"
              // Tells browsers and screen readers how to read these two letters.
              lang={code}
              aria-pressed={code === current}
              // Only the interface changes here; documents have their own switch in each section.
              onClick={() => changeLanguage(code)}
              className={`px-2 py-1 text-xs font-mono ${code === current ? 'bg-primary text-primary-foreground' : 'text-ink-600 hover:bg-paper-200'}`}
            >
              {label}
            </button>
          ))}
        </div>
        {/* Also without a session: the assistant works on the public documents. Absent when the
            site has no assistant, which is the only thing to set. */}
        {portal.ai && (
          <button type="button" aria-label={t('ai.settings')} title={t('ai.settings')} onClick={openSettings} className="p-2 text-ink-600 hover:text-ink-800 shrink-0">
            <Settings className="size-4" />
          </button>
        )}
        {/* A site without private part needs no key, so it does not mention any. */}
        {!session && manifest.hasPrivatePart && (
          <Button variant="outline" size="sm" onPress={() => setAsking(true)}>{t('auth.login')}</Button>
        )}
        {/* Discreet, as signing out forgets the key and closes every document. */}
        {session && (
          <Button variant="ghost" size="sm" onPress={handleLogout} aria-label={t('auth.logout')}>
            {/* The name typed at sign-in, as a reminder of which key is in use. */}
            <span className="text-xs font-mono">{session.username}</span>
            {/* The icon has no text: the label of the button describes it. */}
            <LogOut className="size-3" />
          </Button>
        )}
      </nav>
    </header>
  )
}
