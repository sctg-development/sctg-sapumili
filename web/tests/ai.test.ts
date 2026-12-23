// Copyright (c) 2025-2026 Ronan LE MEILLAT, SCTG Development
// Licensed under the SCTG Development Non-Commercial License v2.0 (see LICENSE.md).
/** Tests of the AI assistant, without any real service. */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanAnswer, findCodeChange, splitSource } from '../src/lib/aiComments'
import { loadAiSettings, saveAiSettings, usableModels } from '../src/lib/aiSettings'
import { chat, type AiError } from '../src/services/aiChat'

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
  const target = { url: 'https://ai.example/v1', apiKey: 'k', model: 'm' }
  const piece = (content: string, reason: string | null = null) =>
    `data: ${JSON.stringify({ choices: [{ delta: { content }, finish_reason: reason }] })}\n\n`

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
  // The messages do not matter here.
  const ask = () => chat(target, [], new AbortController().signal, () => undefined)
  /** Cause of the failure, as shown to the reader. */
  const failure = () => ask().then(() => 'none', (error: AiError) => error.failure)

  it('reads an answer cut anywhere by the network', async () => {
    const fetch = answer(`: wait\n\n${piece('é')}${piece('注', 'stop')}data: [DONE]\n\n`)
    expect(await ask()).toBe('é注')
    // Redirections would send the document to an unknown address.
    expect(fetch).toHaveBeenCalledWith('https://ai.example/v1/chat/completions', expect.objectContaining({ redirect: 'error' }))
  })

  // Some small local programs do so.
  it('accepts a service that does not stream', async () => {
    answer(JSON.stringify({ choices: [{ message: { content: 'ok' }, finish_reason: 'stop' }] }), 200, 'application/json')
    expect(await ask()).toBe('ok')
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
  const endpoints = [{ name: 'Web', url: 'https://ai.example/v1', models: ['a'] }, { name: 'Local', url: 'http://localhost:1/v1', models: ['b'] }]

  // One service of each kind, both with a suggested model.
  it('offers the models that can really be used', () => {
    const names = () => usableModels(loadAiSettings(), endpoints).map(({ model }) => model)
    // A service on the web needs a key, a program on this computer does not.
    expect(names()).toEqual(['b'])
    saveAiSettings({ endpoints: { 'https://ai.example/v1': { apiKey: 'k', models: ['c'] }, 'https://old.example': { apiKey: 'k', models: ['z'] } } })
    expect(names()).toEqual(['c', 'b'])
    // Nothing must remain once the keys are erased.
    saveAiSettings({ endpoints: {} })
    expect(localStorage.length).toBe(0)
  })
})
