// Copyright (c) 2025-2026 Ronan LE MEILLAT, SCTG Development
// Licensed under the SCTG Development Non-Commercial License v2.0 (see LICENSE.md).
import { useEffect, useMemo, useState } from 'react'
import Markdown, { type Components } from 'react-markdown'
import rehypeSlug from 'rehype-slug'
import remarkGfm from 'remark-gfm'
import { useLibrary } from '../../context/LibraryContext'
import { filesByPath, resolveLink } from '../../lib/links'
import type { FileNode } from '../../types'
import { isImage, Picture } from './ImageViewer'

/** Picture of a page, read like any other document. Shows its description until then. */
function PageImage({ node, alt }: { node: FileNode; alt: string }) {
  const { read } = useLibrary().files
  const [data, setData] = useState<Uint8Array | null>(null)
  useEffect(() => {
    let cancelled = false
    // A failure leaves the description, which is what it is made for.
    if (node.path) read(node.path).then((bytes) => { if (!cancelled) setData(bytes) }, () => undefined)
    return () => { cancelled = true }
  }, [node.path, read])
  return data ? <Picture data={data} type={node.type} alt={alt} className="max-w-full" /> : <em>{alt}</em>
}

/** Properties of {@link MarkdownViewer}. */
interface MarkdownViewerProps {
  node: FileNode
  data: Uint8Array
  /** Documents that the links and pictures of the page can reach. */
  nodes: FileNode[]
  onNavigate: (target: FileNode, line: number, column: number) => void
}

/**
 * Shows a Markdown page: tables, pictures, and links to the other documents.
 *
 * HTML written in the page is shown as text. It could otherwise imitate the sign-in window
 * to obtain a key.
 */
export default function MarkdownViewer({ node, data, nodes, onNavigate }: MarkdownViewerProps) {
  const text = useMemo(() => new TextDecoder().decode(data), [data])

  const components = useMemo<Components>(() => {
    const files = filesByPath(nodes)
    return {
      a({ href = '', children, id }) {
        // Links to a title of the same page, as in a table of contents.
        if (href.startsWith('#')) return <a href={href} id={id}>{children}</a>
        if (/^(https?|mailto):/i.test(href)) {
          // A new tab, since leaving the site would forget the key.
          return <a href={href} target="_blank" rel="noreferrer">{children}</a>
        }
        const target = resolveLink(files, node, href)?.[1]
        // A document that this reader cannot see: a link would lead nowhere.
        if (!target) return <span>{children}</span>
        return <button type="button" onClick={() => onNavigate(target, 1, 1)}>{children}</button>
      },
      img({ src, alt = '' }) {
        const target = typeof src === 'string' ? resolveLink(files, node, src)?.[1] : undefined
        // Pictures of other sites are refused: their owner would know who reads the page.
        return target && isImage(target.type) ? <PageImage node={target} alt={alt} /> : <em>{alt}</em>
      },
    }
  }, [node, nodes, onNavigate])

  return (
    <div className="size-full overflow-auto bg-surface">
      {/* Limited width: long lines are tiring to read. */}
      <article className="markdown max-w-3xl mx-auto px-8 py-6">
        <Markdown remarkPlugins={[remarkGfm]} rehypePlugins={[rehypeSlug]} components={components}>{text}</Markdown>
      </article>
    </div>
  )
}
