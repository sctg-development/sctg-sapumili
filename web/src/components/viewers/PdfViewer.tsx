// Copyright (c) 2025-2026 Ronan LE MEILLAT, SCTG Development
// Licensed under the SCTG Development Non-Commercial License v2.0 (see LICENSE.md).
import { useBlobUrl } from './useBlobUrl'

/**
 * Shows a PDF with the viewer built into the browser.
 *
 * It is the lightest solution, and it already offers search, zoom and printing.
 */
export default function PdfViewer({ data, fileName }: { data: Uint8Array; fileName: string }) {
  const url = useBlobUrl(data, 'application/pdf')
  if (!url) return null
  return <iframe src={url} title={fileName} className="size-full border-0 bg-white" />
}
