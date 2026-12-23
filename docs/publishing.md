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
| Circuit board, for manufacturing | `.gerber.zip` | Gerber viewer |
| Circuit board, schematic | `.kicad_pcb`, `.kicad_sch` | KiCad viewer: layers, nets, parts |
| Document | `.pdf` | Viewer of the browser |
| Spreadsheet | `.xlsx` | Table, first 2000 rows of each sheet |
| Page | `.md` | Formatted text, tables, pictures |
| Picture | `.png`, `.jpg`, `.svg`, `.webp` | Picture |
| Text | source code, `.json`, `.yaml`, `.toml`, `.xml`, `.html` | Code editor, read only |

Run `rencrypt encrypt --help` for the options, and see
[`demo/build.sh`](../demo/build.sh) for a complete example. Files of other formats are
not published.

### DWG plans

The viewer reads DXF only. When a DWG has no DXF next to it, `encrypt` says so. Export it
from your CAD software, which gives the best result, or convert all plans at once:

```sh
rencrypt convert-plans --path documents
```

This command needs `dwg2dxf`, from [LibreDWG](https://www.gnu.org/software/libredwg/), to
be installed separately. If it is not found, give its place with `--tool`.

- **Look at each new DXF before you publish it.** Simple drawings convert well, but recent
  or rare objects may be missing: tables, 3D surfaces, objects of specialised software.
- A result without any drawing, or cut, is refused. Export this plan from your CAD software.
- An existing DXF is never replaced. After a change of the DWG, a warning asks you to delete
  the old one.
- The DWG itself is never published. The DXF contains the same information, including
  hidden layers and the names of its authors.

### KiCad

Files must come from KiCad 6 or later. The viewer ignores a few recent features: compare
the result with KiCad before you rely on it. When a schematic has several sheets, publish
them all, at the same places as in the project, and open the main one. Sheets above its
folder, and sheets that the reader is not allowed to open, are left out.

### Markdown

Links and pictures use relative paths, as on GitHub: `[plan](../plans/flange.dxf)`. They
reach the documents of the same section and language.

- A link to a document that the reader cannot open becomes plain text. Its **words stay
  visible**: do not write a confidential name in a public page.
- Pictures from other sites are replaced by their description, because their owner would
  know who reads the page.
- HTML inside a page is shown as text.

## 2. Choose who reads what

Each document is either public or for one group of readers. Write it in the `access` part of
the [`portal.yaml`](presentation.md) file of the project:

```yaml
access:
  Manuals: public
  Manuals/internal: staff
  Plans: customers
```

- A rule applies to a folder and everything below, or to a single file. The closest one wins.
- `public` means everyone, without a key. Any other word is the name of a group: small
  letters, digits, `-` and `_`.
- **A document without a rule stops the publication**, and so does a rule that matches no
  document. Nothing is written in these cases.

## 3. Create the keys

```sh
rencrypt generate-keys --keys keys --group staff --count 3
rencrypt generate-keys --keys keys --group customers
```

```text
keys/
├── names.secret            created at the first publication
├── private/staff/*.key     one file to give to each reader, by a safe channel
└── public/staff/*.pub      readers of the group
```

Keep the `keys` folder out of Git, and make a backup of it. An existing key is never
replaced.

- **Someone in two groups:** copy their `.pub` file to the folder of the other group. A
  single key then opens both.
- **New reader:** add their `.pub` file, then publish again.
- **Reader who leaves:** delete their `.pub` file, then publish again. The group is encrypted
  again under new names, and the old files are removed from the output folder. Read the
  [limits](security.md#known-limits).

## 4. Encrypt

```sh
rencrypt -v encrypt --root "$PWD/documents" --path . --keys "$PWD/keys" \
  --portal "$PWD/portal/portal.yaml" --output "$PWD/web/public"
```

Relative paths start from `--root`, hence the full paths. The root must be the folder that
contains the sections, otherwise the site shows a single section with everything in it.

With `-v`, the command prints the number of documents of each group: read it before going
further. Add `--dry-run` to see everything that would be published without writing.

To check the result, restore what one reader can open:

```sh
rencrypt -v decrypt --input web/public --keys-private keys/private/customers \
  --decrypted-dir /tmp/check
```

## 5. Build and host

```sh
cd web && npm ci --ignore-scripts && npm run build
```

If the site is in a sub-folder of its host, give it with slashes at both ends:
`BASE_PATH=/documents/ npm run build`.

Never use `npm run build:demo` for a real site: it publishes private keys.

Publish the whole `web/dist` folder, replacing the previous one, on any static host. The host must answer unknown addresses
with `index.html`; Cloudflare Pages does it by default and also reads the
[`_headers`](../web/public/_headers) file. On GitHub Pages,
copy `index.html` to `404.html`, as done in [`ci.yml`](../.github/workflows/ci.yml).
