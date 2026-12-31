// Copyright (c) 2025-2026 Ronan LE MEILLAT, SCTG Development
// Licensed under the SCTG Development Non-Commercial License v2.0 (see LICENSE.md).
//! Source tree discovery and manifest node construction.

use crate::{hash::sha256_file, portal::Localized};
use anyhow::Context;
use serde::{Deserialize, Serialize};
use std::{
    collections::{BTreeMap, BTreeSet, HashMap},
    path::{Path, PathBuf},
};
use walkdir::WalkDir;

/// File extensions that are exposed in the generated manifest.
pub const SUPPORTED_EXTENSIONS: &[(&str, FileKind)] = &[
    ("c", FileKind::Cpp),
    ("cpp", FileKind::Cpp),
    ("dxf", FileKind::Dxf),
    ("h", FileKind::Header),
    ("hpp", FileKind::Header),
    ("pdf", FileKind::Pdf),
    ("tsx", FileKind::React),
    ("jsx", FileKind::ReactJSX),
    ("ts", FileKind::Typescript),
    ("js", FileKind::Javascript),
    ("rs", FileKind::Rust),
    ("yaml", FileKind::Yaml),
    ("yml", FileKind::Yaml),
    ("toml", FileKind::Toml),
    ("json", FileKind::Json),
    ("sln", FileKind::Sln),
    ("vcxproj", FileKind::Vcxproj),
    // Older formats, shown in the same way as the current ones.
    ("vcproj", FileKind::Vcxproj),
    ("html", FileKind::Html),
    ("htm", FileKind::Html),
    ("xml", FileKind::Xml),
    // A double extension: a plain `.zip` could hold anything and has no viewer.
    ("gerber.zip", FileKind::GerberZip),
    ("xlsx", FileKind::Xlsx),
    ("xls", FileKind::Xlsx),
    // 3D model. The native file is published: the viewer reads it without FreeCAD.
    ("fcstd", FileKind::FreecadModel),
    ("kicad_sch", FileKind::KicadSchematic),
    ("kicad_pcb", FileKind::KicadBoard),
    ("md", FileKind::Markdown),
    ("txt", FileKind::Text),
    ("ini", FileKind::Text),
    // Pictures, mostly for the Markdown pages that show them.
    ("png", FileKind::Png),
    ("jpg", FileKind::Jpeg),
    ("jpeg", FileKind::Jpeg),
    ("svg", FileKind::Svg),
    ("webp", FileKind::Webp),
];

/// Manifest file type labels.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum FileKind {
    /// AutoCAD DXF drawings.
    Dxf,
    /// PDF documents.
    Pdf,
    /// C or C++ source files.
    Cpp,
    /// C or C++ header files.
    Header,
    /// React component source files.
    React,
    /// React JSX component source files.
    ReactJSX,
    /// Typescript source files.
    Typescript,
    /// Javascript source files.
    Javascript,
    /// Rust source files.
    Rust,
    /// Yaml files.
    Yaml,
    /// Toml files.
    Toml,
    /// Json files.
    Json,
    /// Visual Studio solution files.
    Sln,
    /// Visual Studio project files.
    Vcxproj,
    /// HTML files.
    Html,
    /// XML files.
    Xml,
    /// Gerber ZIP files.
    GerberZip,
    /// Excel spreadsheet files.
    Xlsx,
    /// FreeCAD 3D models.
    FreecadModel,
    /// KiCad schematics, version 6 or later.
    KicadSchematic,
    /// KiCad circuit boards, version 6 or later.
    KicadBoard,
    /// Markdown pages.
    Markdown,
    /// Plain text, such as a licence.
    Text,
    /// PNG pictures.
    Png,
    /// JPEG pictures.
    Jpeg,
    /// SVG pictures.
    Svg,
    /// WebP pictures.
    Webp,
}

impl FileKind {
    /// Detects a supported file kind from a path extension.
    ///
    /// # Examples
    ///
    /// ```
    /// let kind = rencrypt::file_tree::FileKind::from_path("drawing.DXF");
    /// assert_eq!(kind.unwrap().as_manifest_type(), "dxf");
    /// ```
    pub fn from_path(path: impl AsRef<Path>) -> Option<Self> {
        let file_name = path.as_ref().file_name()?.to_str()?.to_ascii_lowercase();

        SUPPORTED_EXTENSIONS
            .iter()
            .filter(|(candidate, _)| file_name.ends_with(&format!(".{candidate}")))
            // The longest match wins, so that a future `.zip` entry would not hide
            // `.gerber.zip`.
            .max_by_key(|(candidate, _)| candidate.len())
            .map(|(_, kind)| *kind)
    }

    /// Returns the type string used by the web manifest.
    ///
    /// These strings are read by the viewer (`FileNode['type']` in `web/src/types`).
    /// Renaming one breaks the sites already published.
    pub fn as_manifest_type(self) -> &'static str {
        match self {
            Self::Dxf => "dxf",
            Self::Pdf => "pdf",
            Self::Cpp => "cpp",
            Self::Header => "h",
            Self::React => "tsx",
            Self::ReactJSX => "jsx",
            Self::Typescript => "ts",
            Self::Javascript => "js",
            Self::Rust => "rs",
            Self::Yaml => "yaml",
            Self::Toml => "toml",
            Self::Json => "json",
            Self::Sln => "sln",
            Self::Vcxproj => "vcxproj",
            Self::Html => "html",
            Self::Xml => "xml",
            Self::GerberZip => "gerber.zip",
            Self::Xlsx => "xlsx",
            Self::FreecadModel => "fcstd",
            Self::KicadSchematic => "kicad_sch",
            Self::KicadBoard => "kicad_pcb",
            Self::Markdown => "md",
            Self::Text => "txt",
            Self::Png => "png",
            Self::Jpeg => "jpg",
            Self::Svg => "svg",
            Self::Webp => "webp",
        }
    }
}

/// Converts a relative path to a stable manifest node identifier.
///
/// # Examples
///
/// ```
/// let id = rencrypt::file_tree::path_to_id("manuals/en/My File.pdf");
/// assert_eq!(id, "manuals_en_My_File-pdf");
/// ```
pub fn path_to_id(path: &str) -> String {
    path.replace(['/', '\\'], "_")
        .replace(' ', "_")
        .replace('.', "-")
}

/// A source file selected for encryption.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SourceFile {
    /// Absolute or process-relative source file path.
    pub path: PathBuf,
    /// Path relative to the project root.
    pub relative_path: PathBuf,
    /// Name of the published file. SHA-256 digest of the content when files are listed,
    /// then replaced by an opaque name for the encrypted ones.
    pub digest: String,
    /// Manifest type.
    pub kind: FileKind,
    /// Plaintext byte size.
    pub size: u64,
}

/// Discovers supported files below the requested source paths.
///
/// Files with an unknown extension are skipped, as no viewer could show them.
///
/// # Errors
///
/// Returns an error when a folder or a file cannot be read.
pub fn discover_source_files(
    root: &Path,
    source_paths: &[PathBuf],
) -> anyhow::Result<Vec<SourceFile>> {
    let mut files = Vec::new();

    for source_path in source_paths {
        let absolute = if source_path.is_absolute() {
            source_path.clone()
        } else {
            root.join(source_path)
        };
        // A missing folder is accepted: projects share the same publication script
        // even if some of them have no plans or no source code.
        if !absolute.exists() {
            continue;
        }

        for entry in WalkDir::new(&absolute).sort_by_file_name() {
            let entry = entry.with_context(|| format!("cannot walk {}", absolute.display()))?;
            if !entry.file_type().is_file() {
                continue;
            }
            let Some(kind) = FileKind::from_path(entry.path()) else {
                continue;
            };
            let path = entry.path().to_path_buf();
            // A source outside the root keeps its full path, rather than being refused.
            let relative_path = path
                .strip_prefix(root)
                .map(Path::to_path_buf)
                .unwrap_or_else(|_| path.clone());
            let digest = sha256_file(&path)?;
            let size = entry
                .metadata()
                .with_context(|| format!("cannot stat {}", path.display()))?
                .len();

            files.push(SourceFile {
                path,
                relative_path,
                digest,
                kind,
                size,
            });
        }
    }

    files.sort_by(|left, right| left.relative_path.cmp(&right.relative_path));
    // The same folder can be requested twice, directly and through its parent.
    files.dedup_by(|left, right| left.path == right.path);
    Ok(files)
}

/// Counts the files that the site cannot show, by extension.
///
/// They are left out of the publication, which the publisher must learn: a missing manual
/// is otherwise noticed by a reader, much later. Hidden files, such as `.DS_Store`, are
/// expected to be missing. DWG plans have their own message, as they can be converted.
///
/// # Errors
///
/// Returns an error when a folder cannot be read.
pub fn unsupported_formats(
    root: &Path,
    source_paths: &[PathBuf],
) -> anyhow::Result<BTreeMap<String, usize>> {
    let mut files = BTreeSet::new();
    for folder in source_paths.iter().map(|path| root.join(path)) {
        // Same rule as in `discover_source_files`: a missing folder is accepted.
        if !folder.exists() {
            continue;
        }
        let visible = |name: &std::ffi::OsStr| !name.to_string_lossy().starts_with('.');
        // The folder itself is always visited, even when it is written `.`.
        let entries = WalkDir::new(&folder)
            .into_iter()
            .filter_entry(|entry| entry.depth() == 0 || visible(entry.file_name()));
        for entry in entries {
            let entry = entry.with_context(|| format!("cannot walk {}", folder.display()))?;
            if entry.file_type().is_file() && FileKind::from_path(entry.path()).is_none() {
                // A set, because the same folder can be requested twice.
                files.insert(entry.into_path());
            }
        }
    }
    let mut formats = BTreeMap::new();
    for file in files {
        let extension = file
            .extension()
            .map(|extension| format!(".{}", extension.to_string_lossy().to_lowercase()));
        let format = extension.unwrap_or_else(|| "no extension".to_owned());
        if format != ".dwg" {
            *formats.entry(format).or_default() += 1;
        }
    }
    Ok(formats)
}

/// Manifest node, serialized to the JSON shape read by the web viewer.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ManifestNode {
    /// Stable path-derived identifier.
    pub id: String,
    /// Display name.
    pub name: String,
    /// Title replacing the name, for the sections described in `portal.yaml`.
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub title: Option<Localized>,
    /// Short presentation of a section, shown on the home page.
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub description: Option<Localized>,
    /// Node type: `folder`, `pdf`, `dxf`, `cpp`, `h`, `ts`, `js`, `rs`, `yaml`, `toml`, `json`, `sln`, `vcxproj`, `html`, `gerber.zip`, `xlsx`, `fcstd`,
    /// `kicad_sch`, `kicad_pcb`, `md`, `txt`, `png`, `jpg`, `svg`, `webp`.
    #[serde(rename = "type")]
    pub node_type: String,
    /// Child nodes for folders.
    #[serde(skip_serializing_if = "Vec::is_empty", default)]
    pub children: Vec<ManifestNode>,
    /// Location of the published file.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub path: Option<String>,
    /// Plaintext byte size for files.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub size: Option<u64>,
    /// Language inferred from `en`, `fr`, or `zh` folders.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub lang: Option<String>,
    /// Marks files and folders below an `old` directory.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub is_old: Option<bool>,
}

/// Folder being filled. A map gives direct access by name while files arrive; the
/// final order is only decided in [`finish_folder`].
#[derive(Default)]
struct FolderBuilder {
    files: Vec<ManifestNode>,
    folders: HashMap<String, FolderBuilder>,
}

/// Builds manifest tree nodes from discovered source files.
///
/// The tree mirrors the folders on disk, without any reserved folder name: the
/// web viewer decides what a top-level folder means.
pub fn build_manifest_tree(files: &[SourceFile]) -> Vec<ManifestNode> {
    let mut root = FolderBuilder::default();
    for file in files {
        insert_file(&mut root, file);
    }
    finish_folder(root, "", None, false)
}

/// Adds a file to the tree, creating the missing parent folders.
fn insert_file(root: &mut FolderBuilder, file: &SourceFile) {
    let components = file
        .relative_path
        .components()
        .map(|component| component.as_os_str().to_string_lossy().to_string())
        .collect::<Vec<_>>();
    if components.is_empty() {
        return;
    }

    let mut folder = root;
    for component in &components[..components.len() - 1] {
        folder = folder.folders.entry(component.clone()).or_default();
    }

    let rel = normalized_path(&file.relative_path);
    folder.files.push(ManifestNode {
        id: path_to_id(&rel),
        name: components.last().cloned().unwrap_or_default(),
        title: None,
        description: None,
        node_type: file.kind.as_manifest_type().to_owned(),
        children: Vec::new(),
        // Only the name here: the folder depends on who can read the file.
        path: Some(file.digest.clone()),
        size: Some(file.size),
        lang: infer_language(&components),
        is_old: components
            .iter()
            // Convention: an `old` folder holds superseded versions, which the
            // viewer shows in grey instead of hiding them.
            .any(|component| component.eq_ignore_ascii_case("old"))
            .then_some(true),
    });
}

/// Turns a folder into sorted manifest nodes: folders first, then files.
///
/// The language and the "old" flag go down to every descendant, so the viewer never
/// has to look at the parents of a node.
fn finish_folder(
    folder: FolderBuilder,
    prefix: &str,
    inherited_lang: Option<String>,
    inherited_old: bool,
) -> Vec<ManifestNode> {
    let mut nodes = Vec::new();
    let mut folder_entries = folder.folders.into_iter().collect::<Vec<_>>();
    folder_entries.sort_by(|left, right| left.0.cmp(&right.0));

    for (name, child) in folder_entries {
        let rel = if prefix.is_empty() {
            name.clone()
        } else {
            format!("{prefix}/{name}")
        };
        let lang = language_from_folder(&name).or_else(|| inherited_lang.clone());
        let is_old = inherited_old || name.eq_ignore_ascii_case("old");
        let children = finish_folder(child, &rel, lang.clone(), is_old);
        // An empty folder would only be a dead end in the tree.
        if children.is_empty() {
            continue;
        }
        nodes.push(ManifestNode {
            id: path_to_id(&rel),
            name,
            // Added later, and only to sections: see `portal::apply_sections`.
            title: None,
            description: None,
            node_type: "folder".to_owned(),
            children,
            path: None,
            size: None,
            lang,
            is_old: is_old.then_some(true),
        });
    }

    let mut files = folder.files;
    files.sort_by(|left, right| left.name.cmp(&right.name));
    nodes.extend(files);
    nodes
}

/// Writes a path with `/` separators on every system, to keep identifiers stable.
pub(crate) fn normalized_path(path: &Path) -> String {
    path.components()
        .map(|component| component.as_os_str().to_string_lossy())
        .collect::<Vec<_>>()
        .join("/")
}

/// Recognizes the folders named after a supported interface language.
fn language_from_folder(name: &str) -> Option<String> {
    match name {
        "en" | "fr" | "zh" => Some(name.to_owned()),
        _ => None,
    }
}

/// Returns the language of the first language folder on the path, if any.
fn infer_language(components: &[String]) -> Option<String> {
    components
        .iter()
        .find_map(|component| language_from_folder(component))
}

#[cfg(test)]
mod tests {
    use super::{FileKind, SourceFile, build_manifest_tree, path_to_id};
    use std::path::PathBuf;

    /// Extensions must match whatever their case: old CAD tools write `.DXF`.
    #[test]
    fn maps_supported_extensions() {
        assert_eq!(FileKind::from_path("file.pdf"), Some(FileKind::Pdf));
        assert_eq!(FileKind::from_path("file.CPP"), Some(FileKind::Cpp));
        assert_eq!(FileKind::from_path("file.xls"), Some(FileKind::Xlsx));
        // FreeCAD mixes capital and small letters.
        assert_eq!(
            FileKind::from_path("file.FCStd"),
            Some(FileKind::FreecadModel)
        );
        assert_eq!(FileKind::from_path("file.docx"), None);
    }

    #[test]
    fn converts_path_to_id() {
        assert_eq!(path_to_id("a b/c.d"), "a_b_c-d");
    }

    /// The double extension must be recognized as a whole.
    #[test]
    fn accepts_gerber_zip_extension() {
        assert_eq!(
            FileKind::from_path("board.gerber.zip"),
            Some(FileKind::GerberZip)
        );
        assert_eq!(
            FileKind::from_path("BOARD.GERBER.ZIP"),
            Some(FileKind::GerberZip)
        );
    }

    #[test]
    fn builds_generic_tree_with_language_and_old_flags() {
        let files = vec![SourceFile {
            path: PathBuf::from("custom/en/old/a.pdf"),
            relative_path: PathBuf::from("custom/en/old/a.pdf"),
            digest: "abc".to_owned(),
            kind: FileKind::Pdf,
            size: 10,
        }];

        let tree = build_manifest_tree(&files);

        assert_eq!(tree[0].name, "custom");
        assert_eq!(tree[0].children[0].lang.as_deref(), Some("en"));
        assert_eq!(tree[0].children[0].children[0].is_old, Some(true));
    }
}
