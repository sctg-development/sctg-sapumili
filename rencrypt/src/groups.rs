// Copyright (c) 2025-2026 Ronan LE MEILLAT, SCTG Development
// Licensed under the SCTG Development Non-Commercial License v2.0 (see LICENSE.md).
//! Keys of the groups, and keyrings that give them to the readers.
//!
//! Documents are encrypted for the key of their group only, not for each reader. A
//! post-quantum key adds about 1.5 kB per reader to a file: a hundred readers would weigh
//! more than most documents.
//!
//! Readers with the same rights share a keyring, a small file encrypted for all of them,
//! which holds the keys of their groups. The browser tries its key on each keyring. One file
//! per set of rights, rather than per group, keeps this short and hides how many groups exist.

use crate::{
    age_crypto::{parse_identity, parse_reader},
    hash::sha256_reader,
    naming::{replace_secret_file, write_secret_file},
};
use age::{pq, secrecy::ExposeSecret};
use anyhow::Context;
use serde::{Deserialize, Serialize};
use std::{
    collections::{BTreeMap, BTreeSet},
    fs,
    io::ErrorKind,
    path::Path,
};

/// Content of a keyring, read by the viewer as JSON.
#[derive(Serialize, Deserialize)]
pub struct Keyring {
    /// Groups that these readers can open.
    pub groups: Vec<KeyringEntry>,
}

/// Access to one group. Its name is not written: readers do not need it.
#[derive(Clone, Serialize, Deserialize)]
pub struct KeyringEntry {
    /// Private key of the group.
    pub key: String,
    /// Published path of the encrypted list of its documents.
    pub list: String,
}

/// Key of a group, as saved by the publisher between two publications.
#[derive(Serialize, Deserialize)]
struct SavedKey {
    key: String,
    /// Digests of the public keys of everyone who received this key.
    readers: BTreeSet<String>,
}

/// Gives the key of a group, and renews it when a reader left.
///
/// A new reader receives the current key, so nothing is encrypted again. Someone who leaves
/// knows this key: only a new one keeps the next documents from them.
///
/// With `dry_run`, nothing is saved.
///
/// # Errors
///
/// Returns an error when the file is unreadable or damaged. It is not replaced, as it could
/// be another file given by mistake.
pub fn load_or_renew(
    folder: &Path,
    group: &str,
    readers: &[String],
    dry_run: bool,
) -> anyhow::Result<pq::Identity> {
    let path = folder.join(format!("{group}.json"));
    // Digests are enough to compare, and much shorter than the keys.
    let readers = readers
        .iter()
        .map(|key| sha256_reader(key.as_bytes()).context("cannot hash a key"))
        .collect::<anyhow::Result<BTreeSet<_>>>()?;
    let saved: Option<SavedKey> = match fs::read(&path) {
        // The error of the parser gives a position and never the content.
        Ok(bytes) => Some(
            serde_json::from_slice(&bytes)
                .with_context(|| format!("{} is not a group key", path.display()))?,
        ),
        Err(error) if error.kind() == ErrorKind::NotFound => None,
        Err(error) => return Err(error).with_context(|| format!("cannot read {}", path.display())),
    };

    let is_new = saved.is_none();
    let (identity, unchanged) = match saved {
        Some(saved) if saved.readers.is_subset(&readers) => {
            let identity = parse_identity(&saved.key)
                .with_context(|| format!("cannot use {}", path.display()))?;
            (identity, saved.readers == readers)
        }
        // First publication, or a reader who left.
        _ => (pq::Identity::generate(), false),
    };
    if !unchanged && !dry_run {
        let saved = SavedKey {
            key: identity.to_string().expose_secret().to_owned(),
            readers,
        };
        let json = serde_json::to_string(&saved).context("cannot serialize a group key")?;
        // Saved before the first document is written: a run stopped halfway goes on with
        // the same key.
        if is_new {
            write_secret_file(&path, &json)?;
        } else {
            replace_secret_file(&path, &json)?;
        }
    }
    Ok(identity)
}

/// Readers who open the same groups.
pub struct Profile {
    /// Names of the groups.
    pub groups: BTreeSet<String>,
    /// Public keys of the readers.
    pub readers: Vec<pq::Recipient>,
}

/// Gathers the readers who have the same rights.
///
/// # Errors
///
/// Returns an error naming the group when a public key is malformed or too old.
pub fn profiles(keys: &BTreeMap<String, Vec<String>>) -> anyhow::Result<Vec<Profile>> {
    // First by key: the same person is often in several groups.
    let mut rights: BTreeMap<&String, BTreeSet<String>> = BTreeMap::new();
    for (group, keys) in keys {
        for key in keys {
            // Here and not below, to know the group where the key was found.
            parse_reader(key).with_context(|| format!("group \"{group}\""))?;
            rights.entry(key).or_default().insert(group.clone());
        }
    }
    let mut profiles: BTreeMap<BTreeSet<String>, Vec<_>> = BTreeMap::new();
    for (key, groups) in rights {
        profiles.entry(groups).or_default().push(parse_reader(key)?);
    }
    Ok(profiles
        .into_iter()
        .map(|(groups, readers)| Profile { groups, readers })
        .collect())
}

#[cfg(test)]
mod tests {
    use super::{load_or_renew, profiles};
    use crate::keys::generate_key_pairs;
    use std::collections::BTreeMap;

    /// The rule that protects the next documents from someone who left.
    #[test]
    fn the_key_changes_only_when_a_reader_leaves() {
        let temp = tempfile::tempdir().unwrap();
        // Any text is accepted here: only the digests are compared.
        let load = |readers: &[&str], dry_run| {
            let readers: Vec<_> = readers.iter().map(ToString::to_string).collect();
            let key = load_or_renew(temp.path(), "staff", &readers, dry_run).unwrap();
            key.to_public().to_string()
        };
        // A dry run must leave no trace.
        load(&["a"], true);
        assert!(!temp.path().join("staff.json").exists());

        let first = load(&["a"], false);
        assert_eq!(first, load(&["a", "b"], false));
        // `b` received the key, even though the first publication did not know them.
        let second = load(&["a"], false);
        assert_ne!(first, second);
        // Same number of readers, but not the same person.
        assert_ne!(second, load(&["b"], false));
        // A damaged file is reported and left as it is.
        std::fs::write(temp.path().join("staff.json"), "{}").unwrap();
        assert!(load_or_renew(temp.path(), "staff", &[], false).is_err());
    }

    #[test]
    fn readers_with_the_same_rights_share_a_keyring() {
        let keys: Vec<_> = generate_key_pairs(1, 3)
            .into_iter()
            .map(|pair| pair.public_key)
            .collect();
        // The last two readers are in both groups, the first one only in `staff`.
        let groups = BTreeMap::from([
            ("staff".to_owned(), keys.clone()),
            ("plans".to_owned(), keys[1..].to_vec()),
        ]);
        let mut sizes: Vec<_> = profiles(&groups)
            .unwrap()
            .iter()
            .map(|profile| (profile.groups.len(), profile.readers.len()))
            .collect();
        sizes.sort_unstable();
        assert_eq!(sizes, [(1, 1), (2, 2)]);
    }
}
