// Copyright (c) 2025-2026 Ronan LE MEILLAT, SCTG Development
// Licensed under the SCTG Development Non-Commercial License v2.0 (see LICENSE.md).
import { Spinner } from '@heroui/react'
import { Settings } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useAi } from '../../context/AiContext'
import type { AiRequest } from '../../hooks/useAiRequest'

/** Seconds after which the reader is told that a long wait is normal. */
const LONG_WAIT = 8

/** Seconds since this component appeared. */
function Seconds() {
  const [seconds, setSeconds] = useState(0)
  useEffect(() => {
    const start = Date.now()
    // Computed from the clock: browsers slow the timers of the hidden tabs down.
    const timer = window.setInterval(() => setSeconds(Math.floor((Date.now() - start) / 1000)), 1000)
    return () => window.clearInterval(timer)
  }, [])
  // Hidden from screen readers, which would read a new number every second.
  return <span aria-hidden className="font-mono tabular-nums">{`${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`}</span>
}

/** Sentence shown when nothing has arrived after some seconds. */
function LongWait() {
  const { t } = useTranslation()
  // A timer of its own, so that the sentence does not depend on the clock above.
  const [isLong, setLong] = useState(false)
  useEffect(() => {
    const timer = window.setTimeout(() => setLong(true), LONG_WAIT * 1000)
    return () => window.clearTimeout(timer)
  }, [])
  return isLong && <p role="status" className="w-full text-ink-600">{t('ai.long_wait')}</p>
}

/**
 * Shows what the assistant is doing: agreement to give, waiting, failure.
 *
 * A model can think for more than a minute before its first word. Three signs tell that the page
 * is alive: a movement, a clock, and the stage reached.
 */
export default function AiStatus({ request }: { request: AiRequest }) {
  const { t } = useTranslation()
  const { step, current } = request
  if (step.name === 'confirm' && current) {
    return (
      <>
        {/* The exact receiver, as a name can be misleading. */}
        <p role="alert">{t('ai.confirm', { host: new URL(current.url).host, model: current.model, count: step.count })}</p>
        <button type="button" className="ai-button" onClick={request.confirm}>{t('ai.send')}</button>
        <button type="button" className="ai-button" onClick={request.cancel}>{t('ai.cancel')}</button>
      </>
    )
  }
  if (step.name === 'running') {
    // The text is only counted here. The panel of the questions also shows it.
    const { stage, text } = step.progress
    return (
      <>
        <Spinner size="sm" aria-hidden />
        <p role="status">
          {step.total > 1 && `${t('ai.part', step)} `}
          {/* The number of characters is not read aloud each time it changes. */}
          {t(`ai.stages.${stage}`)}{stage === 'writing' && <span aria-hidden> ({t('ai.characters', { count: text.length })})</span>}
        </p>
        {/* From zero again for each part. */}
        <Seconds key={step.part} />
        {/* Always possible, as a wrong model can write for a long time. */}
        <button type="button" className="ai-button" onClick={request.cancel}>{t('ai.cancel')}</button>
        {stage !== 'writing' && <LongWait key={step.part} />}
      </>
    )
  }
  if (step.name === 'failed') {
    // The words of the service follow: they often tell what to do.
    return <p role="alert" className="text-red-700">{[t(`ai.errors.${step.failure}`), step.detail].filter(Boolean).join(' — ')}</p>
  }
  return null
}

/** Choice of the model, with a way to the settings. */
export function AiModelPicker({ request }: { request: AiRequest }) {
  const { t } = useTranslation()
  const { settings, openSettings } = useAi()
  const { models, current } = request
  // Shared by the bar of the source code and by the panel of the questions.
  return (
    <>
      {/* Hidden until there is a choice: the first request opens the settings. */}
      {current && (
        <select aria-label={t('ai.model')} value={models.indexOf(current)} onChange={(event) => request.choose(Number(event.target.value))}
          className="border border-border rounded bg-surface px-1 py-0.5 max-w-60">
          {models.map(({ url, model, name }, index) => <option key={`${url} ${model}`} value={index}>{`${name} · ${model}`}</option>)}
        </select>
      )}
      <button type="button" aria-label={t('ai.settings')} title={t('ai.settings')} onClick={openSettings}>
        <Settings className="size-4" />
      </button>
      {/* A choice made weeks ago is easily forgotten. */}
      {settings.skipWarning && <span className="text-ink-600">{t('ai.no_warning')}</span>}
    </>
  )
}
