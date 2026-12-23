// Copyright (c) 2025-2026 Ronan LE MEILLAT, SCTG Development
// Invented code, only used to demonstrate the viewer.

/** Measure of the humidity of the soil. */
export interface Moisture {
  /** From 0 (dry) to 100 (flooded). */
  percent: number
}

/** Tells whether the plants need water. */
export function needsWater({ percent }: Moisture): boolean {
  // Most plants of a garden suffer below one third.
  return percent < 33
}
