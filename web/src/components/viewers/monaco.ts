// Copyright (c) 2025-2026 Ronan LE MEILLAT, SCTG Development
// Licensed under the SCTG Development Non-Commercial License v2.0 (see LICENSE.md).
/** Local, reduced build of the Monaco editor. */
import { loader } from '@monaco-editor/react'
// The editor core, without the language servers: documents are only read here.
import * as monaco from 'monaco-editor/editor/editor.api'
import EditorWorker from 'monaco-editor/editor/editor.worker.js?worker'
import 'monaco-editor/features/register.all'
// Grammars of `codeLanguage.ts`: a language added there must be imported here.
import 'monaco-editor/languages/definitions/cpp/register'
import 'monaco-editor/languages/definitions/html/register'
import 'monaco-editor/languages/definitions/ini/register'
import 'monaco-editor/languages/definitions/javascript/register'
import 'monaco-editor/languages/definitions/rust/register'
import 'monaco-editor/languages/definitions/typescript/register'
import 'monaco-editor/languages/definitions/xml/register'
import 'monaco-editor/languages/definitions/yaml/register'

self.MonacoEnvironment = { getWorker: () => new EditorWorker() }

// By default the React wrapper downloads the editor from a public CDN. A script from
// elsewhere could read the key and the documents, so the bundled copy is imposed.
loader.config({ monaco })

export { monaco }
