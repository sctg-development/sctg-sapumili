// Copyright (c) 2025-2026 Ronan LE MEILLAT, SCTG Development
// Licensed under the SCTG Development Non-Commercial License v2.0 (see LICENSE.md).
import { Decrypter } from 'age-encryption'

/**
 * Decrypts an AGE file in the browser.
 *
 * @param bytes - Encrypted content.
 * @param privateKey - AGE identity of the reader.
 * @returns The original bytes.
 * @throws Error when the key does not match, or when the file was damaged or modified:
 *   AGE authenticates the content, so a wrong document is never returned.
 */
export async function ageDecrypt(bytes: Uint8Array, privateKey: string): Promise<Uint8Array> {
  const decrypter = new Decrypter()
  decrypter.addIdentity(privateKey)
  return decrypter.decrypt(bytes, 'uint8array')
}

/**
 * Tells whether a decryption failed only because the file is for other readers.
 *
 * The library gives no error type, hence the comparison of texts. A test with a real key
 * fails if a new version changes this message.
 */
export function isWrongKey(error: unknown): boolean {
  return error instanceof Error && error.message.includes('no identity matched')
}

/**
 * Downloads a file of the site.
 *
 * @param path - Path relative to the root of the site, with or without a leading `/`.
 * @param cache - `no-cache` asks the server whether the copy of the browser is still valid.
 * @returns The raw bytes.
 * @throws Error with the HTTP status when the file is missing.
 */
export async function fetchBytes(path: string, cache: RequestCache = 'default'): Promise<Uint8Array> {
  // BASE_URL allows the site to be published in a sub-folder.
  const response = await fetch(`${import.meta.env.BASE_URL}${path.replace(/^\/+/, '')}`, { cache })
  if (!response.ok) throw new Error(`HTTP ${response.status}`)
  return new Uint8Array(await response.arrayBuffer())
}
