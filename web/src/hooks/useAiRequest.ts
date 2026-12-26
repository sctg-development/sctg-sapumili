// Copyright (c) 2025-2026 Ronan LE MEILLAT, SCTG Development
// Licensed under the SCTG Development Non-Commercial License v2.0 (see LICENSE.md).
import { useEffect, useRef, useState } from 'react'
import portal from 'virtual:portal'
import { useAi } from '../context/AiContext'
import { endpointSettings, usableModels, type ModelChoice } from '../lib/aiSettings'
import { AiError, type AiFailure, type AiProgress, type AiTarget } from '../services/aiChat'
import type { FileNode } from '../types'

/** What the assistant is doing. One value instead of several flags, which could disagree. */
export type AiStep =
  | { name: 'idle' }
  /** Waits for the agreement of the reader. */
  | { name: 'confirm'; count: number }
  | { name: 'running'; part: number; total: number; progress: AiProgress }
  | { name: 'failed'; failure: AiFailure; detail: string }

/** Work to do once everything is ready. It receives the model, and reports its progress. */
export type AiTask = (target: AiTarget, signal: AbortSignal, report: (progress: AiProgress, part?: number) => void) => Promise<void>

const IDLE: AiStep = { name: 'idle' }

/** Model that can be used now, with the name of its service. */
export type UsableModel = ModelChoice & { name: string }

/** See {@link useAiRequest}. */
export interface AiRequest {
  step: AiStep
  models: UsableModel[]
  /** Model in use, absent until the reader has entered a key. */
  current: UsableModel | undefined
  choose: (index: number) => void
  /** Runs a task cut in `count` parts, after the missing settings or agreement, if any. */
  start: (task: AiTask, count?: number) => void
  /** Agrees to send the document. */
  confirm: () => void
  /** Refuses, or stops a request. */
  cancel: () => void
}

/**
 * Path common to every request: settings, agreement, progress, failure.
 *
 * In a single place because it decides when a private document may leave.
 *
 * @param node - Document concerned.
 */
export function useAiRequest(node: FileNode): AiRequest {
  const { settings, update, openSettings } = useAi()
  const endpoints = portal.ai ?? []
  const [step, setStep] = useState<AiStep>(IDLE)
  const running = useRef<AbortController | null>(null)
  // Kept while the reader decides.
  const waiting = useRef<{ task: AiTask; count: number } | null>(null)
  // Leaving the document stops the request, which the reader would pay for nothing.
  useEffect(() => () => running.current?.abort(), [])

  const isRunning = step.name === 'running'
  useEffect(() => {
    if (!isRunning) return
    // Loading the page again loses the answer, which is paid anyway, and signs the reader out.
    // The browser then asks for a confirmation, with its own words.
    const warn = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [isRunning])

  // Never empty strings nor services without a key: each choice can really be used.
  const models = usableModels(settings, endpoints)
  // The last model may have been removed from the settings since.
  const current = models.find(({ url, model }) => url === settings.current?.url && model === settings.current.model) ?? models[0]
  // When in doubt, the document is considered private.
  const isPrivate = !node.path?.startsWith('open/')

  async function run(task: AiTask, count: number) {
    const endpoint = endpoints.find(({ url }) => url === current?.url)
    if (!endpoint || !current) return
    const controller = new AbortController()
    running.current = controller
    const target = { ...current, protocol: endpoint.protocol, apiKey: endpointSettings(settings, endpoint).apiKey }
    const report = (progress: AiProgress, part = 1) => {
      // A last piece can arrive after the reader gave up.
      if (!controller.signal.aborted) setStep({ name: 'running', part, total: count, progress })
    }
    // At once: preparing a large document also takes time.
    report({ stage: 'sent', text: '' })
    try {
      await task(target, controller.signal, report)
      setStep(IDLE)
    } catch (error) {
      // Stopped by the reader: this is not a failure.
      if (controller.signal.aborted) return setStep(IDLE)
      const known = error instanceof AiError
      setStep({ name: 'failed', failure: known ? error.failure : 'server', detail: known ? error.message : '' })
    }
  }

  return {
    step,
    models,
    current,
    choose(index) {
      const { url, model } = models[index]
      update({ ...settings, current: { url, model } })
    },
    start(task, count = 1) {
      if (!current) return openSettings()
      // A public document can be sent at once: everyone can already read it.
      if (!isPrivate || settings.skipWarning) return void run(task, count)
      waiting.current = { task, count }
      setStep({ name: 'confirm', count })
    },
    confirm() {
      if (waiting.current) void run(waiting.current.task, waiting.current.count)
      waiting.current = null
    },
    cancel() {
      waiting.current = null
      if (step.name === 'running') running.current?.abort()
      setStep(IDLE)
    },
  }
}
