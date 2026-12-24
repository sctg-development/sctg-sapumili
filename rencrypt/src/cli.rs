// Copyright (c) 2025-2026 Ronan LE MEILLAT, SCTG Development
// Licensed under the SCTG Development Non-Commercial License v2.0 (see LICENSE.md).
//! Command line interface definitions.
use crate::output::MessageLevel;
// The structures below only describe the command line. They are converted to
// the option types of the library, which stays usable without a terminal.
use crate::{
    keys::KeyDirectories,
    manifest::{DecryptOptions, EncryptOptions, resolve_under},
};
use clap::{ArgAction, Parser, Subcommand, ValueEnum};
use std::path::PathBuf;

/// Publishes documents for the Sapumili viewer, with one encrypted part per group of readers.
#[derive(Debug, Parser)]
#[command(author, version, about)]
pub struct Cli {
    /// Increase output verbosity: `-v` is INFO, `-vv` is DEBUG, `-vvv` is ALL.
    #[arg(short = 'v', action = ArgAction::Count, global = true)]
    pub verbose_count: u8,
    /// Set output verbosity explicitly.
    #[arg(long = "verbose", value_enum, ignore_case = true, global = true)]
    pub verbose: Option<VerboseValue>,
    /// Command to execute.
    #[command(subcommand)]
    // Kept last so that `--help` lists the global options first.
    pub command: Command,
}

impl Cli {
    /// Returns the selected message level.
    pub fn message_level(&self) -> MessageLevel {
        self.verbose
            .map(VerboseValue::into_level)
            .unwrap_or_else(|| MessageLevel::from_count(self.verbose_count))
    }
}

/// CLI values accepted by `--verbose`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, ValueEnum)]
pub enum VerboseValue {
    /// Print nothing for successful operations.
    Quiet,
    /// Print high-level progress and summaries.
    Info,
    /// Print per-file operations and useful diagnostics.
    Debug,
    /// Print every available detail.
    All,
}

impl VerboseValue {
    /// Converts a CLI verbosity value into a message level.
    pub fn into_level(self) -> MessageLevel {
        match self {
            Self::Quiet => MessageLevel::Quiet,
            Self::Info => MessageLevel::Info,
            Self::Debug => MessageLevel::Debug,
            Self::All => MessageLevel::All,
        }
    }
}

/// Supported commands.
#[derive(Debug, Subcommand)]
pub enum Command {
    /// Generate AGE v1 X25519 key pairs.
    GenerateKeys(GenerateKeysArgs),
    /// Convert DWG plans to DXF, next to the originals, with a program installed apart.
    ConvertPlans(ConvertPlansArgs),
    /// Publish documents: public ones as they are, the others encrypted for their group.
    Encrypt(EncryptArgs),
    /// Restore the documents that some keys can open, to check a publication.
    Decrypt(DecryptArgs),
}

/// Arguments for AGE key generation.
#[derive(Debug, Parser)]
pub struct GenerateKeysArgs {
    /// Shared key root. Creates `<keys>/public` and `<keys>/private`.
    #[arg(long, default_value = "keys")]
    pub keys: PathBuf,
    /// Private key output directory. Overrides `<keys>/private`.
    #[arg(long)]
    pub keys_private: Option<PathBuf>,
    /// Public key output directory. Overrides `<keys>/public`.
    #[arg(long)]
    pub keys_public: Option<PathBuf>,
    /// Group of the readers. Keys are written in a folder of this name.
    #[arg(long)]
    pub group: String,
    /// Number of AGE key pairs to generate.
    #[arg(long, default_value_t = 1)]
    pub count: usize,
}

impl GenerateKeysArgs {
    /// Resolves private and public key directories.
    /// The two specific options override the shared root one by one, so private
    /// keys can live outside the project folder, where they cannot be committed.
    pub fn directories(&self) -> KeyDirectories {
        let from_root = KeyDirectories::from_root(&self.keys);
        KeyDirectories {
            private: self
                .keys_private
                .clone()
                .unwrap_or(from_root.private)
                // One folder per group: `encrypt` finds the readers of a group by its name.
                .join(&self.group),
            public: self
                .keys_public
                .clone()
                .unwrap_or(from_root.public)
                .join(&self.group),
        }
    }
}

/// Arguments for the conversion of plans.
#[derive(Debug, Parser)]
pub struct ConvertPlansArgs {
    /// Project root used to resolve relative paths.
    #[arg(long, default_value = ".")]
    pub root: PathBuf,
    /// Folder to scan. Can be repeated.
    #[arg(long = "path", required = true)]
    pub paths: Vec<PathBuf>,
    /// `dwg2dxf` program of LibreDWG, when it is not in the usual folders.
    #[arg(long, default_value = "dwg2dxf")]
    pub tool: PathBuf,
}

/// Arguments for the encryption workflow.
#[derive(Debug, Parser)]
pub struct EncryptArgs {
    /// Project root used to resolve relative paths.
    #[arg(long, default_value = ".")]
    pub root: PathBuf,
    /// Source path to scan. Can be repeated.
    #[arg(long = "path", required = true)]
    pub paths: Vec<PathBuf>,
    /// Shared key root. Reads `<keys>/public` unless `--keys-public` is set.
    #[arg(long, default_value = "keys")]
    pub keys: PathBuf,
    /// Public key directory, with one folder per group. Overrides `<keys>/public`.
    #[arg(long)]
    pub keys_public: Option<PathBuf>,
    /// Secret mixed into the file names, created if missing. Default: `<keys>/names.secret`.
    /// Keep it with the keys: without it, every file changes at the next publication.
    #[arg(long)]
    pub name_secret: Option<PathBuf>,
    /// Folder of the keys of the groups, created if missing. Default: `<keys>/groups`.
    /// Keep it with the keys: without it, every file is encrypted again.
    #[arg(long)]
    pub group_keys: Option<PathBuf>,
    /// Folder to publish. It receives `files.json`, `open/` and `encrypted/`, and files of
    /// older publications are removed from it.
    #[arg(long, default_value = "public")]
    pub output: PathBuf,
    /// Portal file giving the access rules, and the titles of the sections.
    #[arg(long)]
    pub portal: PathBuf,
    /// Skip the symbol index used by "go to definition", and the index of the search.
    #[arg(long)]
    pub skip_indexing: bool,
    /// Folder of the language model, to also search by meaning: the folder `model` of Sapumili.
    /// The vectors are kept in `<keys>/vectors.json`, which makes the next publications faster.
    #[arg(long)]
    pub search_model: Option<PathBuf>,
    /// Check everything and print the planned work, without writing any file.
    #[arg(long)]
    pub dry_run: bool,
}

impl EncryptArgs {
    /// Converts CLI arguments into workflow options.
    /// Every path becomes absolute here, so that the library does not depend on
    /// the folder from which the command is started.
    pub fn to_options(&self, message_level: MessageLevel) -> EncryptOptions {
        // A missing root is not reported here: the first file access will fail
        // with a message that names the path.
        let root = self
            .root
            .canonicalize()
            .unwrap_or_else(|_| self.root.clone());
        // Encrypting only needs public keys. The private folder is never read.
        let key_dirs = KeyDirectories::from_root(&self.keys);
        let public_keys_dir = self.keys_public.clone().unwrap_or(key_dirs.public);

        // Next to the keys, because both must be kept secret and backed up together.
        let name_secret = self
            .name_secret
            .clone()
            .unwrap_or_else(|| self.keys.join("names.secret"));
        // Same place and same reason.
        let group_keys = self
            .group_keys
            .clone()
            .unwrap_or_else(|| self.keys.join("groups"));

        EncryptOptions {
            // All the paths below are absolute from here on.
            root: root.clone(),
            source_paths: self.paths.clone(),
            public_keys_dir: resolve_under(&root, public_keys_dir),
            name_secret: resolve_under(&root, name_secret),
            group_keys_dir: resolve_under(&root, group_keys),
            // Relative to the root too, like every other path of the command.
            portal: resolve_under(&root, &self.portal),
            output: resolve_under(&root, &self.output),
            skip_indexing: self.skip_indexing,
            search_model: self
                .search_model
                .as_ref()
                .map(|folder| resolve_under(&root, folder)),
            vector_memory: resolve_under(&root, self.keys.join("vectors.json")),
            dry_run: self.dry_run,
            message_level,
        }
    }
}

/// Arguments for the decryption workflow.
#[derive(Debug, Parser)]
pub struct DecryptArgs {
    /// Project root used to resolve relative paths.
    #[arg(long, default_value = ".")]
    pub root: PathBuf,
    /// Shared key root. Reads `<keys>/private` unless `--keys-private` is set.
    #[arg(long, default_value = "keys")]
    pub keys: PathBuf,
    /// Private key directory, normally the one of a group. Overrides `<keys>/private`.
    #[arg(long)]
    pub keys_private: Option<PathBuf>,
    /// Published folder, as written by `encrypt`.
    #[arg(long, default_value = "public")]
    pub input: PathBuf,
    /// Output directory for decrypted plaintext files.
    #[arg(long, default_value = "decrypted")]
    pub decrypted_dir: PathBuf,
}

impl DecryptArgs {
    /// Converts CLI arguments into workflow options.
    /// Same path rules as for encryption, but with the private keys.
    pub fn to_options(&self, message_level: MessageLevel) -> DecryptOptions {
        let root = self
            .root
            .canonicalize()
            .unwrap_or_else(|_| self.root.clone());
        let key_dirs = KeyDirectories::from_root(&self.keys);
        let private_keys_dir = self.keys_private.clone().unwrap_or(key_dirs.private);

        DecryptOptions {
            private_keys_dir: resolve_under(&root, private_keys_dir),
            input: resolve_under(&root, &self.input),
            decrypted_dir: resolve_under(&root, &self.decrypted_dir),
            message_level,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::{Cli, Command};
    use clap::Parser;
    use std::path::PathBuf;

    /// Several source folders must be accepted in a single run.
    #[test]
    fn parses_repeated_paths() {
        let cli = Cli::parse_from([
            "rencrypt",
            "encrypt",
            "--path=./manuals",
            "--path=./plans",
            "--portal=portal.yaml",
            "--keys=my-keys",
        ]);

        // Any other command here would mean that clap matched the wrong name.
        let Command::Encrypt(args) = cli.command else {
            panic!("expected encrypt command");
        };
        assert_eq!(
            args.paths,
            vec![PathBuf::from("./manuals"), PathBuf::from("./plans")]
        );
        assert_eq!(args.keys, PathBuf::from("my-keys"));
    }

    /// `-vv` before the subcommand must work: the option is global.
    #[test]
    fn parses_short_verbosity() {
        // `parse_from` behaves like a real command line, without starting a process.
        let cli = Cli::parse_from([
            "rencrypt",
            "-vv",
            "encrypt",
            "--path=./manuals",
            "--portal=p.yaml",
        ]);

        assert_eq!(cli.message_level(), crate::output::MessageLevel::Debug);
    }

    /// Guards the option name, which publication scripts rely on.
    #[test]
    fn parses_skip_indexing() {
        let cli = Cli::parse_from([
            "rencrypt",
            "encrypt",
            "--path=./manuals",
            "--portal=p.yaml",
            "--skip-indexing",
        ]);

        let Command::Encrypt(args) = cli.command else {
            panic!("expected encrypt command");
        };
        assert!(args.skip_indexing);
    }

    /// The level is accepted in upper case, as printed in the logs.
    #[test]
    fn parses_long_verbosity() {
        let cli = Cli::parse_from([
            "rencrypt",
            "--verbose=ALL",
            "decrypt",
            "--decrypted-dir",
            "plain",
        ]);

        assert_eq!(cli.message_level(), crate::output::MessageLevel::All);
        // The global option must not swallow the subcommand that follows it.
        let Command::Decrypt(args) = cli.command else {
            panic!("expected decrypt command");
        };
        assert_eq!(args.decrypted_dir, PathBuf::from("plain"));
    }

    /// Without specific options, both folders are created below the shared root,
    /// in a folder named after the group.
    #[test]
    fn resolves_generate_key_directories_from_shared_root() {
        let cli = Cli::parse_from([
            "rencrypt",
            "generate-keys",
            "--keys=my-keys",
            "--group=staff",
        ]);

        // The command name is written with a dash on the command line.
        let Command::GenerateKeys(args) = cli.command else {
            panic!("expected generate-keys command");
        };
        let dirs = args.directories();
        assert_eq!(dirs.private, PathBuf::from("my-keys/private/staff"));
        assert_eq!(dirs.public, PathBuf::from("my-keys/public/staff"));
    }
}
