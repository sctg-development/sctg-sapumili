// Copyright (c) 2025-2026 Ronan LE MEILLAT, SCTG Development
// Licensed under the SCTG Development Non-Commercial License v2.0 (see LICENSE.md).
/** Tests of what is sent to an AI service for each kind of document. All of them are invented. */
import { describe, expect, it } from 'vitest'
import { utils, write } from 'xlsx'
import en from '../src/i18n/locales/en.json'
import { MAX_TEXT, dxfText, parseKicad, prepareMaterial } from '../src/lib/aiMaterial'
import { askInstructions, questionsFor } from '../src/lib/aiQuestions'
import type { FileNodeType } from '../src/types'

/** Prepares a document given as text or bytes. Only its type matters here. */
const prepare = (type: FileNodeType, content: string | Uint8Array) =>
  prepareMaterial({ id: 'a', name: `a.${type}`, type }, typeof content === 'string' ? new TextEncoder().encode(content) : content)

describe('kicad', () => {
  /** Properties of a part. KiCad writes `~` for an empty one, which must not be sent. */
  const part = (reference: string) => `(property "Reference" "${reference}") (property "Value" "10k") (property "Datasheet" "~")`

  it('gives the parts and labels of a schematic', async () => {
    const { text, notes } = await prepare('kicad_sch', `(kicad_sch (lib_symbols (symbol "Device:R" ${part('R')}))
      (symbol ${part('R10')}) (symbol ${part('R2')}) (symbol ${part('#PWR1')}) (label "SDA (bus)") (text "say\\n\\"hi\\""))`)
    // In the natural order, without the supplies nor the models of the library.
    expect(text).toContain('# Parts\nReference: R2; Value: 10k\nReference: R10; Value: 10k\n# Labels')
    // Parentheses and quotes inside a text are not part of the structure.
    expect(text).toContain('label: SDA (bus)\ntext: say "hi"')
    // The model must not believe that it sees the wires.
    expect(notes).toEqual(['texts_only'])
  })

  it('gives the nets of a board, in the format of both versions', async () => {
    // KiCad 10 no longer writes the number of the net.
    const { text } = await prepare('kicad_pcb', `(kicad_pcb (footprint "Lib:R_0603" ${part('R1')} (pad "1" smd (net 3 "GND")))
      (footprint "R" ${part('R2')} (pad "2" smd (net "GND"))))`)
    expect(text).toContain('GND: R1.1 R2.2')
    expect(text).toContain('Reference: R1; Value: 10k; Footprint: Lib:R_0603')
  })

  it('refuses a file that is cut', async () => {
    // Half a board would give confident but wrong answers.
    expect(() => parseKicad('(kicad_pcb (net 1')).toThrow()
    await expect(prepare('kicad_pcb', '(kicad_pcb (net 1')).rejects.toMatchObject({ failure: 'format' })
  })
})

describe('other documents', () => {
  it('reads the texts and dimensions of a plan', () => {
    // Ends of lines of Windows, as written by most drawing programs.
    const pairs = (...values: string[]) => values.join('\r\n')
    const text = dxfText(pairs('0', 'SECTION', '2', 'HEADER', '1', 'ignored', '0', 'ENDSEC', '0', 'SECTION', '2', 'ENTITIES',
      '0', 'LINE', '8', 'Walls', '0', 'MTEXT', '8', 'Notes', '3', '{\\fArial|b0;Tank', '1', '\\Pempty}', '0', 'DIMENSION', '42', '12.5', '0', 'ENDSEC', '0', 'EOF', ''))
    // Layers in the order of the file, without those of the empty header.
    expect(text).toContain('Walls, Notes')
    expect(text).toContain('Tank empty\ndimension: 12.5')
    // The shapes are counted, since they are not sent.
    expect(text).toContain('LINE: 1')
    // The header holds the settings of the program, not the plan.
    expect(text).not.toContain('ignored')
  })

  it('gives every sheet of a workbook', async () => {
    // Two sheets: the first one alone is a frequent mistake.
    const workbook = utils.book_new()
    for (const name of ['First', 'Second']) utils.book_append_sheet(workbook, utils.aoa_to_sheet([[name, 1.5]]), name)
    const { text } = await prepare('xlsx', new Uint8Array(write(workbook, { type: 'array' }) as ArrayBuffer))
    expect(text).toBe('# Sheet First\nFirst,1.5\n\n# Sheet Second\nSecond,1.5')
  })

  it('sends a PDF as it is, and says when a text is cut', async () => {
    // Not a real PDF: the content must not even be looked at.
    const data = new Uint8Array([1])
    expect(await prepare('pdf', data)).toMatchObject({ files: [{ data, mediaType: 'application/pdf' }], notes: [] })
    // One character too many is enough.
    const long = await prepare('md', 'a'.repeat(MAX_TEXT + 1))
    expect(long.text.length).toBe(MAX_TEXT)
    // The reader sees a note, and the model is told too.
    expect(long.notes).toEqual(['truncated'])
    expect(askInstructions(long.notes, 'fr')).toMatch(/French[^]*only have its beginning/)
  })

  it('has a label for each question', () => {
    // Every type that has questions, so that no button shows the name of a missing text.
    const names = (['pdf', 'md', 'txt', 'xlsx', 'dxf', 'kicad_sch', 'kicad_pcb', 'svg', 'rs'] as const).flatMap((type) => questionsFor(type) ?? [])
    for (const name of names) expect(en.ai.ask.questions).toHaveProperty(name)
    // Nothing useful can be sent for these yet.
    expect(questionsFor('gerber.zip')).toBeUndefined()
    expect(questionsFor('other')).toBeUndefined()
  })
})
