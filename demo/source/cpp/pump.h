// Copyright (c) 2025-2026 Ronan LE MEILLAT, SCTG Development
// Invented code, only used to demonstrate the viewer.

#pragma once

/// Pump that waters an imaginary garden.
class Pump {
public:
    /// Starts the motor. The speed is in turns per minute.
    void start(int speed);

private:
    int currentSpeed = 0;
};
