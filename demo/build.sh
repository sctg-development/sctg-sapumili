#!/bin/sh
# Copyright (c) 2025-2026 Ronan LE MEILLAT, SCTG Development
# Licensed under the SCTG Development Non-Commercial License v2.0 (see LICENSE.md).
#
# Prepare the demonstration: invented documents, a new key, then encryption into the
# folder served by the web viewer. Run `npm run dev` in web/ afterwards.
set -eu

root=$(cd "$(dirname "$0")/.." && pwd)
work="$root/demo/private"
public="$root/web/public"

# Start from nothing: `rencrypt` never encrypts again a file that already exists, so old
# files would stay unreadable with a new key.
rm -rf "$work" "$public/encrypted" "$public/files.json.age"
python3 "$root/demo/make_documents.py" "$work/documents"

cd "$root/rencrypt"
# The key stays in demo/private, which Git ignores.
cargo run --quiet -- generate-keys --keys "$work/keys" --count 1
cargo run --quiet -- encrypt --root "$work/documents" --path . --keys "$work/keys" \
  --encrypted-dir "$public/encrypted" \
  --output-json "$work/files.json" --output-age "$public/files.json.age"

echo "Sign in with the key of $work/keys/private/user001.key"
