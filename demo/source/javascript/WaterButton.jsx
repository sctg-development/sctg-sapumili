// Copyright (c) 2025-2026 Ronan LE MEILLAT, SCTG Development
// Invented code, only used to demonstrate the viewer.

/** Button that starts the watering by hand. */
export function WaterButton({ onStart, running }) {
  // Disabled while the pump runs: a second click would restart it from the beginning.
  return <button disabled={running} onClick={onStart}>Water now</button>
}
