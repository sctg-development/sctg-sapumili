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
    keys, manifest,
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
        Command::Encrypt(args) => {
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
