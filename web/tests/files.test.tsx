// Copyright (c) 2025-2026 Ronan LE MEILLAT, SCTG Development
// Licensed under the SCTG Development Non-Commercial License v2.0 (see LICENSE.md).
/** Tests of the parts that read encrypted files, with real AGE encryption. */
import { act, renderHook, waitFor } from '@testing-library/react'
import { Encrypter, generateHybridIdentity, identityToRecipient } from 'age-encryption'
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

/** Keys before the sign-in. A constant, because a new object means other keys. */
const NO_KEYS = new Map<string, string>()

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
    const key = await generateHybridIdentity()
    site.set('/encrypted/a.age', await encryptFor(key, 'hello'))
    const { result } = renderHook(useAgeFiles, { initialProps: new Map([['encrypted/a.age', key]]) })
    // Two simultaneous requests, as when a page is rendered twice.
    // `act` lets React finish its updates before the checks.
    const [first] = await act(() => Promise.all([
      result.current.read('encrypted/a.age'), result.current.read('encrypted/a.age'),
    ]))
    // First the content, then the number of downloads: both could fail separately.
    expect(new TextDecoder().decode(first)).toBe('hello')
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('reads public files without a key, and only them', async () => {
    // Not encrypted: the content is served as it is.
    site.set('/open/a.bin', new TextEncoder().encode('hello'))
    const { result } = renderHook(() => useAgeFiles(NO_KEYS))
    await act(() => expect(result.current.read('open/a.bin')).resolves.toHaveLength(5))
    await act(() => expect(result.current.read('encrypted/a.age')).rejects.toThrow('Not signed in'))
  })

  it('refuses another key', async () => {
    // Real keys: a fake decryption would prove nothing about access.
    const [owner, stranger] = [await generateHybridIdentity(), await generateHybridIdentity()]
    site.set('/encrypted/a.age', await encryptFor(owner, 'secret'))
    // The file exists and downloads well: only the key is wrong.
    const { result } = renderHook(useAgeFiles, { initialProps: new Map([['encrypted/a.age', stranger]]) })
    await act(() => expect(result.current.read('encrypted/a.age')).rejects.toThrow())
  })

  it('downloads again when the stored copy is for older keys', async () => {
    const [old, current] = [await generateHybridIdentity(), await generateHybridIdentity()]
    // The site was published again with new keys, but the browser kept the previous file.
    vi.spyOn(encryptedFileCache, 'get').mockResolvedValue(await encryptFor(old, 'text'))
    site.set('/encrypted/a.age', await encryptFor(current, 'text'))
    const { result } = renderHook(useAgeFiles, { initialProps: new Map([['encrypted/a.age', current]]) })
    await act(() => expect(result.current.read('encrypted/a.age')).resolves.toHaveLength(4))
    expect(fetchMock).toHaveBeenCalledTimes(1)
    // The other tests must use the real cache, which is absent here and gives `null`.
    vi.restoreAllMocks()
  })

  it('tries again after a failure', async () => {
    const key = await generateHybridIdentity()
    const { result } = renderHook(useAgeFiles, { initialProps: new Map([['encrypted/a.age', key]]) })
    await act(() => expect(result.current.read('encrypted/a.age')).rejects.toThrow('404'))
    // The network is back: the failure must not have been remembered.
    site.set('/encrypted/a.age', await encryptFor(key, 'back'))
    await act(() => expect(result.current.read('encrypted/a.age')).resolves.toHaveLength(4))
  })
})

describe('useFileTree', () => {
  /** Publishes a list with one section, encrypted when a key is given. */
  async function publishList(path: string, section: string, more: object, key?: string) {
    // An empty folder is enough: only its name is compared.
    const tree = [{ id: section, name: section, type: 'folder', children: [] }]
    // The date is never compared, so any text is accepted.
    const json = JSON.stringify({ version: 3, generated: 'now', tree, ...more })
    site.set(`/${path}`, key ? await encryptFor(key, json) : new TextEncoder().encode(json))
  }

  /** Publishes the keyring of a reader, with one group: its key and its list. */
  async function publishKeyring(path: string, reader: string, key: string, list: string) {
    // As in a real site, the key of the reader opens nothing else.
    site.set(`/${path}`, await encryptFor(reader, JSON.stringify({ groups: [{ key, list }] })))
  }

  it('shows the public part without a key', async () => {
    await publishList('files.json', 'Manuals', { keyrings: ['encrypted/ring.age'] })
    const { result } = renderHook(() => useFileTree(null))
    // True from the first rendering, otherwise "no document" would flash.
    expect(result.current.loading).toBe(true)
    await waitFor(() => expect(result.current.tree?.tree[0].name).toBe('Manuals'))
    expect(result.current).toMatchObject({ hasPrivatePart: true, wrongKey: false, loading: false })
    // The keyring is not even requested: it would be useless.
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('adds the documents of the group, and only them', async () => {
    const [mine, other, plans, source] = await Promise.all([1, 2, 3, 4].map(() => generateHybridIdentity()))
    await publishKeyring('encrypted/ring.age', mine, plans, 'encrypted/a.age')
    await publishKeyring('encrypted/other.age', other, source, 'encrypted/b.age')
    await publishList('files.json', 'Manuals', { keyrings: ['encrypted/ring.age', 'encrypted/other.age'] })
    await publishList('encrypted/a.age', 'Plans', { sectionOrder: { Plans: 1, Manuals: 2 }, codeIndexes: { x: 'encrypted/x.age' } }, plans)
    // Present on the site, but it must neither appear nor cause an error.
    await publishList('encrypted/b.age', 'Source', {}, source)
    const { result } = renderHook(() => useFileTree(mine))
    await waitFor(() => expect(result.current.tree?.tree.map((node) => node.name)).toEqual(['Plans', 'Manuals']))
    expect(result.current).toMatchObject({ wrongKey: false, error: null })
    // Files are opened with the key of their group, not with the one of the reader.
    expect([...result.current.tree!.keys]).toEqual([['encrypted/x.age', plans]])
  })

  it('tells a wrong key from a damaged list', async () => {
    const [owner, stranger, group] = await Promise.all([1, 2, 3].map(() => generateHybridIdentity()))
    await publishKeyring('encrypted/ring.age', owner, group, 'encrypted/a.age')
    await publishList('files.json', 'Manuals', { keyrings: ['encrypted/ring.age'] })
    // The only group of this site, and the key is not in it.
    await publishList('encrypted/a.age', 'Plans', {}, group)
    // Valid key, but of someone else.
    const { result } = renderHook(() => useFileTree(stranger))
    await waitFor(() => expect(result.current.wrongKey).toBe(true))
    // The public part must survive a mistake in the key.
    expect(result.current.tree?.tree).toHaveLength(1)

    // One wrong byte at the end: the key is right, but the content is not.
    site.get('/encrypted/a.age')![site.get('/encrypted/a.age')!.length - 1] ^= 1
    // Another reader, hence another hook: the first one keeps its state.
    const damaged = renderHook(() => useFileTree(owner))
    // Reported as a problem of the site, so that the reader does not doubt the key.
    await waitFor(() => expect(damaged.result.current.error).not.toBeNull())
    expect(damaged.result.current.wrongKey).toBe(false)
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
    act(() => result.current.login('reader', 'AGE-SECRET-KEY-PQ-1TEST'))
    expect(result.current.isAuthenticated).toBe(true)
    // Both storages are checked, whatever the name of the entry could be.
    expect(JSON.stringify([{ ...localStorage }, { ...sessionStorage }])).not.toContain('AGE-SECRET')
    // Signing out must forget the key at once, without reloading the page.
    act(() => result.current.logout())
    expect(result.current.session).toBeNull()
  })
})
