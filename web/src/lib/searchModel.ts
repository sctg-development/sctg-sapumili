// Copyright (c) 2025-2026 Ronan LE MEILLAT, SCTG Development
// Licensed under the SCTG Development Non-Commercial License v2.0 (see LICENSE.md).
/**
 * Download of the language model of the search.
 *
 * It is large, so it is cut into fragments that are kept by the browser. After an interruption,
 * only the fragment that was being received starts again.
 */

/** Fragment, named after its digest: the same path always gives the same content. */
export interface ModelFragment {
  path: string
  sha256: string
  /** Size in bytes, to show the progress before the download. */
  size: number
}

/** File compressed, then cut. */
export interface ModelFile {
  /** Network, list of the pieces of words, and program that runs the network. */
  name: 'model' | 'vocabulary' | 'program'
  fragments: ModelFragment[]
}

/** List of the files, written by `searchModel.ts` during the build. */
export interface SearchModel {
  /** Vectors published for another model cannot be used. */
  id: string
  files: ModelFile[]
}

/** Name of the store of the browser. It only holds public files, the same for everyone. */
const STORE = 'search-model'

/** Slowest connection on which the model is downloaded without asking, in bytes per second. */
const FAST = 1_000_000

/** All the fragments, in the order of the download. */
const fragmentsOf = (model: SearchModel) => model.files.flatMap(({ fragments }) => fragments)

/** Total size of the download, in bytes. */
export function modelSize(model: SearchModel): number {
  return fragmentsOf(model).reduce((sum, { size }) => sum + size, 0)
}

/**
 * Tells whether the browser asks to spare the connection.
 *
 * Only some browsers know it. For the others, the speed of the first fragment decides.
 */
export function sparesData(): boolean {
  const { connection } = navigator as { connection?: { saveData?: boolean; type?: string; effectiveType?: string } }
  if (!connection) return false
  // `effectiveType` is a speed, and `4g` its best value, even on a cable.
  return Boolean(connection.saveData) || connection.type === 'cellular' || (connection.effectiveType ?? '4g') !== '4g'
}

/**
 * Tells how much of the model the browser already has.
 *
 * @returns The number of bytes, equal to {@link modelSize} once the download is complete.
 */
export async function storedSize(model: SearchModel): Promise<number> {
  const store = await caches.open(STORE)
  const known = new Set((await store.keys()).map(({ url }) => url))
  return fragmentsOf(model).filter(({ path }) => known.has(addressOf(path)))
    .reduce((sum, { size }) => sum + size, 0)
}

/** Complete address of a fragment, as the store of the browser writes it. */
function addressOf(path: string): string {
  return new URL(`${import.meta.env.BASE_URL}${path}`, location.href).href
}

/** Options of {@link downloadModel}. */
export interface DownloadOptions {
  /** Stops the download. The fragments already received are kept. */
  signal: AbortSignal
  /** Receives the number of bytes that the browser has, including those of earlier visits. */
  onProgress: (bytes: number) => void
  /** True when the reader asked for the model: even a slow connection then continues. */
  wanted: boolean
}

/**
 * Downloads the missing fragments, one after the other.
 *
 * A single one at a time leaves most of the connection to the documents being read.
 *
 * @returns False when the connection is too slow to continue without asking the reader.
 * @throws Error when a fragment cannot be received or kept, or when `signal` stops the download.
 */
export async function downloadModel(model: SearchModel, { signal, onProgress, wanted }: DownloadOptions): Promise<boolean> {
  const store = await caches.open(STORE)
  const fragments = fragmentsOf(model)
  const expected = new Set(fragments.map(({ path }) => addressOf(path)))
  // Fragments of an older model would use the disk of the reader for nothing.
  for (const request of await store.keys()) {
    if (!expected.has(request.url)) await store.delete(request)
  }

  let received = await storedSize(model)
  onProgress(received)
  for (const { path, sha256, size } of fragments) {
    const address = addressOf(path)
    if (await store.match(address)) continue
    const start = performance.now()
    // `no-store`: the browser would otherwise keep a second copy in its usual cache.
    const response = await fetch(address, { signal, cache: 'no-store' })
    if (!response.ok || !response.body) throw new Error(`HTTP ${response.status}`)
    const content = new Uint8Array(size)
    let length = 0
    const reader = response.body.getReader()
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      // Hosts without this file often answer with a page, whose length is different.
      if (length + value.length > size) throw new Error('Unexpected size')
      content.set(value, length)
      length += value.length
      onProgress(received + length)
    }
    // Checked before it is kept: a damaged fragment would break every later visit.
    if (await digestOf(content) !== sha256) throw new Error('Damaged fragment')
    await store.put(address, new Response(content))
    received += size
    // Measured on each fragment, because the reader may move from an office to a train. The last
    // one is not worth a question.
    const speed = size / ((performance.now() - start) / 1000)
    if (!wanted && speed < FAST && received < modelSize(model)) return false
  }
  return true
}

/** SHA-256 of a content, in hexadecimal. */
async function digestOf(content: Uint8Array<ArrayBuffer>): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', content))
  return [...digest].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

/**
 * Reads a file of the model, once it is downloaded.
 *
 * @throws Error when a fragment is missing: browsers may empty the store when the disk is full.
 */
export async function readModelFile(model: SearchModel, name: ModelFile['name']): Promise<ArrayBuffer> {
  const store = await caches.open(STORE)
  const { fragments } = model.files.find((file) => file.name === name)!
  const parts = await Promise.all(fragments.map(async ({ path }) => {
    const response = await store.match(addressOf(path))
    if (!response) throw new Error('Missing fragment')
    return response.blob()
  }))
  // A blob made of blobs is not copied, so the memory only holds the final content.
  return new Response(new Blob(parts).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
}

/** Removes the model from the disk of the reader. */
export async function removeModel(): Promise<void> {
  await caches.delete(STORE)
}
