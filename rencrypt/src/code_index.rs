// Copyright (c) 2025-2026 Ronan LE MEILLAT, SCTG Development
// Licensed under the SCTG Development Non-Commercial License v2.0 (see LICENSE.md).
//! Syntax indexing for encrypted source code navigation.

use crate::file_tree::SourceFile;
use anyhow::{Context, anyhow};
use serde::{Deserialize, Serialize};
use std::{borrow::Cow, collections::HashSet, fs};
use std::{
    collections::{BTreeMap, HashMap},
    path::Path,
};
// Definitions are found with real grammars rather than regular expressions, which
// fail on multi-line declarations, comments and strings.
use tree_sitter::{Language, Node, Parser, Point};

/// Extensions for which a tree-sitter grammar is bundled. Other text files are
/// still published, but without "go to definition".
const INDEXABLE_EXTENSIONS: &[&str] = &["c", "cpp", "rs", "ts", "js", "tsx", "jsx", "h", "hpp"];

/// Represents the location of a source symbol definition.
#[derive(Serialize, Deserialize, Debug, Clone, PartialEq, Eq)]
pub struct SymbolLocation {
    /// Name of the published file where the symbol is defined.
    pub file_hash: String,
    /// Original source path shown in the navigation UI.
    pub original_path: String,
    /// One-based source line.
    pub line: usize,
    /// One-based source column.
    pub column: usize,
    /// Symbol kind such as `function`, `class`, `method`, or `constant`.
    pub kind: String,
}

/// Complete in-memory source symbol index before chunking.
#[derive(Default, Serialize, Deserialize, Debug, Clone, PartialEq, Eq)]
pub struct CodeIndex {
    /// Key: symbol name. Value: definition locations, preserving overloads and homonyms.
    /// Sorted, so that the same sources always give the same file.
    pub symbols: BTreeMap<String, Vec<SymbolLocation>>,
}

/// Grammar used to parse one source file.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum SourceLanguage {
    C,
    /// Also used for `.h` files: the extension does not tell C from C++, and the
    /// C++ grammar parses most C headers, while the opposite is not true.
    Cpp,
    Rust,
    JavaScript,
    /// Plain TypeScript. JSX needs a separate grammar because `<T>` is ambiguous.
    TypeScript,
    Tsx,
}

impl SourceLanguage {
    /// Chooses the grammar from the extension, whatever its letter case.
    fn from_path(path: &Path) -> Option<Self> {
        match path.extension()?.to_str()?.to_ascii_lowercase().as_str() {
            "c" => Some(Self::C),
            "cpp" | "h" | "hpp" => Some(Self::Cpp),
            "rs" => Some(Self::Rust),
            "js" | "jsx" => Some(Self::JavaScript),
            "ts" => Some(Self::TypeScript),
            "tsx" => Some(Self::Tsx),
            _ => None,
        }
    }

    /// Returns the compiled grammar for this language.
    fn language(self) -> Language {
        match self {
            Self::C => tree_sitter_c::LANGUAGE.into(),
            Self::Cpp => tree_sitter_cpp::LANGUAGE.into(),
            Self::Rust => tree_sitter_rust::LANGUAGE.into(),
            Self::JavaScript => tree_sitter_javascript::LANGUAGE.into(),
            Self::TypeScript => tree_sitter_typescript::LANGUAGE_TYPESCRIPT.into(),
            Self::Tsx => tree_sitter_typescript::LANGUAGE_TSX.into(),
        }
    }
}

/// Returns true when a path is syntax-indexable.
///
/// # Examples
///
/// ```
/// assert!(rencrypt::code_index::is_indexable_source("src/lib.rs"));
/// assert!(rencrypt::code_index::is_indexable_source("src/app.tsx"));
/// assert!(!rencrypt::code_index::is_indexable_source("doc/manual.pdf"));
/// ```
pub fn is_indexable_source(path: impl AsRef<Path>) -> bool {
    path.as_ref()
        .extension()
        .and_then(|extension| extension.to_str())
        .map(|extension| INDEXABLE_EXTENSIONS.contains(&extension.to_ascii_lowercase().as_str()))
        .unwrap_or(false)
}

/// Reads a source whose encoding is unknown, like `decodeText` in the viewer: change both.
///
/// Old Windows tools used the encoding of the computer, without any mark. Each byte then
/// becomes one letter. A few punctuation signs differ from the viewer, which does not
/// matter here: only names, lines and columns are kept.
pub(crate) fn decode_text(bytes: &[u8]) -> Cow<'_, str> {
    let utf16 = |read: fn([u8; 2]) -> u16| {
        // The mark itself is skipped: it is not a part of the first line.
        let units = bytes[2..].as_chunks::<2>().0.iter().map(|pair| read(*pair));
        // A damaged letter is replaced, the rest of the file stays useful.
        char::decode_utf16(units)
            .map(|letter| letter.unwrap_or(char::REPLACEMENT_CHARACTER))
            .collect()
    };
    match bytes {
        [0xff, 0xfe, ..] => utf16(u16::from_le_bytes),
        [0xfe, 0xff, ..] => utf16(u16::from_be_bytes),
        _ => match std::str::from_utf8(bytes) {
            Ok(text) => Cow::Borrowed(text),
            Err(_) => bytes.iter().map(|&byte| char::from(byte)).collect(),
        },
    }
}

/// Builds a syntax index for all indexable source files.
///
/// The viewer has no language server: this index, computed at publication time,
/// is what makes navigation between files possible in a static site.
///
/// # Errors
///
/// Returns an error when a file cannot be read or a grammar cannot be loaded.
/// Syntax errors in a source file are not errors: tree-sitter recovers from them.
pub fn build_code_index(files: &[SourceFile]) -> anyhow::Result<CodeIndex> {
    // Files are processed in the order of the manifest, so the locations of a
    // symbol are always listed in the same order.
    // The caller gives the files of one audience only, so nothing here mixes groups.
    let mut index = CodeIndex::default();
    for file in files {
        if !is_indexable_source(&file.path) {
            continue;
        }
        // Read again rather than kept from the digest step, to hold only one
        // file in memory at a time.
        let source_bytes = fs::read(&file.path)
            .with_context(|| format!("cannot read source {}", file.path.display()))?;
        let symbols = parse_symbols(&file.path, &decode_text(&source_bytes))
            .with_context(|| format!("cannot parse source {}", file.path.display()))?;
        for symbol in symbols {
            index
                .symbols
                .entry(symbol.name)
                .or_default()
                .push(SymbolLocation {
                    file_hash: file.digest.clone(),
                    original_path: normalized_path(&file.relative_path),
                    line: symbol.line,
                    column: symbol.column,
                    kind: symbol.kind,
                });
        }
    }
    Ok(index)
}

/// Splits an index by the first two lowercase symbol characters.
///
/// # Examples
///
/// ```
/// let mut index = rencrypt::code_index::CodeIndex::default();
/// index.symbols.insert("Calibrate".to_string(), Vec::new());
/// let chunks = rencrypt::code_index::chunk_code_index(index);
/// assert!(chunks.contains_key("ca"));
/// ```
///
/// The browser then downloads and decrypts one small chunk per lookup instead of
/// the index of the whole project.
pub fn chunk_code_index(index: CodeIndex) -> HashMap<String, CodeIndex> {
    // The number of chunks is bounded: 37 possible characters, two positions.
    let mut chunks = HashMap::new();
    for (symbol, locations) in index.symbols {
        // Different spellings such as `Run` and `run` share a chunk, but keep
        // separate entries: most indexed languages are case sensitive.
        let prefix = symbol_prefix(&symbol);
        chunks
            .entry(prefix)
            // Created at the first symbol of this prefix.
            .or_insert_with(CodeIndex::default)
            .symbols
            .insert(symbol, locations);
    }
    chunks
}

/// Computes the virtual chunk prefix for a symbol.
///
/// The viewer computes the same prefix in TypeScript (`symbolPrefix`). Both
/// versions must stay identical, otherwise lookups silently find nothing. That is
/// why only ASCII letters are kept: Unicode lower-casing differs between them.
pub fn symbol_prefix(symbol: &str) -> String {
    let prefix = symbol
        .chars()
        .filter(|character| character.is_ascii_alphanumeric() || *character == '_')
        .flat_map(char::to_lowercase)
        .take(2)
        .collect::<String>();
    // One-letter symbols are too few to deserve one chunk per letter.
    if prefix.len() >= 2 {
        prefix
    } else {
        "misc".to_owned()
    }
}

/// Symbol found in one file, before the file itself is attached to it.
#[derive(Debug, Clone, PartialEq, Eq)]
struct ParsedSymbol {
    name: String,
    kind: String,
    line: usize,
    column: usize,
}

/// Parses one source text and returns its definitions in reading order.
fn parse_symbols(path: &Path, source: &str) -> anyhow::Result<Vec<ParsedSymbol>> {
    let language = SourceLanguage::from_path(path)
        .ok_or_else(|| anyhow!("unsupported source language for {}", path.display()))?;
    // A parser is cheap to create and not shareable between threads, so there is
    // no point in keeping one per language.
    let mut parser = Parser::new();
    parser
        .set_language(&language.language())
        .context("cannot load tree-sitter language")?;
    let tree = parser
        .parse(source, None)
        .ok_or_else(|| anyhow!("tree-sitter did not return a parse tree"))?;

    let mut symbols = Vec::new();
    // The same definition can be reached through two node kinds (a declarator and
    // its enclosing declaration, for example): `seen` keeps only the first one.
    // Different grammar nodes can lead to the same name at the same place.
    let mut seen = HashSet::new();
    collect_symbols(
        tree.root_node(),
        source.as_bytes(),
        language,
        &mut symbols,
        &mut seen,
    );
    Ok(symbols)
}

/// Walks the syntax tree depth first and records every definition.
///
/// The recursion depth follows the nesting of the source code, which stays small
/// in hand-written files.
fn collect_symbols(
    node: Node<'_>,
    source: &[u8],
    language: SourceLanguage,
    symbols: &mut Vec<ParsedSymbol>,
    seen: &mut HashSet<(String, usize, usize, String)>,
) {
    if let Some((name_node, kind)) = symbol_name_node(node, language)
        && let Ok(name) = name_node.utf8_text(source)
    {
        push_symbol(name, kind, name_node.start_position(), symbols, seen);
    }

    // Children are visited even below a definition, to find nested ones such as
    // the methods of a class.
    // Always go down, even below a symbol: classes contain methods, and so on.
    let mut cursor = node.walk();
    for child in node.children(&mut cursor) {
        collect_symbols(child, source, language, symbols, seen);
    }
}

/// Adds a symbol, unless it is a duplicate or not a real name.
fn push_symbol(
    name: &str,
    kind: &str,
    point: Point,
    symbols: &mut Vec<ParsedSymbol>,
    seen: &mut HashSet<(String, usize, usize, String)>,
) {
    // Incomplete code can produce empty or strange names. They are simply left out.
    if !is_valid_symbol_name(name) {
        return;
    }
    let symbol = ParsedSymbol {
        name: name.to_owned(),
        kind: kind.to_owned(),
        // Tree-sitter counts from 0, the code editor of the viewer from 1.
        line: point.row + 1,
        column: point.column + 1,
    };
    // The kind is part of the key: a name can be both a type and a constant at
    // the same place in a macro-generated source.
    let key = (
        symbol.name.clone(),
        symbol.line,
        symbol.column,
        symbol.kind.clone(),
    );
    if seen.insert(key) {
        symbols.push(symbol);
    }
}

/// Returns the node holding the name defined by `node`, with the kind of symbol.
///
/// Returns `None` for nodes that define nothing. Node and field names are those of
/// each grammar; `tree-sitter parse` prints them for a given file.
fn symbol_name_node<'a>(
    node: Node<'a>,
    language: SourceLanguage,
) -> Option<(Node<'a>, &'static str)> {
    match language {
        SourceLanguage::Rust => rust_symbol_name_node(node),
        SourceLanguage::C | SourceLanguage::Cpp => c_family_symbol_name_node(node),
        SourceLanguage::JavaScript | SourceLanguage::TypeScript | SourceLanguage::Tsx => {
            js_family_symbol_name_node(node)
        }
    }
}

/// Rust definitions. `impl` blocks are not listed: their methods are, one by one.
fn rust_symbol_name_node(node: Node<'_>) -> Option<(Node<'_>, &'static str)> {
    match node.kind() {
        // These names are those of the grammar published by tree-sitter for Rust.
        "function_item" => {
            field_or_descendant(node, "name", &["identifier"]).map(|n| (n, "function"))
        }
        // Types come under `type_identifier` in this grammar, values under `identifier`.
        "struct_item" => {
            field_or_descendant(node, "name", &["type_identifier"]).map(|n| (n, "struct"))
        }
        "enum_item" => field_or_descendant(node, "name", &["type_identifier"]).map(|n| (n, "enum")),
        "trait_item" => {
            field_or_descendant(node, "name", &["type_identifier"]).map(|n| (n, "trait"))
        }
        "const_item" => field_or_descendant(node, "name", &["identifier"]).map(|n| (n, "constant")),
        "static_item" => {
            field_or_descendant(node, "name", &["identifier"]).map(|n| (n, "constant"))
        }
        "type_item" => field_or_descendant(node, "name", &["type_identifier"]).map(|n| (n, "type")),
        _ => None,
    }
}

/// C and C++ definitions.
///
/// Names are often buried in nested declarators (`static int *(*f)(void)`), hence
/// the search for the deepest identifier where no `name` field exists.
fn c_family_symbol_name_node(node: Node<'_>) -> Option<(Node<'_>, &'static str)> {
    match node.kind() {
        // C and C++ share the same node names, so one function serves both.
        "function_definition" => deepest_identifier(node).map(|n| (n, "function")),
        // A plain `identifier` is accepted too: it appears when a macro precedes the
        // class name, as in `class EXPORT Pump`.
        "class_specifier" => field_or_descendant(node, "name", &["type_identifier", "identifier"])
            .map(|n| (n, "class")),
        "struct_specifier" => field_or_descendant(node, "name", &["type_identifier", "identifier"])
            .map(|n| (n, "struct")),
        "enum_specifier" => field_or_descendant(node, "name", &["type_identifier", "identifier"])
            .map(|n| (n, "enum")),
        // Members have no body in a class, but readers look for them the most.
        "field_declaration" => deepest_identifier(node).map(|n| (n, "property")),
        // Plain variables are skipped: local ones would flood the index.
        "declaration" if contains_node_kind(node, "const") => {
            deepest_identifier(node).map(|n| (n, "constant"))
        }
        _ => None,
    }
}

/// JavaScript and TypeScript definitions, the two grammars sharing their node names.
fn js_family_symbol_name_node(node: Node<'_>) -> Option<(Node<'_>, &'static str)> {
    match node.kind() {
        "function_declaration" => {
            field_or_descendant(node, "name", &["identifier"]).map(|n| (n, "function"))
        }
        "class_declaration" => {
            field_or_descendant(node, "name", &["identifier", "type_identifier"])
                .map(|n| (n, "class"))
        }
        // Methods use `property_identifier`, unlike functions.
        "method_definition" => {
            field_or_descendant(node, "name", &["property_identifier", "identifier"])
                .map(|n| (n, "method"))
        }
        "public_field_definition" | "field_definition" => {
            field_or_descendant(node, "property", &["property_identifier", "identifier"])
                .map(|n| (n, "property"))
        }
        // Only `const`, which also covers arrow functions and React components.
        "variable_declarator"
            if node
                .parent()
                .is_some_and(|parent| contains_node_kind(parent, "const")) =>
        {
            field_or_descendant(node, "name", &["identifier"]).map(|n| (n, "constant"))
        }
        "lexical_declaration" if contains_node_kind(node, "const") => {
            deepest_identifier(node).map(|n| (n, "constant"))
        }
        "type_alias_declaration" => {
            field_or_descendant(node, "name", &["type_identifier", "identifier"])
                .map(|n| (n, "type"))
        }
        // Shown as a type: readers do not care about the difference when navigating.
        "interface_declaration" => {
            field_or_descendant(node, "name", &["type_identifier", "identifier"])
                .map(|n| (n, "type"))
        }
        _ => None,
    }
}

/// Reads a named field of the grammar, or searches for it when it is missing or has
/// an unexpected kind, which happens in code with syntax errors.
fn field_or_descendant<'a>(node: Node<'a>, field: &str, kinds: &[&str]) -> Option<Node<'a>> {
    node.child_by_field_name(field)
        .filter(|child| kinds.contains(&child.kind()))
        .or_else(|| first_descendant_of_kinds(node, kinds))
}

/// Depth-first search for the first node of one of the given kinds.
fn first_descendant_of_kinds<'a>(node: Node<'a>, kinds: &[&str]) -> Option<Node<'a>> {
    if kinds.contains(&node.kind()) {
        return Some(node);
    }
    let mut cursor = node.walk();
    for child in node.children(&mut cursor) {
        if let Some(found) = first_descendant_of_kinds(child, kinds) {
            return Some(found);
        }
    }
    None
}

/// Returns the last identifier found below a declaration.
fn deepest_identifier(node: Node<'_>) -> Option<Node<'_>> {
    let mut found = None;
    collect_deepest_identifier(node, &mut found);
    found
}

/// Helper of [`deepest_identifier`]: each identifier replaces the previous one.
fn collect_deepest_identifier<'a>(node: Node<'a>, found: &mut Option<Node<'a>>) {
    if matches!(
        node.kind(),
        "identifier" | "type_identifier" | "field_identifier" | "property_identifier"
    ) {
        *found = Some(node);
    }
    let mut cursor = node.walk();
    for child in node.children(&mut cursor) {
        collect_deepest_identifier(child, found);
    }
}

/// Tells whether a node, or anything below it, has the given kind.
fn contains_node_kind(node: Node<'_>, kind: &str) -> bool {
    if node.kind() == kind {
        return true;
    }
    let mut cursor = node.walk();
    node.children(&mut cursor)
        .any(|child| contains_node_kind(child, kind))
}

/// Rejects operators and punctuation that the grammars sometimes report as names.
fn is_valid_symbol_name(name: &str) -> bool {
    !name.is_empty()
        && name
            .chars()
            .next()
            .is_some_and(|character| character == '_' || character.is_alphabetic())
}

/// Writes a path with `/` separators, so that an index built on Windows is the same.
fn normalized_path(path: &Path) -> String {
    path.components()
        .map(|component| component.as_os_str().to_string_lossy())
        .collect::<Vec<_>>()
        .join("/")
}

#[cfg(test)]
mod tests {
    use super::build_code_index;
    use super::parse_symbols;
    use super::{CodeIndex, chunk_code_index, decode_text, symbol_prefix};
    use crate::file_tree::{FileKind, SourceFile};
    use std::{fs, path::Path};
    use tempfile::tempdir;

    /// The chunk names are part of the contract with the viewer.
    #[test]
    fn chunks_symbols_by_lowercase_prefix() {
        let mut index = CodeIndex::default();
        index.symbols.insert("Calibrate".to_owned(), Vec::new());
        index.symbols.insert("A".to_owned(), Vec::new());

        let chunks = chunk_code_index(index);

        assert!(chunks.contains_key("ca"));
        assert!(chunks.contains_key("misc"));
    }

    /// Without this, functions of old projects would silently be missing from the index.
    #[test]
    fn reads_the_encodings_of_old_sources() {
        assert_eq!(decode_text("é".as_bytes()), "é");
        assert_eq!(decode_text(&[0xe9, b' ']), "é ");
        assert_eq!(decode_text(&[0xff, 0xfe, 0xe9, 0x00]), "é");
        assert_eq!(decode_text(&[0xfe, 0xff, 0x00, 0xe9]), "é");
    }

    /// Same examples as in the TypeScript test of `symbolPrefix`: change both.
    #[test]
    fn computes_symbol_prefixes() {
        assert_eq!(symbol_prefix("Calibrate"), "ca");
        assert_eq!(symbol_prefix("A"), "misc");
        // Non-ASCII letters are ignored on both sides.
        assert_eq!(symbol_prefix("_hidden"), "_h");
    }

    /// One example of each kind of Rust definition that readers search for.
    #[test]
    fn indexes_rust_symbols() {
        let source = "pub const LIMIT: usize = 3;\npub trait Run {}\npub struct Pump;\nfn calibrate_sensor() {}\n";

        let symbols = parse_symbols(Path::new("lib.rs"), source).unwrap();
        let names = symbols
            .into_iter()
            .map(|symbol| symbol.name)
            .collect::<Vec<_>>();

        assert!(names.contains(&"LIMIT".to_owned()));
        assert!(names.contains(&"Run".to_owned()));
        assert!(names.contains(&"Pump".to_owned()));
        assert!(names.contains(&"calibrate_sensor".to_owned()));
    }

    /// Covers a type, a constant, a class, a method and a function.
    #[test]
    fn indexes_typescript_symbols() {
        let source =
            "type Mode = string;\nconst limit = 4;\nclass Pump { start() {} }\nfunction run() {}\n";

        let symbols = parse_symbols(Path::new("app.ts"), source).unwrap();
        let names = symbols
            .into_iter()
            .map(|symbol| symbol.name)
            .collect::<Vec<_>>();

        assert!(names.contains(&"Mode".to_owned()));
        assert!(names.contains(&"limit".to_owned()));
        assert!(names.contains(&"Pump".to_owned()));
        assert!(names.contains(&"start".to_owned()));
        assert!(names.contains(&"run".to_owned()));
    }

    /// Covers a member variable, which has no `name` field in the C++ grammar.
    #[test]
    fn indexes_cpp_symbols() {
        // Inline samples: a test must be readable without opening another file.
        let source = "const int LIMIT = 3;\nclass Pump { int speed; void start() {} };\nvoid calibrate() {}\n";

        let symbols = parse_symbols(Path::new("pump.cpp"), source).unwrap();
        let names = symbols
            .into_iter()
            .map(|symbol| symbol.name)
            .collect::<Vec<_>>();

        assert!(names.contains(&"LIMIT".to_owned()));
        assert!(names.contains(&"Pump".to_owned()));
        assert!(names.contains(&"speed".to_owned()));
        assert!(names.contains(&"calibrate".to_owned()));
    }

    /// Old sources in Latin-1 are common: they must not stop a publication.
    #[test]
    fn skips_non_utf8_sources_without_error() {
        let temp = tempdir().unwrap();
        let source_path = temp.path().join("legacy.cpp");
        fs::write(
            &source_path,
            [0x23u8, 0x69, 0x6e, 0x63, 0x6c, 0x75, 0x64, 0x65, 0x20, 0xE9],
        )
        .unwrap();

        let files = vec![SourceFile {
            path: source_path,
            relative_path: Path::new("legacy.cpp").to_path_buf(),
            digest: "deadbeef".to_owned(),
            kind: FileKind::Cpp,
            size: 10,
        }];

        let index = build_code_index(&files).unwrap();
        assert!(index.symbols.is_empty());
    }
}
