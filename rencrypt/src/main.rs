// Copyright (c) 2025-2026 Ronan LE MEILLAT, SCTG Development
// Licensed under the SCTG Development Non-Commercial License v2.0 (see LICENSE.md).
//! Command line entry point.
//!
//! This file only parses arguments, calls the library and prints summaries. All the
//! logic lives in the library, where it can be tested without starting a process.
use anyhow::Context;
use clap::Parser;
use rencrypt::{
    access,
    cli::{Cli, Command},
    convert, file_tree, keys, manifest,
};

/// Runs the requested command. An error is printed with its causes and gives a
/// non-zero exit code, which stops publication scripts.
fn main() -> anyhow::Result<()> {
    let cli = Cli::parse();
    // The tool is silent by default: scripts only want to hear about failures.
    let message_level = cli.message_level();

    match cli.command {
        Command::GenerateKeys(args) => {
            // Checked here because the name comes from the command line.
            access::check_group_name(&args.group)?;
            let dirs = args.directories();
            let generated = keys::write_key_pairs(&dirs, args.count)?;
            // Only paths and counts are printed, never the keys themselves.
            if message_level.allows_info() {
                // Counts let a script notice at a glance that a folder was forgotten.
                println!(
                    "generated {} AGE key pair(s) in {} and {}",
                    generated.len(),
                    dirs.public.display(),
                    dirs.private.display()
                );
            }
        }
        Command::ConvertPlans(args) => {
            // A separate command, and not a part of `encrypt`: the result needs a human look.
            let summary = convert::convert_plans(&args.root, &args.paths, args.tool.as_os_str())
                .context("conversion of the plans failed")?;
            // Always shown, unlike the other messages: someone must look at these files.
            for path in &summary.converted {
                println!("check before publishing: {}", path.display());
            }
            // Not a failure: dates also change when a project is copied.
            for path in &summary.outdated {
                eprintln!(
                    "warning: {} is newer than its DXF, delete the DXF to convert it again",
                    path.display()
                );
            }
            // Zero converted plans is normal when nothing changed.
            if message_level.allows_info() {
                println!(
                    "{} plan(s) converted, {} already done",
                    summary.converted.len(),
                    summary.kept
                );
            }
        }
        Command::Encrypt(args) => {
            // Only a warning: some projects keep the DWG for themselves.
            // On the error output, to stay visible in a script that hides the rest.
            for path in convert::plans_without_dxf(&args.root, &args.paths)? {
                eprintln!(
                    "warning: {} is not published, see `convert-plans`",
                    path.display()
                );
            }
            // One line for all of them: a folder of source code can hold hundreds.
            let formats = file_tree::unsupported_formats(&args.root, &args.paths)?;
            // Not an error: a project often keeps office files next to the exported PDF.
            if !formats.is_empty() {
                // The count shows whether one file was forgotten or a whole folder.
                let list: Vec<_> = formats
                    .iter()
                    .map(|(format, count)| format!("{format} ({count})"))
                    .collect();
                eprintln!(
                    "warning: files in formats that the site cannot show are not published: {}",
                    list.join(", ")
                );
            }
            // Convert first, so that the library never sees command line types.
            // Same conversion as above.
            let options = args.to_options(message_level);
            let summary = manifest::run_encrypt(&options).context("encryption run failed")?;
            if message_level.allows_info() {
                // Public documents come first: it is the number to check before going online.
                println!("public: {} document(s)", summary.public_files);
                for (group, count) in &summary.group_files {
                    println!("{group}: {count} document(s)");
                }
                println!(
                    // Zero written files means that the site was already up to date, except for the lists.
                    "{} file(s) written, {} old file(s) removed",
                    summary.written_files, summary.removed_files
                );
            }
        }
        // Meant for the publisher: readers use the web viewer.
        Command::Decrypt(args) => {
            let options = args.to_options(message_level);
            let summary = manifest::run_decrypt(&options).context("decryption run failed")?;
            if message_level.allows_info() {
                println!(
                    // The number of groups shows whether the key opens more than expected.
                    "restored {} public and {} encrypted document(s), {} of {} group(s)",
                    summary.public_files,
                    summary.decrypted_files,
                    summary.groups.0,
                    summary.groups.1
                );
            }
        }
    }

    // Reached only when the command succeeded: failures leave through `?`.
    Ok(())
}
