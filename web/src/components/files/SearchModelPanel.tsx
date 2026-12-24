// Copyright (c) 2025-2026 Ronan LE MEILLAT, SCTG Development
// Licensed under the SCTG Development Non-Commercial License v2.0 (see LICENSE.md).
import { useTranslation } from 'react-i18next'
import { useSearchModel } from '../../context/SearchModelContext'

/** Explains why the search by meaning does not work yet, and lets the reader change it. */
export default function SearchModelPanel() {
  const { t } = useTranslation()
  const { state, bytes, total, start, pause, remove } = useSearchModel()
  // Nothing to explain when no document was published for this search.
  if (state === 'none') return null
  // The size is given before the click: it matters on a mobile connection.
  const values = { size: Math.round((total - bytes) / 1e6), percent: Math.floor(100 * bytes / total) }
  // One button per state: what the reader may want to do next.
  const [action, label] = {
    waiting: [start, 'start'] as const,
    downloading: [pause, 'pause'] as const,
    paused: [start, 'resume'] as const,
    failed: [start, 'retry'] as const,
    // The files are on their disk, so they must be able to take the place back.
    ready: [remove, 'remove'] as const,
  }[state]
  return (
    <p className="text-xs text-ink-600 flex flex-wrap items-center gap-x-3 gap-y-1">
      <span>{t(`search.model.state.${state}`, values)}</span>
      <button type="button" className="underline" onClick={action}>{t(`search.model.${label}`, values)}</button>
    </p>
  )
}
