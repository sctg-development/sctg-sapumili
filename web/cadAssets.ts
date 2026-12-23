// Copyright (c) 2025-2026 Ronan LE MEILLAT, SCTG Development
// Licensed under the SCTG Development Non-Commercial License v2.0 (see LICENSE.md).
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import type { Plugin } from 'vite'

const require = createRequire(import.meta.url)

/** Reads a file of an installed package. */
const read = (path: string) => readFileSync(require.resolve(path))

const FONT = 'share-tech-mono-latin-400-normal.woff'

/**
 * Fonts known by the CAD viewer, in the format of its own list.
 *
 * Plans usually ask for AutoCAD fonts, which we have no right to distribute. The viewer
 * then tries its default fonts, so our free font (SIL OFL 1.1) answers to their names.
 * It covers Western European languages; other texts need another font in this list.
 */
const FONTS = [{ file: FONT, name: ['simsun', 'hztxt', 'simkai', 'amgdt'], type: 'mesh', encoding: 'utf8' }]

/**
 * Files that the CAD viewer loads by address, by served path.
 *
 * It does not import them, so Vite cannot find them by itself. Without them the viewer
 * still opens plans, but silently leaves out all their texts.
 */
const ASSETS: Record<string, () => string | Buffer> = {
  'assets/mtext-renderer-worker.js': () => read('./node_modules/@mlightcad/cad-simple-viewer/dist/mtext-renderer-worker.js'),
  'cad-data/fonts/fonts.json': () => JSON.stringify(FONTS),
  [`cad-data/fonts/${FONT}`]: () => read(`@fontsource/share-tech-mono/files/${FONT}`),
}

/** Vite plugin giving these files to the development server and to the build. */
export function cadAssets(): Plugin {
  return {
    name: 'cad-assets',
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        const asset = ASSETS[(request.url ?? '').split('?')[0].slice(1)]
        if (!asset) return next()
        // Browsers refuse to run a worker that is not declared as JavaScript.
        if (request.url?.includes('.js?') || request.url?.endsWith('.js')) response.setHeader('Content-Type', 'text/javascript')
        response.end(asset())
      })
    },
    generateBundle() {
      for (const [fileName, source] of Object.entries(ASSETS)) {
        this.emitFile({ type: 'asset', fileName, source: source() })
      }
    },
  }
}
