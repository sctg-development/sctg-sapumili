// Copyright (c) 2025-2026 Ronan LE MEILLAT, SCTG Development
// Licensed under the SCTG Development Non-Commercial License v2.0 (see LICENSE.md).
//! Names of the encrypted files.
//!
//! A name must be stable, so that an unchanged document is neither encrypted nor
//! downloaded again. It must also reveal nothing: a plain digest of the content would let
//! anyone who already has a document check whether it is on the site. The digest is
//! therefore mixed with a secret that never leaves the computer of the publisher.

use crate::hash::sha256_reader;
use anyhow::{Context, bail};
use hmac::{Hmac, Mac};
use sha2::Sha256;
use std::{
    fs,
    io::{ErrorKind, Write},
    path::Path,
};

/// Length of the secret, in bytes: the output size of SHA-256, as advised for HMAC.
const SECRET_LENGTH: usize = 32;

/// Secret used to compute the names. Losing it is harmless: every file is encrypted again
/// under a new name at the next publication.
#[derive(Clone)]
pub struct NameSecret([u8; SECRET_LENGTH]);

impl NameSecret {
    /// Creates a new random secret.
    ///
    /// # Errors
    ///
    /// Returns an error when the system gives no random number.
    pub fn random() -> anyhow::Result<Self> {
        let mut bytes = [0; SECRET_LENGTH];
        getrandom::fill(&mut bytes).context("cannot get random numbers from the system")?;
        Ok(Self(bytes))
    }

    /// Reads the secret, or creates it at the first publication.
    ///
    /// With `dry_run`, a missing secret is not written: the names shown are then not the
    /// final ones.
    ///
    /// # Errors
    ///
    /// Returns an error when the file is unreadable or damaged. It is not replaced, as it
    /// could be another file given by mistake.
    pub fn load_or_create(path: &Path, dry_run: bool) -> anyhow::Result<Self> {
        match fs::read_to_string(path) {
            Ok(text) => {
                let mut bytes = [0; SECRET_LENGTH];
                hex::decode_to_slice(text.trim(), &mut bytes)
                    .with_context(|| format!("{} is not a name secret", path.display()))?;
                Ok(Self(bytes))
            }
            Err(error) if error.kind() == ErrorKind::NotFound => {
                let secret = Self::random()?;
                if !dry_run {
                    write_secret_file(path, &format!("{}\n", hex::encode(secret.0)))?;
                }
                Ok(secret)
            }
            Err(error) => Err(error).with_context(|| format!("cannot read {}", path.display())),
        }
    }

    /// Prepares the names of one group.
    ///
    /// The public keys that open the files are part of the names. When one of them changes,
    /// all the names change: the files are encrypted again, and the old ones are removed
    /// like any file that is no longer used.
    pub fn for_group(&self, group: &str, keys: &[String]) -> GroupNames {
        let mut keys = keys.to_vec();
        // The order of the key files does not change who can read.
        keys.sort();
        keys.dedup();
        GroupNames {
            secret: self.clone(),
            // Neither a group name nor a key contains a line break: no ambiguity.
            context: format!("{group}\n{}\n", keys.join("\n")),
        }
    }
}

/// Gives the names of the files of one group.
pub struct GroupNames {
    secret: NameSecret,
    context: String,
}

impl GroupNames {
    /// Computes a name from the digest of the original content.
    pub fn name(&self, digest: &str) -> String {
        let mut mac = Hmac::<Sha256>::new_from_slice(&self.secret.0)
            .expect("HMAC accepts keys of any length");
        mac.update(self.context.as_bytes());
        mac.update(digest.as_bytes());
        hex::encode(mac.finalize().into_bytes())
    }

    /// Computes the name of a content that is in memory.
    ///
    /// # Errors
    ///
    /// Reading from memory does not fail, but the shared function is made for files.
    pub fn name_of(&self, content: &[u8]) -> anyhow::Result<String> {
        Ok(self.name(&sha256_reader(content).context("cannot hash content")?))
    }
}

/// Writes a secret in a new file that only its owner can read.
///
/// # Errors
///
/// Returns an error when the file exists. Replacing a key would lock its reader out, with
/// no way to get the old one back.
pub fn write_secret_file(path: &Path, content: &str) -> anyhow::Result<()> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)
            .with_context(|| format!("cannot create {}", parent.display()))?;
    }
    let mut options = fs::OpenOptions::new();
    options.write(true).create_new(true);
    // Set at creation: changing it afterwards would leave a moment open to others.
    #[cfg(unix)]
    std::os::unix::fs::OpenOptionsExt::mode(&mut options, 0o600);
    match options.open(path) {
        Ok(mut file) => file
            .write_all(content.as_bytes())
            .with_context(|| format!("cannot write {}", path.display())),
        Err(error) if error.kind() == ErrorKind::AlreadyExists => {
            bail!("{} already exists and is not replaced", path.display())
        }
        Err(error) => Err(error).with_context(|| format!("cannot create {}", path.display())),
    }
}

/// Replaces a secret file, which stays complete and protected at every moment.
///
/// # Errors
///
/// Returns an error when the folder cannot be written.
pub fn replace_secret_file(path: &Path, content: &str) -> anyhow::Result<()> {
    let temporary = path.with_extension("tmp");
    // Left by a run that was stopped. A missing file is the normal case.
    let _ = fs::remove_file(&temporary);
    write_secret_file(&temporary, content)?;
    fs::rename(&temporary, path).with_context(|| format!("cannot replace {}", path.display()))
}

#[cfg(test)]
mod tests {
    use super::NameSecret;

    #[test]
    fn names_depend_on_the_secret_the_group_and_the_keys() {
        let secret = NameSecret::random().unwrap();
        // Any text is accepted: the names do not depend on the format of the keys.
        let (first, second) = ("key one".to_owned(), "key two".to_owned());
        let both = [first.clone(), second.clone()];
        let name = secret.for_group("staff", &both).name("abc");

        // Same readers in another order: nothing to encrypt again.
        let swapped = [second, first.clone()];
        assert_eq!(name, secret.for_group("staff", &swapped).name("abc"));
        // A reader left, so the documents must be encrypted again.
        assert_ne!(name, secret.for_group("staff", &[first]).name("abc"));
        // Two groups must not show that they share a document.
        assert_ne!(name, secret.for_group("customers", &both).name("abc"));
        // Another project cannot recognize the document either.
        let other = NameSecret::random().unwrap();
        assert_ne!(name, other.for_group("staff", &both).name("abc"));
    }

    #[test]
    fn the_secret_is_created_once_and_protected() {
        let temp = tempfile::tempdir().unwrap();
        let path = temp.path().join("keys/names.secret");
        // A dry run must leave no trace.
        NameSecret::load_or_create(&path, true).unwrap();
        assert!(!path.exists());

        let first = NameSecret::load_or_create(&path, false).unwrap();
        let second = NameSecret::load_or_create(&path, false).unwrap();
        assert_eq!(first.0, second.0);
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let mode = path.metadata().unwrap().permissions().mode();
            assert_eq!(mode & 0o777, 0o600);
        }
        // Another file given by mistake is reported and left as it is.
        std::fs::write(&path, "not a secret").unwrap();
        assert!(NameSecret::load_or_create(&path, false).is_err());
    }
}
