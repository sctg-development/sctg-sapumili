// Copyright (c) 2025-2026 Ronan LE MEILLAT, SCTG Development
// Licensed under the SCTG Development Non-Commercial License v2.0 (see LICENSE.md).
/** Gives the site the language model of the search, and the program that runs it. */
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { gzipSync } from 'node:zlib'
import type { Plugin } from 'vite'
import type { ModelFile, SearchModel } from './src/lib/searchModel'

/** Folder written by `model/build.py`, where the format is described. */
const MODEL = fileURLToPath(new URL('../model/', import.meta.url))
/** Same size as the fragments of the model, for the same reason. */
const FRAGMENT_SIZE = 4 * 1024 * 1024
/** Name under which the site imports the list of the files. */
const DATA_ID = 'virtual:search-model'

const sha256 = (content: string | Buffer) => createHash('sha256').update(content).digest('hex')

/** Published path of a fragment. Its name never changes for the same content. */
const pathOf = (digest: string) => `model/${digest}.bin`

/** Prepares the list of the files, and their contents by published path. */
function prepare(): { model: SearchModel; contents: Map<string, () => Buffer> } {
  const contents = new Map<string, () => Buffer>()
  const { files } = JSON.parse(readFileSync(`${MODEL}model.json`, 'utf8')) as {
    files: { name: ModelFile['name']; fragments: { sha256: string; size: number }[] }[]
  }
  // Same value as `digest_of_fragments` in `rencrypt/src/search_model.rs`. The program below is
  // not a part of it: a new version still understands the published vectors.
  const id = sha256(files.flatMap(({ fragments }) => fragments.map((fragment) => fragment.sha256)).join('\n'))
  const listed: ModelFile[] = files.map(({ name, fragments }) => ({
    name,
    fragments: fragments.map(({ sha256: digest, size }) => {
      contents.set(pathOf(digest), () => readFileSync(`${MODEL}fragments/${digest}.bin`))
      return { path: pathOf(digest), sha256: digest, size }
    }),
  }))

  // The program is treated like the model: a slow connection can stop and continue it too. It is
  // four times smaller once compressed, which some hosts do not do for this type of file.
  const program = createRequire(import.meta.url).resolve('onnxruntime-web/ort-wasm-simd-threaded.wasm')
  const packed = gzipSync(readFileSync(program), { level: 9 })
  const fragments = []
  for (let start = 0; start < packed.length; start += FRAGMENT_SIZE) {
    const part = packed.subarray(start, start + FRAGMENT_SIZE)
    const digest = sha256(part)
    contents.set(pathOf(digest), () => part)
    fragments.push({ path: pathOf(digest), sha256: digest, size: part.length })
  }
  listed.push({ name: 'program', fragments })
  return { model: { id, files: listed }, contents }
}

/**
 * Vite plugin adding the model to the site.
 *
 * The browser only downloads it when some documents were published with their vectors, so it
 * costs nothing to the readers of the other sites.
 */
export function searchModelPlugin(): Plugin {
  // Compressing takes a second: only when it is needed, and once.
  let prepared: ReturnType<typeof prepare> | undefined
  const get = () => (prepared ??= prepare())
  return {
    name: 'search-model',
    resolveId: (id) => id === DATA_ID ? `\0${DATA_ID}` : undefined,
    load: (id) => id === `\0${DATA_ID}` ? `export default ${JSON.stringify(get().model)}` : undefined,
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        const path = /model\/[0-9a-f]{64}\.bin$/.exec(request.url ?? '')?.[0]
        const content = path && get().contents.get(path)
        if (!content) return next()
        response.end(content())
      })
    },
    generateBundle(_options, bundle) {
      // The library also names its program by itself, so Vite adds a second copy, which is not
      // compressed and never downloaded.
      for (const name of Object.keys(bundle)) if (name.endsWith('.wasm') && name.includes('ort-wasm')) delete bundle[name]
      for (const [fileName, content] of get().contents) this.emitFile({ type: 'asset', fileName, source: content() })
    },
  }
}
