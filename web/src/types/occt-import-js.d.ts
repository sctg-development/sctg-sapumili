// Copyright (c) 2025-2026 Ronan LE MEILLAT, SCTG Development
// Licensed under the SCTG Development Non-Commercial License v2.0 (see LICENSE.md).
/** Types of `occt-import-js`, which has none. Only what the viewer uses. */
declare module 'occt-import-js' {
  /** Numbers of a mesh, one after the other. */
  interface Numbers { array: number[] }

  /** Triangles of one solid. */
  interface OcctMesh {
    attributes: { position: Numbers; normal?: Numbers }
    index: Numbers
    /** First and last triangle of each face. */
    brep_faces: { first: number; last: number }[]
  }

  /** OpenCascade, once started. */
  interface Occt {
    ReadBrepFile: (content: Uint8Array, options: object | null) => { success: boolean; meshes: OcctMesh[] }
  }

  /** Starts the library. `locateFile` gives the address of the WebAssembly program. */
  export default function start(options?: { locateFile?: (name: string) => string }): Promise<Occt>
}
