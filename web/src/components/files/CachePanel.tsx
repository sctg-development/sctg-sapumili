// Copyright (c) 2025-2026 Ronan LE MEILLAT, SCTG Development
// Licensed under the SCTG Development Non-Commercial License v2.0 (see LICENSE.md).
import { useTranslation } from 'react-i18next'
import type { CacheControl } from '../../hooks/useAgeFiles'

/**
 * Formats a size for people.
 *
 * @param bytes - Size, or `null` when the browser does not tell.
 */
function formatBytes(bytes: number | null): string {
  if (bytes === null) return '—'
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

/**
 * Shows what is kept on this computer, with the means to disable or erase it.
 *
 * Only encrypted files are kept, but readers must be able to check and refuse it.
 */
export default function CachePanel({ cache }: { cache: CacheControl }) {
  const { t } = useTranslation()
  return (
    <div className="border-t border-border p-3 bg-paper-50/70 space-y-2 font-mono text-[10px] text-ink-600">
      <label className="flex items-center justify-between cursor-pointer">
        {t('files.cache.title')}
        <input
          type="checkbox"
          checked={cache.enabled}
          onChange={(event) => cache.setEnabled(event.target.checked)}
          className="size-3 accent-tech-red"
        />
      </label>
      <div className="grid grid-cols-2 gap-x-3">
        <span>{t('files.cache.entries')}: {cache.entries}</span>
        {/* The limit is ours; the browser may impose a lower one. */}
        <span>{t('files.cache.size')}: {formatBytes(cache.sizeBytes)} / {formatBytes(cache.limitBytes)}</span>
        <span>{t('files.cache.hits')}: {cache.hits}</span>
        <span>{t('files.cache.misses')}: {cache.misses}</span>
      </div>
      <button type="button" onClick={() => void cache.clear()} className="px-2 py-1 border border-border rounded hover:text-tech-red">
        {t('files.cache.clear')}
      </button>
    </div>
  )
}
