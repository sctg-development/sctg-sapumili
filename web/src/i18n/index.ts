// Copyright (c) 2025-2026 Ronan LE MEILLAT, SCTG Development
// Licensed under the SCTG Development Non-Commercial License v2.0 (see LICENSE.md).
/** Translations of the interface. Importing this file is enough to initialize them. */
import i18n from 'i18next'
import { initReactI18next } from 'react-i18next'

import type { Language } from '../types'
import en from './locales/en.json'
import fr from './locales/fr.json'
import zh from './locales/zh.json'

/** Languages offered to the reader, in the order of the language switcher. */
export const LANGUAGES: readonly { code: Language; label: string }[] = [
  { code: 'fr', label: 'FR' },
  { code: 'en', label: 'EN' },
  { code: 'zh', label: '中' },
]

/** localStorage key of the chosen language. It is a preference, not a secret. */
const LANGUAGE_KEY = 'sapumili_language'

/**
 * Reduces any language tag to a supported language.
 *
 * @param tag - Value such as `fr-CA`, or nothing.
 * @returns The matching language, English being the default for a public site.
 */
export function toLanguage(tag: string | null | undefined): Language {
  const short = (tag ?? '').toLowerCase().split('-')[0]
  return LANGUAGES.find(({ code }) => code === short)?.code ?? 'en'
}

/**
 * Changes the interface language and remembers it for the next visit.
 *
 * @param language - Language chosen by the reader.
 */
export function changeLanguage(language: Language): void {
  localStorage.setItem(LANGUAGE_KEY, language)
  // Screen readers and hyphenation rely on this attribute.
  document.documentElement.lang = language
  void i18n.changeLanguage(language)
}

// A previous choice wins over the browser setting.
const initial = toLanguage(localStorage.getItem(LANGUAGE_KEY) ?? navigator.language)
document.documentElement.lang = initial

void i18n.use(initReactI18next).init({
  resources: { en: { translation: en }, fr: { translation: fr }, zh: { translation: zh } },
  lng: initial,
  fallbackLng: 'en',
  // React already escapes what it displays; doing it twice would show entities.
  interpolation: { escapeValue: false },
})

export default i18n
