// Copyright (c) 2025-2026 Ronan LE MEILLAT, SCTG Development
// Licensed under the SCTG Development Non-Commercial License v2.0 (see LICENSE.md).
//! Index of the words of the documents.
//!
//! It answers "which documents contain this reference?" without downloading any of them.
//! It says a lot about their content, so each audience has its own, encrypted like the rest.

use crate::{
    document_text::extract_text,
    file_tree::SourceFile,
    passages::{DocumentText, has_sentences},
};
use anyhow::Context;
use flate2::{Compression, GzBuilder};
use serde::{Deserialize, Serialize};
use std::{
    collections::{BTreeMap, BTreeSet},
    fs,
    io::Write,
};
use unicode_normalization::{UnicodeNormalization, char::is_combining_mark};

/// Longer words are data, such as pictures written as text. Nobody types them.
const LONGEST_WORD: usize = 64;

/// Place where words were found: a document, or one page of it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct IndexedPart {
    /// Name of the published file, without its folder and its extension.
    pub file: String,
    /// Page or sheet, absent for a document in one part.
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub place: Option<String>,
}

/// Words of the documents of one audience.
#[derive(Debug, Default, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SearchIndex {
    /// Places, in the order of the documents.
    pub parts: Vec<IndexedPart>,
    /// Key: word, as given by [`words`]. Value: ranks in `parts`, in increasing order.
    /// Sorted, so that the same documents always give the same file.
    pub words: BTreeMap<String, Vec<u32>>,
}

/// Result of [`build_search_index`].
#[derive(Debug, Default)]
pub struct IndexedDocuments {
    /// Index to publish.
    pub index: SearchIndex,
    /// Texts for the search by meaning. Kept here, because reading a PDF twice is slow.
    pub texts: Vec<DocumentText>,
    /// Documents whose text could not be read, with the reason. They are still published, and
    /// found by their name.
    pub warnings: Vec<String>,
}

/// Indexes the text and the name of the documents of one audience.
///
/// # Errors
///
/// Returns an error when a file cannot be read. A damaged document only gives a warning.
pub fn build_search_index(files: &[SourceFile]) -> anyhow::Result<IndexedDocuments> {
    let mut result = IndexedDocuments::default();
    for file in files {
        let bytes =
            fs::read(&file.path).with_context(|| format!("cannot read {}", file.path.display()))?;
        let texts = extract_text(file.kind, &bytes).unwrap_or_else(|error| {
            let name = file.relative_path.display();
            result.warnings.push(format!("{name}: {error:#}"));
            Vec::new()
        });
        // The name belongs to the whole document, so it has its own entry, without a place.
        let name = file.relative_path.to_string_lossy();
        result.index.add(&file.digest, None, &name);
        for part in &texts {
            result
                .index
                .add(&file.digest, part.place.clone(), &part.text);
        }
        if has_sentences(file.kind) {
            result.texts.push(DocumentText {
                file: file.digest.clone(),
                parts: texts,
            });
        }
    }
    Ok(result)
}

impl SearchIndex {
    /// Adds the words of one part. Without a place, they go with the name of the document.
    fn add(&mut self, file: &str, place: Option<String>, text: &str) {
        let part = IndexedPart {
            file: file.to_owned(),
            place,
        };
        if self.parts.last() != Some(&part) {
            self.parts.push(part);
        }
        let rank = self.parts.len() as u32 - 1;
        for word in words(text) {
            let ranks = self.words.entry(word).or_default();
            // The name and the text of a document can hold the same word.
            if ranks.last() != Some(&rank) {
                ranks.push(rank);
            }
        }
    }
}

/// Gives the content of a published index: JSON, compressed.
///
/// Web servers compress what they send, but cannot do it once a file is encrypted.
///
/// # Errors
///
/// Returns an error when the index cannot be written as JSON.
pub fn compress_json(index: &impl Serialize) -> anyhow::Result<Vec<u8>> {
    // Without a date in the header, the same index always gives the same file.
    let mut encoder = GzBuilder::new()
        .mtime(0)
        .write(Vec::new(), Compression::best());
    let json = serde_json::to_vec(index).context("cannot serialize a search index")?;
    encoder
        .write_all(&json)
        .and_then(|()| encoder.finish())
        .context("cannot compress a search index")
}

/// Cuts a text into searchable words. The viewer has the same function, `searchWords`: change
/// both, and their common examples in `testdata/search-words.json`.
///
/// - Capital letters and accents are ignored, as readers often leave them out.
/// - A reference such as `010.300-01` is kept whole, and its pieces are added.
/// - Chinese has no spaces: each pair of neighbouring signs makes a word.
///
/// # Examples
///
/// ```
/// let words = rencrypt::search_index::words("Réglage REF5040, 010.300-01");
/// let words: Vec<_> = words.iter().map(String::as_str).collect();
/// assert_eq!(words, ["01", "010", "010.300-01", "300", "ref5040", "reglage"]);
/// ```
pub fn words(text: &str) -> BTreeSet<String> {
    // NFKD separates a letter from its accent, and gives wide letters their usual form.
    let plain: String = text
        .nfkd()
        .filter(|&letter| !is_combining_mark(letter))
        .flat_map(char::to_lowercase)
        .collect();
    let mut words = BTreeSet::new();
    // These signs join the pieces of a reference or of a name in a program.
    let is_joint = |letter: char| matches!(letter, '.' | '-' | '_');
    for group in plain.split(|letter: char| !letter.is_alphanumeric() && !is_joint(letter)) {
        // A full stop at the end of a sentence is not a part of the word.
        let group = group.trim_matches(is_joint);
        for run in split_chinese(group) {
            if run.starts_with(is_chinese) {
                let signs: Vec<char> = run.chars().collect();
                // A single sign is a word too, or it could never be found.
                words.extend(signs.chunks(1).map(String::from_iter));
                words.extend(signs.windows(2).map(String::from_iter));
            } else {
                let run = run.trim_matches(is_joint);
                words.insert(run.to_owned());
                words.extend(run.split(is_joint).map(str::to_owned));
            }
        }
    }
    // One letter alone finds everything, thus nothing. A Chinese sign has a meaning.
    words.retain(|word| {
        let length = word.chars().count();
        (2..=LONGEST_WORD).contains(&length) || word.starts_with(is_chinese)
    });
    words
}

/// Tells whether a letter is a common Chinese sign.
fn is_chinese(letter: char) -> bool {
    ('\u{4e00}'..='\u{9fff}').contains(&letter)
}

/// Separates Chinese from the rest: `M3螺钉` is a size followed by the word "screw".
fn split_chinese(text: &str) -> Vec<&str> {
    let mut runs = Vec::new();
    let mut start = 0;
    let mut previous = None;
    for (position, letter) in text.char_indices() {
        let chinese = is_chinese(letter);
        if previous.is_some_and(|before| before != chinese) {
            runs.push(&text[start..position]);
            start = position;
        }
        previous = Some(chinese);
    }
    runs.push(&text[start..]);
    runs
}

#[cfg(test)]
mod tests {
    use super::{SearchIndex, compress_json, words};
    use std::collections::BTreeMap;

    /// The viewer reads the same examples. A difference would make some words impossible to
    /// find, without any error message.
    #[test]
    fn cuts_words_like_the_viewer() {
        let examples: BTreeMap<String, Vec<String>> =
            serde_json::from_str(include_str!("../testdata/search-words.json")).unwrap();
        for (text, expected) in examples {
            let found: Vec<_> = words(&text).into_iter().collect();
            assert_eq!(found, expected, "{text}");
        }
    }

    /// The name and the text of a document share their entry; each page has its own.
    #[test]
    fn keeps_the_place_of_the_words() {
        let mut index = SearchIndex::default();
        index.add("a", None, "manual.pdf");
        index.add("a", Some("1".into()), "zero");
        index.add("a", Some("2".into()), "zero span");
        index.add("b", None, "span.txt");
        index.add("b", None, "span zero");
        assert_eq!(index.parts.len(), 4);
        assert_eq!(index.words["zero"], [1, 2, 3]);
        assert_eq!(index.words["span"], [2, 3]);
    }

    /// Published files are named after their content: a date would change them every time.
    #[test]
    fn gives_the_same_file_for_the_same_index() {
        let mut index = SearchIndex::default();
        index.add("a", None, "calibration");
        assert_eq!(
            compress_json(&index).unwrap(),
            compress_json(&index).unwrap()
        );
    }
}
