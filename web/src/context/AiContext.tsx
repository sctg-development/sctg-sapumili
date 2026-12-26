// Copyright (c) 2025-2026 Ronan LE MEILLAT, SCTG Development
// Licensed under the SCTG Development Non-Commercial License v2.0 (see LICENSE.md).
/** Settings of the AI assistant, shared by the navigation bar and by all the documents. */
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import portal from 'virtual:portal'
import AiSettingsModal from '../components/ai/AiSettingsModal'
import { loadAiSettings, saveAiSettings, STORAGE_KEY, type AiSettings } from '../lib/aiSettings'

/** What components can read and do about the settings. */
interface AiContextValue {
  settings: AiSettings
  /** Keeps new settings, here and in the browser. */
  update: (settings: AiSettings) => void
  openSettings: () => void
}

const AiContext = createContext<AiContextValue | null>(null)

/** Holds the settings, and shows their window above any page. */
export function AiProvider({ children }: { children: ReactNode }) {
  const [settings, setSettings] = useState(loadAiSettings)
  const [isEditing, setEditing] = useState(false)

  useEffect(() => {
    // Sent by the browser when another tab writes. A key erased there must not remain here.
    // Without a name, the whole storage was erased.
    const onStorage = ({ key }: StorageEvent) => { if (key === null || key === STORAGE_KEY) setSettings(loadAiSettings()) }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [])

  const update = useCallback((next: AiSettings) => {
    saveAiSettings(next)
    setSettings(next)
  }, [])

  const value = useMemo(() => ({ settings, update, openSettings: () => setEditing(true) }), [settings, update])
  return (
    <AiContext.Provider value={value}>
      {children}
      {/* Created at each opening, so that a cancelled change is forgotten. */}
      {isEditing && portal.ai && (
        <AiSettingsModal endpoints={portal.ai} settings={settings} onClose={(next) => { if (next) update(next); setEditing(false) }} />
      )}
    </AiContext.Provider>
  )
}

/**
 * Gives access to the settings of the assistant.
 *
 * @throws Error when used outside {@link AiProvider}, which is a programming mistake.
 */
export function useAi(): AiContextValue {
  const context = useContext(AiContext)
  if (!context) throw new Error('useAi must be used inside <AiProvider>')
  return context
}
