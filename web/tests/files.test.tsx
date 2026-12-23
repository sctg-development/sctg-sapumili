// Copyright (c) 2025-2026 Ronan LE MEILLAT, SCTG Development
// Licensed under the SCTG Development Non-Commercial License v2.0 (see LICENSE.md).
/** Tests of the parts that read encrypted files, with real AGE encryption. */
import { act, renderHook, waitFor } from '@testing-library/react'
import { Encrypter, generateX25519Identity, identityToRecipient } from 'age-encryption'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AuthProvider, useAuth } from '../src/context/AuthContext'
import { useAgeFiles } from '../src/hooks/useAgeFiles'
import { useFileTree } from '../src/hooks/useFileTree'
import { useOpenFile } from '../src/hooks/useOpenFile'
import { encryptedFileCache } from '../src/services/encryptedFileCache'
import type { FileNode } from '../src/types'

/** Files served by the fake site, by path. */
const site = new Map<string, Uint8Array>()
const fetchMock = vi.fn((url: string) => {
  // A copy is served, because a response empties the buffer it is given.
  const body = site.get(url)
  return Promise.resolve(body ? new Response(body.slice()) : new Response(null, { status: 404 }))
})

/** Encrypts a text for the owner of a key. */
async function encryptFor(identity: string, text: string): Promise<Uint8Array> {
  // Same format as the files written by `rencrypt`.
  const encrypter = new Encrypter()
  // The public key is derived from the private one, as `rencrypt generate-keys` does.
  encrypter.addRecipient(await identityToRecipient(identity))
  return encrypter.encrypt(text)
}

beforeEach(() => {
  // Tests must not see the files of the previous one.
  site.clear()
  fetchMock.mockClear()
  // No test may reach the network.
  vi.stubGlobal('fetch', fetchMock)
})
// Other test files must find the real `fetch` again.
afterEach(() => vi.unstubAllGlobals())

describe('useAgeFiles', () => {
  it('decrypts a file and downloads it only once', async () => {
    const key = await generateX25519Identity()
    site.set('/encrypted/a.age', await encryptFor(key, 'hello'))
    const { result } = renderHook(() => useAgeFiles(key))
    // Two simultaneous requests, as when a page is rendered twice.
    // `act` lets React finish its updates before the checks.
    const [first] = await act(() => Promise.all([
      result.current.read('encrypted/a.age'), result.current.read('encrypted/a.age'),
    ]))
    // First the content, then the number of downloads: both could fail separately.
    expect(new TextDecoder().decode(first)).toBe('hello')
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('refuses another key', async () => {
    // Real keys: a fake decryption would prove nothing about access.
    const [owner, stranger] = [await generateX25519Identity(), await generateX25519Identity()]
    site.set('/encrypted/a.age', await encryptFor(owner, 'secret'))
    // The file exists and downloads well: only the key is wrong.
    const { result } = renderHook(() => useAgeFiles(stranger))
    await act(() => expect(result.current.read('encrypted/a.age')).rejects.toThrow())
  })

  it('downloads again when the stored copy is for older keys', async () => {
    const [old, current] = [await generateX25519Identity(), await generateX25519Identity()]
    // The site was published again with new keys, but the browser kept the previous file.
    vi.spyOn(encryptedFileCache, 'get').mockResolvedValue(await encryptFor(old, 'text'))
    site.set('/encrypted/a.age', await encryptFor(current, 'text'))
    const { result } = renderHook(() => useAgeFiles(current))
    await act(() => expect(result.current.read('encrypted/a.age')).resolves.toHaveLength(4))
    expect(fetchMock).toHaveBeenCalledTimes(1)
    // The other tests must use the real cache, which is absent here and gives `null`.
    vi.restoreAllMocks()
  })

  it('tries again after a failure', async () => {
    const key = await generateX25519Identity()
    const { result } = renderHook(() => useAgeFiles(key))
    await act(() => expect(result.current.read('encrypted/a.age')).rejects.toThrow('404'))
    // The network is back: the failure must not have been remembered.
    site.set('/encrypted/a.age', await encryptFor(key, 'back'))
    await act(() => expect(result.current.read('encrypted/a.age')).resolves.toHaveLength(4))
  })
})

describe('useFileTree', () => {
  it('reads nothing before the sign-in', () => {
    const { result } = renderHook(() => useFileTree(null))
    expect(result.current).toMatchObject({ tree: null, loading: false })
    // Even a request would reveal that someone is looking for documents.
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('reads the manifest', async () => {
    const key = await generateX25519Identity()
    // The smallest valid manifest: its content is tested on the Rust side.
    site.set('/files.json.age', await encryptFor(key, JSON.stringify({ version: 1, generated: '', tree: [] })))
    const { result } = renderHook(() => useFileTree(key))
    // True from the first rendering, otherwise "no document" would flash.
    expect(result.current.loading).toBe(true)
    // Decryption is asynchronous, so the result comes a few renderings later.
    await waitFor(() => expect(result.current.tree?.version).toBe(1))
  })
})

describe('useOpenFile', () => {
  it('ignores a slow answer when another file was opened since', async () => {
    // Identifiers, names and paths are the same here, only their difference matters.
    const node = (path: string): FileNode => ({ id: path, name: path, type: 'pdf', path })
    // The first file only answers when the test says so.
    let answerSlow: (content: Uint8Array) => void = () => {}
    const read = (path: string) =>
      path === 'slow' ? new Promise<Uint8Array>((resolve) => { answerSlow = resolve }) : Promise.resolve(new Uint8Array([2]))
    const { result } = renderHook(() => useOpenFile(read))
    await act(async () => {
      // Not awaited: the reader clicks elsewhere before the answer.
      const slow = result.current.open(node('slow'))
      await result.current.open(node('fast'))
      answerSlow(new Uint8Array([1]))
      await slow
    })
    expect(result.current.file.node?.path).toBe('fast')
    // The content is checked too: a wrong pair would show one file under another name.
    expect(result.current.file.content).toEqual(new Uint8Array([2]))
  })
})

describe('AuthProvider', () => {
  it('never writes the key to the browser storage', () => {
    // The hook needs its provider, as in the real application.
    const wrapper = ({ children }: { children: ReactNode }) => <AuthProvider>{children}</AuthProvider>
    const { result } = renderHook(() => useAuth(), { wrapper })
    // Not a valid key, which is enough here: nothing is decrypted.
    act(() => result.current.login('reader', 'AGE-SECRET-KEY-1TEST'))
    expect(result.current.isAuthenticated).toBe(true)
    // Both storages are checked, whatever the name of the entry could be.
    expect(JSON.stringify([{ ...localStorage }, { ...sessionStorage }])).not.toContain('AGE-SECRET')
    // Signing out must forget the key at once, without reloading the page.
    act(() => result.current.logout())
    expect(result.current.session).toBeNull()
  })
})
