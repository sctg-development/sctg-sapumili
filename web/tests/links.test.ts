// Copyright (c) 2025-2026 Ronan LE MEILLAT, SCTG Development
// Licensed under the SCTG Development Non-Commercial License v2.0 (see LICENSE.md).
/** Tests of the relations between documents. */
import { describe, expect, it } from 'vitest'
import { filesByPath, isWholeKicadFile, resolveLink, sheetFiles } from '../src/lib/links'
import type { FileNode } from '../src/types'

/** File whose published path is its name, which is unique in these tests. */
const file = (name: string): FileNode => ({ id: name, name, type: 'md', path: name })
const folder = (name: string, children: FileNode[]): FileNode => ({ id: name, name, type: 'folder', children })

// One page and two folders: enough to go up, down and sideways.
const page = file('page.md')
const files = filesByPath([folder('docs', [page, file('my plan.dxf')]), folder('plans', [file('a.dxf')])])

describe('resolveLink', () => {
  /** Path found for a link written in `docs/page.md`. */
  const resolve = (link: string) => resolveLink(files, page, link)?.[0]

  it('follows relative links, as written by hand or by programs', () => {
    expect(resolve('../plans/a.dxf')).toBe('plans/a.dxf')
    expect(resolve('./my%20plan.dxf')).toBe('docs/my plan.dxf')
    // KiCad on Windows, then a link to a title of the target.
    expect(resolve('..\\plans\\a.dxf')).toBe('plans/a.dxf')
    expect(resolve('../plans/a.dxf#view')).toBe('plans/a.dxf')
  })

  it('refuses what is not a document of the section', () => {
    // The scheme matters more than the name: this address could run a script.
    for (const link of ['https://example.com/a.dxf', 'javascript:alert(1)', '/plans/a.dxf', 'missing.pdf', '%E0%A4%A']) {
      expect(resolve(link)).toBeUndefined()
    }
  })
})

describe('sheetFiles', () => {
  it('finds the sheets of every version of KiCad', () => {
    // Spaces and case differ between KiCad 6 and the next versions.
    const text = '(property "Sheet file" "old.kicad_sch" (id 1))\n(property "Sheetfile" "a/new.kicad_sch"\n'
    expect(sheetFiles(`${text}${text}`)).toEqual(['old.kicad_sch', 'a/new.kicad_sch'])
    // A quote inside a name is escaped in the file.
    expect(sheetFiles('(property "Sheetfile" "5\\"plate.kicad_sch"')).toEqual(['5"plate.kicad_sch'])
  })
})

describe('isWholeKicadFile', () => {
  it('refuses a file cut during a copy', () => {
    // The usual end of line after the last parenthesis is accepted.
    expect(isWholeKicadFile('(kicad_pcb (version 20221018)\n)\n')).toBe(true)
    expect(isWholeKicadFile('(kicad_pcb (version')).toBe(false)
    // An old schematic, or another file with this extension.
    expect(isWholeKicadFile('EESchema Schematic File Version 4')).toBe(false)
  })
})
