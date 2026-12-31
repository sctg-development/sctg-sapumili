// Copyright (c) 2025-2026 Ronan LE MEILLAT, SCTG Development
// Licensed under the SCTG Development Non-Commercial License v2.0 (see LICENSE.md).
/**
 * Reads a FreeCAD file without FreeCAD.
 *
 * A `.FCStd` file is a ZIP archive. `Document.xml` gives the objects and their places,
 * `GuiDocument.xml` their colours, and each shape is a file of its own, in the format of
 * OpenCascade. This module reads everything except the shapes: see `workers/freecad.worker.ts`.
 */
import JSZip from 'jszip'
import { Matrix4, Quaternion, Vector3 } from 'three'

/** Colour of a part, or of one of its faces. */
export interface Paint {
  /** `0xRRGGBB`. */
  color: number
  /** From 0, opaque, to 1, invisible. */
  transparency: number
}

/** Shape placed in the model. The same file can be used several times. */
export interface PlacedShape {
  /** Name of the file in the archive. */
  file: string
  matrix: Matrix4
  /** One item for the whole part, or one per face. */
  paints: Paint[]
}

/** Line of the tree of the model. */
export interface FreecadNode {
  /** Unique, even when a part is used several times. */
  key: string
  /** Name given by the author. */
  label: string
  /** As saved by the author. A hidden group hides its content, whatever this value is below. */
  visible: boolean
  children: FreecadNode[]
  shape?: PlacedShape
  /** True when the part is in another file, or was saved in a format that cannot be read. */
  missing?: boolean
}

/** Opened model. */
export interface FreecadModel {
  roots: FreecadNode[]
  /** Reads the content of a shape. */
  readShape: (file: string) => Promise<Uint8Array>
}

/** Object of the document: its type, and its properties by name. */
interface Item {
  type: string
  properties: Map<string, Element>
}

/**
 * Quiet colours, for the files that have none: a model built by a script, without the window
 * of FreeCAD, does not save any. Neighbours in the list are easy to tell apart.
 */
const PALETTE = [0xb8bec6, 0xc99a5b, 0x7f9db9, 0xa7b58a, 0xc58b7c, 0x9a8fb3, 0x7fb0a8, 0xd2bf85, 0x8d959e, 0xb59a86]

/** Objects drawn by the author to build the parts, which are not parts. */
const HELPERS = /^(Sketcher::|App::(Origin|Line|Plane|Point)|TechDraw::|Spreadsheet::)/

/** Groups in groups in groups: more than that is a loop, in a damaged file. */
const MAX_DEPTH = 40

/** First element with this name inside a property. */
const inner = (item: Item, property: string, tag: string) => item.properties.get(property)?.getElementsByTagName(tag)[0]

/** Value of a simple property, such as `<Bool value="true"/>`. */
const value = (item: Item, property: string, tag: string) => inner(item, property, tag)?.getAttribute('value') ?? undefined

/** Names in a list of links. */
const links = (item: Item, property: string) =>
  [...(item.properties.get(property)?.getElementsByTagName('Link') ?? [])].map((link) => link.getAttribute('value') ?? '')

/** Parses an XML file. The browser reports an error inside the result instead of throwing it. */
function parseXml(text: string): Document {
  const xml = new DOMParser().parseFromString(text, 'application/xml')
  if (xml.getElementsByTagName('parsererror').length) throw new Error('damaged FreeCAD file')
  return xml
}

/** Properties of an object. Only its direct ones: some values contain other properties. */
function propertiesOf(element: Element): Map<string, Element> {
  const list = [...element.children].find((child) => child.tagName === 'Properties')
  return new Map([...(list?.children ?? [])]
    .filter((child) => child.tagName === 'Property')
    .map((child) => [child.getAttribute('name') ?? '', child]))
}

/** Position and rotation of an object. */
function placementOf(item: Item, property = 'Placement'): Matrix4 {
  const place = inner(item, property, 'PropertyPlacement')
  if (!place) return new Matrix4()
  const number = (name: string) => Number(place.getAttribute(name))
  return new Matrix4().compose(
    new Vector3(number('Px'), number('Py'), number('Pz')),
    // In the order x, y, z, w, as here.
    new Quaternion(number('Q0'), number('Q1'), number('Q2'), number('Q3')).normalize(),
    new Vector3(1, 1, 1),
  )
}

/** Reads lists of decimal numbers: a count, then `width` numbers for each item. */
function readNumbers(data: Uint8Array | undefined, width: number): number[][] {
  if (!data || data.length < 4) return []
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength)
  const count = view.getUint32(0, true)
  // The precision of the numbers depends on a preference of the author.
  const size = (data.length - 4) / (count * width)
  if (size !== 4 && size !== 8) return []
  return Array.from({ length: count }, (_, index) => Array.from({ length: width }, (_, place) => {
    const offset = 4 + (index * width + place) * size
    return size === 8 ? view.getFloat64(offset, true) : view.getFloat32(offset, true)
  }))
}

/** Reads the colours of a part, in the format of FreeCAD 1.0 and later. */
export function readMaterials(data: Uint8Array): Paint[] {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength)
  const count = view.getUint32(0, true)
  // Four colours of four bytes, then two numbers. Texts may follow, after all the items.
  if (data.length < 4 + count * 24) return []
  return Array.from({ length: count }, (_, index) => ({
    // The second colour is the visible one; the others are its reflections.
    color: view.getUint32(4 + index * 24 + 4, true) >>> 8,
    transparency: view.getFloat32(4 + index * 24 + 20, true),
  }))
}

/** Reads the colours of all the parts. Empty when the model was saved without a window. */
async function readPaints(zip: JSZip): Promise<Map<string, Paint[]>> {
  const paints = new Map<string, Paint[]>()
  const text = await zip.file('GuiDocument.xml')?.async('string')
  if (!text) return paints
  for (const element of parseXml(text).getElementsByTagName('ViewProvider')) {
    const item: Item = { type: '', properties: propertiesOf(element) }
    const read = (file?: string | null) => (file ? zip.file(file)?.async('uint8array') : undefined)
    const materials = await read(inner(item, 'ShapeAppearance', 'MaterialList')?.getAttribute('file'))
    let found = materials ? readMaterials(materials) : []
    // Before FreeCAD 1.0: one colour, and sometimes a list for the faces.
    const single = value(item, 'ShapeColor', 'PropertyColor')
    if (!found.length && single !== undefined) {
      const transparency = Number(value(item, 'Transparency', 'Integer') ?? 0) / 100
      const faces = await read(inner(item, 'DiffuseColor', 'ColorList')?.getAttribute('file'))
      const view = faces && new DataView(faces.buffer, faces.byteOffset, faces.byteLength)
      const colors = view && view.byteLength >= 4 ? Array.from({ length: view.getUint32(0, true) }, (_, index) => view.getUint32(4 + index * 4, true)) : []
      found = (colors.length ? colors : [Number(single)]).map((color) => ({ color: color >>> 8, transparency }))
    }
    if (found.length) paints.set(element.getAttribute('name') ?? '', found)
  }
  return paints
}

/** Reads the objects of the document, in the order of the file. */
function readItems(xml: Document): Map<string, Item> {
  const items = new Map<string, Item>()
  // The same tag is used twice: first for the types, then for the properties.
  for (const element of xml.querySelectorAll('Objects > Object')) {
    items.set(element.getAttribute('name') ?? '', { type: element.getAttribute('type') ?? '', properties: new Map() })
  }
  for (const element of xml.querySelectorAll('ObjectData > Object')) {
    const item = items.get(element.getAttribute('name') ?? '')
    if (item) item.properties = propertiesOf(element)
  }
  return items
}

/**
 * Finds the objects at the top of the tree.
 *
 * Everything that is not in a group is one, except the hidden pieces from which another part
 * is made: the author does not see them either.
 */
function findRoots(items: Map<string, Item>): string[] {
  const grouped = new Set<string>()
  const used = new Set<string>()
  for (const item of items.values()) {
    for (const name of [...links(item, 'Group'), ...links(item, 'ElementList')]) grouped.add(name)
    for (const [property, element] of item.properties) {
      if (property === 'Group' || property === 'ElementList') continue
      for (const tag of ['Link', 'LinkSub', 'XLink']) {
        for (const link of element.getElementsByTagName(tag)) used.add(link.getAttribute('value') ?? link.getAttribute('name') ?? '')
      }
    }
  }
  return [...items].filter(([name, item]) =>
    !grouped.has(name) && (value(item, 'Visibility', 'Bool') !== 'false' || !used.has(name))).map(([name]) => name)
}

/**
 * Opens a FreeCAD file.
 *
 * @param data - Content of the `.FCStd` file.
 * @returns The tree of the parts. It can be empty: a file may only hold a table or a sketch.
 * @throws Error when this is not a FreeCAD file.
 */
export async function openFreecad(data: Uint8Array): Promise<FreecadModel> {
  const zip = await JSZip.loadAsync(data)
  const text = await zip.file('Document.xml')?.async('string')
  if (!text) throw new Error('not a FreeCAD file')
  const items = readItems(parseXml(text))
  const paints = await readPaints(zip)
  // Read before the tree, because reading the archive is not immediate.
  const lists = new Map<string, Uint8Array>()
  for (const item of items.values()) {
    for (const [property, tag] of [['PlacementList', 'PlacementList'], ['ScaleList', 'VectorList']]) {
      const file = inner(item, property, tag)?.getAttribute('file')
      const content = file && await zip.file(file)?.async('uint8array')
      if (content) lists.set(file, content)
    }
  }
  /** Default colour of each part: two copies of a part must have the same one. */
  const defaults = new Map<string, Paint[]>()
  const paintsOf = (name: string) => {
    const known = paints.get(name) ?? defaults.get(name)
    if (known) return known
    const chosen = [{ color: PALETTE[defaults.size % PALETTE.length], transparency: 0 }]
    defaults.set(name, chosen)
    return chosen
  }

  /**
   * Builds the node of an object, and of all those below it.
   *
   * @param parent - Place of what contains the object.
   * @param placed - False for the target of a link: the link gives the place, not the target.
   * @returns Nothing for an object that is not a part.
   */
  function build(name: string, parent: Matrix4, placed: boolean, path: string): FreecadNode | undefined {
    const item = items.get(name)
    const key = `${path}/${name}`
    if (!item || HELPERS.test(item.type) || key.split('/').length > MAX_DEPTH) return undefined
    const node: FreecadNode = {
      key,
      label: value(item, 'Label', 'String') || name,
      visible: value(item, 'Visibility', 'Bool') !== 'false',
      children: [],
    }
    const own = placementOf(item)
    const place = placed ? parent.clone().multiply(own) : parent.clone()

    if (item.properties.has('LinkedObject')) return buildLink(item, node, place)
    const shape = inner(item, 'Shape', 'Part')
    if (shape) {
      const file = shape.getAttribute('file')
      // The binary format is a preference of FreeCAD, off by default.
      if (file?.endsWith('.bin')) return { ...node, missing: true }
      if (!file || !zip.file(file)) return undefined
      // The file already contains the place of the object, which must not be applied twice.
      return { ...node, shape: { file, matrix: place.multiply(own.invert()), paints: paintsOf(name) } }
    }
    if (!item.properties.has('Group')) return undefined
    // The content of a group can also be listed by the part that contains this group.
    const members = links(item, 'Group')
    const nested = new Set(members.flatMap((member) => {
      const child = items.get(member)
      return child && !child.properties.has('Shape') ? links(child, 'Group') : []
    }))
    for (const member of members) {
      const child = nested.has(member) ? undefined : build(member, place, true, key)
      if (child) node.children.push(child)
    }
    // Empty groups, such as the joints of an assembly, would only be noise.
    return node.children.length ? node : undefined
  }

  /** Builds the node of a link, which shows another object at one or several places. */
  function buildLink(item: Item, node: FreecadNode, place: Matrix4): FreecadNode | undefined {
    const link = inner(item, 'LinkedObject', 'XLink')
    const target = link?.getAttribute('name')
    if (!target) return undefined
    // The other file cannot be found from here: the reader must learn that a part is missing.
    if (link?.getAttribute('file')) return { ...node, missing: true }
    const keepsPlace = value(item, 'LinkTransform', 'Bool') === 'true'
    const size = inner(item, 'ScaleVector', 'PropertyVector')
    if (size) place.scale(new Vector3(...['valueX', 'valueY', 'valueZ'].map((axis) => Number(size.getAttribute(axis) ?? 1))))

    const count = Number(value(item, 'ElementCount', 'Integer') ?? 0)
    if (!count) {
      const shown = build(target, place, keepsPlace, node.key)
      // One line in the tree, with the name of the link: this is what FreeCAD shows.
      return shown && { ...shown, key: node.key, label: node.label, visible: node.visible }
    }
    const read = (property: string, tag: string) => lists.get(inner(item, property, tag)?.getAttribute('file') ?? '')
    const places = readNumbers(read('PlacementList', 'PlacementList'), 7)
    const sizes = readNumbers(read('ScaleList', 'VectorList'), 3)
    const shown = value(item, 'VisibilityList', 'BoolList') ?? ''
    for (let index = 0; index < count; index += 1) {
      const [x, y, z, q0, q1, q2, q3] = places[index] ?? [0, 0, 0, 0, 0, 0, 1]
      const [sx, sy, sz] = sizes[index] ?? [1, 1, 1]
      const element = new Matrix4().compose(new Vector3(x, y, z), new Quaternion(q0, q1, q2, q3), new Vector3(sx, sy, sz))
      const child = build(target, place.clone().multiply(element), keepsPlace, `${node.key}/${index}`)
      // FreeCAD writes one digit per element: 0 for a hidden one.
      if (child) node.children.push({ ...child, label: `${child.label} (${index + 1})`, visible: shown[index] !== '0' })
    }
    return node.children.length ? node : undefined
  }

  return {
    roots: findRoots(items).map((name) => build(name, new Matrix4(), true, '')).filter((node) => node !== undefined),
    readShape: async (file) => {
      const content = await zip.file(file)?.async('uint8array')
      if (!content) throw new Error('missing shape')
      return content
    },
  }
}
