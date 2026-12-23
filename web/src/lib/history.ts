// Copyright (c) 2025-2026 Ronan LE MEILLAT, SCTG Development
// Licensed under the SCTG Development Non-Commercial License v2.0 (see LICENSE.md).
import type { FocusLocation } from '../types'

/**
 * Back and forward history of the jumps between source files.
 *
 * It works like the history of a browser, but only inside the source code: the buttons
 * of the browser keep their usual meaning, which is to change page.
 */
export class JumpHistory {
  private back: FocusLocation[] = []
  private forward: FocusLocation[] = []

  /** Records the place left by a jump. A new jump erases the forward history. */
  push(from: FocusLocation): void {
    this.back.push(from)
    this.forward = []
  }

  /**
   * Goes one step back.
   *
   * @param current - Present place, kept to allow going forward again.
   * @returns The previous place, or `undefined` when there is none.
   */
  goBack(current: FocusLocation): FocusLocation | undefined {
    const target = this.back.pop()
    if (target) this.forward.push(current)
    return target
  }

  /** Goes one step forward. Mirror of {@link goBack}. */
  goForward(current: FocusLocation): FocusLocation | undefined {
    const target = this.forward.pop()
    if (target) this.back.push(current)
    return target
  }

  /** Forgets everything, for example when the reader signs out. */
  clear(): void {
    this.back = []
    this.forward = []
  }
}
