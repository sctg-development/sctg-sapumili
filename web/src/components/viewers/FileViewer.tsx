// Copyright (c) 2025-2026 Ronan LE MEILLAT, SCTG Development
// Licensed under the SCTG Development Non-Commercial License v2.0 (see LICENSE.md).
import { Spinner } from '@heroui/react'
import { Bot, Download } from 'lucide-react'
import { lazy, Suspense, useState } from 'react'
import { useTranslation } from 'react-i18next'
import portal from 'virtual:portal'
import { questionsFor } from '../../lib/aiQuestions'
import { downloadFile } from '../../lib/download'
import type { FileNode, FocusLocation } from '../../types'
import { codeLanguage } from './codeLanguage'
// Not a separate download: it is tiny.
import ImageViewer, { isImage } from './ImageViewer'

// Each viewer is a separate download: someone reading a PDF should not have to wait for
// the CAD engine.
// The assistant too: many readers never open it.
const AiAskPanel = lazy(() => import('../ai/AiAskPanel'))
const CodeViewer = lazy(() => import('./CodeViewer'))
const DxfViewer = lazy(() => import('./DxfViewer'))
const FreecadViewer = lazy(() => import('./FreecadViewer'))
const GerberViewer = lazy(() => import('./GerberViewer'))
const KicadViewer = lazy(() => import('./KicadViewer'))
const MarkdownViewer = lazy(() => import('./MarkdownViewer'))
const PdfViewer = lazy(() => import('./PdfViewer'))
const XlsxViewer = lazy(() => import('./XlsxViewer'))

/** Properties of {@link FileViewer}. */
interface FileViewerProps {
  node: FileNode
  /** Decrypted content. It stays in memory and is never written to the disk. */
  data: Uint8Array
  /** Visible documents, needed to follow links between source files. */
  nodes: FileNode[]
  focus: FocusLocation | null
  /** Asks the parent to open another file at a given place. */
  onNavigate: (target: FileNode, line: number, column: number) => void
}

/** Chooses the viewer that suits the type of the document. */
function Viewer({ node, data, nodes, focus, onNavigate }: FileViewerProps) {
  const { t } = useTranslation()
  // All text formats share one viewer, so they are not listed again below.
  if (codeLanguage(node.type)) {
    return <CodeViewer node={node} data={data} nodes={nodes} focus={focus} onNavigate={onNavigate} />
  }
  // Pictures too have several types and a single viewer.
  if (isImage(node.type)) return <ImageViewer data={data} type={node.type} name={node.name} />
  switch (node.type) {
    // A schematic needs the other documents to find its sheets.
    case 'kicad_sch':
    case 'kicad_pcb': return <KicadViewer node={node} data={data} nodes={nodes} />
    case 'md': return <MarkdownViewer node={node} data={data} nodes={nodes} onNavigate={onNavigate} />
    case 'dxf': return <DxfViewer data={data} fileName={node.name} />
    case 'pdf': return <PdfViewer data={data} fileName={node.name} />
    case 'fcstd': return <FreecadViewer data={data} />
    case 'gerber.zip': return <GerberViewer data={data} />
    case 'xlsx': return <XlsxViewer data={data} />
    // Types added by a newer version of `rencrypt` can still be downloaded.
    default: return <p className="p-10 text-center font-mono text-sm text-ink-600">{t('viewer.unsupported')}</p>
  }
}

/** Displays a document below a bar with its name, the assistant and a download button. */
export default function FileViewer(props: FileViewerProps) {
  const { t } = useTranslation()
  const { node, data } = props
  // Stays open from one document to the next, for those who use it all the time.
  const [isAsking, setAsking] = useState(false)
  // Absent when the site has no assistant, or when the format cannot be sent.
  const canAsk = Boolean(portal.ai && questionsFor(node.type))
  return (
    <div className="flex flex-col h-full">
      <div className="flex items-center justify-between px-4 py-2 border-b border-border bg-surface/80 shrink-0 font-mono text-xs text-ink-600">
        {/* The original name: the encrypted one means nothing to the reader. */}
        <span className="truncate">{node.name}</span>
        <span className="flex items-center gap-4 shrink-0">
          {canAsk && (
            <button type="button" aria-pressed={isAsking} onClick={() => setAsking(!isAsking)} className="flex items-center gap-1 hover:text-tech-red">
              <Bot className="size-3" />
              {t('ai.ask.title')}
            </button>
          )}
          {/* Always offered, as some formats are better opened with dedicated software. */}
          <button type="button" onClick={() => downloadFile(node.name, data)} className="flex items-center gap-1 hover:text-tech-red">
            <Download className="size-3" />
            {t('files.download')}
          </button>
        </span>
      </div>
      <div className="flex-1 flex overflow-hidden">
      {/* `min-w-0` lets the document shrink to make room for the assistant. */}
      <div className="flex-1 min-w-0 overflow-hidden">
        {/* Shown while the code of the viewer itself is downloaded, once per format. */}
        <Suspense fallback={<p className="p-10 text-center font-mono text-sm"><Spinner size="sm" /> {t('viewer.loading')}</p>}>
          {/* The key gives each document a fresh viewer, with no trace of the last one. */}
          <Viewer key={node.path} {...props} />
        </Suspense>
      </div>
      {isAsking && canAsk && (
        // The key forgets the conversation with the document: it could be private.
        <Suspense fallback={<Spinner size="sm" />}><AiAskPanel key={node.path} node={node} data={data} onClose={() => setAsking(false)} /></Suspense>
      )}
      </div>
    </div>
  )
}
