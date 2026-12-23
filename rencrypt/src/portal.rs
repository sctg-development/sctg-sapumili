// Copyright (c) 2025-2026 Ronan LE MEILLAT, SCTG Development
// Licensed under the SCTG Development Non-Commercial License v2.0 (see LICENSE.md).
//! Presentation of the sections and access rules, read from `portal.yaml`.
//!
//! The same file also holds the public texts of the site, which the web build reads by
//! itself. Only the sections and the access rules are handled here. They can be confidential:
//! titles must travel in the encrypted manifest and never in the public code of the site.

use crate::file_tree::ManifestNode;
use anyhow::{Context, bail};
use serde::{Deserialize, Serialize, de::IgnoredAny};
use std::{
    collections::{BTreeMap, BTreeSet},
    fs,
    path::Path,
};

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

/// Rules about the AI assistant of the viewer.
///
/// Unknown keys are refused: a typing error in `denied_groups` would silently allow the
/// documents of a group to be sent to an AI service.
#[derive(Debug, Default, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Ai {
    /// Services offered to the readers. Only the build of the site uses them.
    #[serde(default)]
    pub endpoints: IgnoredAny,
    /// Groups whose documents must not be sent to an AI service.
    #[serde(default)]
    pub denied_groups: BTreeSet<String>,
}

/// Part of `portal.yaml` used by this tool. Other keys are checked by the web build.
#[derive(Debug, Default, Deserialize)]
pub struct Portal {
    /// Titles and order of the sections.
    #[serde(default)]
    pub sections: Vec<Section>,
    /// Folder or file, relative to the root, then `public` or the name of a group.
    #[serde(default)]
    pub access: BTreeMap<String, String>,
    /// AI assistant. Absent from most sites, which then have none.
    #[serde(default)]
    pub ai: Ai,
}

/// Reads a `portal.yaml` file.
///
/// # Errors
///
/// Returns an error naming the file when it is missing or incorrect.
pub fn load_portal(path: &Path) -> anyhow::Result<Portal> {
    let text =
        fs::read_to_string(path).with_context(|| format!("cannot read {}", path.display()))?;
    parse_portal(&text).with_context(|| format!("invalid portal file {}", path.display()))
}

/// Parses the text of a `portal.yaml` file.
///
/// # Examples
///
/// ```
/// let yaml = "title: My project\nsections:\n  - folder: Plans\n    title: { fr: Dessins }\n";
/// let portal = rencrypt::portal::parse_portal(yaml).unwrap();
/// assert_eq!(portal.sections[0].folder, "Plans");
/// ```
///
/// # Errors
///
/// Returns an error for a wrong syntax, an unknown key in a section, or a key given twice.
pub fn parse_portal(text: &str) -> anyhow::Result<Portal> {
    Ok(serde_saphyr::from_str(text)?)
}

/// Checks that the groups without AI are groups of this site.
///
/// # Errors
///
/// Returns an error for a group that has no document, which is nearly always a typing error.
pub fn check_denied_groups<'a>(
    denied: &BTreeSet<String>,
    groups: impl Iterator<Item = &'a String>,
) -> anyhow::Result<()> {
    let known: BTreeSet<_> = groups.collect();
    if let Some(group) = denied.iter().find(|group| !known.contains(group)) {
        bail!("\"{group}\" in ai.denied_groups is not a group with documents");
    }
    Ok(())
}

/// Checks the sections against the folders of all the audiences together.
///
/// # Errors
///
/// Returns an error when a section matches no published folder or appears twice. Both
/// come from a typing error or from a renamed folder.
pub fn check_sections<'a>(
    nodes: impl Iterator<Item = &'a ManifestNode>,
    sections: &[Section],
) -> anyhow::Result<()> {
    let mut folders: BTreeSet<&str> = nodes
        .filter(|node| node.node_type == "folder")
        .map(|node| node.name.as_str())
        .collect();
    for section in sections {
        // Removed once used, so a second use is not found either.
        if !folders.remove(section.folder.as_str()) {
            bail!(
                "section \"{}\" is listed twice or matches no folder with documents",
                section.folder
            );
        }
    }
    Ok(())
}

/// Adds the titles to the tree of one audience and puts its sections in the chosen order.
///
/// Folders absent from `sections` keep their name and come last, in alphabetical order:
/// forgetting one must not hide its documents. A section without any document for this
/// audience is left out: its title must not be revealed.
pub fn apply_sections(mut tree: Vec<ManifestNode>, sections: &[Section]) -> Vec<ManifestNode> {
    let mut ordered = Vec::with_capacity(tree.len());
    for section in sections {
        let position = tree
            .iter()
            .position(|node| node.node_type == "folder" && node.name == section.folder);
        if let Some(position) = position {
            let mut node = tree.remove(position);
            node.title = section.title.clone();
            node.description = section.description.clone();
            ordered.push(node);
        }
    }
    ordered.extend(tree);
    ordered
}

#[cfg(test)]
mod tests {
    use super::{Localized, apply_sections, check_sections, parse_portal};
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
        let sections = parse_portal(yaml).unwrap().sections;
        let result = apply_sections(tree(&["Boards", "Plans"]), &sections);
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
            let sections = parse_portal(yaml).unwrap().sections;
            assert!(check_sections(tree(&["Plans"]).iter(), &sections).is_err());
        }
        // Unknown key, then unknown language.
        assert!(parse_portal("sections: [{ folder: Plans, titel: x }]").is_err());
        assert!(parse_portal("sections: [{ folder: Plans, title: { de: x } }]").is_err());
        // The same folder with two rules: keeping either one could publish documents.
        assert!(parse_portal("access: { Plans: staff, Plans: public }").is_err());
    }

    /// A portal without sections is valid: the folder names are then used.
    #[test]
    fn sections_are_optional() {
        assert!(
            parse_portal("title: My project\n")
                .unwrap()
                .sections
                .is_empty()
        );
    }
}
