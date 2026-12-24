// Copyright (c) 2025-2026 Ronan LE MEILLAT, SCTG Development
// Licensed under the SCTG Development Non-Commercial License v2.0 (see LICENSE.md).
import { useTranslation } from 'react-i18next'
import { useSearchModel } from '../../context/SearchModelContext'

/**
 * Discreet bar at the bottom of the site, while the model of the search is downloaded.
 *
 * The reader did not ask for this download, so it must be visible and easy to stop.
 */
export default function ModelProgress() {
  const { t } = useTranslation()
  const { state, bytes, total, start, pause } = useSearchModel()
  // The other states are explained in the search page, the only one that needs the model.
  if (state !== 'downloading' && state !== 'paused') return null
  const paused = state === 'paused'
  return (
    <span className="coord-marker flex items-center gap-2">
      <label htmlFor="model-progress">{t('search.model.progress')}</label>
      {/* The real element, which screen readers announce with its value. */}
      <progress id="model-progress" className="w-24 h-1 accent-current" value={bytes} max={total} />
      <button type="button" className="underline" onClick={paused ? start : pause}>
        {t(paused ? 'search.model.resume' : 'search.model.pause')}
      </button>
    </span>
  )
}
