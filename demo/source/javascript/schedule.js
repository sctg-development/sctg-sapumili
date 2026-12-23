// Copyright (c) 2025-2026 Ronan LE MEILLAT, SCTG Development
// Invented code, only used to demonstrate the viewer.

/** Hours at which the garden is watered: early and late, to limit evaporation. */
const WATERING_HOURS = [6, 21]

/** Returns the next watering hour, from 0 to 23. */
export function nextWatering(hour) {
  // After the last one of the day, continue with the first one of the next day.
  return WATERING_HOURS.find((candidate) => candidate > hour) ?? WATERING_HOURS[0]
}
