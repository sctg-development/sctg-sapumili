// Copyright (c) 2025-2026 Ronan LE MEILLAT, SCTG Development
// Licensed under the SCTG Development Non-Commercial License v2.0 (see LICENSE.md).
import { Bot } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useAiRequest, type AiTask } from '../../hooks/useAiRequest'
import { toLanguage } from '../../i18n'
import { cleanAnswer, commentRequest, splitSource } from '../../lib/aiComments'
import { chat } from '../../services/aiChat'
import type { FileNode } from '../../types'
import AiStatus, { AiModelPicker } from './AiStatus'

/** Properties of {@link AiCommentBar}. */
interface AiCommentBarProps {
  node: FileNode
  text: string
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
  const { node, text, denied, commented, changedLine, showCommented, onShow, onReveal, onResult } = props
  const { t, i18n } = useTranslation()
  const request = useAiRequest(node)
  // Computed before sending, because their number tells the reader about the cost.
  const parts = splitSource(text)

  /** Sends the parts one after the other, then gives the whole result. */
  const comment: AiTask = async (target, signal, report) => {
    // Given only at the end: a file commented by half could pass for a whole one.
    let result = ''
    // One after the other: many services refuse several requests at the same time.
    for (const [index, part] of parts.entries()) {
      const question = commentRequest(node.name, parts, index, toLanguage(i18n.language))
      result += cleanAnswer(await chat(target, question, signal, (progress) => report(progress, index + 1)), part)
    }
    // The parent compares it with the original.
    onResult(result)
  }

  // A message rather than nothing: the reader would look for the button elsewhere.
  if (denied) return <p className="px-4 py-1.5 border-b border-border text-xs text-ink-600">{t('ai.denied')}</p>

  return (
    <div className="flex flex-wrap items-center gap-3 px-4 py-1.5 border-b border-border text-xs">
      <Bot aria-hidden className="size-4 text-primary" />
      {(request.step.name === 'idle' || request.step.name === 'failed') && (
        <>
          <button type="button" className="ai-button" onClick={() => request.start(comment, parts.length)}>{t('ai.comment')}</button>
          <AiModelPicker request={request} />
        </>
      )}
      <AiStatus request={request} />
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
    </div>
  )
}
