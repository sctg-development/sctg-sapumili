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
 * Downloads a file of the site.
 *
 * @param path - Path relative to the root of the site, with or without a leading `/`.
 * @returns The raw bytes.
 * @throws Error with the HTTP status when the file is missing.
 */
export async function fetchBytes(path: string): Promise<Uint8Array> {
  // BASE_URL allows the site to be published in a sub-folder.
  const response = await fetch(`${import.meta.env.BASE_URL}${path.replace(/^\/+/, '')}`)
  if (!response.ok) throw new Error(`HTTP ${response.status}`)
  return new Uint8Array(await response.arrayBuffer())
}
