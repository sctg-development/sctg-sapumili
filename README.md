<p align="center"><img src="web/public/logo.svg" alt="Sapumili" width="360"></p>

# ᓴᐳᒥᓕ — `sctg-sapumili`

A static web site to show the documents of a technical project: source code, plans,
circuit boards, spreadsheets and manuals. Documents are encrypted before they are
published, and decrypted in the browser of the reader.

There is no server to maintain and no account to create. The host only ever holds
encrypted files; a reader needs the private key that you gave them.

| Folder | Content |
|---|---|
| [`rencrypt/`](rencrypt) | Rust tool that encrypts the documents and lists them |
| [`web/`](web) | Viewer (React, TypeScript) |
| [`demo/`](demo) | Generator of invented documents, for trials and tests |
| [`docs/`](docs/README.md) | Manual |
| [`scripts/`](scripts) | Checks of the project rules |

## Try it

You need Rust, Node.js 24 and Python 3.

```sh
sh demo/build.sh          # invents documents, creates a key, encrypts everything
cd web
npm ci --ignore-scripts
npm run dev
```

Open the address shown, then sign in with the key given by `demo/build.sh`.

## Status

The project is at its beginning. For now, every document is encrypted for the same
readers. Public documents, groups of readers, KiCad files and AI assistance are planned.
See the [limits](docs/security.md#known-limits) before publishing anything confidential.

## Licence

[SCTG Development Non-Commercial License v2.0](LICENSE.md). The logo is drawn from the
Noto Sans Canadian Aboriginal font, under the SIL Open Font License 1.1.
