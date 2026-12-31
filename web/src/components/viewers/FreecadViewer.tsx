// Copyright (c) 2025-2026 Ronan LE MEILLAT, SCTG Development
// Licensed under the SCTG Development Non-Commercial License v2.0 (see LICENSE.md).
import { Eye, EyeOff, TriangleAlert } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { openFreecad, type FreecadModel, type FreecadNode } from '../../lib/freecad'
import { FreecadScene, type Axis, type View } from '../../lib/freecadScene'
import { openShapeReader, type ShapeReader } from '../../services/freecadShapes'

/** Everything that lives as long as the document. */
interface Opened {
  model: FreecadModel
  scene: FreecadScene
  reader: ShapeReader
}

/** Gives all the nodes that hold a shape and are shown, with their parents shown too. */
function visibleParts(nodes: FreecadNode[], hidden: ReadonlySet<string>): FreecadNode[] {
  return nodes.filter((node) => !hidden.has(node.key))
    .flatMap((node) => (node.shape ? [node] : visibleParts(node.children, hidden)))
}

/** Lists the nodes that the author had hidden, at every level. */
const hiddenBySave = (nodes: FreecadNode[]): string[] =>
  nodes.flatMap((node) => [...(node.visible ? [] : [node.key]), ...hiddenBySave(node.children)])

/** Counts the parts that this file does not contain. */
const countMissing = (nodes: FreecadNode[]): number =>
  nodes.reduce((sum, node) => sum + (node.missing ? 1 : 0) + countMissing(node.children), 0)

/** Properties of {@link Branch}. */
interface BranchProps {
  nodes: FreecadNode[]
  /** Keys of the lines switched off. What is below them is not shown either. */
  hidden: ReadonlySet<string>
  /** Key of the line chosen in the tree or in the model. */
  selected?: string
  onToggle: (key: string) => void
  onSelect: (key: string) => void
}

/** Lines of the tree, each with a button to hide it and its name to find it in the model. */
function Branch({ nodes, ...rest }: BranchProps) {
  const { t } = useTranslation()
  const { hidden, selected, onToggle, onSelect } = rest
  return (
    <ul className="pl-3">
      {nodes.map((node) => {
        const isHidden = hidden.has(node.key)
        const Icon = isHidden ? EyeOff : Eye
        return (
          <li key={node.key}>
            <div className="flex items-center gap-1.5 py-0.5">
              {node.missing
                // Nothing to show or to hide: only its name is known.
                ? <TriangleAlert className="size-3.5 shrink-0" aria-label={t('viewer.freecad.missing_part')} />
                : (
                  <button type="button" aria-pressed={!isHidden} aria-label={t('viewer.freecad.show', { name: node.label })} onClick={() => onToggle(node.key)} className="shrink-0 hover:text-tech-red">
                    <Icon className="size-3.5" />
                  </button>
                )}
              <button
                type="button"
                title={node.label}
                onClick={() => onSelect(node.key)}
                // `text-left`: long names take several lines, which must stay aligned.
                className={`text-left hover:text-tech-red ${isHidden ? 'opacity-50' : ''} ${selected === node.key ? 'font-bold text-tech-red' : ''}`}
              >
                {node.label}
              </button>
            </div>
            {/* The same component again, for as many levels as the author made. */}
            {node.children.length > 0 && <Branch nodes={node.children} {...rest} />}
          </li>
        )
      })}
    </ul>
  )
}

/**
 * Shows a FreeCAD model, read from its native file.
 *
 * The parts appear one after the other, the lightest first. What the author had hidden is in
 * the tree, and is only read when the reader asks for it.
 */
export default function FreecadViewer({ data }: { data: Uint8Array }) {
  const { t, i18n } = useTranslation()
  // Filled by three.js, which knows nothing about React.
  const container = useRef<HTMLDivElement>(null)
  const [opened, setOpened] = useState<Opened>()
  // For the file itself. A single bad part does not stop the others.
  const [failed, setFailed] = useState(false)
  const [hidden, setHidden] = useState<ReadonlySet<string>>(new Set())
  const [selected, setSelected] = useState<string>()
  const [size, setSize] = useState<{ x: number; y: number; z: number }>()
  // The section, and where it is from one end of the model to the other.
  const [axis, setAxis] = useState<Axis>()
  const [position, setPosition] = useState(0.5)
  // Files read, successfully or not. A counter would be wrong after a second request.
  const [done, setDone] = useState<ReadonlySet<string>>(new Set())
  const [unreadable, setUnreadable] = useState<ReadonlySet<string>>(new Set())
  // Not a state: it must be up to date at once, or a part could be read twice.
  const requested = useRef(new Set<string>())

  useEffect(() => {
    let cancelled = false
    let scene: FreecadScene | undefined
    let reader: ShapeReader | undefined
    openFreecad(data).then((model) => {
      // The reader may have opened another document meanwhile.
      if (cancelled || !container.current) return
      scene = new FreecadScene(container.current, setSelected)
      reader = openShapeReader()
      // A new scene is empty, even if this file was already read for the last one.
      requested.current = new Set()
      setHidden(new Set(hiddenBySave(model.roots)))
      setOpened({ model, scene, reader })
    }).catch(() => { if (!cancelled) setFailed(true) })
    return () => {
      // Workers and graphics card keep their memory until they are told.
      cancelled = true
      reader?.close()
      scene?.dispose()
    }
  }, [data])

  const parts = useMemo(() => (opened ? visibleParts(opened.model.roots, hidden) : []), [opened, hidden])

  // Reads the shapes that are wanted and not there yet.
  useEffect(() => {
    if (!opened) return
    const { model, scene, reader } = opened
    const wanted = [...new Set(parts.map((part) => part.shape!.file))].filter((file) => !requested.current.has(file))
    wanted.forEach((file) => requested.current.add(file))
    const finish = (file: string) => setDone((files) => new Set(files).add(file))
    void Promise.all(wanted.map(async (file) => ({ file, content: await model.readShape(file) }))).then((shapes) => {
      // The lightest first: the reader sees something at once.
      shapes.sort((a, b) => a.content.length - b.content.length)
      for (const { file, content } of shapes) {
        reader.read(content).then((mesh) => {
          scene.addMesh(file, mesh)
          finish(file)
        }, () => {
          // The other parts stay useful, but the reader must know that one is missing.
          setUnreadable((files) => new Set(files).add(file))
          finish(file)
        })
      }
    })
  }, [opened, parts])

  // Several parts can use the same file: the progress counts the work, not the lines of the tree.
  const files = useMemo(() => new Set(parts.map((part) => part.shape!.file)), [parts])
  const read = [...files].filter((file) => done.has(file)).length
  const isReady = read === files.size

  // Puts in the scene what has been read, then hides the rest.
  useEffect(() => {
    if (!opened) return
    const isFirst = !opened.scene.size()
    for (const { key, shape } of parts) if (opened.scene.has(shape!.file)) opened.scene.addPart(key, shape!)
    opened.scene.show(new Set(parts.map(({ key }) => key)))
    // The first part is framed at once, then the whole model when it is complete.
    if (isFirst) opened.scene.look('iso')
  }, [opened, parts, done])
  // Not after each part: the reader could already be turning the model.
  useEffect(() => { if (isReady) opened?.scene.look('iso') }, [opened, isReady])

  // Also after each new part, which must take the look of the others.
  useEffect(() => opened?.scene.select(selected), [opened, selected, done])
  // Of the chosen part, or of everything that is shown. After the scene has received the parts:
  // calculated with the page, it would be late by one part.
  useEffect(() => {
    const frame = requestAnimationFrame(() => setSize(opened?.scene.size(selected)))
    return () => cancelAnimationFrame(frame)
  }, [opened, selected, parts, done])
  useEffect(() => opened?.scene.cut(axis, position), [opened, axis, position, done, hidden])

  /** Shows or hides a line of the tree, with everything below it. */
  const toggle = (key: string) => setHidden((keys) => {
    const next = new Set(keys)
    if (!next.delete(key)) next.add(key)
    return next
  })

  // Both reasons together: the advice is the same.
  const missing = opened ? countMissing(opened.model.roots) + unreadable.size : 0
  const number = (value: number) => value.toLocaleString(i18n.language, { maximumFractionDigits: 1 })
  // A plain button of the page, whose pressed state is also told to screen readers.
  const button = 'px-2 py-1 border border-border rounded hover:text-tech-red aria-pressed:bg-primary aria-pressed:text-primary-foreground'

  // Same message as the other viewers. The file can still be downloaded.
  if (failed) return <p role="alert" className="p-10 text-center font-mono text-sm">{t('viewer.error')}</p>
  return (
    <div className="flex size-full font-mono text-xs text-ink-700">
      {/* Hidden on a phone, where the model needs all the width. */}
      <nav aria-label={t('viewer.freecad.parts')} className="max-md:hidden w-64 shrink-0 overflow-auto border-r border-border py-2 pr-2">
        {/* The names come at once, long before the triangles. */}
        {opened && <Branch nodes={opened.model.roots} hidden={hidden} selected={selected} onToggle={toggle} onSelect={setSelected} />}
      </nav>
      <div className="flex-1 min-w-0 flex flex-col">
        {/* On two lines when the window is narrow. */}
        <div role="toolbar" className="flex flex-wrap items-center gap-2 border-b border-border px-3 py-1.5">
          {(['iso', 'front', 'top', 'right'] satisfies View[]).map((view) => (
            // Views and not a small cube: they also work with the keyboard.
            <button key={view} type="button" className={button} onClick={() => opened?.scene.look(view)}>{t(`viewer.freecad.${view}`)}</button>
          ))}
          <span className="ml-3">{t('viewer.freecad.section')}</span>
          {(['x', 'y', 'z'] satisfies Axis[]).map((name) => (
            // A second click on the same axis removes the section.
            <button key={name} type="button" aria-pressed={axis === name} className={button} onClick={() => setAxis(axis === name ? undefined : name)}>{name.toUpperCase()}</button>
          ))}
          {/* Useless without a section, so it only comes with one. */}
          {axis && (
            <input type="range" min={0} max={1} step={0.005} value={position} aria-label={t('viewer.freecad.section_position')} onChange={(event) => setPosition(Number(event.target.value))} />
          )}
        </div>
        {/* The drawing takes its size from this element, never the reverse. */}
        <div ref={container} className="relative flex-1 min-h-0 overflow-hidden [&>canvas]:absolute" />
        <p role="status" className="border-t border-border px-3 py-1.5">
          {/* The number of parts tells whether the picture is complete. */}
          {!opened || !isReady ? t('viewer.freecad.progress', { count: read, total: files.size })
            : !files.size ? t('viewer.freecad.empty')
            : size && `${number(size.x)} × ${number(size.y)} × ${number(size.z)} mm`}
          {/* Never silent: a model that looks complete but is not would mislead. */}
          {missing > 0 && <span className="ml-4 text-tech-red">{t('viewer.freecad.missing', { count: missing })}</span>}
        </p>
      </div>
    </div>
  )
}
