// Copyright (c) 2025-2026 Ronan LE MEILLAT, SCTG Development
// Licensed under the SCTG Development Non-Commercial License v2.0 (see LICENSE.md).
//! End-to-end tests of the access to documents, on real published files.
//!
//! The documents are invented: only the bytes matter here.
mod common;

use common::Project;
use predicates::prelude::*;
use std::fs;

/// Manual for everyone, an internal page for the staff and a plan for the customers.
fn garden() -> Project {
    Project::new(
        &[
            ("Manuals/guide.pdf", "public guide"),
            ("Manuals/internal/repair.pdf", "staff only"),
            ("Plans/secret-pump.dxf", "customer plan"),
            ("Source/pump.rs", "pub fn hidden_function() {}\n"),
        ],
        "{ Manuals: public, Manuals/internal: staff, Plans: customers, Source: staff }",
        &["staff", "customers"],
    )
}

#[test]
fn generate_keys_writes_one_folder_per_group() {
    // No document is needed: only the keys are looked at.
    let project = Project::new(&[], "{}", &["staff"]);
    // Both halves of the pair: the private one belongs to the reader.
    for file in ["private/staff/user001.key", "public/staff/user001.pub"] {
        // The names are predictable, as the publisher sends these files by hand.
        assert!(project.root().join("keys").join(file).exists(), "{file}");
    }
    // Readers already have the first key: replacing it would lock them out.
    let first = project.root().join("keys/private/staff/user001.key");
    let before = fs::read(&first).unwrap();
    project.run(&["generate-keys", "--group=staff"]).success();
    assert_eq!(before, fs::read(&first).unwrap());
    // The new reader gets the next number.
    assert!(first.with_file_name("user002.key").exists());
}

/// The main promise of the tool: without a key, nothing private can be read or guessed.
#[test]
fn a_visitor_only_sees_the_public_part() {
    let project = garden();
    project.publish().success();

    // Read like an indiscreet visitor: every file, whether the site refers to it or not.
    let visible = project.visible_text();
    assert!(visible.contains("public guide"));
    // Contents, names of files and folders, groups and symbols of the source code.
    for private in [
        "staff only",
        "customer plan",
        "repair",
        "internal",
        "secret-pump",
        "Plans",
        "Source",
        "customers",
        "hidden_function",
    ] {
        assert!(!visible.contains(private), "{private} is visible");
    }
}

/// Another group is treated like a visitor, whatever the way used to look.
#[test]
fn a_group_cannot_read_another_one() {
    let project = garden();
    project.publish().success();

    let lists = project.group_lists("customers");
    // The two lists of the site exist, but only one opens.
    assert_eq!(lists.len(), 1);
    // As text, to find a name wherever it could be.
    let json = serde_json::to_string(&lists).unwrap();
    // Proves that the list is really readable, before looking for what it must not hold.
    assert!(json.contains("secret-pump.dxf"));
    for private in ["repair", "internal", "Source", "staff"] {
        assert!(!json.contains(private), "{private} is visible");
    }
    // Trying every file, and not only those of the list: customers open their keyring, their
    // list, their plan and the index of its words, nothing else.
    let opened = project
        .published()
        .iter()
        // Public files open without a key, so they would prove nothing.
        .filter(|path| path.starts_with("encrypted/"))
        .filter(|path| project.open(path, "customers").is_some())
        .count();
    assert_eq!(opened, 4);
}

/// Full round trip: the original names and folders must come back, and no more.
#[test]
fn decrypt_restores_what_a_key_can_open() {
    let project = garden();
    project.publish().success();
    project
        .restore("staff")
        .success()
        .stdout(predicate::str::contains(
            "restored 1 public and 2 encrypted document(s), 1 group(s)",
        ));
    // The first number would be 0 if public files needed a key.
    let plain = project.root().join("plain/Manuals");
    // The two parts of the folder are gathered again.
    assert_eq!(fs::read(plain.join("guide.pdf")).unwrap(), b"public guide");
    assert_eq!(
        fs::read(plain.join("internal/repair.pdf")).unwrap(),
        b"staff only"
    );
    // Documents of the customers are left out, without any error.
    assert!(!project.root().join("plain/Plans").exists());
}

/// A new reader must be able to open everything, and a former one nothing.
#[test]
fn a_change_of_keys_encrypts_the_group_again() {
    let project = garden();
    project.publish().success();
    // Names only: they depend on the content and on the keys.
    let before = project.published();

    // Same documents, but the only key of the staff is replaced by a new one.
    for file in ["private/staff/user001.key", "public/staff/user001.pub"] {
        let path = project.root().join("keys").join(file);
        // Renamed keys are ignored, as if they were deleted.
        fs::rename(&path, path.with_extension("old")).unwrap();
    }
    project.run(&["generate-keys", "--group=staff"]).success();
    project.publish().success();

    let after = project.published();
    // Kept: the public files, the plan of the customers and the index of its words. Lists hold the date of
    // the publication, so they always change.
    let kept: Vec<_> = before
        .intersection(&after)
        .filter(|path| path.starts_with("encrypted/"))
        .collect();
    // The plan and its index. More would mean that old files of the staff remain.
    assert_eq!(kept.len(), 2);
    for path in kept {
        assert!(project.open(path, "customers").is_some(), "{path}");
    }
    // Same number of files: those of the former key are really gone.
    assert_eq!(before.len(), after.len());
    // And the new key really opens the new files.
    project.restore("staff").success();
}

/// Adding someone must be quick, whatever the number of documents.
#[test]
fn a_new_reader_does_not_encrypt_the_documents_again() {
    let project = garden();
    project.publish().success();
    let before = project.published();
    // The first key belongs to the customers: this person now has both rights.
    fs::copy(
        project.root().join("keys/public/customers/user001.pub"),
        project.root().join("keys/public/staff/friend.pub"),
    )
    .unwrap();
    project.publish().success();

    // Lists hold the date and keyrings name the lists, so both change: two of each. All the
    // other private files, and the public ones, are kept.
    let kept = before.intersection(&project.published()).count();
    assert_eq!(kept, before.len() - 4);
    assert_eq!(project.group_lists("customers").len(), 2);
}

/// A key that can be broken one day would weaken the whole group, so nothing is written.
#[test]
fn keys_of_the_old_format_are_refused() {
    let project = garden();
    // Example of the AGE specification.
    let old = "age1zvkyg2lqzraa2lnjvqej32nkuu0ues2s82hzrye869xeexvn73equnujwj";
    // Next to a valid key: one good reader must not hide the problem.
    project.write("keys/public/customers/old.pub", old);
    project
        .publish()
        .failure()
        // The group tells the publisher where to look for the file.
        .stderr(predicate::str::contains("group \"customers\""))
        .stderr(predicate::str::contains("old format"));
    assert!(!project.root().join("public").exists());
}

/// A document that becomes private must disappear from the public part.
#[test]
fn a_document_that_becomes_private_is_withdrawn() {
    let project = garden();
    project.publish().success();
    project.write(
        "portal.yaml",
        "access: { Manuals: staff, Plans: customers, Source: staff }",
    );
    // Files that the tool did not write must survive the cleaning.
    // Next to the lists, where the web site keeps its own files.
    project.write("public/logo.svg", "logo");
    // Even in a folder of the tool.
    project.write("public/encrypted/readme.txt", "mine");
    project.publish().success();

    // Not only absent from the list: the file itself must be gone.
    assert!(!project.visible_text().contains("public guide"));
    assert!(project.root().join("public/logo.svg").exists());
    assert!(project.root().join("public/encrypted/readme.txt").exists());
}

/// Each mistake must stop the tool before it writes anything.
#[test]
fn mistakes_publish_nothing() {
    for (access, message) in [
        // `Plans` and `Source` are forgotten.
        ("{ Manuals: public }", "Plans/secret-pump.dxf"),
        // No key was created for this group.
        (
            "{ Manuals: public, Plans: partners, Source: staff }",
            "group \"partners\" has no reader",
        ),
        // The dangerous mistake: nothing looks wrong.
        // The restriction is misspelled, so the page would be public.
        (
            "{ Manuals: public, Manuals/Internl: staff, Plans: staff, Source: staff }",
            "Manuals/Internl",
        ),
    ] {
        let project = garden();
        project.write("portal.yaml", &format!("access: {access}"));
        project
            .publish()
            .failure()
            // The message must name the culprit, or the author could not correct it.
            .stderr(predicate::str::contains(message));
        // Not even a folder: the checks come before the first writing.
        assert!(!project.root().join("public").exists(), "{access}");
    }
}

/// A document left out must not go unnoticed until a reader looks for it.
#[test]
fn publishing_tells_which_formats_are_left_out() {
    let project = Project::new(
        &[
            ("Manuals/guide.pdf", "a"),
            // Same format, whatever the case of its extension.
            ("Manuals/notes.docx", "b"),
            ("Manuals/old.DOCX", "c"),
            ("Manuals/README", "d"),
            // Written by the system or by Git: nobody expects to see them on the site.
            ("Manuals/.DS_Store", "e"),
            ("Manuals/.git/config", "f"),
        ],
        // No group: the message does not depend on the readers.
        "{ Manuals: public }",
        &[],
    );
    // A single line, sorted, with nothing about the hidden files.
    project
        .publish()
        .success()
        .stderr(predicate::str::contains(
            "not published: .docx (2), no extension (1)\n",
        ))
        // This PDF is not a real one: it is published, but the author must know the limit.
        .stderr(predicate::str::contains(
            "not searchable by its text: Manuals/guide.pdf",
        ));
}

/// A vector tells the subject of a document, so it follows the same rule as the text.
#[test]
fn vectors_are_only_given_to_the_readers_of_the_documents() {
    let project = Project::new(
        &[
            ("Manuals/guide.md", "Clean the glass with a soft cloth."),
            ("Plans/secret.md", "The new pump is twice as fast."),
            // A program has no vector: exact words are better there.
            ("Source/pump.rs", "pub fn hidden_function() {}"),
        ],
        "{ Manuals: public, Plans: customers, Source: staff }",
        &["staff", "customers"],
    );
    // The real model of the project, as nothing smaller exists.
    let model = concat!("--search-model=", env!("CARGO_MANIFEST_DIR"), "/../model");
    project.publish_with(&[model]).success();

    let public = project.public_list().vectors.expect("vectors of the page");
    assert!(public.starts_with("open/"));
    // The plan is found by its readers only. No other key opens this file.
    let private = project.group_lists("customers")[0].vectors.clone().unwrap();
    assert!(project.open(&private, "customers").is_some());
    assert!(project.open(&private, "staff").is_none());
    assert_eq!(project.group_lists("staff")[0].vectors, None);
    // The memory holds the vectors of all the groups: it must stay with the keys.
    assert!(project.root().join("keys/vectors.json").exists());

    // The model is optional, and a site published without it must not promise this search.
    project.publish().success();
    assert_eq!(project.public_list().vectors, None);
}
