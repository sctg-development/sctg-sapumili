// Copyright (c) 2025-2026 Ronan LE MEILLAT, SCTG Development
// Invented code, only used to demonstrate the viewer.

import { needsWater, type Moisture } from './moisture'

/** Shows the humidity, with a warning when it is too low. */
export function MoistureGauge({ value }: { value: Moisture }) {
  // A text and not only a colour, so that everyone notices the warning.
  return <p>{value.percent} % {needsWater(value) && '- water me!'}</p>
}
