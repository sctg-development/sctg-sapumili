// Copyright (c) 2025-2026 Ronan LE MEILLAT, SCTG Development
// Invented code, only used to demonstrate the viewer.

#include <stdio.h>

/* A valve is either open or closed: there is no position in between. */
enum ValveState { VALVE_CLOSED, VALVE_OPEN };

/* Returns the text shown on the screen for a state. */
static const char *valve_label(enum ValveState state) {
    return state == VALVE_OPEN ? "open" : "closed";
}

int main(void) {
    printf("The valve is %s\n", valve_label(VALVE_OPEN));
    return 0;
}
