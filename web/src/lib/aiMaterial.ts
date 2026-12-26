// Copyright (c) 2025-2026 Ronan LE MEILLAT, SCTG Development
// Licensed under the SCTG Development Non-Commercial License v2.0 (see LICENSE.md).
/** Preparation of a document for an AI service: what it can read, and nothing more. */
import { AiError, type AiFile } from '../services/aiChat'
import type { FileNode } from '../types'
import { decodeText } from './text'

/** What is sent for a document. */
export interface Material {
  text: string
  files: AiFile[]
  /** Limits that the reader and the model must know. Each has its translated message. */
  notes: ('truncated' | 'reduced' | 'texts_only')[]
}

/** Longest text sent, in characters: about 50,000 words of the models, which most accept. */
export const MAX_TEXT = 200_000

/** Largest PDF. The services refuse more than about 30 MB, and the sending adds a third. */
const MAX_PDF = 20_000_000

/** Longest side of a picture, in pixels. The services reduce larger ones by themselves. */
const MAX_SIDE = 2048

/** One item of a KiCad file: `(name value (child …))`. */
type Item = (string | Item)[]

/**
 * Reads the format of KiCad, which is a tree of parentheses.
 *
 * @throws Error when the file is cut.
 */
export function parseKicad(text: string): Item {
  const root: Item = []
  const stack = [root]
  for (const [token] of text.matchAll(/[()]|"(?:[^"\\]|\\.)*"|[^\s()"]+/g)) {
    if (token === '(') {
      const item: Item = []
      stack.at(-1)!.push(item)
      stack.push(item)
    } else if (token === ')') stack.pop()
    else stack.at(-1)!.push(token.startsWith('"') ? token.slice(1, -1).replace(/\\(.)/g, (_, letter: string) => (letter === 'n' ? ' ' : letter)) : token)
  }
  if (stack.length !== 1 || !Array.isArray(root[0])) throw new Error('damaged file')
  return root[0]
}

/** Children of an item that have this name. */
const children = (item: Item, name: string) => item.filter((child): child is Item => Array.isArray(child) && child[0] === name)

/** Properties of a part that have a value, such as `Reference: R1`. */
function properties(item: Item): Map<string, string> {
  const values = children(item, 'property').map((property) => [String(property[1]), String(property[2] ?? '')] as const)
  // `~` is the way of KiCad to write "nothing".
  return new Map(values.filter(([, value]) => value && value !== '~'))
}

/** One line per part, in the order of the references. */
function partLines(items: Item[]): string[] {
  return items
    .map((item) => {
      const values = properties(item)
      // A board writes the name of the footprint before everything else, not as a property.
      if (item[0] === 'footprint') values.set('Footprint', String(item[1]))
      return values
    })
    // The symbols of the supplies are not parts: their reference starts with `#`.
    .filter((values) => !(values.get('Reference') ?? '#').startsWith('#'))
    .map((values) => [...values].map(([name, value]) => `${name}: ${value}`).join('; '))
    .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))
}

/** Parts, names and texts of a schematic. The connections are drawn, not written. */
function schematicText(root: Item): string {
  const texts = ['label', 'global_label', 'hierarchical_label', 'text'].flatMap((name) =>
    children(root, name).map((item) => `${name}: ${String(item[1])}`))
  const sheets = children(root, 'sheet').map((sheet) => [...properties(sheet).values()].join(' '))
  return ['# Parts', ...partLines(children(root, 'symbol')), '# Labels and texts', ...new Set(texts), '# Other sheets', ...sheets].join('\n')
}

/** Parts of a board, and what is connected to each net. */
function boardText(root: Item): string {
  const footprints = children(root, 'footprint')
  const nets = new Map<string, string[]>()
  for (const footprint of footprints) {
    const reference = properties(footprint).get('Reference') ?? '?'
    for (const pad of children(footprint, 'pad')) {
      // `(net 3 "GND")` until KiCad 9, `(net "GND")` since KiCad 10.
      const name = children(pad, 'net')[0]?.at(-1)
      if (typeof name === 'string' && name) nets.set(name, [...(nets.get(name) ?? []), `${reference}.${String(pad[1])}`])
    }
  }
  return ['# Parts', ...partLines(footprints), '# Nets', ...[...nets].map(([name, pads]) => `${name}: ${pads.join(' ')}`)].join('\n')
}

/** Layers, texts and dimensions of a DXF plan, which is a list of pairs of lines: code, value. */
export function dxfText(source: string): string {
  const lines = source.split(/\r?\n/)
  const layers = new Set<string>()
  const texts: string[] = []
  const counts = new Map<string, number>()
  let entity = ''
  let isDrawing = false
  let parts: string[] = []
  // The text of one entity can be cut into several values.
  const flush = () => {
    // Formatting codes of AutoCAD, such as `{\\fArial|b0;Text}` and `\\P` for a new line.
    const text = parts.join('').replace(/\\P/g, ' ').replace(/\\[A-Za-z][^;\\{}]*;/g, '').replace(/[{}]/g, '').trim()
    if (text) texts.push(text)
    parts = []
  }
  for (let index = 0; index + 1 < lines.length; index += 2) {
    const code = lines[index].trim()
    const value = lines[index + 1]
    if (code === '0') {
      flush()
      entity = value.trim()
      if (entity === 'ENDSEC') isDrawing = false
      else if (isDrawing) counts.set(entity, (counts.get(entity) ?? 0) + 1)
    // The blocks hold the frame and the title, and the drawing itself is in the entities.
    } else if (code === '2' && entity === 'SECTION') isDrawing = ['ENTITIES', 'BLOCKS'].includes(value.trim())
    else if (!isDrawing) continue
    else if (code === '8') layers.add(value.trim())
    else if (['TEXT', 'MTEXT', 'ATTRIB', 'ATTDEF'].includes(entity) && (code === '1' || code === '3')) parts.push(value)
    // Measured by the program that drew the plan. A value of -1 or 0 means "not calculated".
    else if (entity === 'DIMENSION' && code === '42' && Number(value) > 0) texts.push(`dimension: ${Number(value)}`)
  }
  flush()
  return ['# Layers', [...layers].join(', '), '# Texts and dimensions', ...texts, '# Number of shapes', ...[...counts].map(([name, count]) => `${name}: ${count}`)].join('\n')
}

/** Converts all the sheets of a workbook. The library is large, so it is loaded on demand. */
async function workbookText(data: Uint8Array): Promise<string> {
  const { read, utils } = await import('xlsx')
  const workbook = read(data, { type: 'array' })
  return workbook.SheetNames.map((name) => `# Sheet ${name}\n${utils.sheet_to_csv(workbook.Sheets[name], { blankrows: false })}`).join('\n\n')
}

/**
 * Converts a picture into one that every model accepts.
 *
 * @returns The picture, and whether it lost details.
 */
async function pictureFile(data: Uint8Array, mediaType: string, name: string): Promise<{ file: AiFile; reduced: boolean }> {
  const url = URL.createObjectURL(new Blob([data.slice()], { type: mediaType }))
  try {
    const image = new Image()
    image.src = url
    await image.decode()
    const isDrawing = mediaType === 'image/svg+xml'
    const longest = Math.max(image.naturalWidth, image.naturalHeight)
    if (!isDrawing && longest <= MAX_SIDE) return { file: { data, mediaType, name }, reduced: false }
    // A vector drawing can be enlarged without loss, which makes its texts readable.
    const scale = MAX_SIDE / (longest || MAX_SIDE)
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round((image.naturalWidth || MAX_SIDE) * scale))
    canvas.height = Math.max(1, Math.round((image.naturalHeight || MAX_SIDE) * scale))
    const context = canvas.getContext('2d')!
    // Transparent areas would become black for some models, and hide black lines.
    context.fillStyle = 'white'
    context.fillRect(0, 0, canvas.width, canvas.height)
    context.drawImage(image, 0, 0, canvas.width, canvas.height)
    // Drawings need sharp lines; photographs would be too heavy in this format.
    const type = isDrawing ? 'image/png' : 'image/jpeg'
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, 0.9))
    if (!blob) throw new Error('no picture')
    return { file: { data: new Uint8Array(await blob.arrayBuffer()), mediaType: type, name }, reduced: !isDrawing }
  } finally {
    // The decrypted picture would otherwise stay in memory.
    URL.revokeObjectURL(url)
  }
}

/** Formats of the pictures, as announced to the services. */
const PICTURES: Partial<Record<FileNode['type'], string>> = {
  png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp', svg: 'image/svg+xml',
}

/**
 * Prepares a document.
 *
 * Pictures and PDF files are sent as they are: the models see their drawings. The other
 * formats are unknown to the services, so their content is converted into text here.
 *
 * @throws AiError `format` when the document is damaged or too large.
 */
export async function prepareMaterial(node: FileNode, data: Uint8Array): Promise<Material> {
  try {
    if (node.type === 'pdf') {
      if (data.length > MAX_PDF) throw new Error(`> ${MAX_PDF / 1e6} MB`)
      return { text: '', files: [{ data, mediaType: 'application/pdf', name: node.name }], notes: [] }
    }
    const mediaType = PICTURES[node.type]
    if (mediaType) {
      const { file, reduced } = await pictureFile(data, mediaType, node.name)
      return { text: '', files: [file], notes: reduced ? ['reduced'] : [] }
    }
    const notes: Material['notes'] = []
    let text: string
    if (node.type === 'xlsx') text = await workbookText(data)
    else {
      text = decodeText(data)
      if (node.type === 'kicad_sch') text = schematicText(parseKicad(text))
      else if (node.type === 'kicad_pcb') text = boardText(parseKicad(text))
      else if (node.type === 'dxf') text = dxfText(text)
      if (['kicad_sch', 'kicad_pcb', 'dxf'].includes(node.type)) notes.push('texts_only')
    }
    if (text.length > MAX_TEXT) {
      text = text.slice(0, MAX_TEXT)
      notes.push('truncated')
    }
    return { text, files: [], notes }
  } catch (error) {
    throw new AiError('format', error instanceof Error ? error.message : '')
  }
}
