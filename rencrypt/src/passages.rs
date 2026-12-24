// Copyright (c) 2025-2026 Ronan LE MEILLAT, SCTG Development
// Licensed under the SCTG Development Non-Commercial License v2.0 (see LICENSE.md).
//! Vectors of the passages of the documents, for the search by meaning.
//!
//! A vector says roughly what a passage is about, so it is as private as its text: each
//! audience has its own file, encrypted like the documents.

use crate::{
    document_text::TextPart, file_tree::FileKind, hash::sha256_reader, naming::replace_secret_file,
    search_model::SearchModel,
};
use anyhow::{Context, anyhow};
use base64::{Engine, prelude::BASE64_STANDARD};
use serde::{Deserialize, Serialize};
use std::{
    collections::{BTreeMap, BTreeSet},
    fs,
    path::{Path, PathBuf},
    sync::atomic::{AtomicUsize, Ordering},
    thread,
};

/// Length of a passage, in pieces: about 90 words. The model learned from short texts, and the
/// vector of a longer one would mix several subjects.
const PASSAGE_LENGTH: usize = 120;
/// Part shared by two neighbours, so that a sentence cut in one is whole in the other.
const OVERLAP: usize = 20;
/// Shorter ones, such as a page number, are close to everything.
const SHORTEST_PASSAGE: usize = 4;

/// Text of one document, waiting for its vectors.
#[derive(Debug, Clone)]
pub struct DocumentText {
    /// Name of the published file, without its folder and its extension.
    pub file: String,
    pub parts: Vec<TextPart>,
}

/// Vector of a passage, and the place where it was found.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Passage {
    /// Name of the published file, without its folder and its extension.
    pub file: String,
    /// Page or sheet, absent for a document in one part.
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub place: Option<String>,
    /// Whole numbers on 8 bits, in base64. Lists of numbers would be three times longer.
    pub vector: String,
}

/// Published file: all the passages of one audience.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct PassageIndex {
    /// Identity of the model. The vectors of another one cannot be compared with these.
    pub model: String,
    pub passages: Vec<Passage>,
}

/// Tells whether the meaning of a document is worth searching.
///
/// Programs are left out: the model was made for sentences, and exact words find a function
/// much better. So do the references of the components on a circuit board.
pub fn has_sentences(kind: FileKind) -> bool {
    matches!(
        kind,
        FileKind::Pdf
            | FileKind::Dxf
            | FileKind::Xlsx
            | FileKind::Html
            | FileKind::Markdown
            | FileKind::Text
            | FileKind::KicadSchematic
    )
}

/// Computes the vectors, and keeps them from one publication to the next.
///
/// The model needs about a second for two pages. Without this memory, adding one document would
/// mean computing all the others again.
pub struct PassageIndexer {
    model: SearchModel,
    memory: PathBuf,
    /// Vectors of the previous publications. Key: digest of the model and of the passage.
    known: BTreeMap<String, String>,
    /// Keys needed by this publication. The others are forgotten at the end.
    used: BTreeSet<String>,
}

impl PassageIndexer {
    /// Opens the model, and the vectors already computed.
    ///
    /// # Errors
    ///
    /// Returns an error when the model cannot be opened. A missing or damaged memory only
    /// costs time.
    pub fn open(model: &Path, memory: PathBuf) -> anyhow::Result<Self> {
        let known = fs::read(&memory)
            .ok()
            .and_then(|json| serde_json::from_slice(&json).ok())
            .unwrap_or_default();
        Ok(Self {
            model: SearchModel::load(model)?,
            memory,
            known,
            used: BTreeSet::new(),
        })
    }

    /// Gives the vectors of the documents of one audience.
    ///
    /// # Errors
    ///
    /// Returns an error when the model fails.
    pub fn index(&mut self, documents: &[DocumentText]) -> anyhow::Result<PassageIndex> {
        let mut places = Vec::new();
        // By key, so that a text present in several documents is computed once.
        let mut missing = BTreeMap::new();
        for document in documents {
            for part in &document.parts {
                let pieces = self.model.tokenizer.encode(&part.text);
                for passage in cut(&pieces) {
                    let key = self.key(passage)?;
                    if !self.known.contains_key(&key) {
                        missing.insert(key.clone(), passage.to_vec());
                    }
                    places.push((document.file.clone(), part.place.clone(), key));
                }
            }
        }
        let missing: Vec<_> = missing.into_iter().collect();
        self.known.extend(self.compute(&missing)?);
        let passages = places
            .into_iter()
            .map(|(file, place, key)| {
                let vector = self.known[&key].clone();
                self.used.insert(key);
                Passage {
                    file,
                    place,
                    vector,
                }
            })
            .collect();
        Ok(PassageIndex {
            model: self.model.id.clone(),
            passages,
        })
    }

    /// Keeps the vectors of this publication for the next one.
    ///
    /// They are as private as the documents. That is why they are kept with the keys, and why
    /// only the owner can read the file.
    ///
    /// # Errors
    ///
    /// Returns an error when the file cannot be written.
    pub fn save(mut self) -> anyhow::Result<()> {
        self.known.retain(|key, _| self.used.contains(key));
        let json = serde_json::to_string(&self.known).context("cannot serialize the vectors")?;
        replace_secret_file(&self.memory, &json)
    }

    /// Identifies a passage for this model.
    fn key(&self, pieces: &[u32]) -> anyhow::Result<String> {
        let mut bytes = self.model.id.clone().into_bytes();
        bytes.extend(pieces.iter().flat_map(|piece| piece.to_le_bytes()));
        sha256_reader(bytes.as_slice()).context("cannot hash a passage")
    }

    /// Runs the model on all the processors, as it uses only one of them.
    fn compute(&self, passages: &[(String, Vec<u32>)]) -> anyhow::Result<Vec<(String, String)>> {
        let next = AtomicUsize::new(0);
        // Each worker takes the next passage: a fixed share would leave some of them idle,
        // because the passages do not have the same length.
        let work = || -> anyhow::Result<Vec<(String, String)>> {
            let mut results = Vec::new();
            while let Some((key, pieces)) = passages.get(next.fetch_add(1, Ordering::Relaxed)) {
                let vector: Vec<u8> = self
                    .model
                    .passage_vector(pieces)?
                    .into_iter()
                    .map(|value| value as u8)
                    .collect();
                results.push((key.clone(), BASE64_STANDARD.encode(vector)));
            }
            Ok(results)
        };
        let count = thread::available_parallelism().map_or(1, usize::from);
        thread::scope(|scope| {
            let workers: Vec<_> = (0..count.min(passages.len()))
                .map(|_| scope.spawn(work))
                .collect();
            let mut results = Vec::new();
            for worker in workers {
                let found = worker
                    .join()
                    .map_err(|_| anyhow!("the search model stopped unexpectedly"))?;
                results.extend(found?);
            }
            Ok(results)
        })
    }
}

/// Cuts a text into overlapping passages.
///
/// The cut may fall in the middle of a sentence. Finding the sentences would need rules for each
/// language, and drawings or tables have none.
fn cut(pieces: &[u32]) -> Vec<&[u32]> {
    let mut passages = Vec::new();
    let mut start = 0;
    while pieces.len() - start >= SHORTEST_PASSAGE {
        let end = (start + PASSAGE_LENGTH).min(pieces.len());
        passages.push(&pieces[start..end]);
        if end == pieces.len() {
            break;
        }
        start = end - OVERLAP;
    }
    passages
}

#[cfg(test)]
mod tests {
    use super::{DocumentText, PassageIndexer, cut};
    use crate::document_text::TextPart;
    use std::path::Path;

    /// Nothing may be lost between two passages, and the last one must not be only a repetition.
    #[test]
    fn cuts_long_texts_with_an_overlap() {
        let pieces: Vec<u32> = (0..300).collect();
        let ends: Vec<_> = cut(&pieces)
            .iter()
            .map(|p| (p[0], p[p.len() - 1]))
            .collect();
        assert_eq!(ends, [(0, 119), (100, 219), (200, 299)]);
        assert_eq!(cut(&pieces[..120]).len(), 1);
        // Two pieces are a page number.
        assert!(cut(&pieces[..2]).is_empty());
        assert!(cut(&[]).is_empty());
    }

    /// The second publication must give the same file without the model, and forget the documents
    /// that were removed: their vectors still say something about them.
    #[test]
    fn remembers_only_the_vectors_that_are_used() {
        let folder = tempfile::tempdir().unwrap();
        let memory = folder.path().join("vectors.json");
        let model = Path::new(env!("CARGO_MANIFEST_DIR")).join("../model");
        let document = |file: &str, text: &str| DocumentText {
            file: file.into(),
            parts: vec![TextPart {
                place: Some("1".into()),
                text: text.into(),
            }],
        };
        let both = [
            document("a", "Replace the filter every year."),
            document("b", "The pump stops when the tank is empty."),
        ];

        let mut indexer = PassageIndexer::open(&model, memory.clone()).unwrap();
        let first = indexer.index(&both).unwrap();
        assert_eq!(first.passages.len(), 2);
        assert_eq!(indexer.known.len(), 2);
        indexer.save().unwrap();

        let mut indexer = PassageIndexer::open(&model, memory.clone()).unwrap();
        assert_eq!(indexer.known.len(), 2);
        let second = indexer.index(&both[..1]).unwrap();
        assert_eq!(second.passages, first.passages[..1]);
        indexer.save().unwrap();
        let indexer = PassageIndexer::open(&model, memory).unwrap();
        assert_eq!(indexer.known.len(), 1);
    }
}
