// Copyright (c) 2025-2026 Ronan LE MEILLAT, SCTG Development
// Licensed under the SCTG Development Non-Commercial License v2.0 (see LICENSE.md).
//! End-to-end tests of the command line.
//!
//! Each test runs the compiled binary in its own temporary folder, as a publication
//! script would. The documents are invented: only the bytes matter here.
use assert_cmd::{Command, assert::Assert};
use predicates::prelude::*;
use std::fs;

/// Runs the tool with the given arguments.
///
/// `cargo_bin` finds the binary built for this test run, not an installed one.
fn rencrypt(args: &[&str]) -> Assert {
    Command::cargo_bin("rencrypt").unwrap().args(args).assert()
}

/// Both halves of each pair must be written, with predictable names, because the
/// other commands look for them by folder and extension.
#[test]
fn generate_keys_command_writes_public_and_private_files() {
    let temp = tempfile::tempdir().unwrap();

    rencrypt(&[
        "-v",
        "generate-keys",
        "--keys",
        temp.path().join("keys").to_str().unwrap(),
        "--count",
        "2",
    ])
    .success()
    // The summary only appears with `-v`; the exact wording may change after it.
    .stdout(predicate::str::contains("generated 2 AGE key pair"));

    // Numbering starts at 1, padded to three digits.
    assert!(temp.path().join("keys/private/user001.key").exists());
    assert!(temp.path().join("keys/public/user001.pub").exists());
    assert!(temp.path().join("keys/private/user002.key").exists());
    assert!(temp.path().join("keys/public/user002.pub").exists());
}

/// The output must reveal nothing: one flat folder, and no plaintext manifest.
///
/// This is the main promise of the tool, so it is checked on real files and not only
/// in unit tests.
#[test]
fn encrypt_command_writes_flat_encrypted_files_and_manifest_age() {
    let temp = tempfile::tempdir().unwrap();
    let root = temp.path();
    fs::create_dir_all(root.join("manuals/en")).unwrap();
    // Not a real PDF: the tool chooses the type from the extension and never
    // looks inside.
    fs::write(root.join("manuals/en/guide.pdf"), b"guide").unwrap();

    rencrypt(&[
        "generate-keys",
        "--keys",
        root.join("keys").to_str().unwrap(),
        "--count",
        "1",
    ])
    .success();

    rencrypt(&[
        "-v",
        "encrypt",
        // The root is always given: tests run in parallel and must not depend on the
        // current folder of the process.
        "--root",
        root.to_str().unwrap(),
        "--path",
        "manuals",
        "--keys",
        "keys",
    ])
    .success()
    // The count proves that the source folder was really scanned.
    .stdout(predicate::str::contains("processed 1 source file"));

    // One source file gives exactly one encrypted file: anything more would be a
    // leftover that nobody can explain later.
    let encrypted_entries = fs::read_dir(root.join("encrypted"))
        .unwrap()
        .collect::<Result<Vec<_>, _>>()
        .unwrap();
    assert_eq!(encrypted_entries.len(), 1);
    assert!(root.join("public/files.json.age").exists());
    // The plaintext manifest would publish every file name.
    assert!(!root.join("public/files.json").exists());
}

/// Full round trip: the original names and folders must come back.
#[test]
fn decrypt_command_restores_manifest_files() {
    let temp = tempfile::tempdir().unwrap();
    let root = temp.path();
    // A subfolder is needed: a flat project would not prove that folders are restored.
    fs::create_dir_all(root.join("manuals/en")).unwrap();
    fs::write(root.join("manuals/en/guide.pdf"), b"guide").unwrap();

    rencrypt(&[
        "generate-keys",
        "--keys",
        root.join("keys").to_str().unwrap(),
        "--count",
        "1",
    ])
    .success()
    // Without `-v`, success is silent, as expected in a script.
    .stdout(predicate::str::is_empty());

    rencrypt(&[
        "encrypt",
        "--root",
        root.to_str().unwrap(),
        "--path",
        "manuals",
        "--keys",
        "keys",
    ])
    .success()
    .stdout(predicate::str::is_empty());

    rencrypt(&[
        "-v",
        "decrypt",
        "--root",
        root.to_str().unwrap(),
        "--keys",
        "keys",
        // Another folder than the source, otherwise the test would read the original.
        "--decrypted-dir",
        "plain",
    ])
    .success()
    // Both numbers must match, otherwise a file listed in the manifest is lost.
    .stdout(predicate::str::contains("decrypted 1 of 1 manifest file"));

    // Compare the content, and not only the presence of the file.
    assert_eq!(
        fs::read(root.join("plain/manuals/en/guide.pdf")).unwrap(),
        b"guide"
    );
}
