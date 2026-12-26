// Copyright (c) 2025-2026 Ronan LE MEILLAT, SCTG Development
// Licensed under the SCTG Development Non-Commercial License v2.0 (see LICENSE.md).
import { useAuth } from '../context/AuthContext'
import { useLibrary } from '../context/LibraryContext'

/**
 * Tells whether the sign-in window is open, and whether it can be closed.
 *
 * Shared by the window and by the page behind it, which must be disabled at the same time.
 *
 * It opens on request, since the public part needs no key. On a site that has no public
 * part, it opens by itself: there would be nothing else to see.
 */
export function useSignIn(): { isOpen: boolean; canClose: boolean; wrongKey: boolean } {
  const { isAuthenticated, isAsking } = useAuth()
  const { tree, hasPrivatePart, wrongKey } = useLibrary().manifest
  const nothingPublic = hasPrivatePart && tree?.tree.length === 0
  return { isOpen: isAsking || wrongKey || (nothingPublic && !isAuthenticated), canClose: !nothingPublic, wrongKey }
}
