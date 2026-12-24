// Copyright (c) 2025-2026 Ronan LE MEILLAT, SCTG Development
// Licensed under the SCTG Development Non-Commercial License v2.0 (see LICENSE.md).
//! Pure Rust AGE key generation and file tree encryption.
//!
//! Each group of readers gets its own encrypted files and its own encrypted list of
//! documents. Names of files reveal nothing without a key. Public documents are published
//! as they are.

pub mod access;
pub mod age_crypto;
pub mod cli;
pub mod code_index;
pub mod convert;
pub mod document_text;
pub mod file_tree;
pub mod groups;
pub mod hash;
pub mod keys;
pub mod manifest;
pub mod naming;
pub mod output;
pub mod passages;
pub mod portal;
pub mod search_index;
pub mod search_model;

pub use cli::{Cli, Command};
