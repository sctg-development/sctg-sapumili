# Publishing

This page goes from an empty folder to a site online. It takes one folder for your project,
separate from the code of the viewer, so that you can update the viewer without touching
your documents, and never commit a key with it.

```text
my-project/
├── documents/    step 1
├── portal/       step 2: titles, colours, and who reads what
└── keys/         step 3: secret
```

## Install the tools

You need Git, [Rust](https://rustup.rs) 1.91 or later and Node.js 24.

```sh
git clone https://github.com/sctg-development/sctg-sapumili.git
cargo install --path sctg-sapumili/rencrypt --locked
export VIEWER="$PWD/sctg-sapumili"
```

The commands below run from the folder of your project. `VIEWER` is the folder of the code:
set it again in each new terminal.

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
| 3D model | `.FCStd` | FreeCAD viewer: tree of the parts, views, section |
| Circuit board, for manufacturing | `.gerber.zip` | Gerber viewer |
| Circuit board, schematic | `.kicad_pcb`, `.kicad_sch` | KiCad viewer: layers, nets, parts |
| Document | `.pdf` | Viewer of the browser |
| Spreadsheet | `.xlsx`, `.xls` | Table, first 2000 rows of each sheet |
| Page | `.md` | Formatted text, tables, pictures |
| Picture | `.png`, `.jpg`, `.svg`, `.webp` | Picture |
| Text | `.txt`, `.ini`, source code, `.json`, `.yaml`, `.toml`, `.xml`, `.html` | Code editor, read only |

Run `rencrypt encrypt --help` for the options, and see
[`demo/build.sh`](../demo/build.sh) for a complete example. Files of other formats are
not published: a warning counts them. Export office documents as PDF.

Old sources in the Western encoding of Windows are converted when they are shown, so their
accents are right. The download gives the original file.

### What the search finds

The words of PDF files, drawings, spreadsheets, KiCad files, parts of 3D models, pages and sources, and the names of
all the documents.

- **Scanned pages, and PDF files made of curves**, hold no text: only their name is found. Many
  CAD programs create such files. Publish the DXF next to the PDF.
- **Numbers in a spreadsheet** are left out, except whole numbers of five digits or more, which can
  be references.
- **A warning** names each document whose text cannot be read. It is still published.

### Search by meaning

Add this option to `rencrypt encrypt` to also find synonyms, and documents in another language
(French, English and Chinese):

```sh
--search-model "$VIEWER/model"
```

- **The first publication is longer:** about a second for two pages, on each processor. The next ones
  only compute the new passages, thanks to `keys/vectors.json`. This file is as private as the
  documents, and can be made again if it is lost.
- **Each reader downloads about 45 MB, once.** It happens in the background on a fast connection, with
  a bar at the bottom of the page to pause it. On a slow or mobile one, the reader decides.
- **The results are suggestions.** They come after the documents that contain the exact words.
- **Publish the documents again after an update of the viewer that changes the model.** Until then,
  only words are searched.

The files of the model are always in the built site, but no one downloads them without this option.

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

### FreeCAD

The native `.FCStd` file is published as it is, and read in the browser: neither the reader nor the
publisher needs FreeCAD. Tested with files of FreeCAD 26.3.

- **The file holds more than the picture.** The reader can download it, with its sketches, its hidden
  parts, its tables and the name of its author. For the shape alone, export a STEP file in a new
  document, and publish that document.
- **Hidden parts** are in the tree, switched off. The reader can show them.
- **Colours** exist only in files saved from the window of FreeCAD. A model made by a script gets
  one quiet colour per part.
- **Linked files:** a part that is in another file is listed, but cannot be shown. Save the assembly
  as a single file.
- **Not shown:** sketches, tables, drawings, meshes, colours changed on a link, and shapes saved in
  the binary format (a preference of FreeCAD, off by default).
- **Sections are not filled:** a cut part looks hollow, as with the clipping plane of FreeCAD.
- **Large models:** a part with thousands of faces, such as a complete circuit board, can take ten
  seconds or more. The others appear before it.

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

Write the [presentation](presentation.md) of the project in `portal/`: at least a
`portal.yaml` with a `title`, and a `home.en.md` for the home page.

Each document is either public or for one group of readers. Write it in the
`access` part of `portal.yaml`:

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
├── groups/*.json           keys of the groups, created and renewed by the tool
├── private/staff/*.key     one file to give to each reader, by a safe channel
└── public/staff/*.pub      readers of the group
```

Keep the `keys` folder out of Git, and make a backup of it. An existing key is never
replaced: run the same command again to add readers to a group.

- **Old keys:** those that start with `AGE-SECRET-KEY-1`, made before version 0.7, are refused,
  because a future quantum computer could break them. Move them out of `keys`, create new keys
  and give them to the readers before you publish.
- **Someone in two groups:** copy their `.pub` file to the folder of the other group. A
  single key then opens both.
- **New reader:** add their `.pub` file, then publish again. The documents are not encrypted
  again, so it is quick.
- **Reader who leaves:** delete their `.pub` file, then publish again. The group gets a new
  key and is encrypted again under new names, and the old files are removed from the output folder. Read the
  [limits](security.md#known-limits).

## 4. Encrypt

```sh
rencrypt -v encrypt --root "$PWD/documents" --path . --keys "$PWD/keys" \
  --portal "$PWD/portal/portal.yaml" --output "$VIEWER/web/public"
```

Relative paths start from `--root`, hence the full paths. The root must be the folder that
contains the sections, otherwise the site shows a single section with everything in it.

The output is the `web/public` folder of the viewer, which also holds a few files of its own.
The documents of the previous publication are removed from it, those of another project too.

With `-v`, the command prints the number of documents of each group: read it before going
further. Add `--dry-run` to see everything that would be published without writing.

To check the result, restore what one reader can open:

```sh
rencrypt -v decrypt --input "$VIEWER/web/public" --keys-private keys/private/customers \
  --decrypted-dir /tmp/check
```

This folder contains readable documents: delete it afterwards.

## 5. Build and host

```sh
export PORTAL_DIR="$PWD/portal"
cd "$VIEWER/web"
npm ci --ignore-scripts
npm run build
npm run preview            # to look at the result on your computer
```

**Do not forget `PORTAL_DIR`.** Without it, the site has the titles of the viewer instead of
yours.

If the site is in a sub-folder of its host, give it with slashes at both ends:
`BASE_PATH=/documents/ npm run build`.

Never use `npm run build:demo` for a real site: it publishes private keys.

Publish the whole `$VIEWER/web/dist` folder, replacing the previous one, on any static host.
The host must answer unknown addresses with `index.html`; Cloudflare Pages does it by default
and also reads the [`_headers`](../web/public/_headers) file. On GitHub Pages, copy `index.html` to `404.html`, as done in [`ci.yml`](../.github/workflows/ci.yml).

[`_headers`](../web/public/_headers) also asks search engines to ignore the site. Remove the
`X-Robots-Tag` line to appear in their results.

## 6. Publish a change

Change the documents, `portal.yaml` or the keys, then repeat steps 4 and 5. To update the
viewer, run `git pull` in its folder, then `cargo install` again, before these steps.
