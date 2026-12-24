// Copyright (c) 2025-2026 Ronan LE MEILLAT, SCTG Development
// Licensed under the SCTG Development Non-Commercial License v2.0 (see LICENSE.md).
//! Language model of the search by meaning.
//!
//! It turns a text into a vector: a list of numbers that is close to the one of any text with
//! the same meaning, even in another language. The browser uses the same model for the words
//! of the reader, so both sides must cut the texts in the same pieces.

use crate::hash::sha256_reader;
use anyhow::{Context, anyhow, ensure};
use flate2::read::GzDecoder;
use serde::Deserialize;
use std::{collections::HashMap, fs, io::Read, path::Path, sync::Arc};
use tract_onnx::prelude::*;
use unicode_normalization::UnicodeNormalization;

/// Number of values in a vector. It belongs to the model.
pub const DIMENSIONS: usize = 384;

/// Pieces that mark the start of a text, its end, and what the vocabulary does not hold.
const START: u32 = 0;
const END: u32 = 2;
const UNKNOWN: u32 = 3;
/// Cost of an unknown letter, below the rarest piece. Same value as the original program.
const UNKNOWN_PENALTY: f64 = 10.0;
/// Written by the model instead of spaces, so that a piece can start a word.
const SPACE: char = '\u{2581}';

/// Description of the model, written by `model/build.py`.
#[derive(Debug, Deserialize)]
struct Description {
    files: Vec<PackedFile>,
}

/// File of the model: compressed, then cut into fragments that a browser can download again
/// one by one.
#[derive(Debug, Deserialize)]
struct PackedFile {
    name: String,
    fragments: Vec<Fragment>,
}

/// Fragment, stored in a file named after its digest.
#[derive(Debug, Deserialize)]
struct Fragment {
    sha256: String,
}

/// Cuts texts into the pieces known by the model.
#[derive(Debug)]
pub struct Tokenizer {
    /// Number and score of each piece. A frequent piece has a score closer to zero.
    pieces: HashMap<String, (u32, f64)>,
    /// Length of the longest piece, in letters. No need to look for longer ones.
    longest: usize,
    unknown_score: f64,
}

impl Tokenizer {
    /// Reads the vocabulary: one `score<TAB>piece` per line, whose rank is the number of the
    /// piece. Empty lines are the marks, which no text may produce.
    ///
    /// # Errors
    ///
    /// Returns an error when a line has another form.
    pub fn new(vocabulary: &str) -> anyhow::Result<Self> {
        let mut pieces = HashMap::new();
        for (number, line) in vocabulary.split('\n').enumerate() {
            if line.is_empty() {
                continue;
            }
            let (score, piece) = line.split_once('\t').context("damaged vocabulary")?;
            pieces.insert(piece.to_owned(), (number as u32, score.parse()?));
        }
        let lowest = pieces.values().map(|&(_, score)| score).fold(0.0, f64::min);
        Ok(Self {
            longest: pieces.keys().map(|p| p.chars().count()).max().unwrap_or(0),
            unknown_score: lowest - UNKNOWN_PENALTY,
            pieces,
        })
    }

    /// Cuts a text into pieces, given by their numbers. The viewer has the same function in
    /// `lib/tokenizer.ts`: change both, and check them with `model/examples.json`.
    ///
    /// Among all the ways to cut the text, the one with the best total score is kept. The best
    /// way to reach each letter is found from the previous ones, in a single pass.
    pub fn encode(&self, text: &str) -> Vec<u32> {
        // NFKC gives wide or joined letters their usual form.
        let plain: String = text
            .nfkc()
            .map(|letter| if is_blank(letter) { ' ' } else { letter })
            .collect();
        let words: Vec<&str> = plain.split(' ').filter(|word| !word.is_empty()).collect();
        let letters: Vec<char> = words
            .iter()
            .flat_map(|word| std::iter::once(SPACE).chain(word.chars()))
            .collect();

        // For each position: best score to get there, start of the last piece, and its number.
        let mut best = vec![(f64::NEG_INFINITY, 0, UNKNOWN); letters.len() + 1];
        best[0].0 = 0.0;
        let mut piece = String::new();
        for start in 0..letters.len() {
            let before = best[start].0;
            piece.clear();
            let mut single = false;
            for end in start + 1..=(start + self.longest).min(letters.len()) {
                piece.push(letters[end - 1]);
                if let Some(&(number, score)) = self.pieces.get(piece.as_str()) {
                    single |= end == start + 1;
                    if before + score > best[end].0 {
                        best[end] = (before + score, start, number);
                    }
                }
            }
            // Always leaves a way through the text, even in an unknown alphabet.
            if !single && before + self.unknown_score > best[start + 1].0 {
                best[start + 1] = (before + self.unknown_score, start, UNKNOWN);
            }
        }

        // Followed backwards, from the end of the text.
        let mut numbers = Vec::new();
        let mut position = letters.len();
        while position > 0 {
            let (_, start, number) = best[position];
            // A whole word in another alphabet counts as one unknown piece.
            if number != UNKNOWN || numbers.last() != Some(&UNKNOWN) {
                numbers.push(number);
            }
            position = start;
        }
        numbers.reverse();
        numbers
    }
}

/// Tells whether a letter only separates words. Written in full rather than with the function
/// of the language, which does not have the same list in JavaScript.
fn is_blank(letter: char) -> bool {
    letter.is_whitespace() || letter.is_control() || letter == '\u{feff}'
}

/// Model ready to be used, by several threads at the same time.
pub struct SearchModel {
    /// Digest of the description, which names all the files. Vectors of two models cannot be
    /// compared, so the viewer checks that it has the same one.
    pub id: String,
    pub tokenizer: Tokenizer,
    network: Arc<TypedRunnableModel>,
}

impl SearchModel {
    /// Reads the folder written by `model/build.py`.
    ///
    /// # Errors
    ///
    /// Returns an error when a file is missing or was changed.
    pub fn load(folder: &Path) -> anyhow::Result<Self> {
        let path = folder.join("model.json");
        let json = fs::read(&path).with_context(|| format!("cannot read {}", path.display()))?;
        let description: Description =
            serde_json::from_slice(&json).context("damaged description of the search model")?;
        let vocabulary = String::from_utf8(unpack(folder, &description, "vocabulary")?)
            .context("damaged vocabulary")?;
        let tokenizer = Tokenizer::new(&vocabulary)?;
        let network = unpack(folder, &description, "model")?;
        let network = tract_onnx::onnx()
            .model_for_read(&mut network.as_slice())
            .and_then(|model| model.into_optimized())
            .and_then(|model| model.into_runnable())
            .map_err(|error| anyhow!("cannot open the search model: {error:#}"))?;
        Ok(Self {
            id: digest_of_fragments(&description)?,
            tokenizer,
            network,
        })
    }

    /// Gives the vector of a passage, as whole numbers from -127 to 127.
    ///
    /// Only the direction of a vector has a meaning. Eight bits per value are enough for it, and
    /// make the published files four times smaller.
    ///
    /// # Errors
    ///
    /// Returns an error when the model fails, for instance on a passage of several pages.
    pub fn passage_vector(&self, pieces: &[u32]) -> anyhow::Result<Vec<i8>> {
        let input: Vec<i64> = std::iter::once(&START)
            .chain(pieces)
            .chain([&END])
            .map(|&number| i64::from(number))
            .collect();
        let length = input.len();
        let tensor = |values: &[i64]| -> TractResult<TValue> {
            Ok(Tensor::from_shape(&[1, length], values)?.into())
        };
        let compute = || -> TractResult<Vec<f32>> {
            // The other two inputs: all the pieces count, and they belong to a single text.
            let output = self.network.run(tvec!(
                tensor(&input)?,
                tensor(&vec![1; length])?,
                tensor(&vec![0; length])?
            ))?;
            let output = output[0].to_plain_array_view::<f32>()?;
            // One vector per piece: their sum is the vector of the text, as only its direction
            // matters.
            let mut sum = vec![0.0; DIMENSIONS];
            for (rank, value) in output.iter().enumerate() {
                sum[rank % DIMENSIONS] += value;
            }
            Ok(sum)
        };
        let sum = compute().map_err(|error| anyhow!("the search model failed: {error:#}"))?;
        let largest = sum
            .iter()
            .fold(f32::MIN_POSITIVE, |max, v| max.max(v.abs()));
        Ok(sum
            .iter()
            .map(|value| (value / largest * 127.0).round() as i8)
            .collect())
    }
}

/// Joins the fragments of a file and decompresses it, after checking each of them.
fn unpack(folder: &Path, description: &Description, name: &str) -> anyhow::Result<Vec<u8>> {
    let file = description.files.iter().find(|file| file.name == name);
    let file = file.with_context(|| format!("the search model has no file \"{name}\""))?;
    let mut packed = Vec::new();
    for Fragment { sha256 } in &file.fragments {
        let path = folder.join("fragments").join(format!("{sha256}.bin"));
        let content = fs::read(&path).with_context(|| format!("cannot read {}", path.display()))?;
        // An incomplete copy would otherwise fail later, with an obscure message.
        ensure!(
            sha256_reader(content.as_slice())? == *sha256,
            "{} was changed",
            path.display()
        );
        packed.extend(content);
    }
    let mut content = Vec::new();
    GzDecoder::new(packed.as_slice())
        .read_to_end(&mut content)
        .with_context(|| format!("cannot decompress the file \"{name}\" of the search model"))?;
    Ok(content)
}

/// Identity of the model: the digest of the names of its fragments, themselves digests.
///
/// The viewer computes the same value in `searchModel.ts`. The text of `model.json` is not used,
/// because Git may change its line endings.
fn digest_of_fragments(description: &Description) -> anyhow::Result<String> {
    let names: Vec<_> = description
        .files
        .iter()
        .flat_map(|file| &file.fragments)
        .map(|fragment| fragment.sha256.as_str())
        .collect();
    Ok(sha256_reader(names.join("\n").as_bytes())?)
}

#[cfg(test)]
mod tests {
    use super::{SearchModel, Tokenizer};
    use std::{collections::BTreeMap, path::Path};

    /// The examples come from the original program. The viewer reads them too: with a
    /// difference, the results would be worse, without any error message.
    #[test]
    fn cuts_texts_like_the_original_program() {
        let folder = Path::new(env!("CARGO_MANIFEST_DIR")).join("../model");
        let examples = std::fs::read_to_string(folder.join("examples.json")).unwrap();
        let examples: BTreeMap<String, Vec<u32>> = serde_json::from_str(&examples).unwrap();
        let model = SearchModel::load(&folder).unwrap();
        for (text, expected) in examples {
            assert_eq!(model.tokenizer.encode(&text), expected, "{text}");
        }

        // The reason for all this: the right passage is found from another language.
        let vector = |text| {
            let vector = model.passage_vector(&model.tokenizer.encode(text)).unwrap();
            vector.into_iter().map(f64::from).collect::<Vec<_>>()
        };
        let closeness = |a: &[f64], b: &[f64]| {
            let product = |a: &[f64], b: &[f64]| a.iter().zip(b).map(|(a, b)| a * b).sum::<f64>();
            product(a, b) / (product(a, a) * product(b, b)).sqrt()
        };
        let question = vector("remplacer le filtre");
        let right = vector("更换过滤器之前请关闭气源。");
        let wrong = vector("Modbus register map for the communication board.");
        assert!(closeness(&question, &right) > closeness(&question, &wrong));
    }

    /// An empty page or a damaged file must not stop a publication with a panic.
    #[test]
    fn accepts_any_text_and_refuses_a_damaged_vocabulary() {
        let tokenizer = Tokenizer::new("\n\n\n\n-1\t\u{2581}\n-2\ta").unwrap();
        assert!(tokenizer.encode(" \t\n").is_empty());
        // The mark `</s>` written in a document is only a text.
        assert_eq!(tokenizer.encode("a</s>a"), [4, 5, 3, 5]);
        assert!(Tokenizer::new("no score").is_err());
    }
}
