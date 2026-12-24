// Copyright (c) 2025-2026 Ronan LE MEILLAT, SCTG Development
// Licensed under the SCTG Development Non-Commercial License v2.0 (see LICENSE.md).
/** Build of the viewer: two pages, the site itself and the frame of the CAD viewer. */
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'
import { cadAssets } from './cadAssets'
import { cspPlugin } from './csp'
import { LICENSES_FILE, licensesPlugin } from './licenses'
import { loadPortal, portalPlugin } from './portal'
import { searchModelPlugin } from './searchModel'

/** Absolute path of a file of this folder, whatever the current directory is. */
const local = (path: string) => fileURLToPath(new URL(path, import.meta.url))

/** Folder with the presentation of the project to show. */
const portalDirectory = process.env.PORTAL_DIR ?? local('../portal')
const aiUrls = (loadPortal(portalDirectory).portal.ai ?? []).map(({ url }) => url)

export default defineConfig({
  // Sub-folder of the site on its host, with a slash at both ends.
  base: process.env.BASE_PATH ?? '/',
  plugins: [tailwindcss(), react(), cadAssets(), cspPlugin(aiUrls), licensesPlugin(), portalPlugin(portalDirectory), searchModelPlugin()],
  // The model runs in a worker written as a module, like the rest of the site.
  worker: { format: 'es' },
  css: {
    // The CAD viewer ships one invalid media query. It is dropped, as a browser would do,
    // instead of stopping the build.
    lightningcss: { errorRecovery: true },
  },
  build: {
    // Recent browsers only: older ones lack what decryption and the viewers need.
    target: 'es2023',
    // Notices of the npm packages used by the site.
    license: { fileName: LICENSES_FILE },
    rollupOptions: {
      input: { main: local('index.html'), cad: local('cad.html') },
    },
    // The CAD engine and the editor are large, but loaded only when needed.
    chunkSizeWarningLimit: 6000,
  },
  test: {
    // The tests need `localStorage` and a document, but not a real browser.
    environment: 'jsdom',
    include: ['tests/**/*.test.{ts,tsx}'],
  },
})
