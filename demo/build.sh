#!/bin/sh
# Copyright (c) 2025-2026 Ronan LE MEILLAT, SCTG Development
# Licensed under the SCTG Development Non-Commercial License v2.0 (see LICENSE.md).
#
# Prepare the demonstration: invented documents, encrypted for the public test key into
# the folder served by the web viewer. Run `npm run dev:demo` in web/ afterwards.
set -eu

root=$(cd "$(dirname "$0")/.." && pwd)
work="$root/demo/private"
public="$root/web/public"

# Start from nothing: `rencrypt` never encrypts again a file that already exists, so old
# files would stay unreadable with a new key.
rm -rf "$work" "$public/encrypted" "$public/files.json.age"
python3 "$root/demo/make_documents.py" "$work/documents"

# The key is always the same, unlike in a real project: visitors can keep it, and their
# browser can reuse what it already downloaded from a previous version of the site.
mkdir -p "$work/keys"
sed -n 's/^# public key: //p' "$root/demo/test-key.txt" > "$work/keys/demo.pub"

cd "$root/rencrypt"
cargo run --quiet -- encrypt --root "$work/documents" --path . --keys-public "$work/keys" \
  --portal "$root/demo/portal/portal.yaml" \
  --encrypted-dir "$public/encrypted" \
  --output-json "$work/files.json" --output-age "$public/files.json.age"

echo "Sign in with the key of demo/test-key.txt"
