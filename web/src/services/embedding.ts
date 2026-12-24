// Copyright (c) 2025-2026 Ronan LE MEILLAT, SCTG Development
// Licensed under the SCTG Development Non-Commercial License v2.0 (see LICENSE.md).
/** Conversation with the worker that runs the language model. */
import { readModelFile, type SearchModel } from '../lib/searchModel'
import type { QueryMessage, StartMessage, WorkerAnswer } from '../workers/embedding.worker'

/** Open model. It uses about 200 MB of memory until it is closed. */
export interface Embedder {
  /** Gives the vector of a query. */
  embed: (text: string) => Promise<Float32Array>
  /** Frees the memory. Queries without an answer never get one. */
  close: () => void
}

/**
 * Starts a worker with the model.
 *
 * It returns at once: the first query waits until the model is open, and fails if it cannot be.
 */
export function openEmbedder(model: SearchModel): Embedder {
  // Vite finds this file through this exact form, and builds it apart.
  const worker = new Worker(new URL('../workers/embedding.worker.ts', import.meta.url), { type: 'module' })
  const waiting = new Map<number, { resolve: (vector?: Float32Array) => void; reject: (error: Error) => void }>()
  let last = 0
  /** Sends a message and waits for the answer with the same number. */
  const ask = (id: number, message: StartMessage | QueryMessage, transfer: Transferable[] = []) =>
    new Promise<Float32Array | undefined>((resolve, reject) => {
      waiting.set(id, { resolve, reject })
      worker.postMessage(message, transfer)
    })
  worker.addEventListener('message', ({ data }: MessageEvent<WorkerAnswer>) => {
    const request = waiting.get(data.id)
    waiting.delete(data.id)
    if (data.error !== undefined) request?.reject(new Error(data.error))
    else request?.resolve(data.vector)
  })
  // The worker itself could not be loaded or stopped: nobody will answer any more.
  worker.addEventListener('error', () => {
    for (const { reject } of waiting.values()) reject(new Error('The worker stopped'))
    waiting.clear()
  })

  const opened = (async () => {
    const [network, vocabulary, program] = await Promise.all(
      (['model', 'vocabulary', 'program'] as const).map((name) => readModelFile(model, name)))
    // Transferred and not copied: the network alone takes 65 MB once decompressed.
    await ask(0, { model: network, vocabulary, program }, [network, vocabulary, program])
  })()
  // The failure is given to each query. Without this, the browser would also report it alone.
  opened.catch(() => undefined)

  return {
    async embed(text) {
      await opened
      const vector = await ask(++last, { id: last, text })
      if (!vector) throw new Error('Empty answer')
      return vector
    },
    close: () => worker.terminate(),
  }
}
