// Copyright (c) 2025-2026 Ronan LE MEILLAT, SCTG Development
// Licensed under the SCTG Development Non-Commercial License v2.0 (see LICENSE.md).
//! Tests of the manifest format, which is the contract between this tool and the web
//! viewer. A failure here means that published sites could stop working.
use assert_cmd::Command;
use rencrypt::{
    age_crypto::decrypt_bytes, code_index::CodeIndex, keys::load_private_identities,
    manifest::Manifest,
};
use std::fs;

/// The viewer builds its menus from the top-level folders and their languages.
#[test]
fn manifest_mirrors_the_folders_on_disk() {
    let temp = tempfile::tempdir().unwrap();
    let root = temp.path();
    fs::create_dir_all(root.join("manuals/en")).unwrap();
    fs::create_dir_all(root.join("plans/zh/plate")).unwrap();
    fs::write(root.join("manuals/en/guide.pdf"), b"guide").unwrap();
    // A folder below the language checks that the depth is not limited.
    fs::write(root.join("plans/zh/plate/part.dxf"), b"0\nSECTION\n").unwrap();

    generate_keys(root);
    encrypt_keep_manifest(root, &["manuals", "plans"]);

    // Read the file that was written, rather than calling the builder directly: the
    // JSON itself is what the viewer receives.
    let manifest = read_manifest(root);

    // No folder name is special: the order is alphabetical and no level is
    // hidden or renamed.
    // The identifier appears in the address of the section, so it must stay stable.
    assert_eq!(manifest.tree[0].id, "manuals");
    assert_eq!(manifest.tree[0].children[0].lang.as_deref(), Some("en"));
    assert_eq!(manifest.tree[1].name, "plans");
    let chinese = &manifest.tree[1].children[0];
    assert_eq!(chinese.lang.as_deref(), Some("zh"));
    // Ordinary folders keep their name, whatever the level.
    assert_eq!(chinese.children[0].name, "plate");
    // The language is inherited by the files below the language folder.
    assert_eq!(chinese.children[0].children[0].lang.as_deref(), Some("zh"));
}

/// The manifest must lead to index chunks that can be decrypted and understood.
///
/// The chunk is opened with the library itself, following the same steps as the
/// browser: read the mapping, fetch the file, decrypt it, look the symbol up.
#[test]
fn manifest_maps_encrypted_code_index_chunks() {
    let temp = tempfile::tempdir().unwrap();
    let root = temp.path();
    fs::create_dir_all(root.join("src")).unwrap();
    fs::write(
        root.join("src/lib.rs"),
        "pub const LIMIT: usize = 4;\npub struct Pump;\npub fn calibrate_sensor() {}\n",
    )
    .unwrap();

    generate_keys(root);
    encrypt_keep_manifest(root, &["src"]);

    let manifest = read_manifest(root);
    // One chunk per two-letter prefix: `calibrate_sensor`, `LIMIT` and `Pump`.
    assert!(manifest.code_indexes.contains_key("index_ca.json"));
    assert!(manifest.code_indexes.contains_key("index_li.json"));
    assert!(manifest.code_indexes.contains_key("index_pu.json"));

    // Chunks must be opened with the same private key as the documents.
    let identities = load_private_identities(&root.join("keys/private")).unwrap();
    let encrypted_path = root.join(manifest.code_indexes["index_ca.json"].as_str());
    let encrypted_chunk = fs::read(encrypted_path).unwrap();
    let plaintext = decrypt_bytes(&encrypted_chunk, &identities).unwrap();
    let index: CodeIndex = serde_json::from_slice(&plaintext).unwrap();

    // The hash is what the viewer uses to find the file again in the tree, and the
    // line is counted from 1.
    let locations = index.symbols.get("calibrate_sensor").unwrap();
    // The path is relative: the folders of the publisher's computer must not leak.
    assert_eq!(locations[0].original_path, "src/lib.rs");
    assert_eq!(locations[0].file_hash.len(), 64);
    // The viewer jumps to this line: an error of one would show the wrong function.
    assert_eq!(locations[0].line, 3);
}

/// Browsers keep encrypted files by name: a new index must therefore get a new name.
#[test]
fn index_chunks_are_named_after_their_content() {
    let temp = tempfile::tempdir().unwrap();
    let root = temp.path();
    fs::create_dir_all(root.join("src")).unwrap();
    generate_keys(root);

    // Publishes one version of the source and returns the name of the chunk.
    let publish = |source: &str| {
        fs::write(root.join("src/lib.rs"), source).unwrap();
        encrypt_keep_manifest(root, &["src"]);
        read_manifest(root).code_indexes["index_ca.json"].clone()
    };

    let first = publish("fn calibrate() {}\n");
    // Same sources, same name: the copy kept by the browser stays useful.
    assert_eq!(first, publish("fn calibrate() {}\n"));
    // The function moved by one line, so the old index would point to the wrong place.
    assert_ne!(first, publish("\nfn calibrate() {}\n"));
}

/// Debug option: readable chunks are written next to the plaintext manifest.
#[test]
fn keep_plaintext_index_writes_plaintext_index_chunks() {
    let temp = tempfile::tempdir().unwrap();
    let root = temp.path();
    fs::create_dir_all(root.join("src")).unwrap();
    fs::write(
        root.join("src/lib.rs"),
        // Same source as above, to compare the plaintext chunks with the encrypted ones.
        "pub const LIMIT: usize = 4;\npub struct Pump;\npub fn calibrate_sensor() {}\n",
    )
    .unwrap();

    generate_keys(root);

    Command::cargo_bin("rencrypt")
        .unwrap()
        .args([
            "encrypt",
            "--root",
            root.to_str().unwrap(),
            "--path",
            "src",
            "--keys",
            "keys",
            // Both options are given: the chunks are written in the folder of the manifest.
            "--keep-plaintext-manifest",
            "--keep-plaintext-index",
        ])
        .assert()
        .success();

    // The names are readable here, unlike those of the encrypted chunks.
    // Same three chunks as in the previous test, since the source is the same.
    assert!(root.join("public/index_ca.json").exists());
    assert!(root.join("public/index_li.json").exists());
    assert!(root.join("public/index_pu.json").exists());
}

/// Creates one key pair, enough for any test of this file.
fn generate_keys(root: &std::path::Path) {
    Command::cargo_bin("rencrypt")
        .unwrap()
        .args([
            "generate-keys",
            "--keys",
            root.join("keys").to_str().unwrap(),
            "--count",
            "1",
        ])
        .assert()
        .success();
}

/// Encrypts the given folders, keeping the plaintext manifest so that tests can read
/// it without decrypting it first.
fn encrypt_keep_manifest(root: &std::path::Path, paths: &[&str]) {
    // Owned strings, because the number of arguments depends on the test.
    let mut args = vec![
        "encrypt".to_owned(),
        "--root".to_owned(),
        root.to_str().unwrap().to_owned(),
        "--keys".to_owned(),
        "keys".to_owned(),
        "--keep-plaintext-manifest".to_owned(),
    ];
    for path in paths {
        // The option is repeated for each folder, as a user would type it.
        args.push("--path".to_owned());
        args.push((*path).to_owned());
    }

    Command::cargo_bin("rencrypt")
        .unwrap()
        .args(args)
        .assert()
        .success();
}

/// Parses the plaintext manifest with the public type of the library, which also
/// checks that serialization and parsing agree.
fn read_manifest(root: &std::path::Path) -> Manifest {
    // Present only because of `--keep-plaintext-manifest`.
    let json = fs::read(root.join("public/files.json")).unwrap();
    serde_json::from_slice(&json).unwrap()
}
