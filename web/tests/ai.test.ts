// Copyright (c) 2025-2026 Ronan LE MEILLAT, SCTG Development
// Licensed under the SCTG Development Non-Commercial License v2.0 (see LICENSE.md).
/** Tests of the AI assistant, without any real service. */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanAnswer, findCodeChange, splitSource } from '../src/lib/aiComments'
import { loadAiSettings, saveAiSettings, usableModels } from '../src/lib/aiSettings'
import type { AiEndpoint } from '../src/lib/portal'
import { chat, listModels, type AiError, type AiProgress, type AiTarget, type Question } from '../src/services/aiChat'

// Each test replaces `fetch` in its own way.
afterEach(() => vi.unstubAllGlobals())

describe('splitSource', () => {
  // The basis of everything: a lost line here would look like a mistake of the model.
  it('loses nothing and cuts between functions', () => {
    // Windows ends of lines, and no end after the last line.
    const text = 'fn a() {\r\n  1\r\n}\r\n\r\nfn b() {\r\n  2\r\n}'
    // Enough for the first function, not for both.
    const parts = splitSource(text, 32)
    expect(parts.join('')).toBe(text)
    expect(parts[1]).toMatch(/^fn b/)
  })

  it('accepts a line longer than the limit', () => {
    // Cutting inside a line would break the code.
    expect(splitSource('aaaaaaaaaa\nb\n', 5)).toEqual(['aaaaaaaaaa\n', 'b\n'])
    expect(splitSource('')).toEqual([])
  })
})

describe('cleanAnswer', () => {
  // Models do this often, even when told not to.
  it('removes the fence and restores the ends of the part', () => {
    // Two parts must join without a missing or doubled empty line.
    expect(cleanAnswer('```rust\n// x\nfn a() {}\n```', '\nfn a() {}\n\n')).toBe('\n// x\nfn a() {}\n\n')
    // The first line keeps its indentation: a part can start inside a block.
    expect(cleanAnswer('\n  a: 1', '  a: 1\n')).toBe('  a: 1\n')
  })
})

describe('findCodeChange', () => {
  /** Tiny grammar: `#` starts a comment, except inside quotes. */
  const tokenize = (text: string) => text.split('\n').map((line) => {
    const start = /^(?:[^"#]|"[^"]*")*/.exec(line)![0].length
    return [{ offset: 0, type: 'code' }, ...(start < line.length ? [{ offset: start, type: 'comment.x' }] : [])]
  })
  // The first argument is the original, as in the viewer.
  const change = (before: string, after: string) => findCodeChange(before, after, tokenize)

  // Exactly what is asked from the model.
  it('ignores comments and empty lines', () => {
    expect(change('a: 1\nb: 2', '# why\na: 1 # unit\n\nb: 2')).toBeNull()
  })

  // Each missed case would show a wrong code as safe.
  it('finds any other change', () => {
    // A value, a text that looks like a comment, the indentation, a lost line, a new one.
    expect(change('a: 1\nb: 2', '# x\na: 1\nb: 3')).toBe(3)
    expect(change('a: "#1"', 'a: "#2"')).toBe(1)
    expect(change('a:\n  b: 1', 'a:\nb: 1')).toBe(2)
    expect(change('a: 1\nb: 2', 'a: 1')).toBe(1)
    expect(change('a: 1', 'a: 1\nb: 2')).toBe(2)
  })
})

describe('chat', () => {
  // `example` is reserved: nobody can own these addresses.
  const target = { protocol: 'openai', url: 'https://ai.example/v1', apiKey: 'k', model: 'm' } as const
  const event = (data: object) => `data: ${JSON.stringify(data)}\n\n`
  /** Piece of an answer of OpenAI. */
  const piece = (content: string, reason: string | null = null) => event({ choices: [{ delta: { content }, finish_reason: reason }] })
  /** Whole answer of Anthropic, where each event has a type. */
  const anthropic = (content: string, reason: string) => [
    // The module refuses an answer without these numbers.
    { type: 'message_start', message: { id: 'a', model: 'm', role: 'assistant', content: [], usage: { input_tokens: 1, output_tokens: 1 } } },
    { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
    { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: content } },
    { type: 'content_block_stop', index: 0 },
    // The reason comes at the end, before a last event without content.
    { type: 'message_delta', delta: { stop_reason: reason }, usage: { output_tokens: 1 } },
    { type: 'message_stop' },
  ].map(event).join('')

  /** Answers with these bytes, cut every three of them, thus inside letters and lines. */
  function answer(text: string, status = 200, type = 'text/event-stream') {
    const bytes = new TextEncoder().encode(text)
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        for (let start = 0; start < bytes.length; start += 3) controller.enqueue(bytes.slice(start, start + 3))
        controller.close()
      },
    })
    // The status and the type decide how the answer is read.
    const fetch = vi.fn().mockResolvedValue(new Response(body, { status, headers: { 'content-type': type } }))
    vi.stubGlobal('fetch', fetch)
    return fetch
  }
  const ask = (to: AiTarget = target, more: Partial<Question> = {}, onProgress: (progress: AiProgress) => void = () => undefined) =>
    chat(to, { instructions: 'i', text: 't', ...more }, new AbortController().signal, onProgress)
  /** Cause of the failure, as shown to the reader. */
  const failure = () => ask().then(() => 'none', (error: AiError) => error.failure)

  it('reads an answer cut anywhere by the network', async () => {
    const fetch = answer(`: wait\n\n${piece('é')}${piece('注', 'stop')}data: [DONE]\n\n`)
    expect(await ask()).toBe('é注')
    // Redirections would send the document to an unknown address.
    const [url, init] = fetch.mock.calls[0] as [string, RequestInit]
    expect(url).toBe('https://ai.example/v1/chat/completions')
    expect(init).toMatchObject({ redirect: 'error', credentials: 'omit', referrerPolicy: 'no-referrer' })
    // Some browsers would refuse to send this header to another site.
    expect(new Headers(init.headers).has('user-agent')).toBe(false)
  })

  // Without these signs, readers believe that the page is broken and load it again.
  it('tells each stage, even when the model thinks first', async () => {
    // In the order received, to be compared with the order expected by the reader.
    const stages: string[] = []
    answer(`${event({ choices: [{ delta: { reasoning_content: 'hidden' } }] })}${piece('a')}${piece('b', 'stop')}data: [DONE]\n\n`)
    expect(await ask(target, {}, ({ stage, text }) => stages.push(stage + text))).toBe('ab')
    // The thoughts are announced but never given.
    expect(stages).toEqual(['sent', 'accepted', 'thinking', 'writinga', 'writingab'])
  })

  it('sends a picture and the former answers', async () => {
    const files = [{ data: new Uint8Array([1, 2, 3]), mediaType: 'image/png', name: 'a.png' }]
    const more = { files, next: ['first answer', 'second question'] }
    const sent = (fetch: ReturnType<typeof answer>) => JSON.parse((fetch.mock.calls[0] as [string, { body: string }])[1].body) as { messages: { role: string; content: unknown }[] }
    // Same question for the two protocols, which write the pictures differently.
    let fetch = answer(`${piece('a', 'stop')}data: [DONE]\n\n`)
    await ask(target, more)
    const { messages } = sent(fetch)
    expect(messages.map(({ role }) => role)).toEqual(['system', 'user', 'assistant', 'user'])
    // AQID: the three bytes above, in the only form that both protocols accept.
    expect(messages[1].content).toMatchObject([{ type: 'image_url', image_url: { url: 'data:image/png;base64,AQID' } }, { type: 'text', text: 't' }])
    fetch = answer(anthropic('a', 'end_turn'))
    await ask({ ...target, protocol: 'anthropic' }, more)
    expect(sent(fetch).messages[0].content).toMatchObject([{ type: 'image', source: { data: 'AQID' } }, { type: 'text', text: 't' }])
    // Refused by a model without vision. The same status without a file means something else.
    answer('{"error":{"message":"no image"}}', 400)
    await expect(ask(target, more)).rejects.toMatchObject({ failure: 'format', message: 'no image' })
    answer('{"error":{"message":"no"}}', 400)
    await expect(ask()).rejects.toMatchObject({ failure: 'server' })
  })

  it('speaks the language of Anthropic too', async () => {
    // Same address, to show that only the protocol changes the path.
    const claude = { ...target, protocol: 'anthropic' } as const
    const fetch = answer(anthropic('é注', 'end_turn'))
    expect(await ask(claude)).toBe('é注')
    const [url, init] = fetch.mock.calls[0] as [string, RequestInit]
    expect(url).toBe('https://ai.example/v1/messages')
    // Without the second one, this service refuses web pages.
    expect(Object.fromEntries(new Headers(init.headers))).toMatchObject({ 'x-api-key': 'k', 'anthropic-dangerous-direct-browser-access': 'true' })
    // Same rules as for the other protocol: failure of the service, limit of the model.
    answer(event({ type: 'error', error: { type: 'overloaded_error', message: 'busy' } }))
    await expect(ask(claude)).rejects.toMatchObject({ failure: 'server', message: 'busy' })
    answer(anthropic('a', 'max_tokens'))
    await expect(ask(claude)).rejects.toMatchObject({ failure: 'cut' })
  })

  it('lists the models with the key at the right place', async () => {
    // Not sorted, as many services give the newest first.
    const list = JSON.stringify({ data: [{ id: 'b' }, { id: 'a' }] })
    for (const [protocol, header] of [['openai', 'authorization'], ['anthropic', 'x-api-key']] as const) {
      const fetch = answer(list, 200, 'application/json')
      // A key at the wrong place would only give "key refused", hard to understand.
      expect(await listModels({ ...target, name: 'A', models: [], protocol }, 'k')).toEqual(['a', 'b'])
      expect(new Headers((fetch.mock.calls[0] as [string, RequestInit])[1].headers).get(header)).toContain('k')
    }
  })

  // The missing end could be the most important part of a file.
  it('never gives an incomplete answer', async () => {
    // Limit of the model, lost connection, failure in the middle.
    answer(piece('a', 'length'))
    expect(await failure()).toBe('cut')
    answer(piece('a'))
    expect(await failure()).toBe('cut')
    answer(`${piece('a')}data: {"error":{"message":"overloaded"}}\n\n`)
    expect(await failure()).toBe('server')
  })

  // The reader can correct all of these, provided that they are told which one it is.
  it('explains the refusals', async () => {
    for (const [status, cause] of [[401, 'key'], [404, 'model'], [429, 'quota'], [500, 'server']] as const) {
      answer('{"error":{"message":"no"}}', status)
      expect(await failure()).toBe(cause)
    }
    // What the browser gives when the service refuses web pages.
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')))
    expect(await failure()).toBe('network')
  })
})

describe('settings', () => {
  // The protocol has no influence on the settings.
  const protocol = 'openai'
  const endpoints: AiEndpoint[] = [
    { name: 'Web', protocol, url: 'https://ai.example/v1', models: ['a'] },
    { name: 'Local', protocol, url: 'http://localhost:1/v1', models: ['b'] },
  ]

  // One service of each kind, both with a suggested model.
  it('offers the models that can really be used', () => {
    const names = () => usableModels(loadAiSettings(), endpoints).map(({ model }) => model)
    // A service on the web needs a key, a program on this computer does not.
    expect(names()).toEqual(['b'])
    saveAiSettings({ endpoints: { 'https://ai.example/v1': { apiKey: 'k', models: ['c'] }, 'https://old.example': { apiKey: 'k', models: ['z'] } } })
    expect(names()).toEqual(['c', 'b'])
    // This choice must survive without any key: a program on this computer needs none.
    saveAiSettings({ endpoints: {}, skipWarning: true })
    expect(loadAiSettings().skipWarning).toBe(true)
    // Nothing must remain once the keys are erased.
    saveAiSettings({ endpoints: {} })
    expect(localStorage.length).toBe(0)
  })
})
