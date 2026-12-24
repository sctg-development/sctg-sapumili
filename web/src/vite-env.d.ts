// Copyright (c) 2025-2026 Ronan LE MEILLAT, SCTG Development
// Licensed under the SCTG Development Non-Commercial License v2.0 (see LICENSE.md).
/// <reference types="vite/client" />

/** Presentation of the site, provided by `portal.ts` during the build. */
declare module 'virtual:portal' {
  const portal: import('./lib/portal').Portal
  export default portal
}

/** Colours chosen in `portal.yaml`. */
declare module 'virtual:portal.css' {}

/** Files of the language model, listed by `searchModel.ts` during the build. */
declare module 'virtual:search-model' {
  const model: import('./lib/searchModel').SearchModel
  export default model
}
