// Copyright (c) 2025-2026 Ronan LE MEILLAT, SCTG Development
// Licensed under the SCTG Development Non-Commercial License v2.0 (see LICENSE.md).
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useLibrary } from '../../context/LibraryContext'
import { filesByPath, isWholeKicadFile, resolveLink, sheetFiles } from '../../lib/links'
import type { FileNode } from '../../types'
// Defines the `kicanvas-embed` element. See `vendor/kicanvas/build.sh` for its origin.
import '../../../vendor/kicanvas/kicanvas.js'
import './kicad.css'

/** File given to KiCanvas: name relative to the first schematic, then content. */
type KicadFile = [name: string, text: string]

/**
 * Gathers a schematic with all the sheets below it.
 *
 * @param root - Schematic opened by the reader.
 * @param text - Its content.
 * @param nodes - Documents of the section, where the sheets are searched.
 * @param read - Function returning the content of a published file.
 * @returns The files, the root first. A missing sheet is left out: the others stay useful.
 */
async function collectSheets(
  root: FileNode, text: string, nodes: FileNode[], read: (path: string) => Promise<Uint8Array>
): Promise<KicadFile[]> {
  const published = filesByPath(nodes)
  const found = new Map<string, KicadFile>([[root.path ?? '', [root.name, text]]])
  // Names must be relative to the folder of the root, where KiCanvas looks for them.
  const rootPath = [...published].find(([, node]) => node.path === root.path)?.[0] ?? root.name
  const folder = rootPath.slice(0, rootPath.length - root.name.length)
  const pending: [FileNode, string][] = [[root, text]]
  for (let next = pending.pop(); next; next = pending.pop()) {
    const [parent, content] = next
    for (const link of sheetFiles(content)) {
      const target = resolveLink(published, parent, link)
      // The same sheet can be used several times, even in a loop by mistake.
      if (!target?.[1].path || found.has(target[1].path) || !target[0].startsWith(folder)) continue
      const sheet = new TextDecoder().decode(await read(target[1].path))
      found.set(target[1].path, [target[0].slice(folder.length), sheet])
      pending.push([target[1], sheet])
    }
  }
  return [...found.values()]
}

/** Shows a KiCad schematic, with its sheets, or a KiCad board. */
export default function KicadViewer({ node, data, nodes }: { node: FileNode; data: Uint8Array; nodes: FileNode[] }) {
  const { t } = useTranslation()
  const { read } = useLibrary().files
  const container = useRef<HTMLDivElement>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    const parent = container.current
    if (!parent) return
    let cancelled = false
    // Created by hand rather than by React: KiCanvas reads its files only once, when it is
    // added to the page, so they must all be there before.
    const viewer = document.createElement('kicanvas-embed')
    viewer.setAttribute('controls', 'full')
    // The page already has a download button, which works for every format. The overlay takes
    // the first click, to let long articles scroll: here the viewer fills the page.
    viewer.setAttribute('controlslist', 'nodownload nooverlay')
    // KiCanvas reports nothing when it cannot read a file: it only stops loading.
    const observer = new MutationObserver(() => {
      if (!viewer.hasAttribute('loading') && !viewer.hasAttribute('loaded')) setFailed(true)
    })

    const text = new TextDecoder().decode(data)
    const files = !isWholeKicadFile(text) ? Promise.reject(new Error('damaged KiCad file'))
      : node.type === 'kicad_sch' ? collectSheets(node, text, nodes, read)
      : Promise.resolve<KicadFile[]>([[node.name, text]])
    files.then((sources) => {
      if (cancelled) return
      for (const [name, content] of sources) {
        const source = document.createElement('kicanvas-source')
        source.setAttribute('name', name)
        // As text, never as HTML: a file must not be able to add anything to the page.
        source.textContent = content
        viewer.append(source)
      }
      observer.observe(viewer, { attributeFilter: ['loading'] })
      parent.append(viewer)
    }, () => { if (!cancelled) setFailed(true) })

    return () => {
      cancelled = true
      observer.disconnect()
      viewer.remove()
    }
  }, [node, data, nodes, read])

  return (
    <>
      {failed && <p role="alert" className="p-10 text-center font-mono text-sm">{t('viewer.error')}</p>}
      <div ref={container} className="kicad-viewer size-full" hidden={failed} />
    </>
  )
}
