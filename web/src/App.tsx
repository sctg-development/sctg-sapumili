// Copyright (c) 2025-2026 Ronan LE MEILLAT, SCTG Development
// Licensed under the SCTG Development Non-Commercial License v2.0 (see LICENSE.md).
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import Layout from './components/layout/Layout'
import { AiProvider } from './context/AiContext'
import { AuthProvider } from './context/AuthContext'
import { LibraryProvider } from './context/LibraryContext'
import { SearchModelProvider } from './context/SearchModelContext'
import Home from './pages/Home'
import Search from './pages/Search'
import Section from './pages/Section'

/**
 * Root component: shared state on the outside, pages on the inside.
 *
 * There is a single route for all the documents. Sections come from the published
 * folders, so adding one never requires a change in this code.
 */
export default function App() {
  return (
    <BrowserRouter basename={import.meta.env.BASE_URL}>
      <AuthProvider>
        {/* Inside AuthProvider, because reading documents needs the key. */}
        <LibraryProvider>
          {/* Above the pages, so that the download goes on when the reader changes page. */}
          <SearchModelProvider>
            {/* Around the layout too: its navigation bar opens the settings. */}
            <AiProvider>
              <Layout>
                <Routes>
                  <Route path="/" element={<Home />} />
                  <Route path="/section/:sectionId" element={<Section />} />
                  <Route path="/search" element={<Search />} />
                  {/* An old bookmark is better served by the home page than by an error. */}
                  <Route path="*" element={<Navigate to="/" replace />} />
                </Routes>
              </Layout>
            </AiProvider>
          </SearchModelProvider>
        </LibraryProvider>
      </AuthProvider>
    </BrowserRouter>
  )
}
