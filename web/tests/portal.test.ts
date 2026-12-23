// Copyright (c) 2025-2026 Ronan LE MEILLAT, SCTG Development
// Licensed under the SCTG Development Non-Commercial License v2.0 (see LICENSE.md).
/** Tests of the presentation read from `portal.yaml`. */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { loadPortal } from '../portal'
import { localize, nodeTitle } from '../src/lib/portal'

// A new folder for each test, since the function reads real files.
let directory: string
beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'portal-'))
  // The home text is required, but its content does not matter here.
  writeFileSync(join(directory, 'home.en.md'), 'Hello')
})
afterEach(() => rmSync(directory, { recursive: true }))

/** Writes a `portal.yaml` file, then reads it. */
function load(yaml: string) {
  writeFileSync(join(directory, 'portal.yaml'), yaml)
  return loadPortal(directory)
}

describe('loadPortal', () => {
  it('never publishes the sections nor the access rules', () => {
    // Their titles may be confidential. They only belong to the encrypted list.
    const loaded = load('title: Site\nsections:\n  - folder: Secret-project\naccess: { Secret-project: big-customer }\n')
    expect(JSON.stringify(loaded)).not.toMatch(/Secret-project|big-customer/)
  })

  it('turns colours into style variables', () => {
    expect(load('title: Site\ncolors: { primary: "#1a6e42" }').css).toContain('--primary: #1a6e42;')
    // Without colours, those of the viewer are used.
    expect(load('title: Site').css).toBe('')
  })

  it('explains what is wrong', () => {
    // Each line is a mistake that an author can easily make.
    expect(() => load('titel: Site')).toThrow('unknown key "titel"')
    // German is not a language of the interface, so nobody would see this text.
    expect(() => load('title: { de: Seite }')).toThrow('"title" must be a text')
    // Names of colours are refused: the contrast could not be computed.
    expect(() => load('title: Site\ncolors: { primary: red }')).toThrow('must be written like')
    expect(() => load('title: Site\ncolors: { primary: "#ffee88" }')).toThrow('too light')
    expect(() => load('title: Site\nlogo: missing.svg')).toThrow('logo not found')
    // A `javascript:` address would run in the page of the reader.
    expect(() => load('title: Site\ncontact: { name: A, url: "javascript:x" }')).toThrow('https://')
  })
})

describe('localize', () => {
  it('falls back to English, then to any language', () => {
    expect(localize({ en: 'Plans', fr: 'Dessins' }, 'fr')).toBe('Dessins')
    expect(localize({ en: 'Plans', fr: 'Dessins' }, 'zh')).toBe('Plans')
    // Wrong language, but better than an empty title.
    expect(localize({ fr: 'Dessins' }, 'en')).toBe('Dessins')
    // A name of product is often not translated.
    expect(localize('Same', 'zh')).toBe('Same')
  })

  it('uses the folder name for a section without title', () => {
    expect(nodeTitle({ id: 'a', name: 'Plans', type: 'folder' }, 'en')).toBe('Plans')
  })
})
