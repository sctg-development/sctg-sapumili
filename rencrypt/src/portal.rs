// Copyright (c) 2025-2026 Ronan LE MEILLAT, SCTG Development
// Licensed under the SCTG Development Non-Commercial License v2.0 (see LICENSE.md).
//! Presentation of the sections, read from `portal.yaml`.
//!
//! The same file also holds the public texts of the site, which the web build reads by
//! itself. Only the sections are handled here, because their titles can be confidential:
//! they must travel in the encrypted manifest and never in the public code of the site.

use crate::file_tree::ManifestNode;
use anyhow::{Context, bail};
use serde::{Deserialize, Serialize};
use std::{collections::BTreeMap, fs, path::Path};

/// Text that is either the same for everyone or given per language.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(untagged)]
pub enum Localized {
    /// One text for all the languages, for example a product name.
    Same(String),
    /// Text by language code: `en`, `fr` or `zh`.
    ByLanguage(BTreeMap<Language, String>),
}

/// Languages of the viewer. A closed list, so that a typing error is reported.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Language {
    /// English, used when the language of the reader is missing.
    En,
    /// French.
    Fr,
    /// Simplified Chinese.
    Zh,
}

/// Presentation of one top-level folder.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
// An unknown key is nearly always a typing error, which would otherwise go unnoticed.
#[serde(deny_unknown_fields)]
pub struct Section {
    /// Name of the folder on the disk.
    pub folder: String,
    /// Title shown instead of the folder name.
    pub title: Option<Localized>,
    /// Sentence shown below the title on the home page.
    pub description: Option<Localized>,
}

/// Part of `portal.yaml` used by this tool. Other keys are checked by the web build.
#[derive(Debug, Default, Deserialize)]
struct PortalFile {
    #[serde(default)]
    sections: Vec<Section>,
}

/// Reads the sections of a `portal.yaml` file, in the order chosen by the author.
///
/// # Errors
///
/// Returns an error naming the file when it is missing or incorrect.
pub fn load_sections(path: &Path) -> anyhow::Result<Vec<Section>> {
    let text =
        fs::read_to_string(path).with_context(|| format!("cannot read {}", path.display()))?;
    parse_sections(&text).with_context(|| format!("invalid portal file {}", path.display()))
}

/// Parses the text of a `portal.yaml` file.
///
/// # Examples
///
/// ```
/// let yaml = "title: My project\nsections:\n  - folder: Plans\n    title: { fr: Dessins }\n";
/// let sections = rencrypt::portal::parse_sections(yaml).unwrap();
/// assert_eq!(sections[0].folder, "Plans");
/// ```
pub fn parse_sections(text: &str) -> anyhow::Result<Vec<Section>> {
    let portal: PortalFile = serde_saphyr::from_str(text)?;
    Ok(portal.sections)
}

/// Adds the titles to the tree and puts the sections in the chosen order.
///
/// Folders absent from `sections` keep their name and come last, in alphabetical order:
/// forgetting one must not hide its documents.
///
/// # Errors
///
/// Returns an error when a section matches no published folder or appears twice. Both
/// come from a typing error or from a renamed folder.
pub fn apply_sections(
    mut tree: Vec<ManifestNode>,
    sections: &[Section],
) -> anyhow::Result<Vec<ManifestNode>> {
    let mut ordered = Vec::with_capacity(tree.len());
    for section in sections {
        let position = tree
            .iter()
            .position(|node| node.node_type == "folder" && node.name == section.folder);
        // Removed from the tree once used, so a second use is not found either.
        let Some(position) = position else {
            bail!(
                "section \"{}\" is listed twice or matches no folder with documents",
                section.folder
            );
        };
        let mut node = tree.remove(position);
        node.title = section.title.clone();
        node.description = section.description.clone();
        ordered.push(node);
    }
    ordered.extend(tree);
    Ok(ordered)
}

#[cfg(test)]
mod tests {
    use super::{Localized, apply_sections, parse_sections};
    use crate::file_tree::{FileKind, SourceFile, build_manifest_tree};
    use std::path::PathBuf;

    /// Tree with the given top-level folders, each holding one document.
    fn tree(folders: &[&str]) -> Vec<crate::file_tree::ManifestNode> {
        let files: Vec<_> = folders
            .iter()
            .map(|folder| SourceFile {
                path: PathBuf::from(folder).join("a.pdf"),
                relative_path: PathBuf::from(folder).join("a.pdf"),
                digest: "abc".to_owned(),
                kind: FileKind::Pdf,
                size: 1,
            })
            .collect();
        build_manifest_tree(&files)
    }

    #[test]
    fn orders_and_names_the_sections() {
        let yaml = "sections:\n  - folder: Plans\n    title: { en: Drawings, fr: Dessins }\n";
        let sections = parse_sections(yaml).unwrap();
        let result = apply_sections(tree(&["Boards", "Plans"]), &sections).unwrap();
        // `Plans` is listed, so it comes before `Boards` despite the alphabet.
        assert_eq!(result[0].name, "Plans");
        assert!(matches!(result[0].title, Some(Localized::ByLanguage(_))));
        // `Boards` was forgotten: it is still published, under its own name.
        assert_eq!(result[1].name, "Boards");
        assert!(result[1].title.is_none());
    }

    #[test]
    fn reports_typing_errors() {
        // Folder that does not exist, then the same folder twice.
        for yaml in [
            "sections: [{ folder: Plan }]",
            "sections: [{ folder: Plans }, { folder: Plans }]",
        ] {
            let sections = parse_sections(yaml).unwrap();
            assert!(apply_sections(tree(&["Plans"]), &sections).is_err());
        }
        // Unknown key, then unknown language.
        assert!(parse_sections("sections: [{ folder: Plans, titel: x }]").is_err());
        assert!(parse_sections("sections: [{ folder: Plans, title: { de: x } }]").is_err());
    }

    /// A portal without sections is valid: the folder names are then used.
    #[test]
    fn sections_are_optional() {
        assert!(parse_sections("title: My project\n").unwrap().is_empty());
    }
}
