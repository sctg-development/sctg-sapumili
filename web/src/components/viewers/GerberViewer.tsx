// Copyright (c) 2025-2026 Ronan LE MEILLAT, SCTG Development
// Licensed under the SCTG Development Non-Commercial License v2.0 (see LICENSE.md).
import { TracespaceViewer } from '@sctg/tracespace-view'
import { useEffect, useState } from 'react'

/** Shows the layers of a printed circuit board from a `.gerber.zip` archive. */
export default function GerberViewer({ data }: { data: Uint8Array }) {
  const [uri, setUri] = useState<string | null>(null)

  useEffect(() => {
    // The component only accepts a `data:` address, hence this conversion instead of
    // the lighter blob address used by the other viewers.
    const reader = new FileReader()
    reader.onload = () => setUri(reader.result as string)
    reader.readAsDataURL(new Blob([data.slice()], { type: 'application/zip' }))
    return () => { reader.onload = null }
  }, [data])

  if (!uri) return null
  return (
    <TracespaceViewer
      file={uri}
      // Its storage would keep a decrypted copy of the board in the browser.
      useStorage={false}
      showNav
      showLoadFiles={false}
      showPageTitle={false}
      showPageTitleLogo={false}
      // Statistics are never offered: readers must not be tracked.
      showAnalyticsOptin={false}
    />
  )
}
