// Copyright (c) 2025-2026 Ronan LE MEILLAT, SCTG Development
// Licensed under the SCTG Development Non-Commercial License v2.0 (see LICENSE.md).
/** Reading of a FreeCAD model, on the file of the demonstration, made by FreeCAD itself. */
import JSZip from 'jszip'
import { readFileSync } from 'node:fs'
import { Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { openFreecad, readMaterials, type FreecadNode } from '../src/lib/freecad'

const file = new Uint8Array(readFileSync(new URL('../../demo/models/valve.FCStd', `file://${import.meta.dirname}/`)))

/** Finds a line of the tree by its name. */
const find = (nodes: FreecadNode[], label: string) => nodes.find((node) => node.label === label)!

/** Where a point of the shape file goes in the model. The final zero turns -0 into 0. */
const moved = (node: FreecadNode, ...point: [number, number, number]) =>
  new Vector3(...point).applyMatrix4(node.shape!.matrix).toArray().map((number) => Math.round(number * 1000) / 1000 + 0)

/** Changes the description of the model, to play a case that the demonstration does not have. */
async function changed(edit: (xml: string) => string) {
  const zip = await JSZip.loadAsync(file)
  zip.file('Document.xml', edit(await zip.file('Document.xml')!.async('string')))
  return openFreecad(await zip.generateAsync({ type: 'uint8array' }))
}

// The expected numbers come from `demo/make_model.py`, not from a first run of the viewer.
describe('openFreecad', () => {
  it('lists the parts as FreeCAD does', async () => {
    const { roots } = await openFreecad(file)
    // The screw is hidden and used by a link: it is not a line of its own.
    expect(roots.map(({ label, visible }) => [label, visible])).toEqual([
      ['Lower flange', true], ['Upper flange', true], ['Valve body', true], ['Tie rods', true],
      ['Name plate', true], ['Assembly tool', false],
    ])
    expect(find(roots, 'Tie rods').children).toHaveLength(4)
  })

  it('places groups, links and repeated links', async () => {
    const { roots } = await openFreecad(file)
    // The shape file already holds the place of the part, so nothing must move here.
    expect(moved(find(roots, 'Lower flange'), 0, 0, 6)).toEqual([0, 0, 6])
    // Turned over at 60 mm. The turn of 45° of the first flange must be removed.
    expect(moved(find(roots, 'Upper flange'), 0, 0, 6)).toEqual([0, 0, 54])
    // The group is 6 mm above the origin.
    expect(moved(find(roots, 'Valve body').children[0], 14, 0, 0)).toEqual([14, 0, 6])
    expect(find(roots, 'Tie rods').children.map((rod) => moved(rod, 0, 0, 0)[0])).toEqual([15.556, 15.556, -15.556, -15.556])
  })

  it('reads the colours of the parts and of the faces', async () => {
    const { roots } = await openFreecad(file)
    const [glass] = find(roots, 'Valve body').children
    expect(glass.shape!.paints[0].transparency).toBeCloseTo(0.6)
    expect(glass.shape!.paints[0].color).toBe(0x4d99e6)
    // A box has six faces.
    expect(find(roots, 'Name plate').shape!.paints).toHaveLength(6)
    // A copy looks like its original.
    expect(find(roots, 'Upper flange').shape!.paints).toEqual(find(roots, 'Lower flange').shape!.paints)
  })

  it('gives colours to a model that has none', async () => {
    const zip = await JSZip.loadAsync(file)
    // This is all that a model made by a script lacks.
    zip.remove('GuiDocument.xml')
    const { roots } = await openFreecad(await zip.generateAsync({ type: 'uint8array' }))
    const colors = ['Lower flange', 'Upper flange', 'Name plate'].map((label) => find(roots, label).shape!.paints[0].color)
    // The same for the copies, another one for the next part.
    expect(colors[0]).toBe(colors[1])
    expect(colors[2]).not.toBe(colors[0])
  })

  it('names the parts that are in another file', async () => {
    // The reader must learn that something is missing, rather than see an incomplete model.
    const { roots } = await changed((xml) => xml.replace('<XLink file="" stamp="" name="Flange"/>', '<XLink file="other.FCStd" stamp="" name="Flange"/>'))
    expect(find(roots, 'Upper flange').missing).toBe(true)
  })

  it('stops on a loop', async () => {
    // A link to itself: only a damaged file has one, and it must not block the page.
    const { roots } = await changed((xml) => xml.replace('stamp="" name="Flange"/>', 'stamp="" name="UpperFlange"/>'))
    expect(find(roots, 'Upper flange')).toBeUndefined()
  })

  it('refuses another file', async () => {
    await expect(openFreecad(new Uint8Array([1, 2, 3]))).rejects.toThrow()
    // A valid archive, but of something else.
    await expect(openFreecad(await new JSZip().generateAsync({ type: 'uint8array' }))).rejects.toThrow('not a FreeCAD file')
  })
})

it('ignores a cut list of colours', () => {
  // It announces two items and holds none.
  expect(readMaterials(new Uint8Array([2, 0, 0, 0]))).toEqual([])
})
