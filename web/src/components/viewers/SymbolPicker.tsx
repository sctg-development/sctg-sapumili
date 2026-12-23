// Copyright (c) 2025-2026 Ronan LE MEILLAT, SCTG Development
// Licensed under the SCTG Development Non-Commercial License v2.0 (see LICENSE.md).
import { useEffect, useRef } from 'react'
import type { SymbolLocation } from '../../lib/codeIndex'

/** Properties of {@link SymbolPicker}. */
interface SymbolPickerProps {
  title: string
  locations: SymbolLocation[]
  onPick: (location: SymbolLocation) => void
  onClose: () => void
}

/**
 * List shown when a symbol is defined in several places.
 *
 * The index knows names but not types, so it cannot tell which overload is meant: the
 * reader chooses.
 */
export default function SymbolPicker({ title, locations, onPick, onClose }: SymbolPickerProps) {
  const dialog = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    // A modal dialog handles the focus and the Escape key natively.
    dialog.current?.showModal()
  }, [])

  return (
    <dialog
      ref={dialog}
      onClose={onClose}
      // A click on the dialog itself, and not on its content, is a click outside the list.
      onClick={(event) => { if (event.target === event.currentTarget) onClose() }}
      className="m-auto w-176 max-w-[90vw] rounded border border-ink-600 bg-[#1e1e1e] text-xs font-mono text-[#d4d4d4]"
    >
      <h2 className="px-3 py-2 bg-[#252526]">{title}</h2>
      <ul className="max-h-80 overflow-y-auto">
        {locations.map((location) => (
          <li key={`${location.file_hash}:${location.line}:${location.column}`}>
            <button type="button" onClick={() => onPick(location)} className="w-full text-left px-3 py-2 hover:bg-[#2a2d2e]">
              <span className="block break-all">{location.original_path}</span>
              {/* The kind often tells the declaration from the definition. */}
              <span className="text-[#9ca3af]">{location.kind} : {location.line}</span>
            </button>
          </li>
        ))}
      </ul>
    </dialog>
  )
}
