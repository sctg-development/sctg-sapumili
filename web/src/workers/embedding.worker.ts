// Copyright (c) 2025-2026 Ronan LE MEILLAT, SCTG Development
// Licensed under the SCTG Development Non-Commercial License v2.0 (see LICENSE.md).
/**
 * Runs the language model, outside the page.
 *
 * Opening it takes one second or more, during which the page would not answer. A worker also has
 * its own security policy, so the page does not have to accept WebAssembly.
 */
import { env, InferenceSession, Tensor } from 'onnxruntime-web/wasm'
import { parseVocabulary, tokenize, type Vocabulary } from '../lib/tokenizer'

/** First message: the files of the model. */
export interface StartMessage {
  model: ArrayBuffer
  vocabulary: ArrayBuffer
  program: ArrayBuffer
}

/** Next messages: a query, with a number that comes back with its answer. */
export interface QueryMessage {
  id: number
  text: string
}

/** Answer: the vector of a query, or `error`. Number 0 means that the model is ready. */
export interface WorkerAnswer {
  id: number
  vector?: Float32Array
  error?: string
}

/** Marks of the start and of the end of a text, as in `search_model.rs`. */
const START = 0
const END = 2
/** Longest query, in pieces. The model learned from texts of this length. */
const LONGEST = 120

let ready: Promise<{ session: InferenceSession; vocabulary: Vocabulary }> | undefined

/** Opens the model from its files. */
async function open({ model, vocabulary, program }: StartMessage) {
  // Several threads need headers that hosts such as GitHub Pages cannot send.
  env.wasm.numThreads = 1
  // Given here, or the library would download it from its own address.
  env.wasm.wasmBinary = program
  const session = await InferenceSession.create(new Uint8Array(model), { executionProviders: ['wasm'] })
  return { session, vocabulary: parseVocabulary(new TextDecoder().decode(vocabulary)) }
}

/** Computes the vector of a query. Its length has no meaning, only its direction. */
async function vectorOf(text: string): Promise<Float32Array> {
  if (!ready) throw new Error('The model is not open')
  const { session, vocabulary } = await ready
  const pieces = tokenize(vocabulary, text).slice(0, LONGEST)
  const input = BigInt64Array.from([START, ...pieces, END], BigInt)
  const tensor = (values: BigInt64Array) => new Tensor('int64', values, [1, input.length])
  const { last_hidden_state: output } = await session.run({
    input_ids: tensor(input),
    // All the pieces count, and they belong to a single text.
    attention_mask: tensor(new BigInt64Array(input.length).fill(1n)),
    token_type_ids: tensor(new BigInt64Array(input.length)),
  })
  // One vector per piece: their sum is the vector of the text.
  const values = output.data as Float32Array
  const sum = new Float32Array(values.length / input.length)
  values.forEach((value, rank) => { sum[rank % sum.length] += value })
  return sum
}

/** Sends an answer to the page. */
const answer = (message: WorkerAnswer) => { postMessage(message) }

addEventListener('message', ({ data }: MessageEvent<StartMessage | QueryMessage>) => {
  const id = 'id' in data ? data.id : 0
  const work = 'id' in data ? vectorOf(data.text) : (ready = open(data)).then(() => undefined)
  // The page must always get an answer, or it would wait forever.
  work.then((vector) => answer({ id, vector }), (error: unknown) => answer({ id, error: String(error) }))
})
