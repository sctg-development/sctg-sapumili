# Publishing

## 1. Organize the documents

The site follows the folders on the disk. No name is reserved in the code.

```text
documents/
├── Manuals/        a top-level folder is a section of the site
│   ├── en/         a folder named en, fr or zh is a language
│   │   └── guide.pdf
│   └── fr/
│       └── guide.pdf
└── Plans/          languages are optional
    └── flange.dxf
```

When a reader changes the language, the site opens the file that has the same name and
the same place in the other language folder.

| Format | Extensions | Shown with |
|---|---|---|
| Plan | `.dxf` | CAD viewer: layers, zoom, measurements |
| Circuit board | `.gerber.zip` | Gerber viewer |
| Document | `.pdf` | Viewer of the browser |
| Spreadsheet | `.xlsx` | Table, first 2000 rows of each sheet |
| Text | source code, `.json`, `.yaml`, `.toml`, `.xml`, `.html` | Code editor, read only |

Run `rencrypt encrypt --help` for the options, and see
[`demo/build.sh`](../demo/build.sh) for a complete example. Files of other formats are
not published. DWG plans must first be converted to DXF.

## 2. Create the keys

```sh
rencrypt generate-keys --keys keys --count 3
```

This writes three pairs. Give each reader one private key (`keys/private/*.key`), by a
safe channel. Keep the `keys` folder out of Git. The command replaces existing keys, so
run it only once per project.

## 3. Encrypt

```sh
rencrypt encrypt --root "$PWD/documents" --path . --keys "$PWD/keys" \
  --encrypted-dir "$PWD/web/public/encrypted" \
  --output-json "$PWD/files.json" --output-age "$PWD/web/public/files.json.age"
```

Add `--portal "$PWD/portal/portal.yaml"` to give titles to the sections, as explained in
[Presenting a project](presentation.md).

Relative paths start from `--root`, hence the full paths. The root must be the folder that
contains the sections, otherwise the site shows a single section with everything in it.

Each file can be opened by every key present in `keys/public`.

**After adding or removing a key, delete `web/public/encrypted` first.** Files that
already exist are not encrypted again, so a new reader could not open them and a removed
reader still could.

## 4. Build and host

```sh
cd web && npm ci --ignore-scripts && npm run build
```

If the site is in a sub-folder of its host, give it with slashes at both ends:
`BASE_PATH=/documents/ npm run build`.

Never use `npm run build:demo` for a real site: it publishes a private key.

Publish the `web/dist` folder on any static host. The host must answer unknown addresses
with `index.html`; Cloudflare Pages does it by default and also reads the
[`_headers`](../web/public/_headers) file. On GitHub Pages,
copy `index.html` to `404.html`, as done in [`ci.yml`](../.github/workflows/ci.yml).
