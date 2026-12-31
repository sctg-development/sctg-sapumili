// Copyright (c) 2025-2026 Ronan LE MEILLAT, SCTG Development
// Licensed under the SCTG Development Non-Commercial License v2.0 (see LICENSE.md).
//! Readable text of the documents, for the search.
//!
//! The browser cannot do this work: it would have to download and decrypt every document
//! before the first search. The text is therefore extracted once, at publication time.
//!
//! What matters is to find a document, not to rebuild it: the layout is lost on purpose.

use crate::{code_index::decode_text, file_tree::FileKind};
use anyhow::{Context, anyhow};
use calamine::{Data, Reader};
use std::{
    collections::HashSet,
    io::{Cursor, Read},
    panic,
};

/// Text of one part of a document.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TextPart {
    /// Page number of a PDF or name of a sheet, shown with the result of a search.
    /// `None` for the formats that have a single part.
    pub place: Option<String>,
    /// Text, one item per line. Never blank.
    pub text: String,
}

/// Extracts the text of a document. The result is empty for pictures, circuit boards sent to
/// a factory, and scanned pages, which hold no text.
///
/// # Errors
///
/// Returns an error when the file is damaged or in an unknown variant of its format. It is not
/// a reason to stop a publication: the document can still be shown, only not found by its text.
///
/// # Examples
///
/// ```
/// use rencrypt::{document_text::extract_text, file_tree::FileKind};
///
/// let parts = extract_text(FileKind::Markdown, b"# Calibration").unwrap();
/// assert_eq!(parts[0].text, "# Calibration");
/// assert!(extract_text(FileKind::Png, b"...").unwrap().is_empty());
/// ```
pub fn extract_text(kind: FileKind, bytes: &[u8]) -> anyhow::Result<Vec<TextPart>> {
    let whole = |text: String| vec![TextPart { place: None, text }];
    let mut parts = match kind {
        FileKind::Pdf => pdf_pages(bytes)?,
        FileKind::Xlsx => sheets(bytes)?,
        FileKind::Dxf => whole(dxf_text(&decode_text(bytes))),
        FileKind::FreecadModel => whole(freecad_text(bytes)?),
        FileKind::KicadSchematic | FileKind::KicadBoard => whole(kicad_text(&decode_text(bytes))),
        FileKind::Html => whole(html_text(&decode_text(bytes))),
        // The text of an SVG is mostly drawn as curves, and the rest is not worth a parser.
        FileKind::Png | FileKind::Jpeg | FileKind::Webp | FileKind::Svg | FileKind::GerberZip => {
            Vec::new()
        }
        // Every other format is already text.
        _ => whole(decode_text(bytes).into_owned()),
    };
    parts.retain(|part| !part.text.trim().is_empty());
    Ok(parts)
}

/// Reads the pages of a PDF.
fn pdf_pages(bytes: &[u8]) -> anyhow::Result<Vec<TextPart>> {
    // The library stops the whole program on some unusual files. One such document must not
    // prevent the publication of all the others.
    let pages = panic::catch_unwind(|| pdf_extract::extract_text_from_mem_by_pages(bytes))
        .map_err(|_| anyhow!("unusual PDF, which the reader of texts does not support"))?
        .context("cannot read the text of the PDF")?;
    Ok(pages
        .into_iter()
        .enumerate()
        .map(|(index, text)| TextPart {
            // Readers count the pages from one.
            place: Some((index + 1).to_string()),
            text: tidy(&text),
        })
        .collect())
}

/// Reads the cells of a workbook, in the old or the current format of Excel.
fn sheets(bytes: &[u8]) -> anyhow::Result<Vec<TextPart>> {
    let mut book = calamine::open_workbook_auto_from_rs(Cursor::new(bytes))
        .context("cannot open the workbook")?;
    // Charts are also sheets, but without any cell: they give an empty part, removed later.
    let sheets = book.worksheets();
    Ok(sheets
        .into_iter()
        .map(|(name, range)| {
            let rows = range.rows().map(|row| {
                // Cells of a row stay together: a name is often next to its value.
                row.iter()
                    .filter(|cell| is_searchable(cell))
                    .map(ToString::to_string)
                    .collect::<Vec<_>>()
                    .join(" ")
            });
            TextPart {
                place: Some(name),
                text: tidy(&rows.collect::<Vec<_>>().join("\n")),
            }
        })
        .collect())
}

/// Tells whether someone could search the content of a cell.
///
/// Workbooks often hold thousands of measurements, which would make most of the index. But a
/// whole number of five digits or more can be the reference of an article.
fn is_searchable(cell: &Data) -> bool {
    match cell {
        Data::String(_) => true,
        Data::Int(number) => number.abs() >= 10_000,
        Data::Float(number) => number.abs() >= 10_000.0 && number.fract() == 0.0,
        _ => false,
    }
}

/// Reads the texts of a drawing.
///
/// A DXF file is a list of pairs of lines: a code, then its value. Code 0 starts an object, and
/// code 1 is its text. A long text is cut in pieces with the code 3, which come before.
/// All the objects are read, wherever they are: the title block is often inside a block.
fn dxf_text(content: &str) -> String {
    let mut lines = content.lines();
    let mut seen = HashSet::new();
    let mut texts = Vec::new();
    let mut in_text = false;
    let mut pending = String::new();
    // An odd last line is not a pair: the file was cut, and the rest is still useful.
    while let (Some(code), Some(value)) = (lines.next(), lines.next()) {
        match code.trim() {
            "0" => in_text = matches!(value.trim(), "TEXT" | "MTEXT" | "ATTRIB" | "ATTDEF"),
            "3" if in_text => pending.push_str(value),
            "1" if in_text => {
                pending.push_str(value);
                let text = tidy(&plain_cad_text(&pending));
                // The same block is often drawn several times.
                if !text.is_empty() && seen.insert(text.clone()) {
                    texts.push(text);
                }
                pending.clear();
            }
            _ => {}
        }
    }
    texts.join("\n")
}

/// Removes the formatting codes of a CAD text.
fn plain_cad_text(text: &str) -> String {
    // Old codes for the three signs that keyboards do not have.
    let text = text
        .replace("%%c", "Ø")
        .replace("%%C", "Ø")
        .replace("%%d", "°")
        .replace("%%D", "°")
        .replace("%%p", "±")
        .replace("%%P", "±");
    let mut result = String::with_capacity(text.len());
    let mut letters = text.chars();
    while let Some(letter) = letters.next() {
        match letter {
            // Braces only limit the effect of a format.
            '{' | '}' => {}
            '\\' => match letters.next() {
                Some('P' | 'X') => result.push('\n'),
                Some('~') => result.push(' '),
                Some(sign @ ('\\' | '{' | '}')) => result.push(sign),
                // `\U+2300` is a letter given by its number.
                Some('U') => {
                    let digits: String = letters.by_ref().skip(1).take(4).collect();
                    let code = u32::from_str_radix(&digits, 16).ok();
                    result.extend(code.and_then(char::from_u32));
                }
                // Stacked text, such as a fraction or two tolerances: `\S+0.1^-0.2;`.
                Some('S') => {
                    let stacked: String = letters.by_ref().take_while(|&c| c != ';').collect();
                    result.push_str(&stacked.replace(['^', '#'], " "));
                }
                // Font, height, colour and the like: everything up to the semicolon.
                Some('A' | 'C' | 'c' | 'F' | 'f' | 'H' | 'Q' | 'T' | 'W' | 'p') => {
                    letters.by_ref().take_while(|&c| c != ';').for_each(drop);
                }
                // The others are switches without a value, such as underlining.
                _ => {}
            },
            _ => result.push(letter),
        }
    }
    result
}

/// Reads the texts, labels and properties of a KiCad file, which is a tree of parentheses.
///
/// Numbers of parts, values and names of signals are what a reader looks for. Everything else
/// is geometry.
fn kicad_text(content: &str) -> String {
    let mut seen = HashSet::new();
    let mut texts = Vec::new();
    for line in content.lines() {
        let line = line.trim_start().trim_start_matches('(');
        let (name, rest) = line.split_once(' ').unwrap_or((line, ""));
        let wanted = match name {
            // `(property "Value" "100n"`: the first string is only the name of the property.
            "property" => 1,
            "text" | "gr_text" | "fp_text" | "label" | "global_label" | "hierarchical_label"
            | "title" | "company" | "comment" | "net_name" => 0,
            _ => continue,
        };
        // Strings are between quotes, so they have the odd places.
        let value = rest.split('"').skip(1).step_by(2).nth(wanted);
        if let Some(value) = value.map(str::trim)
            // KiCad writes `~` for an empty value.
            && !matches!(value, "" | "~")
            && seen.insert(value)
        {
            texts.push(value);
        }
    }
    texts.join("\n")
}

/// Reads the names that the author gave to the parts of a FreeCAD model.
///
/// The file is an archive whose `Document.xml` describes the objects. The names given by FreeCAD
/// itself, such as `Pad001`, are not kept: nobody searches them, and every model has the same ones.
fn freecad_text(bytes: &[u8]) -> anyhow::Result<String> {
    let mut archive = zip::ZipArchive::new(Cursor::new(bytes)).context("cannot open the model")?;
    let mut content = String::new();
    archive
        .by_name("Document.xml")
        .context("not a FreeCAD model")?
        .read_to_string(&mut content)
        .context("cannot read the model")?;
    let mut seen = HashSet::new();
    let mut names = Vec::new();
    // The value of a label is the first one after its name.
    for property in content.split("<Property name=\"Label\"").skip(1) {
        let Some((value, _)) = property
            .split_once("value=\"")
            .and_then(|(_, rest)| rest.split_once('"'))
        else {
            continue;
        };
        let value = plain_xml(value);
        if !is_automatic(&value) && seen.insert(value.clone()) {
            names.push(value);
        }
    }
    Ok(names.join("\n"))
}

/// Tells whether FreeCAD chose a name: letters without a space, then perhaps three digits.
fn is_automatic(name: &str) -> bool {
    let word = name.trim_end_matches(|letter: char| letter.is_ascii_digit());
    let digits = name.len() - word.len();
    // `X-axis` and the like exist in every body.
    let usual = [
        "Origin",
        "Sketch",
        "Pad",
        "Pocket",
        "Fillet",
        "Chamfer",
        "Revolution",
        "Groove",
        "Hole",
        "Body",
        "Part",
        "Link",
        "Assembly",
        "Joints",
        "Spreadsheet",
        "Cut",
        "Fusion",
        "Common",
    ];
    (digits == 0 || digits >= 3) && usual.contains(&word)
        || name.contains("-axis")
        || name.contains("-plane")
}

/// Replaces the codes of XML by their signs.
fn plain_xml(text: &str) -> String {
    // `&amp;` comes last, as in a page: `&amp;lt;` is the text `&lt;`.
    text.replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", "\"")
        .replace("&apos;", "'")
        .replace("&amp;", "&")
}

/// Removes the tags of a page, and the scripts and styles with their content.
///
/// It is enough to search. It is not a protection: the result must never be shown as HTML.
fn html_text(content: &str) -> String {
    let mut result = String::new();
    let mut rest = content;
    while let Some(start) = rest.find('<') {
        result.push_str(&rest[..start]);
        // A tag separates words, even when nothing else does: `<td>a</td><td>b</td>`.
        result.push('\n');
        let tag = &rest[start..];
        let hidden = ["script", "style"].into_iter().find(|name| {
            tag.get(1..=name.len())
                .is_some_and(|found| found.eq_ignore_ascii_case(name))
        });
        // Lower case keeps the same positions only for ASCII letters, hence this method.
        let end = match hidden {
            Some(name) => tag.to_ascii_lowercase().find(&format!("</{name}")),
            None => tag.find('>').map(|end| end + 1),
        };
        // An unfinished tag at the end of the file holds no text.
        rest = end.map_or("", |end| &tag[end..]);
        // The closing tag of a script would otherwise be read as an opening one for ever.
        if hidden.is_some() {
            rest = rest.find('>').map_or("", |end| &rest[end + 1..]);
        }
    }
    result.push_str(rest);
    // `&amp;` comes last: `&amp;lt;` is the text `&lt;`, not a sign.
    let result = result
        .replace("&nbsp;", " ")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", "\"")
        .replace("&amp;", "&");
    tidy(&result)
}

/// Removes the empty lines and the repeated spaces, which are only layout.
fn tidy(text: &str) -> String {
    text.lines()
        .map(|line| line.split_whitespace().collect::<Vec<_>>().join(" "))
        .filter(|line| !line.is_empty())
        .collect::<Vec<_>>()
        .join("\n")
}

#[cfg(test)]
mod tests {
    use super::{dxf_text, extract_text, html_text, is_automatic, is_searchable, kicad_text};
    use crate::file_tree::FileKind;
    use calamine::Data;

    /// The codes come from real CAD programs: fonts, line breaks, signs and tolerances.
    #[test]
    fn reads_the_texts_of_a_drawing() {
        let drawing = "0\nMTEXT\n8\nNotes\n3\n{\\fArial|b0;Remove \n1\nburrs\\PØ\\H2.5;12 \\S+0.1^-0.2;}\n\
                       0\nLINE\n1\nnot a text\n0\nTEXT\n1\n%%c5 \\U+00B1 1\n0\nTEXT\n1\n%%c5 \\U+00B1 1\n0\nEOF";
        assert_eq!(dxf_text(drawing), "Remove burrs\nØ12 +0.1 -0.2\nØ5 ± 1");
    }

    /// References and signals are searched, coordinates are not.
    #[test]
    fn reads_the_names_of_a_schematic() {
        let schematic = "(symbol (lib_id \"Device:C\")\n  (property \"Reference\" \"C12\" (at 1 2 0))\n\
                         (property \"Datasheet\" \"~\")\n(global_label \"SDA\" (shape input)))";
        assert_eq!(kicad_text(schematic), "C12\nSDA");
    }

    /// A script in a page is code: its words must not give results.
    #[test]
    fn reads_only_the_visible_text_of_a_page() {
        let page = "<style>p{}</style><p>Zero &amp; span<script>let zero = '<p>'</script></p>end<";
        assert_eq!(html_text(page), "Zero & span\nend");
    }

    /// The parts are found by the names of their author, not by those of FreeCAD.
    #[test]
    fn reads_the_names_of_the_parts() {
        // The model of the demonstration, made by FreeCAD itself.
        let model = include_bytes!("../../demo/models/valve.FCStd");
        let parts = extract_text(FileKind::FreecadModel, model).unwrap();
        let names: Vec<_> = parts[0].text.lines().collect();
        assert!(names.contains(&"Glass tube"), "{names:?}");
        assert!(is_automatic("Pad001") && is_automatic("X-axis"));
        assert!(!is_automatic("Pad for the pump") && !is_automatic("M5"));
    }

    /// Measurements are left out, references are kept.
    #[test]
    fn keeps_the_useful_cells() {
        assert!(is_searchable(&Data::String("Filter".into())));
        assert!(is_searchable(&Data::Float(1_234_567.0)));
        assert!(!is_searchable(&Data::Float(12_345.6)));
        assert!(!is_searchable(&Data::Float(12.0)));
    }

    /// A damaged document gives an error, and never stops the program.
    #[test]
    fn reports_damaged_documents() {
        for kind in [FileKind::Pdf, FileKind::Xlsx, FileKind::FreecadModel] {
            assert!(extract_text(kind, b"not a document").is_err(), "{kind:?}");
        }
        assert!(extract_text(FileKind::Text, b" \n ").unwrap().is_empty());
    }
}
