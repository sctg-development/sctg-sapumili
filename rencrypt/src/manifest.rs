// Copyright (c) 2025-2026 Ronan LE MEILLAT, SCTG Development
// Licensed under the SCTG Development Non-Commercial License v2.0 (see LICENSE.md).
//! Publication of the documents, and its reverse for verification.
//!
//! The output folder is ready to be served:
//!
//! ```text
//! files.json          public list, and names of the keyrings
//! open/<name>.bin     public documents
//! encrypted/<name>.age  keyrings, then documents and lists of the groups
//! ```

// This module orders the steps; each step itself lives in its own module.
use crate::{
    access::{Audience, classify},
    age_crypto::{decrypt_bytes, encrypt_bytes, is_wrong_key, parse_identity},
    code_index::{build_code_index, chunk_code_index},
    file_tree::{ManifestNode, SourceFile, build_manifest_tree, discover_source_files},
    groups::{self, Keyring, KeyringEntry, Profile},
    hash::sha256_reader,
    keys,
    naming::{GroupNames, NameSecret},
    output::MessageLevel,
    passages::PassageIndexer,
    portal::{Section, apply_sections, check_denied_groups, check_sections, load_portal},
    search_index::{build_search_index, compress_json},
};
use age::{pq, secrecy::ExposeSecret};
use anyhow::{Context, bail};
use serde::{Deserialize, Serialize};
use std::{
    collections::{BTreeMap, BTreeSet},
    fs,
    path::{Component, Path, PathBuf},
};
use time::{OffsetDateTime, format_description::well_known::Rfc3339};

/// Entry point of a published site.
const PUBLIC_LIST: &str = "files.json";
/// Entry point written by the versions before 0.6. It is removed: it lists the names of
/// documents for keys that may have been withdrawn since.
const OLD_LIST: &str = "files.json.age";
/// Folder and extension of the public documents. The extension is neutral on purpose: a
/// published `.html` document would otherwise run as a page of the site.
const OPEN: (&str, &str) = ("open", "bin");
/// Folder and extension of the encrypted files.
const ENCRYPTED: (&str, &str) = ("encrypted", "age");

/// List of the documents of one audience, read by the viewer as JSON.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Manifest {
    /// Version of the format. To be increased when an older viewer could misread it.
    pub version: u8,
    /// UTC generation timestamp in RFC3339 format, only displayed.
    pub generated: String,
    /// Files of this audience only, with their original names and folders.
    pub tree: Vec<ManifestNode>,
    /// Location of each chunk of the symbol index, by virtual name.
    #[serde(skip_serializing_if = "BTreeMap::is_empty", default)]
    pub code_indexes: BTreeMap<String, String>,
    /// Location of the index of the words, see [`crate::search_index`].
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub search: Option<String>,
    /// Location of the vectors of the passages, see [`crate::passages`].
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub vectors: Option<String>,
    /// Keyrings, see [`crate::groups`]. Only in the public list. Their names say nothing
    /// about the readers: a browser finds its own by trying to open each of them.
    #[serde(skip_serializing_if = "Vec::is_empty", default)]
    pub keyrings: Vec<String>,
    /// Rank of the public sections and of those of this group, by folder name, to merge
    /// the lists. Only in the encrypted lists. See [`draw_ranks`].
    #[serde(skip_serializing_if = "BTreeMap::is_empty", default)]
    pub section_order: BTreeMap<String, u32>,
    /// True when the viewer must not offer to send these documents to an AI service.
    /// Only in the encrypted lists: it would say something about the group.
    #[serde(skip_serializing_if = "std::ops::Not::not", default)]
    pub ai_denied: bool,
}

impl Manifest {
    /// Builds a list with the current UTC timestamp and without optional parts.
    ///
    /// # Errors
    ///
    /// Returns an error when the date of the computer cannot be written.
    pub fn new(tree: Vec<ManifestNode>) -> anyhow::Result<Self> {
        Ok(Self {
            version: 3,
            generated: OffsetDateTime::now_utc()
                .format(&Rfc3339)
                .context("cannot format UTC timestamp")?,
            tree,
            code_indexes: BTreeMap::new(),
            search: None,
            vectors: None,
            keyrings: Vec::new(),
            section_order: BTreeMap::new(),
            ai_denied: false,
        })
    }
}

/// Options for an encryption run.
#[derive(Debug, Clone)]
pub struct EncryptOptions {
    /// Project root used to resolve relative paths.
    pub root: PathBuf,
    /// Repeated source paths to scan.
    pub source_paths: Vec<PathBuf>,
    /// Directory with one folder of public keys per group.
    pub public_keys_dir: PathBuf,
    /// File holding the secret of the names, created when missing.
    pub name_secret: PathBuf,
    /// Folder holding the keys of the groups, created when missing.
    pub group_keys_dir: PathBuf,
    /// `portal.yaml` file, with the access rules and the titles of the sections.
    pub portal: PathBuf,
    /// Folder to publish.
    pub output: PathBuf,
    /// Skips the symbol index used by "go to definition", and the index of the words.
    pub skip_indexing: bool,
    /// Folder of the model of the search by meaning. Without it, only words are searched.
    pub search_model: Option<PathBuf>,
    /// File keeping the vectors from one publication to the next.
    pub vector_memory: PathBuf,
    /// Checks everything and prints the work, without writing any file.
    pub dry_run: bool,
    /// Controls successful command output.
    pub message_level: MessageLevel,
}

/// Summary returned by an encryption run.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct EncryptSummary {
    /// Number of public documents.
    pub public_files: usize,
    /// Number of documents of each group.
    pub group_files: BTreeMap<String, usize>,
    /// Number of files written by this run. Unchanged ones are kept.
    pub written_files: usize,
    /// Number of files of older publications that were removed.
    pub removed_files: usize,
}

/// Options for a decryption run.
#[derive(Debug, Clone)]
pub struct DecryptOptions {
    /// Directory containing private AGE key files.
    pub private_keys_dir: PathBuf,
    /// Published folder.
    pub input: PathBuf,
    /// Directory where plaintext files are restored.
    pub decrypted_dir: PathBuf,
    /// Controls successful command output.
    pub message_level: MessageLevel,
}

/// Summary returned by a decryption run.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DecryptSummary {
    /// Number of public files restored.
    pub public_files: usize,
    /// Number of files restored with the keys.
    pub decrypted_files: usize,
    /// Number of groups that the keys open. The site does not say how many exist.
    pub groups: usize,
}

/// Publishes the documents.
///
/// The public list is written last, once all the files that it names exist. Files of older
/// publications are only removed after that, so a run stopped halfway leaves a site that
/// still works.
///
/// # Errors
///
/// Returns an error, before writing anything, when a document has no access rule, when a
/// group has no key or a too old one, or when a section is misspelled.
pub fn run_encrypt(options: &EncryptOptions) -> anyhow::Result<EncryptSummary> {
    if options.source_paths.is_empty() {
        bail!("at least one --path value is required");
    }

    let portal = load_portal(&options.portal)?;
    let files = discover_source_files(&options.root, &options.source_paths)?;
    let mut audiences = classify(files, &portal.access)?;
    let public = audiences.remove(&Audience::Public).unwrap_or_default();
    keys::check_layout(&options.public_keys_dir)?;
    // All the keys are read before the first file is written, to fail early.
    let mut groups = Vec::new();
    let mut readers = BTreeMap::new();
    for (audience, files) in audiences {
        if let Audience::Group(name) = audience {
            let keys = keys::load_public_keys(&options.public_keys_dir.join(&name))
                .with_context(|| format!("group \"{name}\" has no reader"))?;
            readers.insert(name.clone(), keys);
            groups.push((name, files));
        }
    }
    // Checks every key too, before anything is written.
    let profiles = groups::profiles(&readers)?;

    let public_tree = build_manifest_tree(&public);
    let group_trees: Vec<_> = groups
        .iter()
        .map(|(_, files)| build_manifest_tree(files))
        .collect();
    let trees = std::iter::once(&public_tree).chain(&group_trees);
    check_sections(trees.flatten(), &portal.sections)?;

    check_denied_groups(
        &portal.ai.denied_groups,
        groups.iter().map(|(name, ..)| name),
    )?;

    let mut writer = Writer::new(options);
    // A dry run must stay fast, and the vectors change none of the checks.
    let mut passages = match &options.search_model {
        Some(model) if !options.skip_indexing && !options.dry_run => {
            Some(PassageIndexer::open(model, options.vector_memory.clone())?)
        }
        _ => None,
    };
    // Names of the public files are plain digests: there is nothing to hide.
    let mut library = publish(&mut writer, public, &portal.sections, None, &mut passages)?;
    let mut group_files = BTreeMap::new();
    if !groups.is_empty() {
        let secret = NameSecret::load_or_create(&options.name_secret, options.dry_run)?;
        let ranks = draw_ranks(portal.sections.len())?;
        // Kept by name until the keyrings are written: only the publisher sees these names.
        let mut entries = BTreeMap::new();
        for (group, files) in groups {
            group_files.insert(group.clone(), files.len());
            let folder = &options.group_keys_dir;
            let key = groups::load_or_renew(folder, &group, &readers[&group], options.dry_run)?;
            let lock = Lock::for_group(&secret, &group, &key);
            let mut list = publish(
                &mut writer,
                files,
                &portal.sections,
                Some(&lock),
                &mut passages,
            )?;
            list.section_order = section_order(&library, &list, &portal.sections, &ranks);
            list.ai_denied = portal.ai.denied_groups.contains(&group);
            let json = serde_json::to_vec(&list).context("cannot serialize a group list")?;
            // The list comes last in the group, as it names all the other files.
            let entry = KeyringEntry {
                key: key.to_string().expose_secret().to_owned(),
                list: writer.write_content(&json, Some(&lock))?,
            };
            entries.insert(group, entry);
        }
        // Keyrings need the lists of all their groups, hence this second loop.
        for profile in profiles {
            let mut groups: Vec<_> = profile
                .groups
                .iter()
                .map(|name| entries[name].clone())
                .collect();
            // The names of the groups give the order, which would hint at them.
            groups.sort_by(|left, right| left.list.cmp(&right.list));
            let json =
                serde_json::to_vec(&Keyring { groups }).context("cannot serialize a keyring")?;
            let lock = Lock::for_profile(&secret, profile);
            library
                .keyrings
                .push(writer.write_content(&json, Some(&lock))?);
        }
    }
    // Same reason: they come in the order of the rights.
    library.keyrings.sort();

    // Only after all the groups, or the vectors of the last ones would be forgotten. Before the
    // public list, as a failure here must not leave a site that looks complete.
    if let Some(passages) = passages {
        passages.save()?;
    }
    let json = serde_json::to_vec(&library).context("cannot serialize the public list")?;
    let public_files = count_files(&library.tree);
    let (written_files, removed_files) = writer.finish(&json)?;
    Ok(EncryptSummary {
        public_files,
        group_files,
        written_files,
        removed_files,
    })
}

/// What is needed to encrypt for one group, or for the readers of a keyring.
struct Lock {
    names: GroupNames,
    recipients: Vec<pq::Recipient>,
}

impl Lock {
    /// Encrypts for the key of a group, whoever its readers are.
    fn for_group(secret: &NameSecret, group: &str, key: &pq::Identity) -> Self {
        // A single recipient, whatever the number of readers: this keeps the files small.
        let public = key.to_public();
        Self {
            names: secret.for_group(group, &[public.to_string()]),
            recipients: vec![public],
        }
    }

    /// Encrypts for each reader of a profile.
    fn for_profile(secret: &NameSecret, profile: Profile) -> Self {
        let keys: Vec<_> = profile.readers.iter().map(ToString::to_string).collect();
        Self {
            // A group cannot have this name, because of the colon.
            names: secret.for_group("keyring:", &keys),
            recipients: profile.readers,
        }
    }
}

/// Writes the documents and the symbol index of one audience, and returns their list.
///
/// Each audience is handled separately from start to end. An index common to several groups
/// would reveal the names of functions and files that belong to the others.
fn publish(
    writer: &mut Writer,
    mut files: Vec<SourceFile>,
    sections: &[Section],
    lock: Option<&Lock>,
    passages: &mut Option<PassageIndexer>,
) -> anyhow::Result<Manifest> {
    let folder = if lock.is_some() { ENCRYPTED } else { OPEN };
    for file in &mut files {
        // From here on, the digest is the published name. The symbol index also uses it to
        // say in which file a symbol is.
        if let Some(lock) = lock {
            file.digest = lock.names.name(&file.digest);
        }
        writer.write_file(file, folder, lock)?;
    }

    let mut tree = build_manifest_tree(&files);
    set_paths(&mut tree, folder);
    let mut list = Manifest::new(apply_sections(tree, sections))?;
    // Both indexes only hold the documents of this audience, so they reveal nothing else.
    if !writer.options.skip_indexing {
        for (prefix, chunk) in chunk_code_index(build_code_index(&files)?) {
            let json = serde_json::to_vec(&chunk).context("cannot serialize a symbol index")?;
            // Named after its content, like documents: browsers keep the files, and would
            // go on using an old index if a new one had the same name.
            let path = writer.write_content(&json, lock)?;
            list.code_indexes
                .insert(format!("index_{prefix}.json"), path);
        }
        // After the names were replaced: the results lead to the published files.
        let documents = build_search_index(&files)?;
        // Useful to the publisher, who would otherwise look for this document in vain.
        if writer.options.message_level.allows_info() {
            for warning in &documents.warnings {
                eprintln!("warning: not searchable by its text: {warning}");
            }
        }
        list.search = Some(writer.write_content(&compress_json(&documents.index)?, lock)?);
        if let Some(passages) = passages {
            let index = passages.index(&documents.texts)?;
            // Written next to the words, with the same rights: a vector is as private as its text.
            // Without any sentence, the viewer has no reason to download the model.
            if !index.passages.is_empty() {
                list.vectors = Some(writer.write_content(&compress_json(&index)?, lock)?);
            }
        }
    }
    Ok(list)
}

/// Completes the names of the files with their published folder and extension.
fn set_paths(nodes: &mut [ManifestNode], folder: (&str, &str)) {
    for node in nodes {
        if let Some(name) = &node.path {
            node.path = Some(published_path(folder, name));
        }
        set_paths(&mut node.children, folder);
    }
}

/// Path of a published file, relative to the output folder.
fn published_path((folder, extension): (&str, &str), name: &str) -> String {
    format!("{folder}/{name}.{extension}")
}

/// Draws one rank per section, in increasing order.
///
/// All the groups receive the same ranks, so their lists can be merged in any combination.
/// Counting 1, 2, 3 would show a gap where a section of another group is hidden; random
/// numbers always have gaps.
fn draw_ranks(count: usize) -> anyhow::Result<Vec<u32>> {
    // A set, because two sections with the same rank would have no order.
    let mut ranks = BTreeSet::new();
    while ranks.len() < count {
        ranks.insert(getrandom::u32().context("cannot get random numbers from the system")?);
    }
    Ok(ranks.into_iter().collect())
}

/// Order of the sections that a reader of this group can see.
///
/// It must not name the sections of other groups, hence the filter.
fn section_order(
    public: &Manifest,
    group: &Manifest,
    sections: &[Section],
    ranks: &[u32],
) -> BTreeMap<String, u32> {
    let visible: BTreeSet<&str> = public
        .tree
        .iter()
        .chain(&group.tree)
        .filter(|node| node.node_type == "folder")
        .map(|node| node.name.as_str())
        .collect();
    sections
        .iter()
        .zip(ranks)
        .filter(|(section, _)| visible.contains(section.folder.as_str()))
        .map(|(section, rank)| (section.folder.clone(), *rank))
        .collect()
}

/// Number of documents below these nodes.
fn count_files(nodes: &[ManifestNode]) -> usize {
    nodes
        .iter()
        .map(|node| usize::from(node.path.is_some()) + count_files(&node.children))
        .sum()
}

/// Writes the published files, and remembers them to remove all the others at the end.
struct Writer<'a> {
    options: &'a EncryptOptions,
    /// Relative paths of the files of this publication.
    used: BTreeSet<String>,
    written: usize,
}

impl<'a> Writer<'a> {
    /// Starts a publication. Nothing is written yet.
    fn new(options: &'a EncryptOptions) -> Self {
        Self {
            options,
            used: BTreeSet::new(),
            written: 0,
        }
    }

    /// Publishes a document, encrypted when there is a lock.
    fn write_file(
        &mut self,
        file: &SourceFile,
        folder: (&str, &str),
        lock: Option<&Lock>,
    ) -> anyhow::Result<()> {
        let path = published_path(folder, &file.digest);
        self.write(
            path,
            &file.relative_path.display().to_string(),
            lock,
            || fs::read(&file.path).with_context(|| format!("cannot read {}", file.path.display())),
        )
    }

    /// Publishes a content computed by this tool, and returns its path.
    fn write_content(&mut self, content: &[u8], lock: Option<&Lock>) -> anyhow::Result<String> {
        let (folder, name) = match lock {
            Some(lock) => (ENCRYPTED, lock.names.name_of(content)?),
            None => (OPEN, sha256_reader(content).context("cannot hash content")?),
        };
        let path = published_path(folder, &name);
        self.write(path.clone(), "index or list", lock, || Ok(content.to_vec()))?;
        Ok(path)
    }

    /// Writes one file, unless it exists. The name depends on the content and on the keys,
    /// so an existing file is always the right one.
    fn write(
        &mut self,
        path: String,
        label: &str,
        lock: Option<&Lock>,
        content: impl FnOnce() -> anyhow::Result<Vec<u8>>,
    ) -> anyhow::Result<()> {
        let level = self.options.message_level;
        let destination = self.options.output.join(&path);
        let known = !self.used.insert(path.clone()) || destination.exists();
        if known {
            if level.allows_all() {
                println!("keep {path} ({label})");
            }
            return Ok(());
        }
        // Counted in a dry run too, to announce the amount of work.
        self.written += 1;
        if self.options.dry_run {
            if level.allows_info() {
                println!("would write {path} ({label})");
            }
            return Ok(());
        }
        // Read only now: unchanged files are never loaded.
        let mut bytes = content()?;
        if let Some(lock) = lock {
            bytes = encrypt_bytes(&bytes, &lock.recipients)
                .with_context(|| format!("cannot encrypt {label}"))?;
        }
        replace_file(&destination, &bytes)?;
        if level.allows_debug() {
            println!("wrote {path} ({label})");
        }
        Ok(())
    }

    /// Writes the public list, then removes what it no longer uses.
    ///
    /// Removing matters for the security: a document that was public yesterday, or encrypted
    /// for a reader who left, must not stay on the site.
    fn finish(self, library: &[u8]) -> anyhow::Result<(usize, usize)> {
        let output = &self.options.output;
        if !self.options.dry_run {
            replace_file(&output.join(PUBLIC_LIST), library)?;
        }
        let mut unused = Vec::new();
        for folder in [OPEN, ENCRYPTED] {
            let directory = output.join(folder.0);
            if !directory.is_dir() {
                continue;
            }
            let entries = fs::read_dir(&directory)
                .with_context(|| format!("cannot list {}", directory.display()))?;
            for entry in entries {
                let entry =
                    entry.with_context(|| format!("cannot list {}", directory.display()))?;
                let path = format!("{}/{}", folder.0, entry.file_name().to_string_lossy());
                // Only names of our own form: the folder given by the user could contain
                // something else by mistake.
                if is_published_name(&path, folder) && !self.used.contains(&path) {
                    unused.push(path);
                }
            }
        }
        if output.join(OLD_LIST).is_file() {
            unused.push(OLD_LIST.to_owned());
        }
        for path in &unused {
            if !self.options.dry_run {
                fs::remove_file(output.join(path))
                    .with_context(|| format!("cannot remove the old file {path}"))?;
            }
            if self.options.message_level.allows_debug() {
                println!("remove {path}");
            }
        }
        Ok((self.written, unused.len()))
    }
}

/// Tells whether a path has the form given by [`published_path`].
fn is_published_name(path: &str, (folder, extension): (&str, &str)) -> bool {
    path.strip_prefix(folder)
        .and_then(|rest| rest.strip_prefix('/'))
        // `tmp` is left by a run stopped in the middle of a file.
        .and_then(|rest| {
            rest.strip_suffix(extension)
                .or_else(|| rest.strip_suffix("tmp"))
        })
        .and_then(|rest| rest.strip_suffix('.'))
        .is_some_and(|name| name.len() == 64 && name.chars().all(|c| c.is_ascii_hexdigit()))
}

/// Writes a file in two steps, so that it is either absent or complete.
///
/// An incomplete file would never be repaired, since existing files are kept.
fn replace_file(destination: &Path, content: &[u8]) -> anyhow::Result<()> {
    if let Some(parent) = destination.parent() {
        fs::create_dir_all(parent)
            .with_context(|| format!("cannot create {}", parent.display()))?;
    }
    let temporary = destination.with_extension("tmp");
    fs::write(&temporary, content)
        .and_then(|()| fs::rename(&temporary, destination))
        .with_context(|| format!("cannot write {}", destination.display()))
}

/// Restores the public documents and those that the given keys can open.
///
/// It is the way to check a publication, or to recover documents, without a browser.
///
/// # Errors
///
/// Returns an error when a file is missing or damaged, or when the site has groups and the
/// keys open none of them.
pub fn run_decrypt(options: &DecryptOptions) -> anyhow::Result<DecryptSummary> {
    let read = |path: &str| {
        let path = options.input.join(path);
        fs::read(&path).with_context(|| format!("cannot read {}", path.display()))
    };
    let library: Manifest =
        serde_json::from_slice(&read(PUBLIC_LIST)?).context("cannot parse the public list")?;
    let public_files = restore(&library.tree, options, None)?;

    // By list, because two of the given keys can open the same group.
    let mut opened = BTreeMap::new();
    let mut decrypted_files = 0;
    if !library.keyrings.is_empty() {
        let identities = keys::load_private_identities(&options.private_keys_dir)?;
        for path in &library.keyrings {
            let json = match decrypt_bytes(&read(path)?, &identities) {
                Ok(json) => json,
                // Expected: the site does not say which keyring belongs to which key.
                Err(error) if is_wrong_key(&error) => continue,
                Err(error) => return Err(error).context(format!("cannot decrypt {path}")),
            };
            let keyring: Keyring =
                serde_json::from_slice(&json).context("cannot parse a keyring")?;
            // A group found twice has the same key, so the order does not matter.
            opened.extend(
                keyring
                    .groups
                    .into_iter()
                    .map(|group| (group.list, group.key)),
            );
        }
        if opened.is_empty() {
            // Restoring only the public part would look like a success.
            bail!("these keys open none of the groups of this site");
        }
    }
    for (path, key) in &opened {
        // A failure is no longer normal here: the keyring gave this key for this list.
        let key = [parse_identity(key)?];
        let json =
            decrypt_bytes(&read(path)?, &key).with_context(|| format!("cannot decrypt {path}"))?;
        let list: Manifest = serde_json::from_slice(&json).context("cannot parse a group list")?;
        decrypted_files += restore(&list.tree, options, Some(&key))?;
    }
    Ok(DecryptSummary {
        public_files,
        decrypted_files,
        groups: opened.len(),
    })
}

/// Restores all the files of a tree and returns their number.
fn restore(
    nodes: &[ManifestNode],
    options: &DecryptOptions,
    identities: Option<&[pq::Identity]>,
) -> anyhow::Result<usize> {
    let files = manifest_files(nodes);
    for (original, published) in &files {
        // The list comes from a web server. A name such as `../x` must not write elsewhere.
        if !original
            .components()
            .all(|part| matches!(part, Component::Normal(_)))
        {
            bail!("unsafe file name in the list: {}", original.display());
        }
        let source = options.input.join(published);
        let mut bytes =
            fs::read(&source).with_context(|| format!("cannot read {}", source.display()))?;
        if let Some(identities) = identities {
            bytes = decrypt_bytes(&bytes, identities)
                .with_context(|| format!("cannot decrypt {}", source.display()))?;
        }
        replace_file(&options.decrypted_dir.join(original), &bytes)?;
        if options.message_level.allows_debug() {
            println!("restored {}", original.display());
        }
    }
    Ok(files.len())
}

/// Lists the files of a tree: original path, then published path.
fn manifest_files(nodes: &[ManifestNode]) -> Vec<(PathBuf, String)> {
    let mut files = Vec::new();
    for node in nodes {
        // Any type other than a folder has a path, including types of newer versions.
        if let Some(path) = &node.path {
            files.push((PathBuf::from(&node.name), path.clone()));
        }
        let children = manifest_files(&node.children);
        files.extend(
            children
                .into_iter()
                .map(|(child, path)| (Path::new(&node.name).join(child), path)),
        );
    }
    files
}

/// Resolves a path relative to a root unless it is already absolute.
///
/// # Examples
///
/// ```
/// let root = std::path::Path::new("/project");
/// let path = rencrypt::manifest::resolve_under(root, "manuals");
/// assert!(path.ends_with("project/manuals"));
/// ```
pub fn resolve_under(root: &Path, path: impl AsRef<Path>) -> PathBuf {
    // `join` keeps an absolute path as it is: it is a deliberate choice of the caller.
    root.join(path)
}

#[cfg(test)]
mod tests {
    use super::{ENCRYPTED, Manifest, is_published_name, resolve_under};
    use std::path::Path;

    /// The viewer relies on this number: changing it must be a deliberate act.
    #[test]
    fn manifest_uses_version_three() {
        let manifest = Manifest::new(Vec::new()).unwrap();
        assert_eq!(manifest.version, 3);
        assert!(manifest.generated.contains('T'));
    }

    /// Relative options are relative to the project, not to the current folder.
    #[test]
    fn resolves_relative_paths_under_root() {
        let root = Path::new("/tmp/root");
        assert_eq!(resolve_under(root, "a"), Path::new("/tmp/root/a"));
        assert_eq!(resolve_under(root, "/b"), Path::new("/b"));
    }

    /// Files are removed according to this function: it must not accept anything else.
    #[test]
    fn recognizes_only_its_own_files() {
        let name = "a1".repeat(32);
        assert!(is_published_name(
            &format!("encrypted/{name}.age"),
            ENCRYPTED
        ));
        for path in [
            format!("encrypted/{name}.key"),
            format!("encrypted/{name}age"),
            "encrypted/thesis.age".to_owned(),
            format!("open/{name}.age"),
        ] {
            assert!(!is_published_name(&path, ENCRYPTED), "{path}");
        }
    }
}
