#!/usr/bin/env python3
# Copyright (c) 2025-2026 Ronan LE MEILLAT, SCTG Development
# Licensed under the SCTG Development Non-Commercial License v2.0 (see LICENSE.md).
"""Refuse the dependencies whose licence conflicts with the one of this project.

GPL and AGPL forbid adding restrictions such as "non-commercial". A site or a tool that
contains such code could therefore not be distributed at all. The usual trap is the CAD
viewer, whose optional DWG module is under GPL.

Only lock files are read, so the check needs neither installation nor network. Cargo's
lock file holds no licence: for Rust, `cargo metadata` is used when cargo is present.
"""

import json
import re
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def is_refused(expression: str) -> bool:
    """Tell whether a licence expression leaves no choice but GPL or AGPL.

    `MIT OR GPL-3.0` is accepted, as MIT can be chosen. LGPL is accepted too: its
    conditions stop at the library itself.
    """
    # Old packages write "MIT/GPL" for a choice.
    choices = re.split(r"\s+OR\s+|/", expression.strip("() "))
    # The lookbehind keeps LGPL out, while AGPL is caught on purpose.
    return all(re.search(r"(?<!L)GPL", choice) for choice in choices)


def npm_licenses() -> list[tuple[str, str]]:
    """Return the name and licence of each web dependency, from the lock file."""
    lock = json.loads((ROOT / "web/package-lock.json").read_text(encoding="utf-8"))
    # The empty path is this project itself.
    return [(path, str(package.get("license", ""))) for path, package in lock["packages"].items() if path]


def cargo_licenses() -> list[tuple[str, str]]:
    """Return the name and licence of each Rust dependency."""
    if not shutil.which("cargo"):
        print("cargo not found: Rust dependencies are not checked")
        return []
    command = ["cargo", "metadata", "--locked", "--format-version", "1"]
    # A failure stops the script: an unchecked list must not look like a success.
    output = subprocess.run(command, cwd=ROOT / "rencrypt", capture_output=True, check=True).stdout
    # Crates with their own licence text leave the field empty.
    return [(p["name"], p["license"] or "") for p in json.loads(output)["packages"] if p["source"]]


def main() -> int:
    """Print the refused dependencies. Return 1 when there is at least one."""
    packages = npm_licenses() + cargo_licenses()
    refused = [(name, licence) for name, licence in packages if is_refused(licence)]
    # Not refused, since many are harmless, but someone has to look at them.
    for name, licence in packages:
        if not licence:
            print(f"unknown licence: {name}")
    for name, licence in refused:
        print(f"refused: {name} ({licence})")
    print(f"{len(packages)} dependencies checked, {len(refused)} refused")
    return 1 if refused else 0


if __name__ == "__main__":
    sys.exit(main())
