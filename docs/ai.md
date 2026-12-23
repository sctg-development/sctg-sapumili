# AI assistant

The assistant adds comments to a source file, in the language of the interface. Readers use
their own key of an AI service, which charges them directly. The publisher pays nothing and
sees nothing.

## What to know first

- **The file leaves the site**, unencrypted, for the service chosen by the reader. Read the
  conditions of this service: some keep the texts, or learn from them.
- Before a private document is sent, the site names the receiver and asks for an agreement.
  Public documents are sent without this question.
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

## Use it

1. Open a source file and choose **Comment with AI**. The first time, enter a key and choose
   one or more models.
2. Large files are sent in several parts, one after the other. You can cancel at any time.
3. Switch between the original and the commented version.

**Check the result.** The site compares the code itself: when the AI changed anything else than
comments and empty lines, a warning gives the first line concerned. It cannot tell whether a
comment is right.
