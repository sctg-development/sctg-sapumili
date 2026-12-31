// Copyright (c) 2025-2026 Ronan LE MEILLAT, SCTG Development
// Licensed under the SCTG Development Non-Commercial License v2.0 (see LICENSE.md).
/**
 * Turns the shapes of OpenCascade into triangles, outside the page.
 *
 * A shape is made of exact surfaces, which a graphics card cannot draw. Cutting a complex part
 * takes several seconds, during which the page would not answer. A worker also has its own
 * security policy, so the page does not have to accept WebAssembly.
 */
import openCascade from 'occt-import-js'
import programUrl from 'occt-import-js/dist/occt-import-js.wasm?url'

/** Request: a shape, with a number that comes back with its answer. */
export interface ShapeRequest {
  id: number
  content: Uint8Array
}

/** Triangles of a shape, ready for the graphics card. */
export interface ShapeMesh {
  positions: Float32Array
  normals: Float32Array
  indices: Uint32Array
  /** First triangle of each face, in the order of FreeCAD, then the number of triangles. */
  faces: Uint32Array
  /** Edges of the faces: two points for each segment. */
  edges: Float32Array
}

/** Answer: the triangles, or `error`. */
export interface ShapeAnswer {
  id: number
  mesh?: ShapeMesh
  error?: string
}

/** Same precision as the window of FreeCAD: 0.2 % of the size, and 28.5 degrees. */
const PRECISION = { linearDeflectionType: 'bounding_box_ratio', linearDeflection: 0.002, angularDeflection: 0.5 } as const

const ready = openCascade({ locateFile: () => programUrl })

/**
 * Finds the edges of a face: the sides that belong to a single triangle.
 *
 * Two faces never share their points, so the search can be done for each of them alone.
 */
function outline(indices: ArrayLike<number>, first: number, last: number, points: number): [number, number][] {
  const sides = new Map<number, [number, number]>()
  for (let triangle = first; triangle <= last; triangle += 1) {
    for (let side = 0; side < 3; side += 1) {
      const from = indices[triangle * 3 + side]
      const to = indices[triangle * 3 + ((side + 1) % 3)]
      // The same side is met in the other direction from the next triangle.
      const name = Math.min(from, to) * points + Math.max(from, to)
      if (!sides.delete(name)) sides.set(name, [from, to])
    }
  }
  return [...sides.values()]
}

/** Reads a shape and cuts it into triangles. */
async function cut(content: Uint8Array): Promise<ShapeMesh> {
  const { success, meshes } = (await ready).ReadBrepFile(content, PRECISION)
  if (!success) throw new Error('unreadable shape')
  const positions: number[] = []
  const normals: number[] = []
  const indices: number[] = []
  const faces: number[] = []
  const edges: number[] = []
  // One mesh per solid. They are joined, because the part is a single object for the reader.
  for (const { attributes, index, brep_faces: list } of meshes) {
    const points = attributes.position.array
    const start = positions.length / 3
    const triangles = indices.length / 3
    // No spread operator here: a large array would exceed the number of arguments allowed.
    for (const number of points) positions.push(number)
    for (const number of attributes.normal?.array ?? []) normals.push(number)
    for (const number of index.array) indices.push(number + start)
    for (const { first, last } of list) {
      faces.push(first + triangles)
      for (const side of outline(index.array, first, last, points.length / 3)) {
        for (const point of side) edges.push(points[point * 3], points[point * 3 + 1], points[point * 3 + 2])
      }
    }
  }
  faces.push(indices.length / 3)
  return {
    positions: new Float32Array(positions),
    normals: new Float32Array(normals),
    indices: new Uint32Array(indices),
    faces: new Uint32Array(faces),
    edges: new Float32Array(edges),
  }
}

/** Sends an answer. The arrays are given, not copied: they can weigh tens of megabytes. */
const send = (answer: ShapeAnswer, given: Transferable[] = []) => self.postMessage(answer, { transfer: given })

self.addEventListener('message', ({ data: { id, content } }: MessageEvent<ShapeRequest>) => {
  cut(content).then(
    (mesh) => send({ id, mesh }, Object.values(mesh).map((array: ShapeMesh[keyof ShapeMesh]) => array.buffer)),
    (error: unknown) => send({ id, error: String(error) }),
  )
})
