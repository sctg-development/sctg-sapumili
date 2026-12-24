// Copyright (c) 2025-2026 Ronan LE MEILLAT, SCTG Development
// Licensed under the SCTG Development Non-Commercial License v2.0 (see LICENSE.md).
//! Small invented project, published with the compiled tool as a script would do.
// Each test file is a separate program, which does not use every function.
#![allow(dead_code)]

use assert_cmd::{Command, assert::Assert};
use rencrypt::{
    age_crypto::{decrypt_bytes, parse_identity},
    groups::Keyring,
    keys::load_private_identities,
    manifest::Manifest,
};
use std::{collections::BTreeSet, fs, path::Path};
use tempfile::TempDir;

/// Project in its own temporary folder, erased at the end of the test.
pub struct Project {
    folder: TempDir,
}

impl Project {
    /// Creates a project with these files and access rules, and one key per group.
    pub fn new(files: &[(&str, &str)], access: &str, groups: &[&str]) -> Self {
        let project = Self {
            // Removed when this value is dropped, even if the test fails.
            folder: tempfile::tempdir().unwrap(),
        };
        for (path, content) in files {
            project.write(&format!("documents/{path}"), content);
        }
        // The title is not used here, but every real file has one.
        project.write("portal.yaml", &format!("title: Test\naccess: {access}\n"));
        for group in groups {
            // Real keys: a fake encryption would prove nothing about access.
            project.run(&["generate-keys", "--group", group]).success();
        }
        project
    }

    /// Folder of the project.
    pub fn root(&self) -> &Path {
        self.folder.path()
    }

    /// Writes a file of the project, with its parent folders.
    pub fn write(&self, path: &str, content: &str) {
        let path = self.root().join(path);
        // Tests give nested paths without preparing the folders.
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(path, content).unwrap();
    }

    /// Runs the tool from the folder of the project, with the default folders.
    pub fn run(&self, args: &[&str]) -> Assert {
        Command::cargo_bin("rencrypt")
            .unwrap()
            // Only for the child process: tests run in parallel and share the current folder.
            .current_dir(self.root())
            .args(args)
            .assert()
    }

    /// Publishes the documents.
    pub fn publish(&self) -> Assert {
        self.publish_with(&[])
    }

    /// Publishes the documents with more options.
    pub fn publish_with(&self, options: &[&str]) -> Assert {
        // The root is the folder of the documents, so the other paths go up one level.
        let usual = [
            // The summary is needed by some tests.
            "-v",
            "encrypt",
            "--root=documents",
            "--path=.",
            "--keys=../keys",
            "--portal=../portal.yaml",
            "--output=../public",
        ];
        self.run(&[&usual, options].concat())
    }

    /// Restores in `plain/` what the key of a group can open.
    pub fn restore(&self, group: &str) -> Assert {
        // One group at a time: a reader never has the keys of all the others.
        let keys = format!("--keys-private=keys/private/{group}");
        self.run(&["-v", "decrypt", &keys, "--decrypted-dir=plain"])
    }

    /// Reads the public list, as any visitor can.
    pub fn public_list(&self) -> Manifest {
        serde_json::from_slice(&fs::read(self.root().join("public/files.json")).unwrap()).unwrap()
    }

    /// Reads the keyrings that the key of a reader opens.
    pub fn keyrings(&self, group: &str) -> Vec<Keyring> {
        let keys = load_private_identities(&self.root().join("keys/private").join(group)).unwrap();
        self.public_list()
            .keyrings
            .iter()
            // Keyrings of other readers are skipped, as the browser does.
            .filter_map(|path| decrypt_bytes(&self.read(path), &keys).ok())
            // What opens must be readable: anything else is a bug of the tool.
            .map(|json| serde_json::from_slice(&json).unwrap())
            .collect()
    }

    /// Reads the lists that the key of a reader opens.
    pub fn group_lists(&self, group: &str) -> Vec<Manifest> {
        self.keyrings(group)
            .iter()
            // One key opens one keyring, which can hold several groups.
            .flat_map(|keyring| &keyring.groups)
            .map(|entry| self.open(&entry.list, group).unwrap())
            // A list that opens must also be readable.
            .map(|json| serde_json::from_slice(&json).unwrap())
            .collect()
    }

    /// Reads a published file as it is.
    fn read(&self, path: &str) -> Vec<u8> {
        fs::read(self.root().join("public").join(path)).unwrap()
    }

    /// Opens a published file with everything that a reader knows, or gives `None`.
    pub fn open(&self, path: &str, group: &str) -> Option<Vec<u8>> {
        let own = self.root().join("keys/private").join(group);
        // Their own key, then all those that it gives: a reader could try them everywhere.
        let mut keys = load_private_identities(&own).unwrap();
        for entry in self.keyrings(group).iter().flat_map(|ring| &ring.groups) {
            // The same text as the browser receives.
            keys.push(parse_identity(&entry.key).unwrap());
        }
        decrypt_bytes(&self.read(path), &keys).ok()
    }

    /// Paths of all the published files, relative to the output folder.
    pub fn published(&self) -> BTreeSet<String> {
        let public = self.root().join("public");
        // These folders are flat: there is nothing deeper to look for.
        ["", "open", "encrypted"]
            .iter()
            // A site can have no public or no private part: the folder is then missing.
            .filter_map(|folder| Some((folder, fs::read_dir(public.join(folder)).ok()?)))
            .flat_map(|(folder, entries)| {
                entries.filter_map(move |entry| {
                    let entry = entry.unwrap();
                    let name = entry.file_name().into_string().unwrap();
                    // The list of the root also holds the two folders.
                    let is_file = entry.file_type().unwrap().is_file();
                    is_file.then(|| format!("{folder}/{name}"))
                })
            })
            .collect()
    }

    /// Everything that a visitor without a key can read: names and contents.
    pub fn visible_text(&self) -> String {
        self.published()
            .iter()
            .map(|path| {
                let bytes = fs::read(
                    self.root()
                        .join("public")
                        .join(path.trim_start_matches('/')),
                );
                // Encrypted bytes become unreadable text, in which no name can be found.
                format!("{path}\n{}\n", String::from_utf8_lossy(&bytes.unwrap()))
            })
            .collect()
    }
}
