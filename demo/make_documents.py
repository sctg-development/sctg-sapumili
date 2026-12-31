#!/usr/bin/env python3
# Copyright (c) 2025-2026 Ronan LE MEILLAT, SCTG Development
# Licensed under the SCTG Development Non-Commercial License v2.0 (see LICENSE.md).
"""Create invented documents, one per format shown by the viewer.

Binary files are generated rather than committed for two reasons: they cannot be reviewed,
and nobody has to wonder whether a real document slipped in. Source files are plain text,
so they are simply copied from demo/source. Only the Python standard library is used.

Usage: make_documents.py <output folder>
"""

import shutil
import sys
import zipfile
from pathlib import Path


def pdf(title: str, line: str) -> bytes:
    """Return a one-page PDF. Text is limited to ASCII, as the font is not embedded."""
    text = f"BT /F1 28 Tf 72 740 Td ({title}) Tj /F1 14 Tf 0 -40 Td ({line}) Tj ET"
    objects = [
        "<< /Type /Catalog /Pages 2 0 R >>",
        "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R"
        " /Resources << /Font << /F1 5 0 R >> >> >>",
        f"<< /Length {len(text)} >>\nstream\n{text}\nendstream",
        "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    ]
    # Built by hand because the format is simple enough for one page of text.
    out = b"%PDF-1.4\n"
    offsets = []
    for number, body in enumerate(objects, start=1):
        offsets.append(len(out))
        out += f"{number} 0 obj\n{body}\nendobj\n".encode("ascii")
    # The cross-reference table gives the exact position of each object.
    table = "".join(f"{offset:010d} 00000 n \n" for offset in offsets)
    size = len(objects) + 1
    out += (
        f"xref\n0 {size}\n0000000000 65535 f \n{table}"
        f"trailer\n<< /Size {size} /Root 1 0 R >>\nstartxref\n{len(out)}\n%%EOF\n"
    ).encode("ascii")
    return out


def dxf(label: str) -> bytes:
    """Return a flange with four holes, on two layers, with a text."""
    # A DXF file is a list of (group code, value) pairs, one item per line.
    pairs: list[tuple[int, object]] = [
        (0, "SECTION"), (2, "HEADER"), (9, "$ACADVER"), (1, "AC1009"), (0, "ENDSEC"),
        (0, "SECTION"), (2, "TABLES"), (0, "TABLE"), (2, "LAYER"), (70, 2),
    ]
    for name, color in (("OUTLINE", 7), ("HOLES", 1)):
        pairs += [(0, "LAYER"), (2, name), (70, 0), (62, color), (6, "CONTINUOUS")]
    pairs += [(0, "ENDTAB"), (0, "ENDSEC"), (0, "SECTION"), (2, "ENTITIES")]
    # Millimetres, with the origin at the lower left corner as in any drawing.
    corners = [(0, 0), (120, 0), (120, 80), (0, 80)]
    for (x1, y1), (x2, y2) in zip(corners, corners[1:] + corners[:1]):
        pairs += [(0, "LINE"), (8, "OUTLINE"), (10, x1), (20, y1), (11, x2), (21, y2)]
    # A large bore in the middle and a fixing hole near each corner.
    for x, y, radius in ((60, 40, 22), (12, 12, 4), (108, 12, 4), (108, 68, 4), (12, 68, 4)):
        pairs += [(0, "CIRCLE"), (8, "HOLES"), (10, x), (20, y), (40, radius)]
    # The text checks that fonts are found: without them, viewers leave texts out silently.
    pairs += [(0, "TEXT"), (8, "OUTLINE"), (10, 34), (20, 68), (40, 6), (1, label)]
    pairs += [(0, "ENDSEC"), (0, "EOF")]
    return "".join(f"{code}\n{value}\n" for code, value in pairs).encode("ascii")


def write_gerber(source: Path, path: Path) -> None:
    """Pack the manufacturing files of a board into one archive, as they are sent to a factory.

    `source` is the folder of the files, `path` the archive to create.
    """
    with zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED) as archive:
        # Sorted, so that the archive does not depend on the computer. The names are kept: the
        # viewer recognizes each layer by its extension.
        for file in sorted(source.iterdir()):
            archive.write(file, file.name)


def write_xlsx(path: Path) -> None:
    """Write the smallest valid workbook: one sheet with a few cells."""
    rows = [("Part", "Quantity"), ("Flange", 2), ("Screw M4", 8)]
    # Texts are stored inside the cells, which avoids a separate table of strings.
    cells = "".join(
        "<row>" + "".join(
            f'<c t="inlineStr"><is><t>{v}</t></is></c>' if isinstance(v, str) else f"<c><v>{v}</v></c>"
            for v in row
        ) + "</row>"
        for row in rows
    )
    # Addresses of the format itself. Nothing is downloaded from them.
    main = "http://schemas.openxmlformats.org/spreadsheetml/2006/main"
    office = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
    package = "http://schemas.openxmlformats.org/package/2006"
    mime = "application/vnd.openxmlformats-officedocument.spreadsheetml"
    with zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED) as archive:
        # Spreadsheet programs refuse the file when one of these five parts is missing.
        archive.writestr("[Content_Types].xml", (
            f'<Types xmlns="{package}/content-types">'
            '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
            f'<Override PartName="/xl/workbook.xml" ContentType="{mime}.sheet.main+xml"/>'
            f'<Override PartName="/xl/s1.xml" ContentType="{mime}.worksheet+xml"/></Types>'
        ))
        archive.writestr("_rels/.rels", (
            f'<Relationships xmlns="{package}/relationships">'
            f'<Relationship Id="r1" Type="{office}/officeDocument" Target="xl/workbook.xml"/></Relationships>'
        ))
        archive.writestr("xl/workbook.xml", (
            f'<workbook xmlns="{main}" xmlns:r="{office}"><sheets>'
            '<sheet name="Parts" sheetId="1" r:id="r1"/></sheets></workbook>'
        ))
        archive.writestr("xl/_rels/workbook.xml.rels", (
            f'<Relationships xmlns="{package}/relationships">'
            f'<Relationship Id="r1" Type="{office}/worksheet" Target="s1.xml"/></Relationships>'
        ))
        archive.writestr("xl/s1.xml", f'<worksheet xmlns="{main}"><sheetData>{cells}</sheetData></worksheet>')


def schematic(uuid: str, title: str, body: str) -> str:
    """Return a KiCad 8 schematic holding one title and the given content."""
    return f"""(kicad_sch (version 20231120) (generator "demo") (generator_version "8.0")
  (uuid "{uuid}")
  (paper "A5")
  (lib_symbols)
  (text "{title}" (exclude_from_sim no) (at 30 30 0) (effects (font (size 5 5)) (justify left)))
{body})
"""


def write_schematics(folder: Path) -> None:
    """Write a schematic made of two sheets, to try the navigation between them."""
    root, sheet = "11111111-1111-4111-8111-111111111111", "22222222-2222-4222-8222-222222222222"
    hidden = "(effects (font (size 1.27 1.27)) (justify left top))"
    # The sheet is in a sub-folder, as in many real projects.
    link = f"""  (sheet (at 40 45) (size 40 20)
    (stroke (width 0.2) (type solid)) (fill (color 0 0 0 0)) (uuid "{sheet}")
    (property "Sheetname" "Valve" (at 40 44 0) (effects (font (size 2 2)) (justify left bottom)))
    (property "Sheetfile" "sheets/valve.kicad_sch" (at 40 66 0) {hidden})
    (instances (project "watering" (path "/{root}" (page "2")))))
  (sheet_instances (path "/" (page "1")))
"""
    (folder / "sheets").mkdir(parents=True)
    (folder / "watering.kicad_sch").write_text(schematic(root, "DEMO WATERING", link), encoding="utf-8")
    valve = schematic("33333333-3333-4333-8333-333333333333", "DEMO VALVE", "")
    (folder / "sheets/valve.kicad_sch").write_text(valve, encoding="utf-8")


def main() -> int:
    """Write every document below the folder given on the command line."""
    # No default folder: the script overwrites files, so the choice must be explicit.
    if len(sys.argv) != 2:
        print(__doc__)
        return 2
    root = Path(sys.argv[1])
    # The top folders are the sections of the site; `en` and `fr` are its languages.
    # `Source` is missing here on purpose: the copy below refuses an existing folder.
    for folder in ("Manuals/en/internal", "Manuals/fr/internal", "Plans", "Boards"):
        (root / folder).mkdir(parents=True, exist_ok=True)
    (root / "Manuals/en/guide.pdf").write_bytes(pdf("Demonstration", "This document is invented."))
    (root / "Manuals/fr/guide.pdf").write_bytes(pdf("Demonstration", "Ce document est fictif."))
    # Pages with a table, a picture and links to the other documents.
    here = Path(__file__).parent
    for language in ("en", "fr"):
        folder = root / "Manuals" / language
        shutil.copy(here / f"pages/start.{language}.md", folder / "start.md")
        shutil.copy(here / "portal/garden.svg", folder)
    # Each in one language only: the search by meaning finds them from the others.
    for name, language in (("winter", "en"), ("insects", "en"), ("compost", "fr")):
        shutil.copy(here / f"pages/{name}.{language}.md", root / "Manuals" / language / f"{name}.md")
    # In a public section, but only for the staff: see the access rules of the portal.
    (root / "Manuals/en/internal/repair.pdf").write_bytes(pdf("Repair", "For the staff only."))
    (root / "Manuals/fr/internal/repair.pdf").write_bytes(pdf("Reparation", "Pour les employes."))
    # Plans need no language folder: a drawing is the same for everyone.
    # Made by FreeCAD, which few machines have: see `make_model.py`.
    shutil.copy(here / "models/valve.FCStd", root / "Plans")
    (root / "Plans/flange.dxf").write_bytes(dxf("DEMO FLANGE"))
    # One folder per language, to try the colours and the navigation between files.
    shutil.copytree(here / "source", root / "Source")
    # A real board, by others: its folder says where it comes from and under which licence.
    board = root / "Boards/RP2040 (third party)"
    shutil.copytree(here / "third-party/rp2040-minimal", board)
    # The same board, ready for manufacturing. The double extension tells it from an ordinary archive.
    write_gerber(here / "third-party/rp2040-minimal-gerbers", board / "RP2040-minimal.gerber.zip")
    write_schematics(root / "Boards/watering")
    write_xlsx(root / "Boards/parts.xlsx")
    return 0


if __name__ == "__main__":
    sys.exit(main())
