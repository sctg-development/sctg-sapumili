// Copyright (c) 2025-2026 Ronan LE MEILLAT, SCTG Development
// Licensed under the SCTG Development Non-Commercial License v2.0 (see LICENSE.md).
import { useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import type { CadLoadMessage, CadReadyMessage } from '../../iframe/messages'

/**
 * Shows a DXF plan with the CAD viewer, which lives in its own page.
 *
 * The CAD viewer is a Vue application with global styles and shortcuts. A frame keeps
 * them away from the rest of the site, and closing the document frees all its memory.
 */
export default function DxfViewer({ data, fileName }: { data: Uint8Array; fileName: string }) {
  const { i18n } = useTranslation()
  const frame = useRef<HTMLIFrameElement>(null)
  // The CAD viewer only speaks English and Chinese.
  const locale = i18n.language.startsWith('zh') ? 'zh' : 'en'

  useEffect(() => {
    /** Sends the plan when the frame says that it is ready to receive it. */
    function handleMessage(event: MessageEvent<CadReadyMessage>) {
      const target = frame.current?.contentWindow
      // Both checks matter: another page must not be able to obtain the plan.
      if (!target || event.source !== target || event.origin !== window.location.origin) return
      if (event.data?.type !== 'cad:ready') return
      // The frame announces itself once per load, so the plan is sent exactly once.
      const message: CadLoadMessage = { type: 'cad:load', data, fileName, locale }
      target.postMessage(message, window.location.origin)
    }
    window.addEventListener('message', handleMessage)
    return () => window.removeEventListener('message', handleMessage)
  }, [data, fileName, locale])

  return (
    <iframe
      ref={frame}
      // A new language reloads the frame: the CAD viewer reads it only at start-up.
      key={locale}
      src={`${import.meta.env.BASE_URL}cad.html`}
      title={fileName}
      className="size-full border-0"
    />
  )
}
