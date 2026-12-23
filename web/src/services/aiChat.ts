// Copyright (c) 2025-2026 Ronan LE MEILLAT, SCTG Development
// Licensed under the SCTG Development Non-Commercial License v2.0 (see LICENSE.md).
/**
 * Conversation with an AI service.
 *
 * The protocols come from the AI SDK of Vercel. Only its two protocol modules are used: the
 * main package also brings the gateway of Vercel, which has no place next to confidential
 * documents.
 */
import { APICallError, type LanguageModelV4, type LanguageModelV4Prompt } from '@ai-sdk/provider'
import { config } from 'zod'
import type { AiEndpoint } from '../lib/portal'

// The protocol modules check the answers with Zod, which would otherwise try to compile its
// checks. The security policy refuses that, and would report an attack at each request.
config({ jitless: true })

/** Causes that the reader can understand and correct. Each has its translated message. */
export type AiFailure = 'network' | 'key' | 'model' | 'quota' | 'cut' | 'server'

/** Failure of a request, with the words of the service when it gave some. */
export class AiError extends Error {
  readonly failure: AiFailure
  constructor(failure: AiFailure, detail = '') {
    super(detail)
    this.failure = failure
  }
}

/** Service chosen by the reader, with their own key. */
export interface AiTarget extends Pick<AiEndpoint, 'url' | 'protocol'> {
  /** Key of the reader. Empty for most programs on their own computer. */
  apiKey: string
  model: string
}

/** Question: the instructions, then the text to process. */
export interface Question {
  instructions: string
  text: string
}

/** Failure described by a service. OpenAI and Anthropic write it at the same place. */
interface ErrorAnswer {
  error?: { message?: string } | string
}

/** Finds the explanation in an answer. Small programs often give a simple text. */
function errorText(answer: ErrorAnswer | null): string {
  return typeof answer?.error === 'string' ? answer.error : answer?.error?.message ?? ''
}

/**
 * Sends a request with the key of the reader and nothing else that could identify them.
 *
 * It replaces `fetch` in the protocol modules, so that all the requests follow these rules.
 */
async function send(url: string | URL | Request, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers)
  // The modules give their name here. Services do not expect it from a web page, and
  // browsers would then refuse to send the request.
  headers.delete('user-agent')
  let response: Response
  try {
    response = await fetch(url, {
      ...init,
      headers,
      credentials: 'omit',
      // The address of the site can itself be confidential.
      referrerPolicy: 'no-referrer',
      // The document must not be sent again to another address.
      redirect: 'error',
      cache: 'no-store',
    })
  } catch (error) {
    if (init.signal?.aborted) throw error
    // The browser gives no detail: no connection, or a service that refuses web pages.
    throw new AiError('network')
  }
  if (response.ok) return response
  const detail = errorText(await response.json().catch(() => null) as ErrorAnswer | null) || `HTTP ${response.status}`
  const failures: Record<number, AiFailure> = { 401: 'key', 403: 'key', 404: 'model', 402: 'quota', 429: 'quota' }
  throw new AiError(failures[response.status] ?? 'server', detail)
}

/** Headers that Anthropic asks for. The last one accepts requests from web pages. */
const ANTHROPIC_HEADERS = { 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' }

/** Prepares a model. Each protocol is downloaded when it is first used. */
async function openModel({ protocol, url, apiKey, model }: AiTarget): Promise<LanguageModelV4> {
  if (protocol === 'anthropic') {
    const { createAnthropic } = await import('@ai-sdk/anthropic')
    return createAnthropic({ baseURL: url, apiKey, headers: ANTHROPIC_HEADERS, fetch: send })(model)
  }
  const { createOpenAICompatible } = await import('@ai-sdk/openai-compatible')
  // Without a key, no header at all: some local programs refuse an empty one.
  return createOpenAICompatible({ name: 'service', baseURL: url, apiKey: apiKey || undefined, fetch: send })(model)
}

/**
 * Asks a question and returns the whole answer.
 *
 * @param target - Service, key and model.
 * @param question - Instructions and text.
 * @param signal - Stops the request when the reader gives up.
 * @param onProgress - Receives the number of characters already written.
 * @returns The answer.
 * @throws AiError for any failure, including an answer that stops before its end: a file
 *   without its last lines could otherwise pass for a complete one.
 */
export async function chat(
  target: AiTarget, { instructions, text }: Question, signal: AbortSignal, onProgress: (length: number) => void
): Promise<string> {
  const prompt: LanguageModelV4Prompt = [
    { role: 'system', content: instructions },
    { role: 'user', content: [{ type: 'text', text }] },
  ]
  let answer = ''
  let reason: string | undefined
  try {
    const model = await openModel(target)
    const { stream } = await model.doStream({ prompt, abortSignal: signal })
    const reader = stream.getReader()
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      // Thoughts, statistics and other parts are ignored: only the text matters.
      if (value.type === 'text-delta') onProgress((answer += value.delta).length)
      // A failure can happen after a good start, when the status can no longer tell it.
      else if (value.type === 'error') throw value.error
      else if (value.type === 'finish') reason = value.finishReason.unified
    }
  } catch (error) {
    if (signal.aborted || error instanceof AiError) throw error
    // The modules pass the failures of the service as plain data, or in this class.
    if (APICallError.isInstance(error)) throw new AiError('server', error.message)
    if (!(error instanceof Error)) throw new AiError('server', errorText({ error: error as ErrorAnswer['error'] }))
    // Any other error is their own: unreadable data or lost connection.
    throw new AiError('cut', error.message)
  }
  // `length` means that the model reached its limit; anything else, that something broke.
  if (reason !== 'stop') throw new AiError('cut', reason)
  return answer
}

/**
 * Lists the models of a service. The modules do not offer it, but both protocols have the
 * same address and the same answer for it.
 *
 * @returns Their names in alphabetical order.
 * @throws AiError when the service refuses, or does not offer this list.
 */
export async function listModels({ protocol, url }: AiEndpoint, apiKey: string): Promise<string[]> {
  const headers: Record<string, string> = protocol === 'anthropic'
    ? { ...ANTHROPIC_HEADERS, 'x-api-key': apiKey }
    : apiKey ? { Authorization: `Bearer ${apiKey}` } : {}
  // Anthropic gives 20 models at a time by default. Others ignore this number.
  const response = await send(`${url}/models${protocol === 'anthropic' ? '?limit=1000' : ''}`, { headers })
  const { data } = await response.json().catch(() => ({})) as { data?: { id: string }[] }
  if (!Array.isArray(data)) throw new AiError('server')
  return data.map(({ id }) => id).sort()
}
