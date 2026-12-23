// Copyright (c) 2025-2026 Ronan LE MEILLAT, SCTG Development
// Licensed under the SCTG Development Non-Commercial License v2.0 (see LICENSE.md).
import Editor from '@monaco-editor/react'
import type { editor } from 'monaco-editor'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useSymbolIndex } from '../../hooks/useSymbolIndex'
import { hashFromPath, IMPLEMENTATION_KINDS, type SymbolLocation } from '../../lib/codeIndex'
import { JumpHistory } from '../../lib/history'
import { flattenNodes } from '../../lib/tree'
import type { FileNode, FocusLocation } from '../../types'
import { codeLanguage } from './codeLanguage'
import { monaco } from './monaco'
import SymbolPicker from './SymbolPicker'

// Shared by all the files on purpose: a new viewer is created for each file, and the
// history must survive that. It only holds positions, never any content.
const history = new JumpHistory()

/** Properties of {@link CodeViewer}. */
interface CodeViewerProps {
  node: FileNode
  data: Uint8Array
  /** Files that a jump can reach. */
  nodes: FileNode[]
  /** Place to reveal when this file was opened by a jump. */
  focus: FocusLocation | null
  onNavigate: (target: FileNode, line: number, column: number) => void
}

/** Definitions among which the reader has to choose. */
interface Choice {
  title: string
  locations: SymbolLocation[]
}

/** Shows a source file, read only, with navigation between definitions. */
export default function CodeViewer({ node, data, nodes, focus, onNavigate }: CodeViewerProps) {
  const { t } = useTranslation()
  const findDefinitions = useSymbolIndex()
  // A state and not a ref: the actions below must be added once the editor exists.
  const [instance, setInstance] = useState<editor.IStandaloneCodeEditor | null>(null)
  const [choice, setChoice] = useState<Choice | null>(null)
  // Short notice, for example when a symbol is unknown.
  const [message, setMessage] = useState<string | null>(null)

  // Old sources may be in Latin-1: wrong accents are better than no text at all.
  const text = useMemo(() => new TextDecoder('utf-8').decode(data), [data])
  // Direct access instead of a search in the tree at each jump.
  const byPath = useMemo(
    () => new Map(flattenNodes(nodes).flatMap((item) => (item.path ? [[item.path, item] as const] : []))),
    [nodes]
  )
  // The index names files by the digest of their content, not by their path.
  const byHash = useMemo(
    () => new Map([...byPath.values()].map((item) => [hashFromPath(item.path), item] as const)),
    [byPath]
  )

  /** Reveals a place, in this file or in another one. */
  const goTo = useCallback((path: string | undefined, line: number, column: number) => {
    if (path === node.path) {
      // Centred, because a definition at the edge of the window is easy to miss.
      instance?.revealPositionInCenter({ lineNumber: line, column })
      instance?.setPosition({ lineNumber: line, column })
      instance?.focus()
      return
    }
    const target = path && byPath.get(path)
    // The parent opens the file, then gives the place back through `focus`.
    if (target) onNavigate(target, line, column)
  }, [byPath, instance, node.path, onNavigate])

  /** Present place of the cursor, in the form stored by the history. */
  const here = useCallback((): FocusLocation => {
    const position = instance?.getPosition()
    return { path: node.path ?? '', line: position?.lineNumber ?? 1, column: position?.column ?? 1 }
  }, [instance, node.path])

  const jumpTo = useCallback((location: SymbolLocation) => {
    setChoice(null)
    const target = byHash.get(location.file_hash)
    // The definition may be in a section that is not displayed.
    if (!target) return setMessage(location.original_path)
    history.push(here())
    goTo(target.path, location.line, location.column)
  }, [byHash, goTo, here])

  const move = useCallback((direction: 'goBack' | 'goForward') => {
    // Nothing happens at either end of the history, as in a browser.
    const target = history[direction](here())
    if (target) goTo(target.path, target.line, target.column)
  }, [goTo, here])

  /** Looks up the symbol under the cursor, then jumps or lets the reader choose. */
  const lookUp = useCallback(async (kinds?: ReadonlySet<string>) => {
    const position = instance?.getPosition()
    // The editor finds the limits of the word, so a click anywhere in it is enough.
    const symbol = position && instance?.getModel()?.getWordAtPosition(position)?.word
    if (!symbol) return
    // Without a filter, declarations and definitions are both offered.
    const found = (await findDefinitions(symbol)).filter(({ kind }) => !kinds || kinds.has(kind))
    if (found.length === 0) setMessage(t('viewer.code.not_found', { symbol }))
    // No need to choose when there is a single answer.
    else if (found.length === 1) jumpTo(found[0])
    else setChoice({ title: t('viewer.code.pick_definition', { symbol }), locations: found })
  }, [findDefinitions, instance, jumpTo, t])

  useEffect(() => {
    if (!instance) return
    const { KeyCode, KeyMod } = monaco
    // Same shortcuts as in common editors, so that developers find them by habit.
    const actions = [
      { id: 'definition', label: t('viewer.code.definition'), keys: KeyCode.F12, run: () => lookUp() },
      { id: 'implementation', label: t('viewer.code.implementation'), keys: KeyMod.CtrlCmd | KeyCode.F12, run: () => lookUp(IMPLEMENTATION_KINDS) },
      { id: 'back', label: t('viewer.code.go_back'), keys: KeyMod.Alt | KeyCode.LeftArrow, run: () => move('goBack') },
      { id: 'forward', label: t('viewer.code.go_forward'), keys: KeyMod.Alt | KeyCode.RightArrow, run: () => move('goForward') },
    ].map(({ id, label, keys, run }) => instance.addAction({
      // The prefix avoids replacing an action of the editor that has the same name.
      id: `sapumili.${id}`, label, keybindings: [keys], contextMenuGroupId: 'navigation', run,
    }))
    // Actions hold the functions of this rendering: they must be replaced with them.
    return () => actions.forEach((action) => action.dispose())
  }, [instance, lookUp, move, t])

  useEffect(() => {
    // Arrival of a jump that came from another file.
    if (instance && focus && focus.path === node.path) goTo(focus.path, focus.line, focus.column)
  }, [focus, goTo, instance, node.path])

  useEffect(() => {
    if (!message) return
    // Long enough to read a line, short enough not to hide the code.
    const timer = window.setTimeout(() => setMessage(null), 3000)
    return () => window.clearTimeout(timer)
  }, [message])

  return (
    <div className="relative h-full">
      {/* The editor of VS Code, which most developers already know. */}
      <Editor
        language={codeLanguage(node.type) ?? 'plaintext'}
        // Dark, to tell at a glance the code from the other documents.
        theme="vs-dark"
        value={text}
        onMount={setInstance}
        // `automaticLayout` follows the panel when the reader changes its width.
        options={{ readOnly: true, scrollBeyondLastLine: false, fontSize: 13, automaticLayout: true }}
      />
      {/* Above the code and never blocking: it disappears by itself. */}
      {message && (
        <p role="status" className="absolute bottom-3 right-6 rounded border border-border bg-surface px-3 py-1.5 text-xs font-mono">{message}</p>
      )}
      {choice && <SymbolPicker {...choice} onPick={jumpTo} onClose={() => setChoice(null)} />}
    </div>
  )
}
