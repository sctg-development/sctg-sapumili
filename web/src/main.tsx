// Copyright (c) 2025-2026 Ronan LE MEILLAT, SCTG Development
// Licensed under the SCTG Development Non-Commercial License v2.0 (see LICENSE.md).
/** Entry point of the application. */
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
// Fonts are served by the site itself: a font service would learn who reads what.
import '@fontsource-variable/space-grotesk'
import '@fontsource/share-tech-mono'
// Loaded before the pages, which ask for their texts as soon as they are displayed.
import './i18n'
import './index.css'
// After the default colours, which it replaces.
import 'virtual:portal.css'
import App from './App'

const root = document.getElementById('root')
if (!root) throw new Error('Root element not found')

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>
)
