// Copyright (c) 2025-2026 Ronan LE MEILLAT, SCTG Development
// Licensed under the SCTG Development Non-Commercial License v2.0 (see LICENSE.md).
/** Notices of the works by others that the site distributes. */
import { appendFileSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Plugin } from 'vite'

/** Served file. Text rather than Markdown, which many hosts offer as a download. */
export const LICENSES_FILE = 'licenses.txt'

/**
 * Works that Vite does not list, because they are not imported from an npm package.
 *
 * Most open licences ask to keep their text with every copy, and a web site is a copy.
 */
const OTHERS: Record<string, string> = {
  'KiCanvas, by Alethea Katherine Flowers, with our changes': 'vendor/kicanvas/LICENSE.md',
  'Material Symbols, by Google, reduced to a few icons': 'vendor/kicanvas/LICENSE-material-symbols.txt',
  'paraphrase-multilingual-MiniLM-L12-v2, by the authors of Sentence Transformers, reduced to three languages': '../model/LICENSE.txt',
  'ONNX Runtime Web, by Microsoft': 'vendor/onnxruntime/LICENSE.txt',
  'occt-import-js, by Viktor Kovacs': 'node_modules/occt-import-js/dist/license.occt-import-js.txt',
  'OpenCascade Technology, by Open Cascade': 'node_modules/occt-import-js/dist/license.occt.txt',
  'Share Tech Mono, font of the plans': 'node_modules/@fontsource/share-tech-mono/LICENSE',
}

/** Vite plugin completing the list of licences written by the option `build.license`. */
export function licensesPlugin(): Plugin {
  return {
    name: 'other-licenses',
    apply: 'build',
    // Once the files are written: the list of Vite does not exist earlier.
    writeBundle({ dir }) {
      for (const [title, path] of Object.entries(OTHERS)) {
        const text = readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8')
        appendFileSync(join(dir ?? 'dist', LICENSES_FILE), `\n## ${title}\n\n${text}\n`)
      }
    },
  }
}
