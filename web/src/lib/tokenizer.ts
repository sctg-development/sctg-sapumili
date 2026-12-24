// Copyright (c) 2025-2026 Ronan LE MEILLAT, SCTG Development
// Licensed under the SCTG Development Non-Commercial License v2.0 (see LICENSE.md).
/** Cuts texts into the pieces of words known by the language model. */

/** Number given to what the vocabulary does not hold. */
const UNKNOWN = 3
/** Cost of an unknown letter, below the rarest piece. Same value as the original program. */
const UNKNOWN_PENALTY = 10
/** Written by the model instead of spaces, so that a piece can start a word. */
const SPACE = '\u2581'

/** Vocabulary ready to be used. */
export interface Vocabulary {
  /** Number and score of each piece. A frequent piece has a score closer to zero. */
  pieces: Map<string, [number: number, score: number]>
  /** Length of the longest piece, in letters. No need to look for longer ones. */
  longest: number
  unknownScore: number
}

/**
 * Reads the vocabulary written by `model/build.py`.
 *
 * @param text - One `score<TAB>piece` per line, whose rank is the number of the piece. Empty
 *   lines are marks, which no text may produce.
 */
export function parseVocabulary(text: string): Vocabulary {
  const pieces: Vocabulary['pieces'] = new Map()
  let longest = 0
  let lowest = 0
  text.split('\n').forEach((line, number) => {
    if (!line) return
    const tab = line.indexOf('\t')
    const piece = line.slice(tab + 1)
    const score = Number(line.slice(0, tab))
    pieces.set(piece, [number, score])
    // Counted by letter: rare signs take two places in JavaScript.
    longest = Math.max(longest, [...piece].length)
    lowest = Math.min(lowest, score)
  })
  return { pieces, longest, unknownScore: lowest - UNKNOWN_PENALTY }
}

/**
 * Cuts a text into pieces, given by their numbers.
 *
 * It must give the same result as `Tokenizer::encode` in `rencrypt/src/search_model.rs`, where
 * the method is explained. Both are checked with `model/examples.json`.
 */
export function tokenize({ pieces, longest, unknownScore }: Vocabulary, text: string): number[] {
  // NFKC gives wide or joined letters their usual form. Blanks and control characters all
  // separate words.
  const words = text.normalize('NFKC').split(/[\s\p{Cc}]+/u).filter(Boolean)
  const letters = words.flatMap((word) => [SPACE, ...word])

  // For each position: best score to get there, start of the last piece, and its number.
  const best = Array.from({ length: letters.length + 1 }, () => ({ score: -Infinity, start: 0, number: UNKNOWN }))
  best[0].score = 0
  for (let start = 0; start < letters.length; start++) {
    const before = best[start].score
    let piece = ''
    let single = false
    for (let end = start + 1; end <= Math.min(start + longest, letters.length); end++) {
      piece += letters[end - 1]
      const known = pieces.get(piece)
      if (!known) continue
      if (end === start + 1) single = true
      if (before + known[1] > best[end].score) best[end] = { score: before + known[1], start, number: known[0] }
    }
    // Always leaves a way through the text, even in an unknown alphabet.
    if (!single && before + unknownScore > best[start + 1].score) {
      best[start + 1] = { score: before + unknownScore, start, number: UNKNOWN }
    }
  }

  // Followed backwards, from the end of the text.
  const numbers: number[] = []
  for (let position = letters.length; position > 0; position = best[position].start) {
    const { number } = best[position]
    // A whole word in another alphabet counts as one unknown piece.
    if (number !== UNKNOWN || numbers.at(-1) !== UNKNOWN) numbers.push(number)
  }
  return numbers.reverse()
}
