#!/bin/sh
# Copyright (c) 2025-2026 Ronan LE MEILLAT, SCTG Development
# Licensed under the SCTG Development Non-Commercial License v2.0 (see LICENSE.md).
#
# Build the KiCad viewer again, from the exact version of its source code given below.
#
# KiCanvas is not published on npm. The result is committed, so that building the site needs
# neither this script nor another server. Run it only to change version: put the new commit
# here, then check the patch and the boards of the demonstration.
#
# It needs git, Node.js, and Python with the packages fonttools and brotli.
set -eu

commit=b031159eb74aaa7eef2b026fd85d35bc05ff2095
symbols=material-symbols@0.51.0

here=$(cd "$(dirname "$0")" && pwd)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

git -c advice.detachedHead=false clone --quiet --revision="$commit" --depth 1 \
  https://github.com/theacodes/kicanvas.git "$work/source"
cd "$work/source"
# The patch removes the fonts downloaded from Google, which would learn who reads a plan,
# and the parts of the kicanvas.org site. It also fixes a useless request made by the icons.
git apply "$here/kicanvas.patch"
npm ci --ignore-scripts --no-audit --no-fund
npm run build:no-check
cp build/kicanvas.js LICENSE.md "$here/"

# Icons of the buttons. The whole font weighs 4 MB: keep only the ones used by the viewer.
# Letters are kept too, because an icon is written as its name and drawn as a ligature.
cd "$work"
npm pack --silent "$symbols"
tar xzf material-symbols-*.tgz
python3 -m fontTools.subset package/material-symbols-outlined.woff2 \
  --glyphs=category,check,close,download,flip,folder,help,hub,info,interests,layers,list,memory,settings,visibility \
  --unicodes=U+0061-007A,U+005F --no-layout-closure --layout-features=liga,rlig \
  --flavor=woff2 --output-file="$here/icons.woff2"
cp package/LICENSE "$here/LICENSE-material-symbols.txt"
