// Copyright (c) 2025-2026 Ronan LE MEILLAT, SCTG Development
// Licensed under the SCTG Development Non-Commercial License v2.0 (see LICENSE.md).
//! Conversion of DWG plans to DXF, the only plan format shown by the viewer.
//!
//! The work is done by `dwg2dxf`, from [LibreDWG](https://www.gnu.org/software/libredwg/).
//! It is a separate program that the publisher installs, and never a dependency: its GPL
//! licence would extend to this tool.
//!
//! The DXF is written next to the DWG instead of being published at once, because no
//! converter is perfect: someone must look at the result first.

use anyhow::{Context, bail};
use std::{
    ffi::OsStr,
    fs,
    path::{Path, PathBuf},
    process::Command,
};
use walkdir::WalkDir;

/// Result of a conversion.
#[derive(Debug, Default, PartialEq, Eq)]
pub struct ConvertSummary {
    /// DXF files written, to be checked by a human.
    pub converted: Vec<PathBuf>,
    /// DWG files changed after their DXF, which may thus show an old plan.
    pub outdated: Vec<PathBuf>,
    /// Number of DWG files whose DXF was already there.
    pub kept: usize,
}

/// Returns the DXF next to a DWG, whatever the case of its extension, if there is one.
///
/// Windows programs often write `PLAN.DXF`, which Linux sees as another file.
fn existing_dxf(dwg: &Path) -> Option<PathBuf> {
    ["dxf", "DXF", "Dxf"]
        .into_iter()
        .map(|extension| dwg.with_extension(extension))
        .find(|path| path.exists())
}

/// Lists the DWG files below some folders, in a stable order.
fn dwg_files(root: &Path, paths: &[PathBuf]) -> anyhow::Result<Vec<PathBuf>> {
    let mut files = Vec::new();
    for path in paths {
        // `join` keeps an absolute path as it is.
        let folder = root.join(path);
        // Accepted like in `encrypt`: some projects have no plans.
        if !folder.exists() {
            continue;
        }
        for entry in WalkDir::new(&folder).sort_by_file_name() {
            let entry = entry.with_context(|| format!("cannot walk {}", folder.display()))?;
            let is_dwg = entry
                .path()
                .extension()
                .is_some_and(|extension| extension.eq_ignore_ascii_case("dwg"));
            if is_dwg && entry.file_type().is_file() {
                files.push(entry.into_path());
            }
        }
    }
    // The same folder can be given twice, directly and through its parent.
    files.sort();
    files.dedup();
    Ok(files)
}

/// Lists the DWG files that will be missing from the site, as they have no DXF.
///
/// # Errors
///
/// Returns an error when a folder cannot be read.
pub fn plans_without_dxf(root: &Path, paths: &[PathBuf]) -> anyhow::Result<Vec<PathBuf>> {
    let mut files = dwg_files(root, paths)?;
    files.retain(|dwg| existing_dxf(dwg).is_none());
    Ok(files)
}

/// Converts the DWG files that have no DXF yet.
///
/// An existing DXF is never replaced: it may have been exported by AutoCAD, or corrected
/// by hand. When it is older than the DWG, it is only reported.
///
/// # Errors
///
/// Stops at the first plan that cannot be converted. The previous ones are kept, so that a
/// second run continues from there.
pub fn convert_plans(
    root: &Path,
    paths: &[PathBuf],
    tool: &OsStr,
) -> anyhow::Result<ConvertSummary> {
    let mut summary = ConvertSummary::default();
    for dwg in dwg_files(root, paths)? {
        if let Some(dxf) = existing_dxf(&dwg) {
            // Some file systems have no dates: then nothing can be said.
            let modified = |path: &Path| fs::metadata(path).and_then(|data| data.modified()).ok();
            if modified(&dxf) < modified(&dwg) {
                summary.outdated.push(dwg);
            } else {
                summary.kept += 1;
            }
            continue;
        }
        let dxf = dwg.with_extension("dxf");
        convert(&dwg, &dxf, tool).with_context(|| format!("cannot convert {}", dwg.display()))?;
        summary.converted.push(dxf);
    }
    Ok(summary)
}

/// Converts one plan. Leaves no DXF behind in case of failure.
fn convert(dwg: &Path, dxf: &Path, tool: &OsStr) -> anyhow::Result<()> {
    // Another extension, so that an interrupted conversion is never published.
    let partial = dxf.with_extension("dxf.part");
    // `-y` replaces the partial file of a previous run. The paths are separate arguments,
    // without a shell: a strange file name cannot become a command.
    let output = Command::new(tool)
        .arg("-y")
        .arg("-o")
        .arg(&partial)
        .arg(dwg)
        .output()
        .with_context(|| {
            format!(
                "cannot run {}: install LibreDWG, or export the plan as DXF from your CAD software",
                tool.display()
            )
        })?;

    let result = if output.status.success() {
        check_dxf(&partial)
    } else {
        Err(anyhow::anyhow!("the converter failed"))
    };
    if let Err(error) = result {
        // It may not exist, if the converter failed at once.
        let _ = fs::remove_file(&partial);
        // The last lines tell the reason; the first ones are often only warnings.
        let messages = String::from_utf8_lossy(&output.stderr);
        let lines: Vec<_> = messages.trim().lines().collect();
        return Err(error.context(lines[lines.len().saturating_sub(5)..].join("\n")));
    }
    fs::rename(&partial, dxf).with_context(|| format!("cannot write {}", dxf.display()))
}

/// Refuses a DXF without any drawing, or cut before its end.
///
/// The converter may announce a success after skipping what it did not understand.
fn check_dxf(path: &Path) -> anyhow::Result<()> {
    // Not always UTF-8: old plans use the encoding of their country.
    let content = fs::read(path).context("the converter wrote nothing")?;
    let text = String::from_utf8_lossy(&content);
    // A DXF is a list of pairs: a code on one line, its value on the next one.
    let values: Vec<_> = text.lines().map(str::trim).collect();
    if values.iter().rev().find(|value| !value.is_empty()) != Some(&"EOF") {
        bail!("the DXF is not complete");
    }
    let start = values.windows(2).position(|pair| pair == ["2", "ENTITIES"]);
    // Right after its title, an empty section only contains its end.
    if start.is_none_or(|index| values.get(index + 3) == Some(&"ENDSEC")) {
        bail!("the DXF contains no drawing");
    }
    Ok(())
}
