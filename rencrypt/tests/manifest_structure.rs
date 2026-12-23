// Copyright (c) 2025-2026 Ronan LE MEILLAT, SCTG Development
// Licensed under the SCTG Development Non-Commercial License v2.0 (see LICENSE.md).
//! Tests of the published lists, which are the contract between this tool and the web
//! viewer. A failure here means that published sites could stop working.
mod common;

use common::Project;
use rencrypt::code_index::CodeIndex;

/// The viewer builds its menus from the top-level folders and their languages.
#[test]
fn list_mirrors_the_folders_on_disk() {
    let project = Project::new(
        // A folder below the language checks that the depth is not limited.
        &[
            ("manuals/en/guide.pdf", "a"),
            ("plans/zh/plate/part.dxf", "b"),
        ],
        "{ manuals: public, plans: public }",
        &[],
    );
    project.publish().success();
    let list = project.public_list();

    // The identifier appears in the address of the section, so it must stay stable.
    assert_eq!(list.tree[0].id, "manuals");
    let english = &list.tree[0].children[0];
    assert_eq!(english.lang.as_deref(), Some("en"));
    // The viewer knows by the folder of the path that no key is needed.
    let path = english.children[0].path.as_deref().unwrap();
    assert!(
        path.starts_with("open/") && path.ends_with(".bin"),
        "{path}"
    );
    // Ordinary folders keep their name, and files inherit the language.
    let plate = &list.tree[1].children[0].children[0];
    assert_eq!(plate.name, "plate");
    assert_eq!(plate.children[0].lang.as_deref(), Some("zh"));
    // Without groups, the site needs no key: the viewer then hides the sign-in.
    assert!(list.keyrings.is_empty());
}

/// A reader gets two lists, public and private, that the viewer must be able to merge.
#[test]
fn group_list_gives_the_order_of_the_sections() {
    let project = Project::new(
        &[("A/a.pdf", "a"), ("B/b.pdf", "b"), ("C/c.pdf", "c")],
        "{ A: public, B: staff, C: partners }",
        &["staff", "partners"],
    );
    // The titles come after the rules, in the order wanted for the menu.
    project.write(
        "portal.yaml",
        "access: { A: public, B: staff, C: partners }\n\
         sections: [{ folder: C }, { folder: B, title: Boards }, { folder: A }]",
    );
    project.publish().success();

    let list = &project.group_lists("staff")[0];
    let partners = &project.group_lists("partners")[0];
    // `C` belongs to others: even its name must not appear.
    assert_eq!(list.section_order.keys().collect::<Vec<_>>(), ["A", "B"]);
    assert!(list.section_order["B"] < list.section_order["A"]);
    // Someone in both groups gets a single order: `C`, `B`, then `A`.
    assert!(partners.section_order["C"] < list.section_order["B"]);
    assert_eq!(partners.section_order["A"], list.section_order["A"]);
    assert_eq!(list.tree.len(), 1);
    // The title travels in the encrypted list, with its section.
    assert!(list.tree[0].title.is_some());
    // Visitors must not learn that an order with other sections exists.
    assert!(project.public_list().section_order.is_empty());
}

/// The chunk is opened with the same steps as in the browser: read the mapping, fetch the
/// file, decrypt it, look the symbol up.
#[test]
fn list_leads_to_the_symbol_index() {
    let project = Project::new(
        &[(
            "src/lib.rs",
            "pub const LIMIT: usize = 4;\npub struct Pump;\npub fn calibrate_sensor() {}\n",
        )],
        "{ src: staff }",
        &["staff"],
    );
    project.publish().success();
    let list = &project.group_lists("staff")[0];

    // One chunk per two-letter prefix.
    for name in ["index_ca.json", "index_li.json", "index_pu.json"] {
        assert!(list.code_indexes.contains_key(name), "{name}");
    }
    // Encrypted for the same group as the source file.
    let chunk = project
        .open(&list.code_indexes["index_ca.json"], "staff")
        .unwrap();
    // Same type as when writing, which also checks that both directions agree.
    let index: CodeIndex = serde_json::from_slice(&chunk).unwrap();
    let location = &index.symbols["calibrate_sensor"][0];
    // The path is relative: the folders of the publisher's computer must not leak.
    assert_eq!(location.original_path, "src/lib.rs");
    // The viewer jumps to this line, counted from 1.
    assert_eq!(location.line, 3);
    // The viewer finds the file again with this name.
    assert_eq!(
        list.tree[0].children[0].path,
        Some(format!("encrypted/{}.age", location.file_hash))
    );
}

/// Browsers keep files by name: a new index must therefore get a new name.
#[test]
fn index_chunks_are_named_after_their_content() {
    let project = Project::new(&[], "{ src: public }", &[]);
    // Publishes one version of the source and returns the name of the chunk.
    let publish = |source: &str| {
        project.write("documents/src/lib.rs", source);
        project.publish().success();
        project.public_list().code_indexes["index_ca.json"].clone()
    };
    let first = publish("fn calibrate() {}\n");
    // Same sources, same name: the copy kept by the browser stays useful.
    assert_eq!(first, publish("fn calibrate() {}\n"));
    // The function moved by one line, so the old index would point to the wrong place.
    assert_ne!(first, publish("\nfn calibrate() {}\n"));
}

/// The viewer obeys this mark, so a mistake would send documents that must stay here.
#[test]
fn list_tells_which_groups_refuse_the_ai() {
    let project = Project::new(
        &[("A/a.rs", "a"), ("B/b.rs", "b")],
        "{ A: staff, B: partners }",
        &["staff", "partners"],
    );
    // The services are not checked here: the build of the site does it.
    let access = "access: { A: staff, B: partners }\n";
    // Cut before the key, which the second part of the test writes wrongly.
    let ai = "ai: { endpoints: [{ name: x, url: y }], denied_groups";
    project.write("portal.yaml", &format!("{access}{ai}: [partners] }}\n"));
    project.publish().success();
    assert!(project.group_lists("partners")[0].ai_denied);
    assert!(!project.group_lists("staff")[0].ai_denied);
    // Visitors must not learn that such a group exists.
    assert!(!project.visible_text().contains("aiDenied"));

    // Mistakes in the key, then in the name of the group: both would allow everything.
    for mistake in [": [partner] }", "s: [partners] }"] {
        project.write("portal.yaml", &format!("{access}{ai}{mistake}\n"));
        project.publish().failure();
    }
}
