// Copyright (c) 2025-2026 Ronan LE MEILLAT, SCTG Development
// Licensed under the SCTG Development Non-Commercial License v2.0 (see LICENSE.md).
import type { FileNodeType } from '../../types'
import { useBlobUrl } from './useBlobUrl'

/** MIME type of each picture format. */
const IMAGE_TYPES: Partial<Record<FileNodeType, string>> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  svg: 'image/svg+xml',
  webp: 'image/webp',
}

/**
 * Tells whether a type is a picture.
 *
 * @param type - Type found in the manifest.
 */
export function isImage(type: FileNodeType): boolean {
  return type in IMAGE_TYPES
}

/** Properties of {@link Picture}. */
interface PictureProps {
  data: Uint8Array
  type: FileNodeType
  /** Description for those who cannot see the picture. */
  alt: string
  className?: string
}

/**
 * Picture held in memory.
 *
 * The `img` element matters for SVG files, which may contain scripts: browsers never run
 * them there, contrary to an SVG inserted in the page.
 */
export function Picture({ data, type, alt, className }: PictureProps) {
  const url = useBlobUrl(data, IMAGE_TYPES[type] ?? '')
  return url && <img src={url} alt={alt} className={className} />
}

/** Shows a picture, reduced to the size of the window when it is larger. */
export default function ImageViewer({ data, type, name }: { data: Uint8Array; type: FileNodeType; name: string }) {
  return (
    <div className="size-full overflow-auto bg-white p-4 flex">
      {/* Automatic margins centre a small picture, without cutting a large one. */}
      <Picture data={data} type={type} alt={name} className="m-auto max-w-full max-h-full" />
    </div>
  )
}
