// Copyright (c) 2025-2026 Ronan LE MEILLAT, SCTG Development
// Licensed under the SCTG Development Non-Commercial License v2.0 (see LICENSE.md).
/** Page of the CAD viewer, displayed in a frame by `DxfViewer.tsx`. */
import { AcEdOpenMode } from '@mlightcad/cad-simple-viewer'
import { i18n, MlCadViewer } from '@mlightcad/cad-viewer'
// A relative path, because the package does not declare its style sheet.
import '../../node_modules/@mlightcad/cad-viewer/dist/cad-viewer.css'
import ElementPlus from 'element-plus'
import 'element-plus/dist/index.css'
import { createApp, h } from 'vue'
import type { CadLoadMessage, CadReadyMessage } from './messages'

/**
 * Starts the CAD viewer on a plan.
 *
 * The application is only created once the plan is known. Starting it empty and giving
 * it the file later would open two drawings one after the other.
 */
function show({ data, fileName, locale }: CadLoadMessage) {
  // Copied into a fresh array: `File` does not accept shared memory.
  const localFile = new File([new Uint8Array(data)], fileName, { type: 'application/dxf' })
  const app = createApp({
    render: () => h(MlCadViewer, {
      localFile,
      locale,
      theme: 'light',
      // Plans are published to be read: editing a copy in the browser would mislead.
      mode: AcEdOpenMode.Read,
      // Fonts come from this site. The default address is an outside server, which
      // would learn when someone opens a plan.
      baseUrl: `${window.location.origin}${import.meta.env.BASE_URL}cad-data/`,
    }),
  })
  app.use(ElementPlus)
  app.use(i18n)
  app.mount('#cad-root')
}

/** Accepts the first plan sent by the page of the same site, and nothing else. */
function handleMessage(event: MessageEvent<CadLoadMessage>) {
  if (event.origin !== window.location.origin || event.source !== window.parent) return
  if (event.data?.type !== 'cad:load') return
  window.removeEventListener('message', handleMessage)
  show(event.data)
}

window.addEventListener('message', handleMessage)
// Announced last: the answer may come immediately.
const ready: CadReadyMessage = { type: 'cad:ready' }
window.parent.postMessage(ready, window.location.origin)
