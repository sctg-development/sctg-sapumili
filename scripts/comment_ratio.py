#!/usr/bin/env python3
# Copyright (c) 2025-2026 Ronan LE MEILLAT, SCTG Development
# Licensed under the SCTG Development Non-Commercial License v2.0 (see LICENSE.md).
"""Check that every source file carries enough comments for a junior maintainer.

The project rule is: comment lines / code lines >= 30 % in each file. An average
over the repository would hide the files that need help most, so the check is
done file by file.

Usage: comment_ratio.py [--min 0.30] [--all] [path ...]
"""

import argparse
import re
import subprocess
import sys
from pathlib import Path

# Only hand-written code is measured. JSON has no comments, and lock files or
# generated files are not written by a maintainer.
C_LIKE = {".rs", ".ts", ".tsx", ".js", ".mjs", ".css"}
HASH_LIKE = {".py", ".sh", ".toml", ".yml", ".yaml"}

# Very small files (a re-export, for example) are exempt: one more line of
# comment would change their ratio without helping anyone.
MIN_CODE_LINES = 10


def count_c_like(text: str) -> tuple[int, int]:
    """Return (comment lines, code lines) for Rust, TypeScript or CSS text.

    A line that holds both code and a trailing comment counts as code only, so
    that the measured ratio is never better than the real one.
    """
    comments = code = 0
    in_block = False
    for raw in text.splitlines():
        line = raw.strip()
        if not line:
            continue
        if in_block:
            comments += 1
            in_block = "*/" not in line
        elif line.startswith("//"):
            comments += 1
        elif line.startswith(("/*", "{/*")):
            comments += 1
            in_block = "*/" not in line
        else:
            code += 1
    return comments, code


def count_hash_like(text: str) -> tuple[int, int]:
    """Return (comment lines, code lines) for Python, shell, TOML or YAML text.

    Python docstrings are comments for a reader, so they count as such.
    """
    comments = code = 0
    in_doc = False
    for raw in text.splitlines():
        line = raw.strip()
        if not line:
            continue
        if in_doc:
            comments += 1
            in_doc = '"""' not in line
        elif line.startswith("#"):
            comments += 1
        elif re.match(r'^[rR]?"""', line):
            comments += 1
            # A one-line docstring opens and closes on the same line.
            in_doc = line.count('"""') == 1
        else:
            code += 1
    return comments, code


def listed_files(paths: list[str]) -> list[Path]:
    """Return the files to measure: the given ones, or all those Git knows.

    Untracked files are included, so the check also works before `git add`;
    ignored ones (node_modules, target) are not.
    """
    if paths:
        return [Path(p) for p in paths]
    out = subprocess.run(
        ["git", "ls-files", "--cached", "--others", "--exclude-standard", "-z"],
        check=True, capture_output=True, text=True,
    ).stdout
    return [Path(p) for p in out.split("\0") if p]


def main() -> int:
    """Print the files below the limit and return 1 if there is any."""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--min", type=float, default=0.30)
    parser.add_argument("--all", action="store_true", help="print every file")
    parser.add_argument("paths", nargs="*")
    args = parser.parse_args()

    failures = measured = 0
    for path in listed_files(args.paths):
        # `_sensitive_datas` is a Git submodule: a directory, not our code.
        if not path.is_file() or path.suffix not in C_LIKE | HASH_LIKE:
            continue
        # Written by others, then compiled: `web/vendor/*/build.sh` gives the origin.
        if "vendor" in path.parts and path.suffix == ".js":
            continue
        counter = count_c_like if path.suffix in C_LIKE else count_hash_like
        comments, code = counter(path.read_text(encoding="utf-8"))
        if code < MIN_CODE_LINES:
            continue
        measured += 1
        ratio = comments / code
        failures += ratio < args.min
        if args.all or ratio < args.min:
            print(f"{ratio:6.1%}  {comments:4d}/{code:<4d}  {path}")
    print(f"{measured} files measured, {failures} below {args.min:.0%}")
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())
