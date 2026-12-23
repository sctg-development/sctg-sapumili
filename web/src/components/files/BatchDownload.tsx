// Copyright (c) 2025-2026 Ronan LE MEILLAT, SCTG Development
// Licensed under the SCTG Development Non-Commercial License v2.0 (see LICENSE.md).
import { Button, Spinner } from '@heroui/react'
import { Download } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { downloadFile } from '../../lib/download'
import { zipEntryPath } from '../../lib/tree'
import type { FileNode } from '../../types'

/** Properties of {@link BatchDownload}. */
interface BatchDownloadProps {
  selectedPaths: ReadonlySet<string>
  /** Tree in which the original names and folders are found. */
  nodes: FileNode[]
  readFile: (path: string) => Promise<Uint8Array>
}

/**
 * Bar offering the selected documents as one ZIP file.
 *
 * The archive is built in the browser, since only the browser can read the documents.
 */
export default function BatchDownload({ selectedPaths, nodes, readFile }: BatchDownloadProps) {
  const { t } = useTranslation()
  // Percentage during a download, `null` otherwise.
  const [progress, setProgress] = useState<number | null>(null)
  const [failed, setFailed] = useState(false)

  /** Decrypts the files one after the other and builds the archive. */
  async function handleDownload() {
    setProgress(0)
    setFailed(false)
    try {
      // Loaded on demand: most readers never build an archive.
      const { default: JSZip } = await import('jszip')
      const zip = new JSZip()
      const paths = [...selectedPaths]
      for (const [index, path] of paths.entries()) {
        const name = zipEntryPath(nodes, path)
        // One file at a time, to limit the memory used by large selections.
        if (name) zip.file(name, await readFile(path))
        setProgress(Math.round(((index + 1) / paths.length) * 100))
      }
      // The date tells successive downloads apart in the folder of the reader.
      const date = new Date().toISOString().slice(0, 10)
      downloadFile(`documents-${date}.zip`, await zip.generateAsync({ type: 'blob' }))
    } catch {
      // An incomplete archive would look complete: none is given at all.
      setFailed(true)
    } finally {
      setProgress(null)
    }
  }

  if (selectedPaths.size === 0) return null
  return (
    <div className="flex items-center gap-3 px-4 py-2 border-t border-border bg-surface/80 text-xs font-mono">
      <span>{t('files.selected', { count: selectedPaths.size })}</span>
      {failed && <span role="alert" className="text-tech-red">{t('files.decrypt_error')}</span>}
      <Button size="sm" onPress={() => void handleDownload()} isDisabled={progress !== null} className="ml-auto">
        {progress === null ? <Download className="size-3" /> : <Spinner size="sm" />}
        {progress === null ? t('files.download_zip') : `${progress}%`}
      </Button>
    </div>
  )
}
