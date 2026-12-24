// Copyright (c) 2025-2026 Ronan LE MEILLAT, SCTG Development
// Licensed under the SCTG Development Non-Commercial License v2.0 (see LICENSE.md).
/** Checks the search by meaning without the real model, except for its vocabulary. */
import { Blob as NodeBlob } from 'node:buffer'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { gunzipSync, gzipSync } from 'node:zlib'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { hasMeaning } from '../src/hooks/useMeaningSearch'
import { closestDocuments, readPassages } from '../src/lib/meaning'
import { downloadModel, modelSize, readModelFile, storedSize, type SearchModel } from '../src/lib/searchModel'
import { parseVocabulary, tokenize } from '../src/lib/tokenizer'

/** Name of a fragment, as `model/build.py` writes it. */
const sha256 = (content: Uint8Array) => createHash('sha256').update(content).digest('hex')

// A small difference with the Rust tool would give worse results, without any error message.
describe('tokenize', () => {
  const { files } = JSON.parse(readFileSync('../model/model.json', 'utf8')) as {
    files: { name: string; fragments: { sha256: string }[] }[]
  }
  const { fragments } = files.find(({ name }) => name === 'vocabulary')!
  // The published file, and not a copy made for the test: a mistake of the script would show.
  const packed = Buffer.concat(fragments.map((part) => readFileSync(`../model/fragments/${part.sha256}.bin`)))
  const vocabulary = parseVocabulary(gunzipSync(packed).toString())
  // Written by the original program, and read by the Rust tests too.
  const examples = JSON.parse(readFileSync('../model/examples.json', 'utf8')) as Record<string, number[]>

  it.each(Object.entries(examples))('cuts %j like the original program', (text, expected) => {
    expect(tokenize(vocabulary, text)).toEqual(expected)
  })
})

describe('closestDocuments', () => {
  /** Vector as written by the publishing tool. Two values are enough to follow the results. */
  const base64 = (values: number[]) => Buffer.from(Int8Array.from(values).buffer).toString('base64')
  /** A manual of two pages on different subjects, and a page between both. */
  const index = {
    model: 'm',
    passages: [
      { file: 'manual', place: '1', vector: base64([127, 0]) },
      { file: 'manual', place: '2', vector: base64([-90, 90]) },
      { file: 'page', vector: base64([60, 60]) },
    ],
  }

  // A long manual would otherwise fill the list alone.
  it('gives each document once, with its best place', () => {
    // Negative values also check the reading of signed numbers.
    expect(closestDocuments(readPassages([index], 'm'), [-1, 1], 5).map(({ file, places }) => [file, places]))
      // The other page of the manual is on an opposite subject, and the page on none.
      .toEqual([['manual', ['2']]])
    expect(closestDocuments(readPassages([index], 'm'), [1, 1], 1)[0].file).toBe('page')
  })

  // After a change of the model, until the documents are published again.
  it('ignores the vectors of another model', () => {
    expect(readPassages([index], 'other')).toEqual([])
  })
})

// The model would find them all close to each other.
it('leaves the references to the search of words', () => {
  expect(['010.300-01', 'R1', ' '].some(hasMeaning)).toBe(false)
  expect(['filtre', '滤网'].every(hasMeaning)).toBe(true)
})

/** The parts that a real browser test cannot reach: lost connections, and wrong answers. */
describe('downloadModel', () => {
  // A real compressed file, cut like the real one: the last test reads it again.
  const content = gzipSync('the network')
  const parts = [content.subarray(0, 10), content.subarray(10, 20), content.subarray(20)]
  const model: SearchModel = {
    id: 'm',
    files: [{ name: 'model', fragments: parts.map((part) => ({ path: `model/${sha256(part)}.bin`, sha256: sha256(part), size: part.length })) }],
  }
  /** Replaces the store of the browser, which this environment does not have. */
  const kept = new Map<string, Response>()
  /** Rank of each fragment asked to the server. */
  let asked: number[]
  /** What the server answers. A test can break it. */
  let answer: (rank: number) => Response | Promise<Response>
  /** A reader who asked for the model, so that the speed does not matter. */
  const options = { signal: new AbortController().signal, onProgress: () => undefined, wanted: true }

  beforeEach(() => {
    kept.clear()
    asked = []
    answer = (rank) => new Response(new Uint8Array(parts[rank]))
    // The one of this environment has no `stream`, unlike those of the browsers.
    vi.stubGlobal('Blob', NodeBlob)
    // Only the four functions that the code uses, with the same answers as the real ones.
    vi.stubGlobal('caches', {
      open: () => Promise.resolve({
        keys: () => Promise.resolve([...kept.keys()].map((url) => ({ url }))),
        match: (url: string) => Promise.resolve(kept.get(url)?.clone()),
        put: (url: string, response: Response) => Promise.resolve(void kept.set(url, response)),
        delete: ({ url }: { url: string }) => Promise.resolve(kept.delete(url)),
      }),
    })
    vi.stubGlobal('fetch', (url: string) => {
      const rank = model.files[0].fragments.findIndex(({ path }) => url.endsWith(path))
      asked.push(rank)
      return Promise.resolve(answer(rank))
    })
  })

  it('continues after an interruption, without what it already has', async () => {
    // The connection is lost during the second fragment.
    answer = (rank) => rank === 1 ? Promise.reject(new Error('offline')) : new Response(new Uint8Array(parts[rank]))
    await expect(downloadModel(model, options)).rejects.toThrow('offline')
    expect(await storedSize(model)).toBe(10)

    // It comes back, as after a new visit.
    answer = (rank) => new Response(new Uint8Array(parts[rank]))
    const progress: number[] = []
    expect(await downloadModel(model, { ...options, onProgress: (bytes) => progress.push(bytes) })).toBe(true)
    // The first fragment is asked once only, and is counted from the start.
    expect(asked).toEqual([0, 1, 1, 2])
    expect(progress[0]).toBe(10)
    expect(progress.at(-1)).toBe(modelSize(model))
    // In the right order, whatever the number of attempts.
    expect(new TextDecoder().decode(await readModelFile(model, 'model'))).toBe('the network')
  })

  it('keeps neither a damaged fragment nor an error page', async () => {
    // The right size, but another content.
    answer = () => new Response(new Uint8Array(10))
    await expect(downloadModel(model, options)).rejects.toThrow('Damaged')
    // Longer than a fragment, as a page of the site would be.
    answer = () => new Response('<!doctype html><title>Not found</title>')
    await expect(downloadModel(model, options)).rejects.toThrow('size')
    expect(kept.size).toBe(0)
  })

  it('stops on a slow connection, unless the reader asked for it', async () => {
    // Ten bytes in one second: far below the limit.
    const clock = vi.spyOn(performance, 'now')
    let time = 0
    clock.mockImplementation(() => (time += 1000))
    expect(await downloadModel(model, { ...options, wanted: false })).toBe(false)
    // What was received is not lost, and nothing more was asked: the reader may pay by the
    // megabyte.
    expect(asked).toEqual([0])
    // Same speed, after a click of the reader.
    expect(await downloadModel(model, options)).toBe(true)
    expect(asked).toEqual([0, 1, 2])
    clock.mockRestore()
  })

  it('removes the fragments of an older model', async () => {
    // Otherwise each change of model would take 50 MB more on the disk of the reader.
    kept.set('http://localhost/model/old.bin', new Response(''))
    await downloadModel(model, options)
    expect(kept.size).toBe(3)
  })
})
