<p align="center"><img src="web/public/logo.svg" alt="Sapumili" width="360"></p>

# ᓴᐳᒥᓕ — `sctg-sapumili`

A static web site to show the documents of a technical project: source code, plans,
circuit boards, spreadsheets and manuals. Each folder is either public or reserved for a
group of readers. Reserved documents are encrypted before they are published, and decrypted
in the browser of the reader.

There is no server to maintain and no account to create. Without a key, even the names of
the reserved documents are unreadable, for visitors and for the host.

| Folder | Content |
|---|---|
| [`rencrypt/`](rencrypt) | Rust tool that sorts, encrypts and lists the documents |
| [`web/`](web) | Viewer (React, TypeScript) |
| [`model/`](model/README.md) | Language model of the search by meaning |
| [`portal/`](portal) | Default texts of the site, replaced by those of [your project](docs/presentation.md) |
| [`demo/`](demo) | Generator of invented documents, for trials and tests |
| [`docs/`](docs/README.md) | Manual |
| [`scripts/`](scripts) | Checks of the project rules |

An optional [AI assistant](docs/ai.md) answers questions about the documents and comments source code, with the own key
of each reader.

## Try it online

[**Open the demonstration**](https://sctg-development.github.io/sctg-sapumili/): plans, a
circuit board, a spreadsheet, manuals and source code in several languages. Everything is
invented, except [one KiCad board](demo/third-party/rp2040-minimal/README.md) published by
Raspberry Pi Press under an open licence. Some documents are encrypted. The page gives you two
public test keys, which open different documents.

## Try it on your computer

You need Git, [Rust](https://rustup.rs) 1.91 or later, Node.js 24 and Python 3.

```sh
git clone https://github.com/sctg-development/sctg-sapumili.git
cd sctg-sapumili
sh demo/build.sh          # invents documents and encrypts them
cd web
npm ci --ignore-scripts
npm run dev:demo
```

Open the address shown, then sign in with one of the two buttons of the demonstration.

To publish your own documents, follow [the manual](docs/publishing.md).

## Status

The project is at its beginning.
See the [limits](docs/security.md#known-limits) before publishing anything confidential.

## Licence

[SCTG Development Non-Commercial License v2.0](LICENSE.md). The logo is drawn from the
Noto Sans Canadian Aboriginal font, under the SIL Open Font License 1.1.

This licence does not apply to the work of others: the KiCad viewer in
[`web/vendor/`](web/vendor/kicanvas/README.md) and the board in
[`demo/third-party/`](demo/third-party/rp2040-minimal/README.md) keep their own.
