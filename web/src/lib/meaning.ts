// Copyright (c) 2025-2026 Ronan LE MEILLAT, SCTG Development
// Licensed under the SCTG Development Non-Commercial License v2.0 (see LICENSE.md).
/** Search by meaning, in the vectors computed by `rencrypt` at publication time. */
import type { SearchResult } from './search'

/**
 * Lowest closeness of a suggestion. In our trials, 95 % of the right answers were above 0.15, and
 * texts on other subjects are mostly around zero.
 */
const LOWEST = 0.15

/** Vectors of one list. The names are those of the Rust structure `PassageIndex`. */
export interface PassageIndex {
  /** Identity of the model that made the vectors. */
  model: string
  /** `vector` holds whole numbers on 8 bits, in base64. */
  passages: { file: string; place?: string; vector: string }[]
}

/** Passage ready to be compared. */
export interface Passage {
  file: string
  place?: string
  vector: Int8Array
}

/**
 * Reads the vectors of all the lists open to the reader.
 *
 * @param indexes - Published indexes.
 * @param model - Identity of the model of this site. Vectors made by another one are ignored:
 *   their numbers mean something else, and would give random results.
 */
export function readPassages(indexes: PassageIndex[], model: string): Passage[] {
  return indexes.filter((index) => index.model === model).flatMap(({ passages }) =>
    passages.map(({ file, place, vector }) => {
      const bytes = atob(vector)
      return { file, place, vector: Int8Array.from(bytes, (letter) => letter.charCodeAt(0)) }
    }))
}

/** Cosine of the angle between two vectors: 1 when they have the same direction. */
function closeness(left: ArrayLike<number>, right: ArrayLike<number>): number {
  let product = 0
  let leftSquare = 0
  let rightSquare = 0
  for (let i = 0; i < left.length; i++) {
    product += left[i] * right[i]
    leftSquare += left[i] ** 2
    rightSquare += right[i] ** 2
  }
  return product / Math.sqrt(leftSquare * rightSquare)
}

/**
 * Finds the documents whose meaning is the closest to a query.
 *
 * Some are wrong, even above the limit: a query without any answer is close to something. The
 * page must therefore present them as suggestions, and never as documents with these words.
 *
 * @param passages - Passages open to the reader.
 * @param query - Vector of the query.
 * @param count - Largest number of documents.
 * @returns The documents, the closest first, each with the place of its best passage.
 */
export function closestDocuments(passages: Passage[], query: ArrayLike<number>, count: number): SearchResult[] {
  const best = new Map<string, SearchResult>()
  for (const { file, place, vector } of passages) {
    const score = closeness(vector, query)
    if (score < LOWEST) continue
    // One passage is enough to find a document: a long manual has many others, on other subjects.
    if (score > (best.get(file)?.score ?? -Infinity)) best.set(file, { file, places: place === undefined ? [] : [place], score })
  }
  const sorted = [...best.values()].sort((left, right) => right.score - left.score)
  // Far behind a good answer, the others are only noise.
  return sorted.filter(({ score }) => score >= sorted[0].score / 2).slice(0, count)
}
