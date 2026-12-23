// Copyright (c) 2025-2026 Ronan LE MEILLAT, SCTG Development
// Invented code, only used to demonstrate the viewer.

#include "pump.h"

/// Highest speed accepted by the motor.
const int MAX_SPEED = 3000;

// Put the cursor on `Pump`, then press F12 to open its definition in the other file.
void Pump::start(int speed) {
    // Too high a request is reduced rather than refused, so the garden is still watered.
    currentSpeed = speed > MAX_SPEED ? MAX_SPEED : speed;
}
