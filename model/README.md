# Model of the search by meaning

It turns a text into a list of numbers, close to the one of any text with the same meaning, in
French, English or Chinese. `rencrypt` uses it for the documents, and the browser for the query.

| File | Content |
|---|---|
| `model.json` | List of the fragments |
| `fragments/` | Model and vocabulary, compressed then cut into 4 MB files named after their SHA-256 |
| `examples.json` | Texts cut by the original program, read by the tests of both programs |
| `build.py` | Makes all of this again from the original files, with the same bytes |

**Origin:** [`paraphrase-multilingual-MiniLM-L12-v2`](https://huggingface.co/sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2),
by the authors of Sentence Transformers, under the [Apache licence 2.0](LICENSE.txt), in its
[conversion to ONNX](https://huggingface.co/Xenova/paraphrase-multilingual-MiniLM-L12-v2) with
weights on 8 bits. **Change:** the pieces of words of the other languages are removed, which halves
the size.

## Why this one

It learned from translations, so it finds a text as well in another language as in the one of the
query. `multilingual-e5-small`, of the same size, prefers the texts in the language of the query.
Eighteen short invented instructions, each in one random language, gave for the right one:

| Model | Other language: first / in the first five | Same language |
|---|---|---|
| `paraphrase-multilingual-MiniLM-L12-v2` | 73 % / 89 % | 74 % / 89 % |
| `multilingual-e5-small` | 21 % / 58 % | 85 % / 100 % |

## Changing it

Every reader downloads a new model again, and every document must be published again: vectors of two
models cannot be compared. Each change also stays in the history of Git, at about 43 MB each time.
