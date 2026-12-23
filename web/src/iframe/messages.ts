// Copyright (c) 2025-2026 Ronan LE MEILLAT, SCTG Development
// Licensed under the SCTG Development Non-Commercial License v2.0 (see LICENSE.md).
/** Messages exchanged between the page and the frame of the CAD viewer. */

/** Sent once by the frame, when it can receive a plan. */
export interface CadReadyMessage {
  type: 'cad:ready'
}

/** Answer of the page, with the decrypted plan. */
export interface CadLoadMessage {
  type: 'cad:load'
  data: Uint8Array
  fileName: string
  locale: 'en' | 'zh'
}
