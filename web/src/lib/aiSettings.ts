// Copyright (c) 2025-2026 Ronan LE MEILLAT, SCTG Development
// Licensed under the SCTG Development Non-Commercial License v2.0 (see LICENSE.md).
/** Services, keys and models chosen by the reader for the AI assistant. */
import type { AiEndpoint } from './portal'

/** Choices of the reader for one service. */
export interface EndpointSettings {
  apiKey: string
  models: string[]
}

/** All the choices, by address of service, and the model used last. */
export interface AiSettings {
  endpoints: Record<string, EndpointSettings>
  current?: ModelChoice
  /** True when private documents are sent without asking each time, by choice of the reader. */
  skipWarning?: boolean
}

/** One model of one service. */
export interface ModelChoice {
  url: string
  model: string
}

/**
 * Place of the settings in the browser.
 *
 * It holds the address of the site, because several sites can share the same storage on a
 * host such as GitHub Pages. This avoids mixing them; it does not hide the keys from them.
 */
export const STORAGE_KEY = `sapumili.ai:${import.meta.env.BASE_URL}`

/** Reads the settings. Unreadable ones count as none: they are quick to enter again. */
export function loadAiSettings(): AiSettings {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') as Partial<AiSettings>
    return { ...saved, endpoints: saved.endpoints ?? {} }
  } catch {
    return { endpoints: {} }
  }
}

/** Writes the settings, or erases everything when nothing chosen by the reader is left. */
export function saveAiSettings(settings: AiSettings) {
  const used = Object.values(settings.endpoints).some(({ apiKey, models }) => apiKey || models.length > 0)
  // The services of this computer need no key, but the choice about the warning still counts.
  if (used || settings.skipWarning) localStorage.setItem(STORAGE_KEY, JSON.stringify(settings))
  else localStorage.removeItem(STORAGE_KEY)
}

/** Tells whether a service is a program on the computer of the reader. */
export function isLocal(url: string): boolean {
  // The build only accepts `http` for these.
  return url.startsWith('http://')
}

/** Settings of a service: those of the reader, else the suggestions of the site. */
export function endpointSettings(settings: AiSettings, { url, models }: AiEndpoint): EndpointSettings {
  return settings.endpoints[url] ?? { apiKey: '', models }
}

/**
 * Lists the models that can be used now.
 *
 * @param settings - Choices of the reader.
 * @param endpoints - Services allowed by the site. Others are ignored, even when a former
 *   version of the site had them.
 */
export function usableModels(settings: AiSettings, endpoints: AiEndpoint[]): (ModelChoice & { name: string })[] {
  return endpoints.flatMap((endpoint) => {
    const { apiKey, models } = endpointSettings(settings, endpoint)
    // Services on the web always need a key; local programs rarely do.
    if (!apiKey && !isLocal(endpoint.url)) return []
    return models.map((model) => ({ url: endpoint.url, model, name: endpoint.name }))
  })
}
