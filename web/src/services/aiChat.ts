// Copyright (c) 2025-2026 Ronan LE MEILLAT, SCTG Development
// Licensed under the SCTG Development Non-Commercial License v2.0 (see LICENSE.md).
/** Conversation with an AI service that follows the protocol of OpenAI. */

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
export interface AiTarget {
  /** Address before `/chat/completions`. */
  url: string
  /** Key of the reader. Empty for a program on their own computer. */
  apiKey: string
  model: string
}

/** Message of the conversation. */
export interface ChatMessage {
  role: 'system' | 'user'
  content: string
}

/** Part of an answer, complete or streamed, that is used here. */
interface ChatAnswer {
  choices?: { delta?: { content?: string | null }; message?: { content?: string | null }; finish_reason?: string | null }[]
  error?: { message?: string } | string
}

/** Finds the explanation in an answer. Services do not all write it at the same place. */
function errorText(answer: ChatAnswer | null): string {
  return typeof answer?.error === 'string' ? answer.error : answer?.error?.message ?? ''
}

/** Sends a request with the key of the reader and nothing else that could identify them. */
async function request(url: string, apiKey: string, init: RequestInit): Promise<Response> {
  let response: Response
  try {
    response = await fetch(url, {
      ...init,
      headers: { 'Content-Type': 'application/json', ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}) },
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
  const detail = errorText(await response.json().catch(() => null) as ChatAnswer | null) || `HTTP ${response.status}`
  const failures: Record<number, AiFailure> = { 401: 'key', 403: 'key', 404: 'model', 402: 'quota', 429: 'quota' }
  throw new AiError(failures[response.status] ?? 'server', detail)
}

/**
 * Cuts a stream of bytes into lines.
 *
 * The network cuts anywhere, even inside a letter with an accent, so a line is only given
 * once its end has arrived.
 */
async function* readLines(body: ReadableStream<Uint8Array>): AsyncGenerator<string> {
  const reader = body.getReader()
  const decoder = new TextDecoder()
  let pending = ''
  try {
    for (;;) {
      const { done, value } = await reader.read()
      pending += decoder.decode(value, { stream: !done })
      const lines = pending.split(/\r?\n/)
      pending = lines.pop() ?? ''
      yield* lines
      if (done) break
    }
    if (pending) yield pending
  } finally {
    // Also when the caller stops early: the service then stops working, and charging.
    await reader.cancel().catch(() => undefined)
  }
}

/**
 * Asks a question and returns the whole answer.
 *
 * @param target - Service, key and model.
 * @param messages - Instructions, then the text to process.
 * @param signal - Stops the request when the reader gives up.
 * @param onProgress - Receives the number of characters already written.
 * @returns The answer.
 * @throws AiError for any failure, including an answer that stops before its end: a file
 *   without its last lines could otherwise pass for a complete one.
 */
export async function chat(
  { url, apiKey, model }: AiTarget, messages: ChatMessage[], signal: AbortSignal, onProgress: (length: number) => void
): Promise<string> {
  const response = await request(`${url}/chat/completions`, apiKey, {
    method: 'POST', signal, body: JSON.stringify({ model, messages, stream: true }),
  })
  // Some services ignore `stream` and send a single answer.
  if (response.headers.get('content-type')?.includes('application/json')) {
    const choice = (await response.json() as ChatAnswer).choices?.[0]
    if (!choice?.message?.content || choice.finish_reason !== 'stop') throw new AiError('cut')
    return choice.message.content
  }
  if (!response.body) throw new AiError('cut')

  let text = ''
  let reason: string | null | undefined
  try {
    for await (const line of readLines(response.body)) {
      // Other lines are comments, sent to keep the connection open.
      if (!line.startsWith('data:')) continue
      const data = line.slice(5).trim()
      if (data === '[DONE]') break
      const answer = JSON.parse(data) as ChatAnswer
      // A failure can happen after a good start, when the status can no longer tell it.
      if (answer.error) throw new AiError('server', errorText(answer))
      // Statistics come without any choice.
      const choice = answer.choices?.[0]
      text += choice?.delta?.content ?? ''
      reason = choice?.finish_reason ?? reason
      onProgress(text.length)
    }
  } catch (error) {
    if (signal.aborted || error instanceof AiError) throw error
    // Connection lost, or unreadable data.
    throw new AiError('cut')
  }
  // `length` means that the model reached its limit; nothing, that the connection stopped.
  if (reason !== 'stop') throw new AiError('cut', reason ?? '')
  return text
}

/**
 * Lists the models of a service.
 *
 * @returns Their names in alphabetical order.
 * @throws AiError when the service refuses, or does not offer this list.
 */
export async function listModels(url: string, apiKey: string): Promise<string[]> {
  const response = await request(`${url}/models`, apiKey, { method: 'GET' })
  const { data } = await response.json().catch(() => ({})) as { data?: { id: string }[] }
  if (!Array.isArray(data)) throw new AiError('server')
  return data.map(({ id }) => id).sort()
}
