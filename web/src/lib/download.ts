// Copyright (c) 2025-2026 Ronan LE MEILLAT, SCTG Development
// Licensed under the SCTG Development Non-Commercial License v2.0 (see LICENSE.md).
/**
 * Offers bytes to the reader as a file download.
 *
 * @param name - Suggested file name.
 * @param content - Bytes, or a blob already built.
 */
export function downloadFile(name: string, content: Uint8Array | Blob): void {
  // `slice` gives an exact copy: `content.buffer` could hold more than the file when the
  // array is a view on a larger buffer.
  const blob = content instanceof Blob ? content : new Blob([content.slice()])
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  // Without this, the decrypted document would stay in memory until the tab closes.
  URL.revokeObjectURL(url)
}
