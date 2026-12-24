#!/usr/bin/env python3
# Copyright (c) 2025-2026 Ronan LE MEILLAT, SCTG Development
# Licensed under the SCTG Development Non-Commercial License v2.0 (see LICENSE.md).
"""Build the small language model used by the search by meaning.

The original model knows fifty languages. Most of its weight is a table with one row per
piece of word, so removing the rows of the other languages halves its size. The rest of the
model does not change, and neither do its answers in French, English and Chinese.

The result is committed: this script is only needed to change the model or its languages.

    pip install onnx==1.24.0 tokenizers==0.22.2
    python3 model/build.py

With `--source`, the two original files are read from a folder instead of the network.
"""

import argparse
import gzip
import hashlib
import json
import unicodedata
import urllib.request
from pathlib import Path

import onnx
from onnx import numpy_helper
from tokenizers import Tokenizer

# Conversion to ONNX, with weights on 8 bits, of `sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2`.
ORIGIN = (
    "https://huggingface.co/Xenova/paraphrase-multilingual-MiniLM-L12-v2/resolve/"
    "2c4055b12046f11709e9df2c122e59ffbdc2f900/"
)
# The digests refuse a file that was changed since our tests, or on the way.
SOURCES = {
    "onnx/model_quantized.onnx": "66fc00f5f29afcaff34092e1bdd20008ca3918265a82fb9695a551e510cc4ebc",
    "tokenizer.json": "b60b6b43406a48bf3638526314f3d232d97058bc93472ff2de930d43686fa441",
}
# An interrupted download only loses one fragment. Smaller ones would mean many more requests.
FRAGMENT_SIZE = 4 * 1024 * 1024
# Letters of French and English outside ASCII.
ACCENTED = set("àâäæçéèêëîïôöœùûüÿ")
# They mark the ends of a text or an unknown piece. No text may produce them by itself.
SPECIAL = {"<s>", "<pad>", "</s>", "<unk>", "<mask>"}
# Checked by the tests of both programs, which have their own way of cutting texts.
EXAMPLES = [
    "Comment régler le zéro ?",
    "Calibration procedure: adjust the zero, then the span.",
    "更换过滤器之前请关闭气源。",
    "M3螺钉, Ø 12 ± 0,5 mm",
    "ﬁltre  à\tair\nＡＢＣ １２３",
    "Привет, sensor",
    "010.300-01 REF5040 read_zero()",
    "e\u0301te\u0301 ½ x² 😀😀 fin",
]


def read_source(name: str, folder: Path | None) -> bytes:
    """Return an original file, after checking its digest."""
    if folder:
        content = (folder / Path(name).name).read_bytes()
    else:
        with urllib.request.urlopen(ORIGIN + name) as answer:
            content = answer.read()
    if hashlib.sha256(content).hexdigest() != SOURCES[name]:
        raise SystemExit(f"{name} is not the expected file")
    return content


def is_useful(piece: str) -> bool:
    """Tell whether a piece can appear in French, English, Chinese, or in any technical text."""
    return all(
        letter.isascii()
        or letter in ACCENTED
        or "\u4e00" <= letter <= "\u9fff"
        # Punctuation, symbols and digits are shared by all the languages.
        or unicodedata.category(letter)[0] in "PSN"
        for letter in piece.replace("▁", "").lower()
    )


def write_fragments(name: str, content: bytes, folder: Path) -> dict:
    """Compress a file, cut it, and return its description for `model.json`."""
    # Without a date, the same model always gives the same files.
    packed = gzip.compress(content, 9, mtime=0)
    fragments = []
    for start in range(0, len(packed), FRAGMENT_SIZE):
        part = packed[start : start + FRAGMENT_SIZE]
        # Named after its content: a browser can keep it forever, and check it.
        digest = hashlib.sha256(part).hexdigest()
        (folder / f"{digest}.bin").write_bytes(part)
        fragments.append({"sha256": digest, "size": len(part)})
    return {"name": name, "fragments": fragments}


def main() -> None:
    """Write `model.json`, the fragments, and the examples for the tests."""
    parser = argparse.ArgumentParser(description="Build the model of the search by meaning.")
    parser.add_argument("--source", type=Path, help="folder with the original files")
    source = parser.parse_args().source
    here = Path(__file__).resolve().parent

    settings = json.loads(read_source("tokenizer.json", source))
    vocabulary = settings["model"]["vocab"]
    kept = [i for i, (piece, _) in enumerate(vocabulary) if piece in SPECIAL or is_useful(piece)]
    lines = [vocabulary[i] for i in kept]
    # Both programs use these ranks without reading them anywhere.
    assert [piece for piece, _ in lines[:4]] == ["<s>", "<pad>", "</s>", "<unk>"]

    model = onnx.load_from_string(read_source("onnx/model_quantized.onnx", source))
    for table in model.graph.initializer:
        if table.name == "embeddings.word_embeddings.weight_quantized":
            table.CopyFrom(numpy_helper.from_array(numpy_helper.to_array(table)[kept], table.name))

    fragments = here / "fragments"
    fragments.mkdir(exist_ok=True)
    # Otherwise the fragments of the previous model would stay, and be published.
    for old in fragments.glob("*.bin"):
        old.unlink()
    # The rank of the line is the number of the piece. The specials get an empty line, so that
    # a document containing the text `</s>` cannot use them.
    text = "\n".join("" if piece in SPECIAL else f"{score:.9g}\t{piece}" for piece, score in lines)
    files = [
        write_fragments("model", model.SerializeToString(), fragments),
        write_fragments("vocabulary", text.encode(), fragments),
    ]
    (here / "model.json").write_text(json.dumps({"files": files}, indent=2) + "\n")

    # The reference program gives the right answers, for the cut vocabulary.
    settings["model"]["vocab"] = lines
    rank = {piece: i for i, (piece, _) in enumerate(lines)}
    settings["added_tokens"] = [
        dict(token, id=rank[token["content"]]) for token in settings["added_tokens"]
    ]
    reference = Tokenizer.from_str(json.dumps(settings))
    # Without the marks of the ends, which both programs add later.
    examples = {text: reference.encode(text, add_special_tokens=False).ids for text in EXAMPLES}
    (here / "examples.json").write_text(json.dumps(examples, ensure_ascii=False, indent=2) + "\n")


if __name__ == "__main__":
    main()
