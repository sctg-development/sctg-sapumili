// Copyright (c) 2025-2026 Ronan LE MEILLAT, SCTG Development
// Licensed under the SCTG Development Non-Commercial License v2.0 (see LICENSE.md).
/** Tests of the helpers that hold no state. */
import { describe, expect, it } from 'vitest'
import { toLanguage } from '../src/i18n'
import en from '../src/i18n/locales/en.json'
import fr from '../src/i18n/locales/fr.json'
import zh from '../src/i18n/locales/zh.json'
import { mergeManifests } from '../src/lib/library'
import { findSymbol, hashFromPath, symbolPrefix, type SymbolLocation } from '../src/lib/codeIndex'
import { JumpHistory } from '../src/lib/history'
import { decodeText } from '../src/lib/text'
import { findCounterpart, flattenNodes, sanitizeZipSegment, sectionLanguages, sectionNodes, zipEntryPath } from '../src/lib/tree'
import type { FileNode, GroupList, Manifest } from '../src/types'

/** Section available in two languages, with the same document in both. */
// Same shape as in the manifest written by `rencrypt`.
const section: FileNode = {
  id: 'Manuals', name: 'Manuals', type: 'folder',
  children: (['en', 'fr'] as const).map((lang) => ({
    id: `Manuals_${lang}`, name: lang, type: 'folder', lang,
    children: [{ id: `${lang}_guide`, name: 'guide.pdf', type: 'pdf', path: `encrypted/${lang}.age`, lang }],
  })),
}

describe('decodeText', () => {
  it('reads the encodings of old sources', () => {
    // The same letter, as written by three generations of tools.
    expect(decodeText(new Uint8Array([0xc3, 0xa9]))).toBe('é')
    // No UTF-8 text can hold this byte alone.
    expect(decodeText(new Uint8Array([0xe9, 0x20]))).toBe('é ')
    // The first two bytes are a mark, which must not be shown.
    expect(decodeText(new Uint8Array([0xff, 0xfe, 0xe9, 0x00]))).toBe('é')
    expect(decodeText(new Uint8Array([0xfe, 0xff, 0x00, 0xe9]))).toBe('é')
  })
})

describe('tree', () => {
  it('finds the languages and the content of a section', () => {
    expect(sectionLanguages(section)).toEqual(['en', 'fr'])
    expect(sectionNodes(section, 'fr')[0].path).toBe('encrypted/fr.age')
    // A section without the wanted language shows everything rather than nothing.
    expect(sectionNodes(section, 'zh')).toHaveLength(2)
  })

  it('does not take a file folder for a language', () => {
    // Children inherit `lang` from their parent: only the folder name counts.
    const child: FileNode = { id: 'x', name: 'pumps', type: 'folder', lang: 'en' }
    expect(sectionLanguages({ ...section, children: [child] })).toEqual([])
  })

  it('finds the same document in another language', () => {
    // Paths differ between languages, so the match is made on names.
    const current = sectionNodes(section, 'en')[0]
    expect(findCounterpart(sectionNodes(section, 'fr'), current)?.path).toBe('encrypted/fr.age')
  })

  it('rebuilds the original folders in the archive', () => {
    // One section, two languages and two files.
    expect(flattenNodes([section])).toHaveLength(5)
    expect(zipEntryPath([section], 'encrypted/fr.age')).toBe('Manuals/fr/guide.pdf')
    // Can happen when the site is republished while a selection is open.
    expect(zipEntryPath([section], 'encrypted/none.age')).toBeUndefined()
  })

  it('never lets a name leave the archive folder', () => {
    // A hostile manifest could otherwise write anywhere at extraction.
    // Two dots alone mean "parent folder" and must disappear completely.
    expect(sanitizeZipSegment('..')).toBe('file')
    expect(sanitizeZipSegment('../../etc')).toBe('..-..-etc')
  })
})

describe('symbol index', () => {
  // Only the presence of this object matters, not its values.
  const location: SymbolLocation = { file_hash: 'a', original_path: 'p.cpp', line: 1, column: 1, kind: 'class' }

  it('computes the same prefixes as the Rust tool', () => {
    // Same examples as `computes_symbol_prefixes` in rencrypt: change both.
    expect(symbolPrefix('Calibrate')).toBe('ca')
    expect(symbolPrefix('A')).toBe('misc')
    expect(symbolPrefix('_hidden')).toBe('_h')
    // Accents are dropped by both sides; one letter is then too short for a prefix.
    expect(symbolPrefix('éa')).toBe('misc')
  })

  it('prefers the exact case', () => {
    // Two symbols that only differ by their case, frequent in C++.
    const chunk = { symbols: { run: [], Run: [location] } }
    expect(findSymbol(chunk, 'Run')).toEqual([location])
    expect(findSymbol({ symbols: { Run: [location] } }, 'RUN')).toEqual([location])
  })

  it('is not confused by the names of JavaScript itself', () => {
    // Every JavaScript object has a `constructor`, which is not a symbol of the project.
    expect(findSymbol({ symbols: {} }, 'constructor')).toEqual([])
  })

  it('reads the digest of an encrypted path', () => {
    // A SHA-256 digest: 64 hexadecimal digits.
    const digest = 'ab'.repeat(32)
    expect(hashFromPath(`encrypted/${digest}.age`)).toBe(digest)
    // Public sources can be navigated too.
    expect(hashFromPath(`open/${digest}.bin`)).toBe(digest)
    // Refused rather than guessed: a wrong digest would open the wrong file.
    expect(hashFromPath('encrypted/short.age')).toBeNull()
  })
})

describe('jump history', () => {
  it('goes back and forward like a browser', () => {
    // Short helper, as only the line changes in this test.
    const at = (line: number) => ({ path: 'a', line, column: 1 })
    const history = new JumpHistory()
    // The reader jumps from line 1 to line 2.
    history.push(at(1))
    expect(history.goBack(at(2))).toEqual(at(1))
    expect(history.goForward(at(1))).toEqual(at(2))
    // Nothing is left in that direction.
    expect(history.goForward(at(2))).toBeUndefined()
  })
})

describe('translations', () => {
  it('has the same keys in every language', () => {
    /** Lists the full name of every text, whatever its depth. */
    const keys = (value: object, prefix = ''): string[] =>
      Object.entries(value).flatMap(([key, child]) =>
        typeof child === 'object' && child !== null ? keys(child as object, `${prefix}${key}.`) : `${prefix}${key}`)
    // A missing key would show its technical name to the reader.
    expect(keys(fr).sort()).toEqual(keys(en).sort())
    // English is the reference, being the fallback of the other languages.
    expect(keys(zh).sort()).toEqual(keys(en).sort())
  })

  it('falls back to English', () => {
    // Regional variants use the language, since we do not translate per country.
    expect(toLanguage('fr-CA')).toBe('fr')
    expect(toLanguage('de')).toBe('en')
  })
})

describe('mergeManifests', () => {
  /** List with the given sections, each holding one file named after the list. */
  const list = (name: string, folders: string[], sectionOrder?: Record<string, number>): GroupList => ({
    key: `key of ${name}`,
    // Smallest list accepted by the types; the real ones are tested with the hook.
    version: 3,
    generated: '',
    tree: folders.map((folder) => ({
      id: folder, name: folder, type: 'folder',
      children: [{ id: `${folder}_${name}`, name: `${name}.pdf`, type: 'pdf', path: `${folder}/${name}` }],
    })),
    // The same chunk name in every list, as when all have a symbol starting with "pu".
    codeIndexes: { 'index_pu.json': name },
    ...(sectionOrder ? { sectionOrder } : {}),
  })

  it('gathers a folder split between several lists', () => {
    const merged = mergeManifests(list('public', ['Docs']), [list('staff', ['Docs'])])
    // One folder for the reader, whatever the number of lists.
    expect(merged.tree).toHaveLength(1)
    expect(merged.tree[0].children?.map((file) => file.name)).toEqual(['public.pdf', 'staff.pdf'])
    // Symbols of both lists must be found, so no chunk replaces another.
    expect(merged.codeIndexes['index_pu.json']).toEqual(['public', 'staff'])
    // The document and the index of the group, but nothing for the public files.
    expect([...merged.keys]).toEqual([['Docs/staff', 'key of staff'], ['staff', 'key of staff']])
  })

  it('puts the sections in the order of the portal', () => {
    // Chosen order: D, C, B, A. Each group only knows its own part of it.
    const open = list('public', ['C', 'A'])
    const one = list('one', ['B'], { C: 20, B: 35, A: 90 })
    const two = list('two', ['D'], { D: 7, C: 20, A: 90 })
    const names = ([library, ...groups]: [Manifest, ...GroupList[]]) => mergeManifests(library, groups).tree.map((node) => node.name)
    // Encrypted lists arrive in any order, which must not change the menu.
    expect(names([open, one, two])).toEqual(['D', 'C', 'B', 'A'])
    expect(names([open, two, one])).toEqual(['D', 'C', 'B', 'A'])
    // Without a key, the public list is shown as it was written.
    expect(names([open])).toEqual(['C', 'A'])
  })
})
