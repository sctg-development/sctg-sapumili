# Architecture

```text
documents + portal.yaml ──► rencrypt ──► files.json        public list
                                         open/*.bin        public documents
                                         encrypted/*.age   lists and documents of the groups
                                              │
          reader's key, if any ──► browser: download, decrypt, merge, show
```

## The contract between the two parts

`rencrypt` writes and `web` reads the same three things. Change both sides together.

| Item | Rust | TypeScript |
|---|---|---|
| List: tree of folders and files | `file_tree.rs`, `manifest.rs` | `types/index.ts`, `useFileTree.ts` |
| Titles of the sections, inside the lists | `portal.rs` | `lib/portal.ts` |
| Published files: `open/` needs no key, `encrypted/` does | `manifest.rs` | `useAgeFiles.ts` |
| Symbol index, cut into chunks by the first two letters | `code_index.rs` | `lib/codeIndex.ts` |
| Index of the words, and how a text is cut into words | `search_index.rs` | `lib/search.ts` |
| Vectors of the passages | `passages.rs` | `lib/meaning.ts` |
| Identity of the language model, and how a text is cut into its pieces | `search_model.rs` | `searchModel.ts`, `lib/tokenizer.ts` |

Both test suites use the same examples of symbol prefixes, to notice a divergence.

### Keyrings, then one list per group

```text
key of the reader ──► keyring ──► key and list of each group ──► documents
```

`files.json` holds the public documents and the paths of the keyrings. Readers with the same
rights share a keyring (`groups.rs`). The site does not say which one is for whom, so the browser
tries its key on each of them. `lib/library.ts` then merges the lists of the groups.

Documents are not encrypted for each reader, because a post-quantum key adds about 1.5 kB per
reader to a file, and takes a few milliseconds to try. With a hundred readers, the site would be
several times larger.

Each list has its own symbol index: a common one
would reveal function names to other groups.

A list only names the sections that its readers can see. `sectionOrder` gives a rank
to each of them, so that the merged menu follows `portal.yaml`. Ranks are random increasing
numbers: a gap does not mean that a section of another group is hidden there.

### Names and cleaning

| File | Name |
|---|---|
| Public | SHA-256 of the content |
| Encrypted | HMAC-SHA-256 of the group, its public key and the content, with `names.secret` |

A file that exists is therefore always up to date, and is not written again. The key
of the group is a part of the name. It changes when a reader leaves, and all the files of the
group are then encrypted again. After writing the new
`files.json`, `rencrypt` removes the files that it no longer names. It only removes names of
its own form.

`access.rs` decides who reads a document. All its checks run before anything is written.

Plans are converted by `convert.rs`, in a command of its own. It runs LibreDWG as another
program: linking to it would extend its GPL licence to the tool.

## Web viewer

- `context/` holds what all pages share: the key, the merged tree and the read function.
- `hooks/useAgeFiles.ts` downloads and decrypts. Two requests for the same file share one
  download. Encrypted bytes are cached in IndexedDB; decrypted bytes only in memory.
- `components/viewers/FileViewer.tsx` chooses a viewer from the type of the file. To add
  a format, add its type in `rencrypt/src/file_tree.rs` and `types/index.ts`, then a
  viewer here.
- Each viewer is downloaded when it is first needed.

### Search

`document_text.rs` extracts the texts at publication time, then `search_index.rs` lists the words
of each document and page. There is one index per list of documents, encrypted like them. The
search page downloads those of the reader and searches them in memory: the query is never sent.

Both sides must cut texts in the same way, or some words could not be found. Their tests read the
same examples, `rencrypt/testdata/search-words.json`.

### Search by meaning

```text
documents ──► rencrypt ──► one vector per passage ──► encrypted with the lists
                 ▲
              model/       same files on both sides
                 ▼
query ──► worker of the browser ──► one vector ──► compared with those of the passages
```

The [language model](../model/README.md) gives close vectors to texts with the same meaning.
`passages.rs` cuts the documents into passages of about 90 words and computes their vectors. It
keeps them in `keys/vectors.json`, so that the next publication only computes the new ones. Programs
have no vector: exact words are better there.

In the browser:

- `context/SearchModelContext.tsx` decides when to download the model, and `lib/searchModel.ts`
  does it. The fragments are checked, then kept in the Cache API. After an interruption, only the
  current one starts again.
- The download starts by itself when the list of the reader has vectors, the browser does not ask to
  spare data, and the first fragment arrives at 1 MB/s or more. Otherwise the reader starts it.
- `workers/embedding.worker.ts` runs the model with ONNX Runtime, only while the search page is open.
  A worker does not follow the policy of the page, which can therefore go on refusing WebAssembly.
- The build cuts the program of ONNX Runtime like the model. Nothing comes from another server.

Results by meaning are shown apart: they can be wrong, unlike exact words.

### Presentation

`web/portal.ts` reads the public part of `portal.yaml` during the build. It copies each field
by name, so that the sections and the groups can never reach the public code; a test checks it.

### Security policy

`web/csp.ts` adds the policy to each page during the build, because some hosts cannot send
headers. The development server does not have it: check a new viewer or dependency with
`npm run test:e2e`, which reports each refusal.

### Sign-in window

`components/auth/AuthModal.tsx` is written by hand. The `Modal` of HeroUI disables everything outside
the window, including what is added to the page later, so the menu of a password manager cannot be used.
`Layout` disables only the page of the site. The names of the fields follow the advice of 1Password; a
browser test plays the part of such a program, but the real ones must be tried by hand (done with 1Password in Edge).

### AI assistant

- `context/AiContext.tsx` holds the settings. `hooks/useAiRequest.ts` is the only path to a service:
  settings, agreement, progress, failure. Every new function must use it, as it decides when a private
  document may leave.
- `lib/aiMaterial.ts` prepares each type of document, and `lib/aiQuestions.ts` holds the ready-made
  questions. To support a new type, change both, and add its limits to the notes shown to the reader.
- `services/aiChat.ts` uses the protocol modules of the AI SDK, `@ai-sdk/openai-compatible`
  and `@ai-sdk/anthropic`, but sends the requests itself. Do not add the main `ai` package:
  it brings the gateway and the account tools of its publisher. An answer that stops before its end is
  an error, never a result. It also reports each stage, so that a slow model does not look broken.
- `lib/aiComments.ts` cuts large files, then compares the code before and after with the
  grammars of the editor. Comments and empty lines are ignored.
- `web/csp.ts` adds the addresses of `portal.yaml` to the policy of the main page only.
- `rencrypt` writes `aiDenied` in the list of each group that refuses the assistant.

### Licences of others

The build writes `licenses.txt`, linked at the bottom of every page. It lists the npm
packages by itself. Add to `web/licenses.ts` any file that comes from elsewhere.

### KiCad viewer

[KiCanvas](https://kicanvas.org) is not on npm, so its compiled file is in
`web/vendor/kicanvas`, with the script that builds it again from a fixed version. Our patch
removes the fonts that it downloads from Google. `KicadViewer.tsx` gives it the files as
text inside the page: it never requests anything.

### FreeCAD viewer

```text
.FCStd ──► lib/freecad.ts ──► tree, places, colours ──► lib/freecadScene.ts (three.js)
                    └──► shapes ──► workers/freecad.worker.ts (OpenCascade) ──► triangles ──┘
```

A `.FCStd` file is a ZIP archive: `Document.xml` for the objects, `GuiDocument.xml` for the colours,
and one file per shape. We read the first two by ourselves, and OpenCascade, the kernel of FreeCAD, reads
the shapes. It comes from [occt-import-js](https://github.com/kovacsv/occt-import-js), under LGPL:
its program stays a file of its own, which anyone can replace.

- **The place of a part is already in its shape file.** `freecad.ts` removes it, then applies the one of
  the tree. A link ignores the place of its target, unless `LinkTransform` says the opposite.
- **The precision** is the one of the window of FreeCAD: 0.2 % of the size of the part.
- **WebAssembly runs in a worker**, for the same reasons as the search by meaning.
- Files of FreeCAD 26.3 were compared with FreeCAD itself: 127 visible parts, at the same place within 0.08 mm.

### CAD viewer

It is a Vue application, so it runs in a frame (`cad.html`). The frame says that it is
ready, then the page sends it the plan, once.

The CAD library loads a worker and fonts by address, and fails silently without them: the
plan appears, but its texts are missing. `web/cadAssets.ts` provides these files. AutoCAD
fonts cannot be distributed, so a free font replaces them. It covers Western European
languages only; add a font to the list of this file for other texts.

Keep all `@mlightcad` packages on the same version, except for those that they choose
themselves. The optional DWG module is under GPL and must not be installed.

### Code editor

`components/viewers/monaco.ts` imports the editor from the installed package, because the
React wrapper would otherwise download it from a public server.

## Tests

| Command | What it checks |
|---|---|
| `cargo test` in `rencrypt/` | Encryption, manifest and index, command line |
| `npm test` in `web/` | Helpers and hooks, with real encryption |
| `npm run test:e2e` in `web/` | Each format in a real browser, no missing file, no request to another site |
| `scripts/comment_ratio.py` | At least 30 % of comments in each file |
| `scripts/check_licenses.py` | No GPL or AGPL dependency |

## Continuous integration

`.github/workflows/ci.yml` runs all these checks. On `main`, it then publishes the
demonstration on GitHub Pages. The documents come from `demo/make_documents.py` and
`demo/source`, which holds a short example for each supported language.
