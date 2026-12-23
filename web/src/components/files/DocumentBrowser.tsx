// Copyright (c) 2025-2026 Ronan LE MEILLAT, SCTG Development
// Licensed under the SCTG Development Non-Commercial License v2.0 (see LICENSE.md).
import { Button, Spinner } from '@heroui/react'
import { AlertTriangle, RefreshCw } from 'lucide-react'
import { useCallback, useEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { useLibrary } from '../../context/LibraryContext'
import { useOpenFile } from '../../hooks/useOpenFile'
import { findCounterpart, flattenNodes } from '../../lib/tree'
import type { FileNode, FocusLocation } from '../../types'
import FileViewer from '../viewers/FileViewer'
import BatchDownload from './BatchDownload'
import CachePanel from './CachePanel'
import FileTree from './FileTree'

/** Limits of the left panel, in pixels: readable names, but room for the document. */
const PANEL = { initial: 384, min: 280, max: 720 }

/** Message centred in an empty area. */
function Notice({ children }: { children: ReactNode }) {
  return <div className="flex flex-col items-center justify-center flex-1 gap-3 p-6 font-mono text-sm text-ink-600">{children}</div>
}

/**
 * Tree of documents on the left, open document on the right.
 *
 * @param props.nodes - Documents to show, already filtered by section and language.
 * @param props.initialPath - Document to open at the start, from a result of the search.
 */
export default function DocumentBrowser({ nodes, initialPath }: { nodes: FileNode[]; initialPath?: string | null }) {
  const { t } = useTranslation()
  const { manifest, files } = useLibrary()
  const { file, open, close } = useOpenFile(files.read)
  // Kept here rather than in the tree, because the download bar needs it too.
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set())
  const [width, setWidth] = useState(PANEL.initial)
  // Place to show in the next source file, when it is reached through a symbol.
  const [focus, setFocus] = useState<FocusLocation | null>(null)

  // When the reader switches language, show the same document in the new language. The
  // refs let the effect run only when the nodes change, not at each opening.
  const previousNodes = useRef(nodes)
  const openNode = useRef<FileNode | null>(null)
  useEffect(() => { openNode.current = file.node }, [file.node])
  useEffect(() => {
    if (previousNodes.current === nodes) return
    previousNodes.current = nodes
    // Selected files are no longer visible: downloading them would be a surprise.
    setSelected(new Set())
    if (!openNode.current) return
    // The translation has the same name and folder, only the language folder differs.
    const next = findCounterpart(nodes, openNode.current)
    if (next) void open(next)
    // Leaving the old document on screen would suggest that it is the translation.
    else close()
  }, [nodes, open, close])

  // The list may arrive after the page, so this waits for it. Only once: the reader must then
  // be able to open something else.
  const pendingPath = useRef(initialPath)
  useEffect(() => {
    const node = pendingPath.current && flattenNodes(nodes).find(({ path }) => path === pendingPath.current)
    if (!node) return
    pendingPath.current = null
    void open(node)
  }, [nodes, open])

  const handleSelect = useCallback((paths: string[], isSelected: boolean) => {
    setSelected((current) => {
      // A new set each time: React only notices a change of object.
      const next = new Set(current)
      for (const path of paths) {
        if (isSelected) next.add(path)
        else next.delete(path)
      }
      return next
    })
  }, [])

  const handleNavigate = useCallback((target: FileNode, line: number, column: number) => {
    // Only files can be opened. The type cannot say it, so it is checked here.
    if (!target.path) return
    setFocus({ path: target.path, line, column })
    void open(target)
  }, [open])

  /** Resizes the panel while the separator is dragged. */
  function handleDrag(event: PointerEvent<HTMLDivElement>) {
    // Pointer capture keeps the events coming even above an embedded document.
    if (!event.currentTarget.hasPointerCapture(event.pointerId)) return
    // The panel starts at the left edge, so the pointer position is its width.
    setWidth(Math.max(PANEL.min, Math.min(PANEL.max, event.clientX)))
  }

  return (
    <div className="flex-1 flex overflow-hidden">
      {/* Left panel: list of documents, download bar and cache. */}
      <aside className="shrink-0 flex flex-col overflow-hidden bg-surface/60" style={{ width }}>
        {/* Loading, error and tree exclude one another: the hook guarantees it. */}
        {manifest.loading && <Notice><Spinner size="sm" />{t('files.loading')}</Notice>}
        {manifest.error && (
          <Notice>
            {/* The colour alone would not be seen by every reader, hence the symbol. */}
            <AlertTriangle className="size-8 text-tech-red" />
            {t('files.error_load')}
            <Button size="sm" onPress={manifest.reload}><RefreshCw className="size-3" />{t('files.retry')}</Button>
          </Notice>
        )}
        {manifest.tree && (
          <>
            <div className="flex-1 overflow-hidden">
              {/* The path, and not the node: the tree is rebuilt when the manifest is reloaded. */}
              <FileTree nodes={nodes} selectedPaths={selected} activePath={file.node?.path} onOpen={(node) => void open(node)} onSelect={handleSelect} />
            </div>
            {/* Hidden by itself while nothing is selected. */}
            <BatchDownload selectedPaths={selected} nodes={nodes} readFile={files.read} />
            <CachePanel cache={files.cache} />
          </>
        )}
      </aside>

      <div
        // Announced as a movable border by screen readers.
        role="separator"
        aria-orientation="vertical"
        aria-label={t('files.resize_panel')}
        onPointerDown={(event) => event.currentTarget.setPointerCapture(event.pointerId)}
        onPointerMove={handleDrag}
        // Usual shortcut to get the original width back.
        onDoubleClick={() => setWidth(PANEL.initial)}
        className="w-1 shrink-0 cursor-col-resize touch-none bg-border/60 hover:bg-tech-red/60"
      />

      {/* Right part: one state at a time, from nothing to the document. */}
      <div className="flex-1 flex flex-col overflow-hidden">
        {/* First visit: tell what to do rather than show an empty area. */}
        {file.state === 'idle' && <Notice>{t('files.no_selection')}</Notice>}
        {file.state === 'loading' && <Notice><Spinner size="sm" />{t('files.decrypt_loading')}</Notice>}
        {file.state === 'error' && <Notice><AlertTriangle className="size-8 text-tech-red" />{t('files.decrypt_error')}<small>{file.error}</small></Notice>}
        {/* Both are checked for the compiler; they always come together. */}
        {file.node && file.content && (
          <FileViewer
            node={file.node}
            data={file.content}
            nodes={nodes}
            focus={focus}
            onNavigate={handleNavigate}
          />
        )}
      </div>
    </div>
  )
}
