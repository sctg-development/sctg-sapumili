// Copyright (c) 2025-2026 Ronan LE MEILLAT, SCTG Development
// Licensed under the SCTG Development Non-Commercial License v2.0 (see LICENSE.md).
/** Checks the search of exact words, without any page. */
import { readFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { parseSearchIndex, searchDocuments, searchWords, type SearchIndex } from '../src/lib/search'

// The same file is read by the tests of the Rust tool, which writes the index.
const examples = JSON.parse(readFileSync('../rencrypt/testdata/search-words.json', 'utf8')) as Record<string, string[]>

/** A manual of two pages, whose name is not in its text, and a source file. */
const index: SearchIndex = {
  parts: [{ file: 'manual' }, { file: 'manual', place: '1' }, { file: 'manual', place: '2' }, { file: 'source' }],
  words: { guide: [0], zero: [1, 2], span: [2], read_zero: [3], '010.300-01': [3], constructor: [3] },
}
/** Names of the files found, in order. */
const find = (query: string) => searchDocuments([index], query).map(({ file }) => file)

describe('searchWords', () => {
  it.each(Object.entries(examples))('cuts %s like the publishing tool', (text, expected) => {
    // The order has no meaning here, but the Rust side gives a sorted list.
    expect(searchWords(text).sort()).toEqual(expected)
  })
})

describe('searchDocuments', () => {
  it('needs all the words, wherever they are in the document', () => {
    // One word is in the name, the other one on the second page.
    expect(find('guide span')).toEqual(['manual'])
    expect(find('guide 010.300-01')).toEqual([])
  })

  it('gives the pages that hold the most words', () => {
    expect(searchDocuments([index], 'zero span')[0].places).toEqual(['2'])
    expect(searchDocuments([index], 'zéro')[0].places).toEqual(['1', '2'])
    // Found by its name only: no page to show.
    expect(searchDocuments([index], 'guide')[0].places).toEqual([])
  })

  // Exact words first, or a short word would be lost among longer ones.
  it('finds a part of a word, after the exact ones', () => {
    expect(find('zero')).toEqual(['manual', 'source'])
    // Someone who only remembers the end of a reference.
    expect(find('300-0')).toEqual(['source'])
  })

  it('finds nothing for an empty query, or for a name of JavaScript', () => {
    expect(find(' . ')).toEqual([])
    // `words` is a plain object: `toString` exists in it without being a word.
    expect(find('toString')).toEqual([])
    expect(find('constructor')).toEqual(['source'])
  })
})

describe('parseSearchIndex', () => {
  it('reads a compressed index and refuses a damaged one', async () => {
    expect(await parseSearchIndex(gzipSync(JSON.stringify(index)))).toEqual(index)
    // An error, and not an empty index: the page must say that the search does not work.
    await expect(parseSearchIndex(new Uint8Array([1, 2, 3]))).rejects.toThrow()
  })
})
