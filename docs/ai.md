# AI assistant

The assistant answers questions about a document, and adds comments to a source file, in the
language of the interface. Readers use their own key of an AI service, which charges them directly. The publisher pays nothing and
sees nothing.

## What to know first

- **The file leaves the site**, unencrypted, for the service chosen by the reader. Read the
  conditions of this service: some keep the texts, or learn from them.
- Before a private document is sent, the site names the receiver and asks for an agreement.
  Public documents are sent without this question.
- A reader can turn this question off for good, in the settings, after a warning written in the
  three languages. The assistant then recalls it next to the model. `denied_groups` still applies.
- The private key of the reader is never sent. The result is kept in memory only, until the
  document is closed.
- API keys are kept in the browser, **not encrypted**. Anyone who uses the same account of
  the computer can read them, and so can the other sites of the same host name. Set a
  spending limit on each key.
- The browser only accepts the addresses that you list. But an attacker who could run a
  script in the page could use such an address to send documents to an account of their own.
  Do not add `ai` to a site that has no use for it.

## Allow it

In [`portal.yaml`](presentation.md):

```yaml
ai:
  endpoints:              # as many services as you want
    - name: Our gateway
      url: https://ai.example.com/v1
    - name: OpenAI
      url: https://api.openai.com/v1
      models: []            # names to suggest, optional
    - name: Anthropic
      url: https://api.anthropic.com/v1
      protocol: anthropic   # `openai` when absent
    - name: Ollama (this computer)
      url: http://localhost:11434/v1
  denied_groups: [customers]
```

- The reader sees the services in this order, and enters one key for each. The addresses
  are visible to every visitor of the site: do not list a private server on a public one.
- `protocol` is `openai`, followed by most services and gateways, or `anthropic`.
- `url` is the part before `/chat/completions` or `/messages`, without a final slash. The
  service must send its answers piece by piece (*streaming*), and accept requests from web
  pages, which some refuse.
- A gateway often offers both protocols. Prefer `openai`: the other one uses headers that
  the gateway must allow for web pages (`anthropic-version`,
  `anthropic-dangerous-direct-browser-access`, `x-api-key`).
- `http` is only accepted for a program on the computer of the reader. The document then
  never leaves it, which is the best choice for confidential files. This program must accept
  requests from your site: with Ollama, set `OLLAMA_ORIGINS` to its address. Some browsers
  refuse such requests from an `https` site.
- `denied_groups` removes the assistant from the documents of these groups. This avoids a
  mistake, but does not stop someone who decides to copy a document elsewhere.

Build the site again after a change of the services. Encrypt again after a change of
`denied_groups`.

## Settings

The gear of the navigation bar, left of the user name, opens them from any page: keys, models,
and the question asked before a private document is sent. **Erase the keys** also brings this
question back.

## Ask about a document

Choose **Ask the AI** above the document, then a ready-made question or your own. The next
questions follow the conversation. Each one sends the document again, which has a cost.

| Document | What is sent | Ready-made questions |
|---|---|---|
| PNG, JPEG, WebP, SVG | the picture, at most 2048 pixels wide or high | describe, read the text, values, translate |
| PDF | the file, up to 20 MB | summarise, values, checklist, translate |
| Markdown, text | the text | summarise, checklist (Markdown), translate |
| Spreadsheet | every sheet, as text | summarise, check the data |
| KiCad schematic | parts, labels and texts, **not the wires** | explain the circuit, points to check, parts |
| KiCad board | parts, and the pads of each net | summarise, points to check, parts |
| DXF plan | layers, texts and dimensions, **not the lines** | summarise, values |
| Source code | the text | explain, risks |

- Pictures and PDF files need a model that accepts them. The site cannot know it before: the
  service refuses, and a message advises another model.
- Texts are cut after 200,000 characters. The panel says so, and the model is told too.
- Gerber files are not supported yet.
- Links and pictures of the answers are disabled: a document could contain a hidden sentence
  that makes the model write an address with confidential data in it.
- **Check the values in the document.** The model is asked to give their place, and can be wrong.

## Wait for the answer

Some models think for a minute or more before the first word. The assistant shows a clock and the
stage reached, and tells after 8 seconds that this is normal. Loading the page again would lose an
answer that the service charges anyway, so the browser asks for a confirmation.

## Comment source code

1. Open a source file and choose **Comment with AI**. The first time, enter a key and choose
   one or more models.
2. Large files are sent in several parts, one after the other. You can cancel at any time.
3. Switch between the original and the commented version.

**Check the result.** The site compares the code itself: when the AI changed anything else than
comments and empty lines, a warning gives the first line concerned. It cannot tell whether a
comment is right.
