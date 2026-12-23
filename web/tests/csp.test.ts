// Copyright (c) 2025-2026 Ronan LE MEILLAT, SCTG Development
// Licensed under the SCTG Development Non-Commercial License v2.0 (see LICENSE.md).
/** Guards the rules of the security policy that must never be relaxed. */
import { expect, it } from 'vitest'
import { formatPolicy, pagePolicy, POLICY } from '../csp'

it('only trusts the files of the site', () => {
  // The quickest way to make a new dependency work is to add these words, which would let
  // an injected script run. The browser tests would not notice it.
  expect(POLICY['script-src']).toEqual(["'self'"])
  // Another address here could receive the key of the reader.
  expect(POLICY['connect-src']).toEqual(["'self'"])
  // Whatever is not listed must be refused, including future kinds of content.
  expect(POLICY['default-src']).toEqual(["'none'"])
})

it('opens the AI services to the main page only', () => {
  const urls = ['https://ai.example/v1', 'https://other.example/api/v1']
  // The final slash forbids the other pages of the same server.
  expect(pagePolicy('/index.html', urls)['connect-src']).toEqual(["'self'", 'https://ai.example/v1/', 'https://other.example/api/v1/'])
  // The CAD viewer runs a lot of code by others: it has no reason to use them.
  expect(pagePolicy('/cad.html', urls)).toBe(POLICY)
})

it('writes the policy in the format of browsers', () => {
  expect(formatPolicy({ a: ['x', 'y'], b: ['z'] })).toBe('a x y; b z')
})
