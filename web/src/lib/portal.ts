// Copyright (c) 2025-2026 Ronan LE MEILLAT, SCTG Development
// Licensed under the SCTG Development Non-Commercial License v2.0 (see LICENSE.md).
/** Public presentation of the site, prepared from `portal.yaml` by the build. */
import type { FileNode, Language } from '../types'

/** Text that is either the same for everyone or given per language. */
export type Localized = string | Partial<Record<Language, string>>

/** AI service that the site is allowed to contact. */
export interface AiEndpoint {
  name: string
  /** Language spoken by the service. Most of them follow the one of OpenAI. */
  protocol: 'openai' | 'anthropic'
  /** Address before `/chat/completions` or `/messages`, without a final slash. */
  url: string
  /** Models offered at first. Each reader can change them. */
  models: string[]
}

/**
 * What everyone can read before signing in.
 *
 * The titles of the sections are not here on purpose: they can be confidential, so they
 * are only in the encrypted list of documents.
 */
export interface Portal {
  title: Localized
  tagline?: Localized
  /** Address of the logo, relative to the root of the site. */
  logo: string
  contact?: { name: string; url?: string; email?: string }
  /** Services of the AI assistant. Without them, the site has no assistant. */
  ai?: AiEndpoint[]
  /** Text of the home page, in Markdown. */
  home: Localized
}

/**
 * Chooses the text to show for a language.
 *
 * @param text - Text from `portal.yaml` or from the manifest.
 * @param language - Language of the interface.
 * @returns The text in this language, else in English, else in any language: a text in
 *   the wrong language is more useful than an empty space.
 */
export function localize(text: Localized | undefined, language: Language): string {
  if (text === undefined || typeof text === 'string') return text ?? ''
  return text[language] ?? text.en ?? Object.values(text)[0] ?? ''
}

/**
 * Gives the name to display for a section.
 *
 * @param node - Top-level folder.
 * @param language - Language of the interface.
 * @returns The title of `portal.yaml`, or the name of the folder when there is none.
 */
export function nodeTitle(node: FileNode, language: Language): string {
  return localize(node.title, language) || node.name
}
