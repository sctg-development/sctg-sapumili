// Copyright (c) 2025-2026 Ronan LE MEILLAT, SCTG Development
// Licensed under the SCTG Development Non-Commercial License v2.0 (see LICENSE.md).
/** Search of exact words, in the index computed by `rencrypt` at publication time. */

/** Index of one list. The names are those of the Rust structure `SearchIndex`. */
export interface SearchIndex {
  /** Documents, or pages of a document. */
  parts: { file: string; place?: string }[]
  /** Ranks in `parts` of each word. */
  words: Record<string, number[]>
}

/** Document found, the best one first. */
export interface SearchResult {
  /** Name of the published file, without folder and extension. */
  file: string
  /** Pages or sheets that hold the most words of the query. Empty for the other formats. */
  places: string[]
  score: number
}

/** Longer words are not in the index: see `LONGEST_WORD` in the Rust tool. */
const LONGEST_WORD = 64

const CHINESE = /^[\u4e00-\u9fff]/

/**
 * Cuts a text into searchable words.
 *
 * It must give the same result as `words` in `rencrypt/src/search_index.rs`, where the rules
 * are explained. Both read the examples of `rencrypt/testdata/search-words.json`.
 *
 * @param text - Query of the reader.
 * @returns The words, each of them once.
 */
export function searchWords(text: string): string[] {
  // NFKD separates the accents from their letters, so that they can be removed.
  const plain = text.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()
  const words = new Set<string>()
  // Chinese signs on one side, everything else on the other: `M3螺钉` holds two words.
  for (const [run] of plain.matchAll(/[\u4e00-\u9fff]+|(?:(?![\u4e00-\u9fff])[\p{Alphabetic}\p{N}._-])+/gu)) {
    if (CHINESE.test(run)) {
      for (let i = 0; i < run.length; i++) {
        words.add(run[i])
        if (i > 0) words.add(run.slice(i - 1, i + 1))
      }
    } else {
      // A joint at the end is punctuation, inside it belongs to a reference.
      const whole = run.replace(/^[._-]+|[._-]+$/g, '')
      for (const word of [whole, ...whole.split(/[._-]/)]) words.add(word)
    }
  }
  return [...words].filter((word) => {
    // Counted like Rust, by letter: some of them take two places in JavaScript.
    const length = [...word].length
    return (length >= 2 && length <= LONGEST_WORD) || CHINESE.test(word)
  })
}

/**
 * Finds the documents that hold all the words of a query.
 *
 * The beginning or the middle of a word is enough, because a reader often knows only a part
 * of a reference. Exact words come first.
 *
 * @param indexes - Indexes of the lists open to the reader.
 * @param query - Text typed by the reader.
 * @returns The documents, the best one first.
 */
export function searchDocuments(indexes: SearchIndex[], query: string): SearchResult[] {
  const all = searchWords(query)
  // The pieces of `010.300-01` add nothing to it: they would only find other documents.
  const wanted = all.filter((word) => !all.some((other) => other !== word && other.includes(word)))
  if (wanted.length === 0) return []
  return indexes.flatMap((index) => searchOne(index, wanted)).sort((left, right) => right.score - left.score)
}

/** Searches one index. A document belongs to one index only, so results are never merged. */
function searchOne({ parts, words }: SearchIndex, wanted: string[]): SearchResult[] {
  const entries = Object.entries(words)
  // For each word of the query, the score of the parts that hold it.
  const found = wanted.map((word) => {
    const scores = new Map<number, number>()
    for (const [candidate, ranks] of entries) {
      const position = candidate.indexOf(word)
      if (position < 0) continue
      const score = candidate === word ? 3 : position === 0 ? 2 : 1
      for (const rank of ranks) scores.set(rank, Math.max(scores.get(rank) ?? 0, score))
    }
    return scores
  })

  // The words can be on different pages, and one of them only in the name of the document.
  const documents = new Map<string, { best: number[]; pages: { place: string; count: number }[] }>()
  parts.forEach(({ file, place }, rank) => {
    const scores = found.map((word) => word.get(rank) ?? 0)
    const document = documents.get(file) ?? { best: wanted.map(() => 0), pages: [] }
    document.best = document.best.map((score, i) => Math.max(score, scores[i]))
    const count = scores.filter(Boolean).length
    if (place !== undefined && count > 0) document.pages.push({ place, count })
    documents.set(file, document)
  })
  return [...documents].filter(([, { best }]) => best.every(Boolean)).map(([file, { best, pages }]) => {
    const most = Math.max(...pages.map(({ count }) => count))
    return {
      file,
      places: pages.filter(({ count }) => count === most).map(({ place }) => place),
      score: best.reduce((sum, score) => sum + score, 0),
    }
  })
}

/**
 * Reads a published index: words, or vectors of the passages.
 *
 * @param bytes - Decrypted content, still compressed.
 * @throws Error when the content is damaged.
 */
export async function parseIndex<Index>(bytes: Uint8Array): Promise<Index> {
  // `Response` is the shortest way to get a stream, then a text. Nothing is downloaded here.
  // The copy only gives the exact type that it accepts.
  const { body } = new Response(new Uint8Array(bytes))
  // The compiler does not know that a response made from bytes always has a body.
  return await new Response(body!.pipeThrough(new DecompressionStream('gzip'))).json() as Index
}
