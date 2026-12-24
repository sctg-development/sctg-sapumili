// Copyright (c) 2025-2026 Ronan LE MEILLAT, SCTG Development
// Licensed under the SCTG Development Non-Commercial License v2.0 (see LICENSE.md).
import { TracespaceViewer } from '@sctg/tracespace-view'
import { useMemo } from 'react'

/** Shows the layers of a printed circuit board from a `.gerber.zip` archive. */
export default function GerberViewer({ data }: { data: Uint8Array }) {
  // Given as a file and not as an address: the component would download the address again, even
  // a `data:` one, which the security policy refuses. Kept between two displays, because the
  // component loads the board again whenever it receives another object.
  const file = useMemo(() => new File([data.slice()], 'board.zip', { type: 'application/zip' }), [data])

  return (
    <TracespaceViewer
      file={file}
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
