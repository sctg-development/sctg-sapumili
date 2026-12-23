// Copyright (c) 2025-2026 Ronan LE MEILLAT, SCTG Development
// Licensed under the SCTG Development Non-Commercial License v2.0 (see LICENSE.md).
import { Bot, Settings } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toLanguage } from '../../i18n'
import { cleanAnswer, commentRequest, splitSource } from '../../lib/aiComments'
import { endpointSettings, loadAiSettings, saveAiSettings, usableModels } from '../../lib/aiSettings'
import type { AiEndpoint } from '../../lib/portal'
import { AiError, chat, type AiFailure } from '../../services/aiChat'
import type { FileNode } from '../../types'
import AiSettingsModal from './AiSettingsModal'

/** What the bar is doing. */
type Step =
  | { name: 'idle' }
  /** Waits for the agreement of the reader. */
  | { name: 'confirm' }
  | { name: 'running'; part: number; total: number; length: number }
  | { name: 'failed'; failure: AiFailure; detail: string }

const IDLE: Step = { name: 'idle' }

/** Properties of {@link AiCommentBar}. */
interface AiCommentBarProps {
  node: FileNode
  text: string
  endpoints: AiEndpoint[]
  /** True when the publisher refuses that this document is sent. */
  denied: boolean
  /** Commented text, or `null` before the first request. */
  commented: string | null
  /** Line of the commented text where the code itself was changed, if any. */
  changedLine: number | null
  showCommented: boolean
  onShow: (commented: boolean) => void
  /** Shows the changed line in the editor. */
  onReveal: (line: number) => void
  onResult: (text: string) => void
}

/**
 * Asks an AI service to comment a source file, with the key of the reader.
 *
 * Nothing is sent before a click. The result stays in memory: it would otherwise leave a
 * readable copy of an encrypted document on the disk.
 */
export default function AiCommentBar(props: AiCommentBarProps) {
  const { node, text, endpoints, denied, commented, changedLine, showCommented, onShow, onReveal, onResult } = props
  const { t, i18n } = useTranslation()
  // Read at each opening, since another tab may have changed them.
  const [settings, setSettings] = useState(loadAiSettings)
  const [isEditing, setEditing] = useState(false)
  // One value instead of several flags, which could contradict each other.
  const [step, setStep] = useState<Step>(IDLE)
  const running = useRef<AbortController | null>(null)
  // Leaving the document stops the request, which the reader would pay for nothing.
  useEffect(() => () => running.current?.abort(), [])

  // Never empty strings nor services without a key: each choice can really be used.
  const models = usableModels(settings, endpoints)
  // The last model may have been removed from the settings since.
  const current = models.find(({ url, model }) => url === settings.current?.url && model === settings.current.model) ?? models[0]
  // Computed before sending, because their number tells the reader about the cost.
  const parts = splitSource(text)
  // When in doubt, the document is considered private.
  const isPrivate = !node.path?.startsWith('open/')

  /** Sends the parts one after the other, then gives the whole result. */
  async function run() {
    const controller = new AbortController()
    running.current = controller
    const endpoint = endpoints.find(({ url }) => url === current.url)!
    const target = { ...current, protocol: endpoint.protocol, apiKey: endpointSettings(settings, endpoint).apiKey }
    // Given only at the end: a file commented by half could pass for a whole one.
    let result = ''
    try {
      // One after the other: many services refuse several requests at the same time.
      for (const [index, part] of parts.entries()) {
        const progress = (length: number) => setStep({ name: 'running', part: index + 1, total: parts.length, length })
        // Before the first characters, which can take a minute with some models.
        progress(0)
        const request = commentRequest(node.name, parts, index, toLanguage(i18n.language))
        result += cleanAnswer(await chat(target, request, controller.signal, progress), part)
      }
      setStep(IDLE)
      // The parent compares it with the original.
      onResult(result)
    } catch (error) {
      // Stopped by the reader: this is not a failure.
      if (controller.signal.aborted) return setStep(IDLE)
      const known = error instanceof AiError
      setStep({ name: 'failed', failure: known ? error.failure : 'server', detail: known ? error.message : '' })
    }
  }

  /** First click: goes to the missing step, if any, before sending. */
  function start() {
    if (!current) setEditing(true)
    // A public document can be sent at once: everyone can already read it.
    else if (isPrivate) setStep({ name: 'confirm' })
    else void run()
  }

  /** Remembers the model for the next documents. */
  function choose(index: number) {
    const { url, model } = models[index]
    const next = { ...settings, current: { url, model } }
    saveAiSettings(next)
    setSettings(next)
  }

  // A message rather than nothing: the reader would look for the button elsewhere.
  if (denied) return <p className="px-4 py-1.5 border-b border-border text-xs text-ink-600">{t('ai.denied')}</p>

  return (
    <div className="flex flex-wrap items-center gap-3 px-4 py-1.5 border-b border-border text-xs">
      <Bot aria-hidden className="size-4 text-primary" />
      {step.name === 'confirm' ? (
        <>
          {/* The exact receiver, as a name can be misleading. */}
          <p role="alert">{t('ai.confirm', { host: new URL(current.url).host, model: current.model, count: parts.length })}</p>
          <button type="button" className="ai-button" onClick={() => void run()}>{t('ai.send')}</button>
          <button type="button" className="ai-button" onClick={() => setStep(IDLE)}>{t('ai.cancel')}</button>
        </>
      ) : step.name === 'running' ? (
        <>
          <p role="status">{t('ai.progress', step)}</p>
          {/* Always possible, as a wrong model can write for a long time. */}
          <button type="button" className="ai-button" onClick={() => running.current?.abort()}>{t('ai.cancel')}</button>
        </>
      ) : (
        <>
          <button type="button" className="ai-button" onClick={start}>{t('ai.comment')}</button>
          {/* Hidden until there is a choice: the first click opens the settings. */}
          {models.length > 0 && (
            <select aria-label={t('ai.model')} value={models.indexOf(current)} onChange={(event) => choose(Number(event.target.value))}
              className="border border-border rounded bg-surface px-1 py-0.5 max-w-60">
              {models.map(({ url, model, name }, index) => <option key={`${url} ${model}`} value={index}>{`${name} · ${model}`}</option>)}
            </select>
          )}
          <button type="button" aria-label={t('ai.settings')} title={t('ai.settings')} onClick={() => setEditing(true)}>
            <Settings className="size-4" />
          </button>
        </>
      )}
      {/* The words of the service follow: they often tell what to do. */}
      {step.name === 'failed' && <p role="alert" className="text-red-700">{[t(`ai.errors.${step.failure}`), step.detail].filter(Boolean).join(' — ')}</p>}
      {commented !== null && (
        // Two buttons rather than one: the version on screen is always written.
        <div role="group" aria-label={t('ai.version')} className="flex gap-1 ml-auto">
          {[false, true].map((value) => (
            <button key={String(value)} type="button" aria-pressed={showCommented === value} className="ai-button" onClick={() => onShow(value)}>
              {t(value ? 'ai.commented' : 'ai.original')}
            </button>
          ))}
        </div>
      )}
      {/* A fixed red: `tech-red` follows the main colour of the site, which can be green. */}
      {/* On both versions: someone could copy the text before looking at it. */}
      {commented !== null && (
        changedLine === null
          ? <p className="w-full text-ink-600">{t('ai.unchanged')}</p>
          : (
            <p role="alert" className="w-full text-red-700">
              {t('ai.changed')}{' '}
              <button type="button" className="underline" onClick={() => onReveal(changedLine)}>{t('ai.see_line', { line: changedLine })}</button>
            </p>
          )
      )}
      {/* Created at each opening, so that a cancelled change is forgotten. */}
      {isEditing && (
        <AiSettingsModal endpoints={endpoints} settings={settings} onClose={(next) => { if (next) setSettings(next); setEditing(false) }} />
      )}
    </div>
  )
}
