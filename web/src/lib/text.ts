// Copyright (c) 2025-2026 Ronan LE MEILLAT, SCTG Development
// Licensed under the SCTG Development Non-Commercial License v2.0 (see LICENSE.md).
/**
 * Reads the text of a file whose encoding is unknown.
 *
 * Old Windows tools wrote sources in the encoding of their computer, without any mark. Only
 * the download gives the original bytes: what is shown is always converted.
 *
 * `decode_text` of the publishing tool follows the same order, change both.
 *
 * @param data - Content of the file.
 * @returns The text. Files in another old encoding, such as Cyrillic, have wrong accents.
 */
export function decodeText(data: Uint8Array): string {
  // Two bytes per letter, announced by a mark at the start: Visual Studio reports do so.
  if (data[0] === 0xff && data[1] === 0xfe) return new TextDecoder('utf-16le').decode(data)
  if (data[0] === 0xfe && data[1] === 0xff) return new TextDecoder('utf-16be').decode(data)
  try {
    // Accents of the old encodings are almost never valid UTF-8, so this is a safe test.
    return new TextDecoder('utf-8', { fatal: true }).decode(data)
  } catch {
    // The most common one in Western Europe. It never fails: each byte has a letter.
    return new TextDecoder('windows-1252').decode(data)
  }
}
