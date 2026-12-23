# Architecture

```text
documents ──► rencrypt ──► files.json.age + encrypted/*.age ──► static host
                                                                    │
              reader's key ──► browser: download, decrypt, show ◄───┘
```

## The contract between the two parts

`rencrypt` writes and `web` reads the same three things. Change both sides together.

| Item | Rust | TypeScript |
|---|---|---|
| Manifest: tree of folders and files | `file_tree.rs`, `manifest.rs` | `types/index.ts`, `useFileTree.ts` |
| Titles of the sections, inside the manifest | `portal.rs` | `lib/portal.ts` |
| Encrypted file, named after the SHA-256 of its original content | `manifest.rs` | `useAgeFiles.ts` |
| Symbol index, cut into chunks by the first two letters | `code_index.rs` | `lib/codeIndex.ts` |

Both test suites use the same examples of symbol prefixes, to notice a divergence.

## Web viewer

- `context/` holds what all pages share: the key, the manifest and the read function.
- `hooks/useAgeFiles.ts` downloads and decrypts. Two requests for the same file share one
  download. Encrypted bytes are cached in IndexedDB; decrypted bytes only in memory.
- `components/viewers/FileViewer.tsx` chooses a viewer from the type of the file. To add
  a format, add its type in `rencrypt/src/file_tree.rs` and `types/index.ts`, then a
  viewer here.
- Each viewer is downloaded when it is first needed.

### Presentation

`web/portal.ts` reads the public part of `portal.yaml` during the build. It copies each field
by name, so that the sections can never reach the public code; a test checks it.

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
