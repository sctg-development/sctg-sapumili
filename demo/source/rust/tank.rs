// Copyright (c) 2025-2026 Ronan LE MEILLAT, SCTG Development
// Invented code, only used to demonstrate the viewer.

/// Water tank of the garden.
pub struct Tank {
    /// Volume of water, in litres.
    pub level: f32,
}

impl Tank {
    /// Takes water out and returns what was really available.
    pub fn draw(&mut self, litres: f32) -> f32 {
        // The tank cannot give more than it holds.
        let taken = litres.min(self.level);
        self.level -= taken;
        taken
    }
}
