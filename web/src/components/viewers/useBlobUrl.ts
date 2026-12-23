// Copyright (c) 2025-2026 Ronan LE MEILLAT, SCTG Development
// Licensed under the SCTG Development Non-Commercial License v2.0 (see LICENSE.md).
import { useEffect, useState } from 'react'

/**
 * Gives a temporary address to bytes held in memory.
 *
 * @param data - Content of the document.
 * @param type - MIME type, needed by the browser to choose how to display it.
 * @returns The address, or `null` during the first rendering.
 */
export function useBlobUrl(data: Uint8Array, type: string): string | null {
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => {
    // `slice` copies exactly the document, even when `data` is a view on a larger buffer.
    const next = URL.createObjectURL(new Blob([data.slice()], { type }))
    // The address is an external resource with a life of its own, hence the effect.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setUrl(next)
    // Releases the decrypted copy as soon as the document is closed.
    return () => URL.revokeObjectURL(next)
  }, [data, type])
  return url
}
