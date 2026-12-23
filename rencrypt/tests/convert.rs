// Copyright (c) 2025-2026 Ronan LE MEILLAT, SCTG Development
// Licensed under the SCTG Development Non-Commercial License v2.0 (see LICENSE.md).
//! Tests of the conversion of plans.
//!
//! A small script replaces the real converter, which developers may not have. It has the
//! same options. Windows cannot run it, hence the condition.
#![cfg(unix)]
mod common;

use common::Project;
use predicates::prelude::*;
use std::{fs, os::unix::fs::PermissionsExt, time::SystemTime};

/// Smallest DXF with something drawn.
const DRAWING: &str = "0\nSECTION\n2\nENTITIES\n0\nLINE\n0\nENDSEC\n0\nEOF\n";

/// Project with one plan, and a converter that writes `result` then ends with `status`.
fn project(result: &str, status: u8) -> Project {
    let project = Project::new(
        // The PDF gives a use to the access rule, which must match a published document.
        // Upper case, as often written by Windows programs.
        &[
            ("Plans/pump.DWG", "invented"),
            ("Plans/list.pdf", "invented"),
        ],
        "{ Plans: public }",
        &[],
    );
    // Checks that it receives an existing plan, as the real one would.
    // Arguments: `-y -o <output> <input>`.
    let script = format!(
        "#!/bin/sh\ntest -f \"$4\" && printf '{result}' > \"$3\"\necho reason >&2\nexit {status}\n"
    );
    project.write("converter", &script);
    fs::set_permissions(
        project.root().join("converter"),
        fs::Permissions::from_mode(0o755),
    )
    .unwrap();
    project
}

/// Runs the conversion, as a publisher would do before `encrypt`,
/// with the script of the project.
fn convert(project: &Project) -> assert_cmd::assert::Assert {
    project.run(&[
        "-v",
        "convert-plans",
        "--path=documents",
        "--tool=./converter",
    ])
}

/// The life of a plan: forgotten, converted, corrected, published.
#[test]
fn converts_each_plan_once() {
    let project = project(DRAWING, 0);
    // Before: the publisher learns that the plan will be missing.
    project
        .publish()
        .success()
        .stderr(predicate::str::contains("pump.DWG is not published"));

    convert(&project)
        .success()
        .stdout(predicate::str::contains("check before publishing"));
    let dxf = project.root().join("documents/Plans/pump.dxf");
    assert_eq!(fs::read_to_string(&dxf).unwrap(), DRAWING);

    // A correction made by hand must survive the next run.
    // It is not even a real DXF: the tool must not judge it.
    fs::write(&dxf, "corrected").unwrap();
    convert(&project).success().stdout(predicate::str::contains(
        "0 plan(s) converted, 1 already done",
    ));
    assert_eq!(fs::read_to_string(&dxf).unwrap(), "corrected");
    project
        .publish()
        .success()
        // The corrected plan is there, so nothing is missing any more.
        .stderr(predicate::str::contains("is not published").not());
}

/// The site would otherwise show an old plan without anyone noticing.
#[test]
fn reports_a_plan_changed_since_its_conversion() {
    let project = project(DRAWING, 0);
    // The first conversion is recent, so nothing is reported yet.
    convert(&project).success();
    // An old date for the DXF is simpler than waiting before changing the DWG.
    let dxf = project.root().join("documents/Plans/pump.dxf");
    fs::File::options()
        .write(true)
        .open(&dxf)
        .unwrap()
        .set_modified(SystemTime::UNIX_EPOCH)
        .unwrap();
    convert(&project)
        .success()
        .stderr(predicate::str::contains("newer than its DXF"));
}

/// Each case ends with an existing or a plausible file, never a simple crash.
/// A plan partly converted looks right, which is worse than no plan.
#[test]
fn refuses_a_bad_conversion() {
    // What the converter writes, its exit status, and the expected explanation.
    for (result, status, message) in [
        // The converter reports a failure, even after writing a file.
        (DRAWING, 1, "the converter failed"),
        // Cut in the middle, as when the disk is full.
        ("0\nSECTION\n2\nENTITIES\n0\nLINE\n", 0, "not complete"),
        // Complete, but everything was skipped.
        (
            "0\nSECTION\n2\nENTITIES\n0\nENDSEC\n0\nEOF\n",
            0,
            "no drawing",
        ),
    ] {
        let project = project(result, status);
        // The words of the converter are given too: only they tell the reason.
        convert(&project)
            .failure()
            .stderr(predicate::str::contains(message).and(predicate::str::contains("reason")));
        // Neither a DXF nor a partial file.
        assert_eq!(
            fs::read_dir(project.root().join("documents/Plans"))
                .unwrap()
                .count(),
            2
        );
    }
}

/// The first error met by most people, since the converter is not part of the tool.
#[test]
fn explains_what_to_install() {
    let project = project(DRAWING, 0);
    // The advice also covers those who have a CAD program.
    project
        .run(&["convert-plans", "--path=documents", "--tool=./missing"])
        .failure()
        .stderr(predicate::str::contains("install LibreDWG"));
}
