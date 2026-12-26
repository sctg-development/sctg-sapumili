// Copyright (c) 2025-2026 Ronan LE MEILLAT, SCTG Development
// Licensed under the SCTG Development Non-Commercial License v2.0 (see LICENSE.md).
/**
 * Conversation with an AI service.
 *
 * The protocols come from the AI SDK of Vercel. Only its two protocol modules are used: the
 * main package also brings the gateway of Vercel, which has no place next to confidential
 * documents.
 */
import { APICallError, UnsupportedFunctionalityError, type LanguageModelV4, type LanguageModelV4Prompt } from '@ai-sdk/provider'
import { config } from 'zod'
import type { AiEndpoint } from '../lib/portal'

// The protocol modules check the answers with Zod, which would otherwise try to compile its
// checks. The security policy refuses that, and would report an attack at each request.
config({ jitless: true })

/** Causes that the reader can understand and correct. Each has its translated message. */
export type AiFailure = 'network' | 'key' | 'model' | 'quota' | 'cut' | 'format' | 'server'

/** Failure of a request, with the words of the service when it gave some. */
export class AiError extends Error {
  readonly failure: AiFailure
  /** Status of the answer, when the service refused the request itself. */
  readonly status?: number
  constructor(failure: AiFailure, detail = '', status?: number) {
    super(detail)
    this.failure = failure
    this.status = status
  }
}

/** Service chosen by the reader, with their own key. */
export interface AiTarget extends Pick<AiEndpoint, 'url' | 'protocol'> {
  /** Key of the reader. Empty for most programs on their own computer. */
  apiKey: string
  model: string
}

/** Picture or PDF sent with a question. */
export interface AiFile {
  data: Uint8Array
  /** For example `image/png` or `application/pdf`. */
  mediaType: string
  name: string
}

/** Question: the instructions, then the text to process. */
export interface Question {
  instructions: string
  text: string
  files?: AiFile[]
  /** Rest of the conversation: an answer, the next question, and so on. */
  next?: string[]
}

/**
 * What is known of an answer that is not finished.
 *
 * `sent`: no reaction yet. `accepted`: the service has started. `thinking`: the model writes
 * its thoughts, which are not shown. `writing`: the answer itself arrives.
 */
export interface AiProgress {
  stage: 'sent' | 'accepted' | 'thinking' | 'writing'
  /** Answer received so far. */
  text: string
}

/** Refusals that a file can cause: wrong request, too large, unknown type, impossible to process. */
const FILE_STATUSES = new Set([400, 413, 415, 422])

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
  throw new AiError(failures[response.status] ?? 'server', detail, response.status)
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
 * @param question - Instructions, text, and files if any.
 * @param signal - Stops the request when the reader gives up.
 * @param onProgress - Called at each stage. Some models think for minutes before the first
 *   word: without these signs, readers believe that the page is broken and load it again.
 * @returns The answer.
 * @throws AiError for any failure, including an answer that stops before its end: a file
 *   without its last lines could otherwise pass for a complete one.
 */
export async function chat(
  target: AiTarget, { instructions, text, files = [], next = [] }: Question, signal: AbortSignal, onProgress: (progress: AiProgress) => void
): Promise<string> {
  const prompt: LanguageModelV4Prompt = [
    { role: 'system', content: instructions },
    {
      role: 'user',
      // Files first: the services advise it, and the question then stays close to the answer.
      content: [
        ...files.map(({ data, mediaType, name }) => ({ type: 'file' as const, data: { type: 'data' as const, data }, mediaType, filename: name })),
        { type: 'text', text },
      ],
    },
    // The services remember nothing: the whole conversation is sent each time.
    ...next.map((content, index) => ({ role: index % 2 === 0 ? 'assistant' as const : 'user' as const, content: [{ type: 'text' as const, text: content }] })),
  ]
  let answer = ''
  let reason: string | undefined
  onProgress({ stage: 'sent', text: '' })
  try {
    const model = await openModel(target)
    const { stream } = await model.doStream({ prompt, abortSignal: signal })
    onProgress({ stage: 'accepted', text: '' })
    const reader = stream.getReader()
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      // Statistics and other parts are ignored: only the text matters.
      if (value.type === 'text-delta') onProgress({ stage: 'writing', text: (answer += value.delta) })
      // The thoughts are not kept, but they prove that the model is working.
      else if (value.type === 'reasoning-delta' && !answer) onProgress({ stage: 'thinking', text: '' })
      // A failure can happen after a good start, when the status can no longer tell it.
      else if (value.type === 'error') throw value.error
      else if (value.type === 'finish') reason = value.finishReason.unified
    }
  } catch (error) {
    // The words of the services about files are often obscure: the reader is told what to try.
    if (files.length > 0 && error instanceof AiError && FILE_STATUSES.has(error.status ?? 0)) throw new AiError('format', error.message)
    if (UnsupportedFunctionalityError.isInstance(error)) throw new AiError('format', error.message)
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
