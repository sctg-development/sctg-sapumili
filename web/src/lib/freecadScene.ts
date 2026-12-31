// Copyright (c) 2025-2026 Ronan LE MEILLAT, SCTG Development
// Licensed under the SCTG Development Non-Commercial License v2.0 (see LICENSE.md).
/** 3D scene of a FreeCAD model: drawing, camera, choice of a part and section. */
import {
  Box3, BufferAttribute, BufferGeometry, Color, DirectionalLight, DoubleSide, Group, HemisphereLight, LineBasicMaterial,
  LineSegments, Mesh, MeshStandardMaterial, PerspectiveCamera, Plane, Raycaster, Scene, Vector2, Vector3, WebGLRenderer,
} from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import type { ShapeMesh } from '../workers/freecad.worker'
import type { Paint, PlacedShape } from './freecad'

/** Directions from which the model can be seen. */
export type View = 'iso' | 'front' | 'top' | 'right'

/** Axis across which the model is cut. */
export type Axis = 'x' | 'y' | 'z'

/** From the model to the camera. FreeCAD has Z up, and looks at the front along Y. */
const DIRECTIONS: Record<View, Vector3> = {
  iso: new Vector3(1, -1, 0.8),
  front: new Vector3(0, -1, 0),
  // Not exactly vertical: the camera would not know which side is up.
  top: new Vector3(0, -0.001, 1),
  right: new Vector3(1, 0, 0),
}

/** Side that is removed: the one nearer to the reader in the 3D view. */
const AXES: Record<Axis, Vector3> = { x: new Vector3(-1, 0, 0), y: new Vector3(0, 1, 0), z: new Vector3(0, 0, -1) }

/** Longest move of the pointer, in pixels, for a click. Above, the reader turns the model. */
const CLICK_MOVE = 4

/** Triangles of a shape, kept to be used again by the copies of the part. */
interface Geometry {
  surface: BufferGeometry
  edges: BufferGeometry
  /** Number of faces, to know whether a list of colours is for them. */
  faces: Uint32Array
}

/** Scene shown in an element of the page. Call `dispose` before removing the element. */
export class FreecadScene {
  private readonly renderer: WebGLRenderer
  private readonly scene = new Scene()
  private readonly camera = new PerspectiveCamera(35, 1, 1, 10_000)
  private readonly controls: OrbitControls
  /** Parts by key, each with its surface first, then its edges. */
  private readonly parts = new Map<string, Group>()
  /** Space taken by each part, measured once: a model can have a million points. */
  private readonly boxes = new Map<string, Box3>()
  /** Triangles by name of file. */
  private readonly geometries = new Map<string, Geometry>()
  private readonly section = new Plane()
  private readonly observer: ResizeObserver
  private selected?: string
  private frame = 0
  /** Half of the diagonal of the model, and the point around which it turns when it is framed. */
  private readonly sphere = { center: new Vector3(), radius: 1 }
  private pressed = new Vector2()

  /**
   * @param container - Element filled by the scene.
   * @param onSelect - Called with the key of the part under a click, or nothing.
   * @throws Error when the browser has no 3D drawing.
   */
  constructor(private readonly container: HTMLElement, private readonly onSelect: (key?: string) => void) {
    this.renderer = new WebGLRenderer({ antialias: true, alpha: true })
    // Above two, the eye sees no difference and the graphics card works twice as much.
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    container.append(this.renderer.domElement)
    // Before the controls, which read it only once.
    this.camera.up.set(0, 0, 1)
    this.scene.add(new HemisphereLight(0xffffff, 0x8a8478, 2))
    // Attached to the camera: whatever the side, what the reader looks at is lit.
    const light = new DirectionalLight(0xffffff, 1.8)
    light.position.set(-0.5, 0.8, 1)
    this.camera.add(light)
    this.scene.add(this.camera)
    this.controls = new OrbitControls(this.camera, this.renderer.domElement)
    // Drawn only when something changes, so that a page left open does not use the battery.
    this.controls.addEventListener('change', this.draw)
    this.renderer.domElement.addEventListener('pointerdown', this.press)
    this.renderer.domElement.addEventListener('pointerup', this.release)
    this.observer = new ResizeObserver(this.resize)
    this.observer.observe(container)
  }

  /** Tells whether the triangles of a file are already there. */
  has(file: string) {
    return this.geometries.has(file)
  }

  /** Adds the triangles of a file, before the parts that use it. */
  addMesh(file: string, mesh: ShapeMesh) {
    const surface = new BufferGeometry()
    surface.setAttribute('position', new BufferAttribute(mesh.positions, 3))
    surface.setAttribute('normal', new BufferAttribute(mesh.normals, 3))
    surface.setIndex(new BufferAttribute(mesh.indices, 1))
    const edges = new BufferGeometry()
    edges.setAttribute('position', new BufferAttribute(mesh.edges, 3))
    edges.setAttribute('other', new BufferAttribute(otherEnds(mesh.edges), 3))
    this.geometries.set(file, { surface, edges, faces: mesh.faces })
  }

  /** Shows a part. Its triangles must have been added. */
  addPart(key: string, { file, matrix, paints }: PlacedShape) {
    const geometry = this.geometries.get(file)
    if (!geometry || this.parts.has(key)) return
    const group = new Group()
    // The place comes from FreeCAD: three.js must not calculate another one.
    group.matrixAutoUpdate = false
    group.matrix.copy(matrix)
    const byFace = paints.length > 1 && paints.length === geometry.faces.length - 1
    // Its own copy of the groups, but not of the triangles: another part may have other colours.
    const surface = byFace ? groupFaces(geometry) : geometry.surface
    const mesh = new Mesh(surface, byFace ? paints.map(this.material) : this.material(paints[0]))
    mesh.userData.key = key
    const edges = new LineSegments(geometry.edges, edgeMaterial())
    group.add(mesh, edges)
    group.updateMatrixWorld(true)
    // Precise, point by point: a turned part would otherwise look larger than it is.
    this.boxes.set(key, new Box3().expandByObject(mesh, true))
    this.parts.set(key, group)
    this.scene.add(group)
    this.draw()
  }

  /** Shows only these parts. */
  show(keys: ReadonlySet<string>) {
    for (const [key, part] of this.parts) part.visible = keys.has(key)
    this.draw()
  }

  /** Highlights the parts of a branch of the tree, or none. */
  select(key?: string) {
    this.selected = key
    for (const [name, part] of this.parts) this.highlight(name, part)
    this.draw()
  }

  /** Size of what is shown, or of one branch of it, in millimetres. */
  size(key?: string): Vector3 | undefined {
    const box = this.box(key)
    return box.isEmpty() ? undefined : box.getSize(new Vector3())
  }

  /** Turns the camera to a side, with the whole model in the picture. */
  look(view: View) {
    const box = this.box()
    if (box.isEmpty()) return
    const center = box.getCenter(new Vector3())
    const radius = box.getSize(new Vector3()).length() / 2 || 1
    // The narrower side of the window decides.
    const angle = (this.camera.fov * Math.PI) / 360
    const distance = radius / Math.sin(Math.min(angle, Math.atan(Math.tan(angle) * this.camera.aspect)))
    this.camera.position.copy(DIRECTIONS[view]).normalize().multiplyScalar(distance).add(center)
    this.sphere.center.copy(center)
    this.sphere.radius = radius
    this.controls.target.copy(center)
    this.controls.update()
    this.draw()
  }

  /**
   * Cuts the model to look inside.
   *
   * @param axis - Direction of the cut, or nothing to remove it.
   * @param position - From 0 to 1, across the visible parts.
   */
  cut(axis?: Axis, position = 0.5) {
    const box = this.box()
    if (axis && !box.isEmpty()) {
      const point = box.min.clone().lerp(box.max, position)
      this.section.setFromNormalAndCoplanarPoint(AXES[axis], point)
      this.renderer.clippingPlanes = [this.section]
    } else this.renderer.clippingPlanes = []
    this.draw()
  }

  /** Frees the memory of the graphics card, which the browser would keep. */
  dispose() {
    cancelAnimationFrame(this.frame)
    this.observer.disconnect()
    this.controls.dispose()
    for (const { surface, edges } of this.geometries.values()) {
      surface.dispose()
      edges.dispose()
    }
    this.renderer.dispose()
    // Browsers only allow a few 3D drawings at the same time.
    this.renderer.forceContextLoss()
    this.renderer.domElement.remove()
  }

  /** Asks for a new picture. Several changes at once give a single one. */
  private readonly draw = () => {
    cancelAnimationFrame(this.frame)
    this.frame = requestAnimationFrame(() => {
      // As close to the model as possible, each time: with wider limits, the graphics card cannot
      // tell the two sides of a thin sheet apart, and the edges behind it show through.
      const { center, radius } = this.sphere
      const distance = this.camera.position.distanceTo(center)
      this.camera.near = Math.max(distance - radius * 1.1, radius / 500)
      this.camera.far = distance + radius * 1.1
      this.camera.updateProjectionMatrix()
      this.renderer.render(this.scene, this.camera)
    })
  }

  /** Follows the size of the element. */
  private readonly resize = () => {
    // A hidden element has no size, which would give an impossible camera.
    const { clientWidth: width, clientHeight: height } = this.container
    if (!width || !height) return
    this.renderer.setSize(width, height)
    this.camera.aspect = width / height
    this.camera.updateProjectionMatrix()
    this.draw()
  }

  /** Material of a colour. Both sides are drawn, since a section shows the inside. */
  private readonly material = ({ color, transparency }: Paint) => new MeshStandardMaterial({
    color, roughness: 0.65, metalness: 0.05, side: DoubleSide,
    transparent: transparency > 0, opacity: 1 - transparency, depthWrite: transparency === 0,
    // Pushes the surfaces back a little, or the edges would be half hidden inside them.
    polygonOffset: true, polygonOffsetFactor: 0.1, polygonOffsetUnits: 1,
  })

  /** Gives a part the look of the choice, or its own. */
  private highlight(name: string, part: Group) {
    const isSelected = this.selected !== undefined && isWithin(name, this.selected)
    const { material } = part.children[0] as Mesh<BufferGeometry, MeshStandardMaterial | MeshStandardMaterial[]>
    for (const one of [material].flat()) one.emissive = new Color(isSelected ? 0x8a2a00 : 0)
  }

  /** Space taken by the visible parts, or by those of a branch. */
  private box(key?: string): Box3 {
    const box = new Box3()
    for (const [name, part] of this.parts) {
      if (part.visible && (key === undefined || isWithin(name, key))) box.union(this.boxes.get(name)!)
    }
    return box
  }

  private readonly press = (event: PointerEvent) => this.pressed.set(event.clientX, event.clientY)

  /** Finds the part under a click. */
  private readonly release = (event: PointerEvent) => {
    if (event.button !== 0 || this.pressed.distanceTo(new Vector2(event.clientX, event.clientY)) > CLICK_MOVE) return
    const { left, top, width, height } = this.renderer.domElement.getBoundingClientRect()
    const ray = new Raycaster()
    ray.setFromCamera(new Vector2(((event.clientX - left) / width) * 2 - 1, 1 - ((event.clientY - top) / height) * 2), this.camera)
    // Without the edges, which are too thin for a click.
    const surfaces = [...this.parts.values()].filter((part) => part.visible).map((part) => part.children[0])
    // The search ignores the section: without this test, a removed half could still be chosen.
    const isKept = (point: Vector3) => this.renderer.clippingPlanes.every((plane) => plane.distanceToPoint(point) >= 0)
    const hit = ray.intersectObjects(surfaces, false).find(({ point }) => isKept(point))
    this.onSelect(hit?.object.userData.key as string | undefined)
  }
}

/** Tells whether a part is this branch of the tree, or below it. */
export const isWithin = (key: string, branch: string) => key === branch || key.startsWith(`${branch}/`)

/** Gives, for each end of each segment, the other end. */
function otherEnds(edges: Float32Array): Float32Array {
  const others = new Float32Array(edges.length)
  for (let segment = 0; segment < edges.length; segment += 6) {
    others.set(edges.subarray(segment + 3, segment + 6), segment)
    others.set(edges.subarray(segment, segment + 3), segment + 3)
  }
  return others
}

/**
 * Material of the edges, with a correction of their depth.
 *
 * A graphics card calculates the depth in the middle of the pixel, even when the segment is shorter
 * than the pixel: the result can be centimetres in front of the segment. The small parts of a circuit
 * board then showed through the door of their cabinet. So the depth is kept between the two ends.
 */
function edgeMaterial() {
  const material = new LineBasicMaterial({ color: 0x2b2b2b })
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = `attribute vec3 other;\nflat varying vec2 depths;\n${shader.vertexShader}`
      .replace('#include <project_vertex>', `#include <project_vertex>
        vec4 end = projectionMatrix * modelViewMatrix * vec4(other, 1.0);
        vec2 both = vec2(gl_Position.z / gl_Position.w, end.z / end.w) * 0.5 + 0.5;
        // An end behind the camera has no depth: the segment is then long enough to need no correction.
        depths = min(gl_Position.w, end.w) > 0.0 ? vec2(min(both.x, both.y), max(both.x, both.y)) : vec2(0.0, 1.0);`)
    shader.fragmentShader = `flat varying vec2 depths;\n${shader.fragmentShader}`
      .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
        gl_FragDepth = clamp(gl_FragCoord.z, depths.x, depths.y);`)
  }
  return material
}

/** Makes a geometry with one group per face, which shares its triangles with the first one. */
function groupFaces({ surface, faces }: Geometry): BufferGeometry {
  const copy = new BufferGeometry()
  for (const name of ['position', 'normal']) copy.setAttribute(name, surface.getAttribute(name))
  copy.setIndex(surface.getIndex())
  for (let face = 0; face + 1 < faces.length; face += 1) copy.addGroup(faces[face] * 3, (faces[face + 1] - faces[face]) * 3, face)
  return copy
}
