// Copyright (c) 2025-2026 Ronan LE MEILLAT, SCTG Development
// Licensed under the SCTG Development Non-Commercial License v2.0 (see LICENSE.md).
//! Who can read each document, according to the `access` part of `portal.yaml`.
//!
//! Everything here refuses rather than guesses. A document that is published by mistake
//! cannot be taken back, whereas a publication that stops only costs a minute.

use crate::file_tree::{SourceFile, normalized_path};
use anyhow::bail;
use std::collections::{BTreeMap, BTreeSet};

/// Word of `portal.yaml` for the documents that need no key.
const PUBLIC: &str = "public";

/// Number of files named in an error: enough to find the folder, short enough to read.
const LISTED_FILES: usize = 10;

/// Readers of a document.
#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord)]
pub enum Audience {
    /// Everyone, without any key.
    Public,
    /// The holders of a key of this group.
    Group(String),
}

impl Audience {
    /// Reads the value written in `portal.yaml`.
    ///
    /// # Errors
    ///
    /// Returns an error when the name could not be the name of a key folder.
    pub fn parse(name: &str) -> anyhow::Result<Self> {
        if name == PUBLIC {
            return Ok(Self::Public);
        }
        check_group_name(name)?;
        Ok(Self::Group(name.to_owned()))
    }
}

/// Checks the name of a group.
///
/// It is also the name of a folder. Only simple characters are accepted, so that a name
/// such as `../other` cannot lead to the keys of another project. Capital letters are
/// refused because `Staff` and `staff` are the same folder on some systems only.
///
/// # Errors
///
/// Returns an error for the reserved word `public` and for any other character.
pub fn check_group_name(name: &str) -> anyhow::Result<()> {
    let simple = |c: char| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-' || c == '_';
    if name.is_empty() || name == PUBLIC || !name.chars().all(simple) {
        bail!(
            "\"{name}\" is not a group name: use small letters, digits, '-' and '_', but not \"public\""
        );
    }
    Ok(())
}

/// Splits the documents by audience. The closest rule wins, whatever the order.
///
/// # Examples
///
/// `Manuals: public` with `Manuals/internal: staff` publishes the manuals, except for
/// those of the `internal` folder.
///
/// # Errors
///
/// Returns an error when a document has no rule, or when a rule matches no document. The
/// second case matters as much as the first: a restriction with a typing error would
/// otherwise be ignored, and its documents published under the rule of the parent folder.
pub fn classify(
    files: Vec<SourceFile>,
    rules: &BTreeMap<String, String>,
) -> anyhow::Result<BTreeMap<Audience, Vec<SourceFile>>> {
    let mut parsed = BTreeMap::new();
    for (path, name) in rules {
        let place = path.trim_end_matches('/');
        // `Docs` and `Docs/` are the same folder: neither rule can be preferred.
        if parsed.insert(place, Audience::parse(name)?).is_some() {
            bail!("the folder \"{place}\" has two access rules");
        }
    }
    let rules = parsed;
    let mut used = BTreeSet::new();
    let mut unclassified = Vec::new();
    let mut audiences: BTreeMap<Audience, Vec<SourceFile>> = BTreeMap::new();

    for file in files {
        let path = normalized_path(&file.relative_path);
        let mut closest = None;
        // From the file itself up to its top-level folder. Whole folder names are compared,
        // so that a rule on `Plan` never applies to `Plans`.
        let mut current = Some(path.as_str());
        while let Some(place) = current {
            if let Some((rule, audience)) = rules.get_key_value(place) {
                // A rule hidden by a closer one is still correct, so it counts as used.
                used.insert(*rule);
                closest = closest.or(Some(audience));
            }
            current = place.rsplit_once('/').map(|(parent, _)| parent);
        }
        match closest {
            Some(audience) => audiences.entry(audience.clone()).or_default().push(file),
            None => unclassified.push(path),
        }
    }

    if !unclassified.is_empty() {
        bail!(
            "{} file(s) have no rule in the access part of the portal file, starting with:\n  {}",
            unclassified.len(),
            unclassified[..unclassified.len().min(LISTED_FILES)].join("\n  ")
        );
    }
    if let Some(rule) = rules.keys().find(|rule| !used.contains(*rule)) {
        bail!("the access rule \"{rule}\" matches no document: check its spelling");
    }
    Ok(audiences)
}

#[cfg(test)]
mod tests {
    use super::{Audience, classify};
    use crate::file_tree::{FileKind, SourceFile};
    use std::{collections::BTreeMap, path::PathBuf};

    /// Classifies files that exist only by their paths.
    fn run(
        paths: &[&str],
        rules: &[(&str, &str)],
    ) -> anyhow::Result<BTreeMap<Audience, Vec<String>>> {
        let files = paths
            .iter()
            .map(|path| SourceFile {
                path: PathBuf::from(path),
                relative_path: PathBuf::from(path),
                digest: String::new(),
                kind: FileKind::Pdf,
                size: 1,
            })
            .collect();
        let rules = rules
            .iter()
            .map(|(path, name)| ((*path).to_owned(), (*name).to_owned()))
            .collect();
        // Paths are easier to compare than complete files.
        Ok(classify(files, &rules)?
            .into_iter()
            .map(|(audience, files)| {
                let paths = files.iter().map(|f| f.relative_path.display().to_string());
                (audience, paths.collect())
            })
            .collect())
    }

    #[test]
    fn the_closest_rule_wins() {
        let result = run(
            &["Docs/a.pdf", "Docs/internal/b.pdf", "Docs/internal/c.pdf"],
            &[
                ("Docs", "public"),
                // The final slash is a habit of many people.
                ("Docs/internal/", "staff"),
                // A single file can also have its own rule.
                ("Docs/internal/c.pdf", "customers"),
            ],
        )
        .unwrap();
        assert_eq!(result[&Audience::Public], ["Docs/a.pdf"]);
        let group = |name: &str| Audience::Group(name.to_owned());
        assert_eq!(result[&group("staff")], ["Docs/internal/b.pdf"]);
        assert_eq!(result[&group("customers")], ["Docs/internal/c.pdf"]);
    }

    #[test]
    fn a_document_without_rule_stops_everything() {
        // `Plan` must not match `Plans`, although it is the beginning of its name.
        let error = run(&["Plan/a.pdf", "Plans/b.pdf"], &[("Plan", "public")]).unwrap_err();
        assert!(error.to_string().contains("Plans/b.pdf"));
    }

    /// Without this check, the restricted folder would become public.
    #[test]
    fn a_misspelled_restriction_stops_everything() {
        let rules = [("Docs", "public"), ("Docs/internl", "staff")];
        let error = run(&["Docs/internal/b.pdf"], &rules).unwrap_err();
        assert!(error.to_string().contains("Docs/internl"));
    }

    #[test]
    fn two_rules_for_one_folder_stop_everything() {
        let rules = [("Docs", "staff"), ("Docs/", "public")];
        assert!(run(&["Docs/a.pdf"], &rules).is_err());
    }

    #[test]
    fn group_names_cannot_leave_the_key_folder() {
        for name in ["../staff", "Staff", "", "a b", "Public"] {
            assert!(Audience::parse(name).is_err(), "{name} must be refused");
        }
    }
}
