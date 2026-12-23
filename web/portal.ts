// Copyright (c) 2025-2026 Ronan LE MEILLAT, SCTG Development
// Licensed under the SCTG Development Non-Commercial License v2.0 (see LICENSE.md).
/** Reads the presentation of a site (`portal.yaml` and Markdown texts) for the build. */
import { existsSync, readFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import type { Plugin } from 'vite'
import { parse } from 'yaml'
import type { AiEndpoint, Localized, Portal } from './src/lib/portal'

/** Languages of the interface. The order is the one of the fallback. */
const LANGUAGES = ['en', 'fr', 'zh'] as const

/** Keys of `portal.yaml`. `sections` and `access` are only read by `rencrypt`. */
const KEYS = ['title', 'tagline', 'logo', 'contact', 'colors', 'sections', 'access', 'ai']

/**
 * Colours that can be chosen, with the style variables that depend on each of them.
 *
 * Few on purpose: other shades are derived from them or are neutral, so that a new
 * project cannot end up with unreadable texts by forgetting one.
 */
const COLORS: Record<string, string[]> = {
  primary: ['--primary', '--accent', '--color-tech-red'],
  background: ['--background'],
  surface: ['--surface', '--overlay', '--color-paper-50'],
  border: ['--border'],
}

/** Result of the reading: the public data, the style and the folder of the files. */
export interface LoadedPortal {
  portal: Portal
  css: string
  /** Logo to publish, or `null` to keep the one of the viewer. */
  logoFile: string | null
}

/** Checks that a value is a text, or one text per known language. */
function readLocalized(value: unknown, key: string): Localized {
  if (typeof value === 'string') return value
  const entries = Object.entries((value ?? {}) as Record<string, unknown>)
  const valid = entries.length > 0
    && entries.every(([code, text]) => LANGUAGES.includes(code as 'en') && typeof text === 'string')
  if (!valid) throw new Error(`portal.yaml: "${key}" must be a text, or texts by language (${LANGUAGES.join(', ')})`)
  return value as Localized
}

/** Refuses unknown keys: they are nearly always typing errors, otherwise unnoticed. */
function checkKeys(value: object, allowed: string[], where: string) {
  const unknown = Object.keys(value).find((key) => !allowed.includes(key))
  if (unknown) throw new Error(`portal.yaml: unknown key "${unknown}" in ${where} (allowed: ${allowed.join(', ')})`)
}

/** Relative brightness of a colour, from 0 to 1, as defined by the WCAG standard. */
function luminance(color: string): number {
  const [red, green, blue] = [1, 3, 5].map((start) => {
    const value = parseInt(color.slice(start, start + 2), 16) / 255
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue
}

/** Converts the chosen colours into style rules. */
function readColors(colors: Record<string, unknown>): string {
  checkKeys(colors, Object.keys(COLORS), 'colors')
  const rules = Object.entries(colors).flatMap(([name, value]) => {
    // Only this notation: any other text would be copied as is into the style sheet.
    if (typeof value !== 'string' || !/^#[0-9a-f]{6}$/i.test(value)) {
      throw new Error(`portal.yaml: colour "${name}" must be written like "#1a7f4b", with quotes`)
    }
    // The text of the buttons is nearly white. The standard asks for a contrast of 4.5.
    if (name === 'primary' && 1.05 / (luminance(value) + 0.05) < 4.5) {
      throw new Error(`portal.yaml: colour "primary" (${value}) is too light to read a text on it, choose a darker one`)
    }
    return COLORS[name].map((variable) => `${variable}: ${value};`)
  })
  // `html.light` is more precise than `.light`, so these values win in any order.
  return rules.length > 0 ? `html.light { ${rules.join(' ')} }\n` : ''
}

/** Reads the contact, whose links are checked because they become clickable. */
function readContact(value: Record<string, unknown>): Portal['contact'] {
  checkKeys(value, ['name', 'url', 'email'], 'contact')
  if (Object.values(value).some((text) => typeof text !== 'string')) throw new Error('portal.yaml: "contact" only holds texts')
  const contact = value as { name?: string; url?: string; email?: string }
  if (!contact.name) throw new Error('portal.yaml: "contact" needs a "name"')
  if (contact.url && !contact.url.startsWith('https://')) throw new Error('portal.yaml: the contact "url" must start with https://')
  return { ...contact, name: contact.name }
}

/**
 * Form of the address of an AI service.
 *
 * It is copied into the security policy, where a space, a `;` or a `*` would open more than
 * wanted. Only `https`, as the key of the reader travels with each request, or a program
 * running on the computer of the reader, such as Ollama.
 */
const AI_URL = /^(https:\/\/[a-z0-9.-]+|http:\/\/(localhost|127\.0\.0\.1))(:\d+)?(\/[\w.~-]+)*$/i

/** Tells whether a value is a list of texts. */
const isTextList = (value: unknown): value is string[] => Array.isArray(value) && value.every((item) => typeof item === 'string')

/** Reads the AI services. The groups without AI are checked but never published. */
function readAi(value: Record<string, unknown>): AiEndpoint[] {
  checkKeys(value, ['endpoints', 'denied_groups'], 'ai')
  if (!isTextList(value.denied_groups ?? [])) throw new Error('portal.yaml: "denied_groups" must be a list of groups')
  if (!Array.isArray(value.endpoints) || value.endpoints.length === 0) throw new Error('portal.yaml: "ai" needs a list of "endpoints"')
  const endpoints = value.endpoints.map((endpoint: Record<string, unknown>): AiEndpoint => {
    checkKeys(endpoint, ['name', 'url', 'models', 'protocol'], 'ai.endpoints')
    const { name, url, models = [], protocol = 'openai' } = endpoint
    if (typeof name !== 'string' || !name) throw new Error('portal.yaml: each AI endpoint needs a "name"')
    if (typeof url !== 'string' || !AI_URL.test(url)) {
      throw new Error(`portal.yaml: the address of "${name}" must look like https://host/v1, or http://localhost:11434/v1, without a final slash`)
    }
    if (!isTextList(models)) throw new Error(`portal.yaml: "models" of "${name}" must be a list of names`)
    if (protocol !== 'openai' && protocol !== 'anthropic') throw new Error(`portal.yaml: "protocol" of "${name}" must be openai or anthropic`)
    return { name, protocol, url, models }
  })
  // The key of the reader is stored by address: two services would share it by mistake.
  const twice = endpoints.find(({ url }, index) => endpoints.findIndex((other) => other.url === url) !== index)
  if (twice) throw new Error(`portal.yaml: the AI address ${twice.url} is listed twice`)
  return endpoints
}

/**
 * Reads and checks the presentation of a site.
 *
 * @param directory - Folder with `portal.yaml`, one `home.<language>.md` per language and,
 *   if wanted, a logo.
 * @returns The data for the site.
 * @throws Error explaining what to correct. A build that stops is better than a site
 *   published with a missing text.
 */
export function loadPortal(directory: string): LoadedPortal {
  const data = parse(readFileSync(join(directory, 'portal.yaml'), 'utf8')) as Record<string, unknown>
  checkKeys(data, KEYS, 'the file')

  const home: Partial<Record<(typeof LANGUAGES)[number], string>> = {}
  for (const language of LANGUAGES) {
    const file = join(directory, `home.${language}.md`)
    if (existsSync(file)) home[language] = readFileSync(file, 'utf8')
  }
  if (Object.keys(home).length === 0) throw new Error(`${directory}: at least one home.<language>.md file is needed`)

  if (data.logo !== undefined && typeof data.logo !== 'string') throw new Error('portal.yaml: "logo" must be a file name')
  const logoFile = data.logo ? join(directory, data.logo) : null
  if (logoFile && !existsSync(logoFile)) throw new Error(`portal.yaml: logo not found: ${logoFile}`)

  return {
    logoFile,
    css: readColors((data.colors ?? {}) as Record<string, unknown>),
    // Each field is copied by name. `data` as a whole would publish the sections and the groups.
    portal: {
      title: readLocalized(data.title, 'title'),
      ...(data.tagline ? { tagline: readLocalized(data.tagline, 'tagline') } : {}),
      ...(data.contact ? { contact: readContact(data.contact as Record<string, unknown>) } : {}),
      ...(data.ai ? { ai: readAi(data.ai as Record<string, unknown>) } : {}),
      logo: logoFile ? `portal/${basename(logoFile)}` : 'logo.svg',
      home,
    },
  }
}

/** Names under which the site imports the result. Vite resolves them with this plugin. */
const DATA_ID = 'virtual:portal'
const STYLE_ID = 'virtual:portal.css'

/**
 * Vite plugin giving the presentation to the site.
 *
 * It is included at build time rather than downloaded, so that the page appears at once
 * with its own title and colours.
 *
 * @param directory - Folder given to {@link loadPortal}.
 */
export function portalPlugin(directory: string): Plugin {
  const { portal, css, logoFile } = loadPortal(directory)
  return {
    name: 'portal',
    resolveId(id) {
      // The first character is a convention: other plugins must leave this name alone.
      if (id === DATA_ID) return `\0${DATA_ID}`
      // Not for the style, which must go through the usual treatment of `.css` files.
      if (id === STYLE_ID) return STYLE_ID
    },
    load(id) {
      if (id === `\0${DATA_ID}`) return `export default ${JSON.stringify(portal)}`
      if (id === STYLE_ID) return css
    },
    transformIndexHtml(html, { path }) {
      // Search engines and link previews read this title, not the one set by the page.
      const title = typeof portal.title === 'string' ? portal.title : portal.title.en ?? Object.values(portal.title)[0]
      const escaped = title.replace(/&/g, '&amp;').replace(/</g, '&lt;')
      return path.endsWith('index.html') ? html.replace(/<title>.*<\/title>/, `<title>${escaped}</title>`) : html
    },
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        if (!logoFile || !request.url?.endsWith(`/${portal.logo}`)) return next()
        // Browsers refuse to draw an SVG that is not declared as such.
        if (logoFile.endsWith('.svg')) response.setHeader('Content-Type', 'image/svg+xml')
        response.end(readFileSync(logoFile))
      })
    },
    generateBundle() {
      if (logoFile) this.emitFile({ type: 'asset', fileName: portal.logo, source: readFileSync(logoFile) })
    },
  }
}
