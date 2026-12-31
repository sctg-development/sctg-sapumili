// Copyright (c) 2025-2026 Ronan LE MEILLAT, SCTG Development
// Licensed under the SCTG Development Non-Commercial License v2.0 (see LICENSE.md).
/** Conversation with the workers that read the shapes of a FreeCAD model. */
import type { ShapeAnswer, ShapeMesh, ShapeRequest } from '../workers/freecad.worker'

/** Reads shapes until it is closed. */
export interface ShapeReader {
  read: (content: Uint8Array) => Promise<ShapeMesh>
  /** Frees the memory. Requests without an answer never get one. */
  close: () => void
}

/** Several workers share the parts, but each one holds its own copy of OpenCascade. */
const MAX_WORKERS = 3

/** Starts the workers. Each part goes to the one that has the least left to read. */
export function openShapeReader(): ShapeReader {
  // One processor is left to the page, which must go on answering.
  const count = Math.max(1, Math.min(MAX_WORKERS, (navigator.hardwareConcurrency || 2) - 1))
  const workers = Array.from({ length: count }, () => {
    // Vite finds this file through this exact form, and builds it apart.
    const worker = new Worker(new URL('../workers/freecad.worker.ts', import.meta.url), { type: 'module' })
    const waiting = new Map<number, { size: number; resolve: (mesh: ShapeMesh) => void; reject: (error: Error) => void }>()
    worker.addEventListener('message', ({ data }: MessageEvent<ShapeAnswer>) => {
      const request = waiting.get(data.id)
      waiting.delete(data.id)
      if (data.mesh) request?.resolve(data.mesh)
      else request?.reject(new Error(data.error))
    })
    // The worker could not be loaded, or has no memory left: nobody will answer any more.
    worker.addEventListener('error', () => {
      for (const { reject } of waiting.values()) reject(new Error('The worker stopped'))
      waiting.clear()
    })
    return { worker, waiting }
  })
  let last = 0
  // The size of the file gives a fair idea of the time.
  const load = (index: number) => [...workers[index].waiting.values()].reduce((sum, { size }) => sum + size, 0)
  return {
    read: (content) => new Promise((resolve, reject) => {
      const { worker, waiting } = workers[workers.map((_, index) => index).sort((a, b) => load(a) - load(b))[0]]
      last += 1
      waiting.set(last, { size: content.length, resolve, reject })
      worker.postMessage({ id: last, content } satisfies ShapeRequest, [content.buffer])
    }),
    close: () => workers.forEach(({ worker }) => worker.terminate()),
  }
}
