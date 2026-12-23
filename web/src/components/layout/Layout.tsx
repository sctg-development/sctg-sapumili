// Copyright (c) 2025-2026 Ronan LE MEILLAT, SCTG Development
// Licensed under the SCTG Development Non-Commercial License v2.0 (see LICENSE.md).
import type { ReactNode } from 'react'
import AuthModal from '../auth/AuthModal'
import AppNavbar from './AppNavbar'

/**
 * Frame common to every page: navigation, content, footer and sign-in window.
 *
 * @param props.children - Page to display.
 */
export default function Layout({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-screen flex flex-col tech-grid-bg">
      <AppNavbar />
      <main className="flex-1">{children}</main>
      <footer className="border-t border-border py-3 px-6 flex items-center justify-between">
        {/* Decorative here: the name is already given in the navigation bar. */}
        <img src={`${import.meta.env.BASE_URL}logo.svg`} alt="" className="h-3" />
        <span className="coord-marker">{new Date().getFullYear()}</span>
      </footer>
      <AuthModal />
    </div>
  )
}
