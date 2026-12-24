#!/bin/sh
# Copyright (c) 2025-2026 Ronan LE MEILLAT, SCTG Development
# Licensed under the SCTG Development Non-Commercial License v2.0 (see LICENSE.md).
#
# Prepare the demonstration: invented documents, encrypted for two public test keys into
# the folder served by the web viewer. Run `npm run dev:demo` in web/ afterwards.
set -eu

root=$(cd "$(dirname "$0")/.." && pwd)
work="$root/demo/private"
public="$root/web/public"

# Only the generated documents and keys: `rencrypt` cleans the published folder by itself.
rm -rf "$work"
python3 "$root/demo/make_documents.py" "$work/documents"

# The keys of the readers are always the same, unlike in a real project, so that visitors can
# keep them. Those of the groups are new each time, as nothing needs them afterwards.
mkdir -p "$work/keys/staff" "$work/keys/customers"
# Members of the staff also read what the customers read, so their key is in both groups.
sed -n 's/^# public key: //p' "$root/demo/test-key-staff.txt" > "$work/keys/staff/staff.pub"
cp "$work/keys/staff/staff.pub" "$work/keys/customers/staff.pub"
sed -n 's/^# public key: //p' "$root/demo/test-key-customer.txt" > "$work/keys/customers/customer.pub"

cd "$root/rencrypt"
cargo run --quiet -- -v encrypt --root "$work/documents" --path . \
  --keys "$work" --keys-public "$work/keys" \
  --portal "$root/demo/portal/portal.yaml" --search-model "$root/model" --output "$public"

echo "Sign in with one of the keys of demo/test-key-*.txt"
