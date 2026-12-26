// Copyright (c) 2025-2026 Ronan LE MEILLAT, SCTG Development
// Licensed under the SCTG Development Non-Commercial License v2.0 (see LICENSE.md).
import { Bot, Copy, X } from 'lucide-react'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import Markdown, { type Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { useLibrary } from '../../context/LibraryContext'
import { useAiRequest } from '../../hooks/useAiRequest'
import { toLanguage } from '../../i18n'
import { prepareMaterial, type Material } from '../../lib/aiMaterial'
import { askInstructions, questionsFor, questionText } from '../../lib/aiQuestions'
import { chat } from '../../services/aiChat'
import type { FileNode } from '../../types'
import AiStatus, { AiModelPicker } from './AiStatus'

/** One question and its answer. */
interface Turn {
  /** What the reader sees, which can differ from the text sent. */
  label: string
  question: string
  answer: string
}

/**
 * The answers never lead outside: a document could contain a hidden sentence that makes the
 * model write an address with confidential data in it. One click, or one picture, would send it.
 */
const SAFE: Components = {
  a: ({ children, href }) => <span>{children}{href && ` (${href})`}</span>,
  img: ({ alt }) => <em>{alt}</em>,
}

/** Properties of {@link AiAskPanel}. */
interface AiAskPanelProps {
  node: FileNode
  data: Uint8Array
  onClose: () => void
}

/**
 * Conversation about the open document, with the key of the reader.
 *
 * It stays in memory only, and disappears with the document.
 */
export default function AiAskPanel({ node, data, onClose }: AiAskPanelProps) {
  const { t, i18n } = useTranslation()
  const { manifest } = useLibrary()
  const request = useAiRequest(node)
  // Never written to the browser storage: the answers repeat parts of an encrypted document.
  const [turns, setTurns] = useState<Turn[]>([])
  const [question, setQuestion] = useState('')
  // Known only once the document has been prepared for the first question.
  const [notes, setNotes] = useState<Material['notes']>([])
  const end = useRef<HTMLDivElement>(null)
  // Refused until the lists are read, when nothing is known yet.
  const denied = manifest.tree?.aiDenied.has(node.path ?? '') ?? true
  const { step } = request
  // Text already received, shown while the rest is on its way.
  const partial = step.name === 'running' ? step.progress.text : ''
  // A second request at the same time would mix the answers, and cost twice.
  const isFree = step.name === 'idle' || step.name === 'failed'

  useEffect(() => {
    // Only at each new answer: following every word would prevent from reading above.
    end.current?.scrollIntoView({ block: 'nearest' })
  }, [turns.length])

  /** Sends a question, with the document and the former answers. */
  function ask(label: string, sent: string) {
    request.start(async (target, signal, report) => {
      // Prepared again each time: keeping the result would hold a second copy of the document.
      const material = await prepareMaterial(node, data)
      setNotes(material.notes)
      // The document goes with the first question; the next ones only refer to it.
      const [first, ...others] = [...turns.map((turn) => turn.question), sent]
      const answer = await chat(target, {
        instructions: askInstructions(material.notes, toLanguage(i18n.language)),
        text: `File: ${node.name}\n\n${material.text}\n\nQuestion: ${first}`,
        files: material.files,
        // Alternately an answer and the question that followed it.
        next: others.flatMap((item, index) => [turns[index].answer, item]),
      }, signal, report)
      setTurns([...turns, { label, question: sent, answer }])
      // Only now: a question that failed can be sent again.
      setQuestion('')
    })
  }

  /** Question typed by the reader. */
  function handleSubmit(event: FormEvent) {
    event.preventDefault()
    const text = question.trim()
    // The label and the text sent are the same here, unlike those of the ready-made questions.
    if (text) ask(text, text)
  }

  return (
    <aside aria-label={t('ai.ask.title')} className="w-96 max-w-[50%] shrink-0 flex flex-col border-l border-border bg-surface text-sm">
      {/* Same name as the button that opened it, so that readers see the link. */}
      <header className="flex items-center gap-2 px-3 py-2 border-b border-border">
        <Bot aria-hidden className="size-4 text-primary" />
        <h2 className="font-bold flex-1">{t('ai.ask.title')}</h2>
        <button type="button" aria-label={t('auth.close')} onClick={onClose}><X className="size-4" /></button>
      </header>
      {/* A message rather than nothing: the reader would look for the reason elsewhere. */}
      {denied ? <p className="p-3 text-xs text-ink-600">{t('ai.denied')}</p> : (
        <>
          <div className="flex-1 overflow-auto p-3 space-y-4">
            {turns.length === 0 && !partial && <p className="text-xs text-ink-600">{t('ai.ask.hint')}</p>}
            {turns.map(({ label, answer }, index) => (
              // The conversation only grows, so the position is a valid key.
              <section key={index} className="space-y-2">
                <h3 className="rounded bg-paper-100 px-2 py-1 font-bold break-words">{label}</h3>
                <div className="markdown text-sm overflow-x-auto"><Markdown remarkPlugins={[remarkGfm]} components={SAFE}>{answer}</Markdown></div>
                {/* The source text, which keeps the tables when it is pasted in a report. */}
                <button type="button" className="ai-button inline-flex items-center gap-1 text-xs" onClick={() => void navigator.clipboard.writeText(answer)}>
                  <Copy className="size-3" />{t('ai.ask.copy')}
                </button>
              </section>
            ))}
            {/* As it comes: it shows at once whether the question was understood. */}
            {partial && <div className="markdown text-sm opacity-70"><Markdown remarkPlugins={[remarkGfm]} components={SAFE}>{partial}</Markdown></div>}
            {/* Always below the last answer, where the eyes stop. */}
            {turns.length > 0 && <p className="text-xs text-ink-600">{t('ai.ask.check')}</p>}
            {/* Empty mark, used to show the last answer. */}
            <div ref={end} />
          </div>
          <footer className="border-t border-border p-3 space-y-2 text-xs">
            {/* What the model does not see explains many wrong answers. */}
            {notes.map((note) => <p key={note} className="text-ink-600">{t(`ai.ask.notes.${note}`)}</p>)}
            {/* The window is narrow, so everything can go to the next line. */}
            {!isFree || step.name === 'failed' ? <div className="flex flex-wrap items-center gap-2"><AiStatus request={request} /></div> : null}
            {isFree && (
              <>
                {/* They stay after the first answer: several can be useful in a row. */}
                <div className="flex flex-wrap gap-1">
                  {questionsFor(node.type)?.map((name) => (
                    <button key={name} type="button" className="ai-button" onClick={() => ask(t(`ai.ask.questions.${name}`), questionText(name))}>
                      {t(`ai.ask.questions.${name}`)}
                    </button>
                  ))}
                </div>
                <form onSubmit={handleSubmit} className="flex gap-2">
                  <input value={question} onChange={(event) => setQuestion(event.target.value)} aria-label={t('ai.ask.question')} placeholder={t('ai.ask.question')}
                    // A question is not a login: no help from the password managers here.
                    autoComplete="off" data-1p-ignore className="flex-1 min-w-0 rounded border border-border bg-surface px-2 py-1" />
                  <button type="submit" className="ai-button" disabled={!question.trim()}>{t('ai.send')}</button>
                </form>
                <div className="flex flex-wrap items-center gap-2"><AiModelPicker request={request} /></div>
              </>
            )}
          </footer>
        </>
      )}
    </aside>
  )
}
