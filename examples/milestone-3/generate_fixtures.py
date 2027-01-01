#!/usr/bin/env python3
"""Generate the synthetic Milestone 3 coursework fixtures.

Standard library only. No pip installs are needed.

    python generate_fixtures.py             # verify in memory, then write files beside this script
    python generate_fixtures.py --dry-run   # verify in memory only, write nothing

Every name, room, date and identifier is fictional. Timestamps and object IDs are fixed, so
repeated runs with the same Python and zlib versions produce identical bytes.
"""
from __future__ import annotations

import csv
import datetime as dt
import hashlib
import io
import json
import subprocess
import re
import sys
import xml.etree.ElementTree as ET
import zipfile
import zlib
from pathlib import Path
from xml.sax.saxutils import escape

HERE = Path(__file__).resolve().parent
ZIP_TIME = (2026, 12, 28, 0, 0, 0)
CREATED = "2026-12-28T00:00:00Z"

W_NS = ('xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" '
        'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"')
M_NS = "http://schemas.openxmlformats.org/spreadsheetml/2006/main"
R_NS = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
W = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
M = "{" + M_NS + "}"
REL_DOC = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
PKG_REL = "http://schemas.openxmlformats.org/package/2006/relationships"

# ---------------------------------------------------------------- shared facts
# Fictional college, module and rooms. Every generated file uses these values.
ROOMS = [
    # room, seats, step-free, induction loop, adjustable desk, note
    ("1.08", 6, "Yes", "Yes", "Yes", "Level 1 entrance, step-free route"),
    ("2.14", 8, "Yes", "No", "Yes", "Quiet room, no induction loop"),
    ("3.02", 4, "No", "Yes", "No", "Reached by stairs only"),
]
SEATS = {r[0]: r[1] for r in ROOMS}
NOTE = {r[0]: r[5] for r in ROOMS}

# session date, start, end, room, booking opens (datetime)
SESSIONS = [
    (dt.date(2027, 3, 8), "09:00", "11:00", "1.08", dt.datetime(2027, 2, 22, 8, 0)),
    (dt.date(2027, 3, 8), "11:00", "13:00", "2.14", dt.datetime(2027, 2, 22, 8, 0)),
    (dt.date(2027, 3, 12), "13:00", "15:00", "2.14", dt.datetime(2027, 2, 26, 8, 0)),
    (dt.date(2027, 3, 12), "15:00", "17:00", "1.08", dt.datetime(2027, 2, 26, 8, 0)),
]

# session date, room, request status, access need (synthetic request log, no personal data)
REQUESTS = [
    ("REQ-001", "1.08", "2027-03-08", "09:00", "11:00", "Step-free route", "Confirmed"),
    ("REQ-002", "2.14", "2027-03-08", "11:00", "13:00", "Quiet space", "Confirmed"),
    ("REQ-003", "3.02", "2027-03-12", "13:00", "15:00", "Step-free route", "Declined"),
]

FOOTNOTE_TEXT = "Room 3.02 is reached by stairs only, so do not describe it as step-free."

# ---------------------------------------------------------------- sanity checks on the facts
for session_date, _, _, _, opens in SESSIONS:
    assert (session_date - opens.date()).days == 14, "bookings open 14 days before the session"
    assert opens.hour == 8 and opens.minute == 0
assert dt.date(2027, 3, 8).strftime("%A") == "Monday"
assert dt.date(2027, 3, 12).strftime("%A") == "Friday"
assert dt.date(2027, 2, 22).strftime("%A") == "Monday"
assert dt.date(2027, 2, 26).strftime("%A") == "Friday"

SCAN_W, SCAN_H = 1530, 1980

# ---------------------------------------------------------------- PDF writer
def pdf_escape(text: str) -> str:
    return text.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")


def L(text: str) -> tuple[str, int, str]:
    return ("F1", 12, text)


def H(text: str) -> tuple[str, int, str]:
    return ("F2", 16, text)


def text_content(lines: list[tuple[str, int, str]]) -> bytes:
    ops = ["BT"]
    y = 720
    for font, size, text in lines:
        assert len(text) <= 80, f"native line too long for the page: {text!r}"
        assert text.isascii(), f"native PDF text must be ASCII: {text!r}"
        ops.append(f"/{font} {size} Tf")
        ops.append(f"1 0 0 1 72 {y} Tm")
        if text:
            ops.append(f"({pdf_escape(text)}) Tj")
        y -= size + 10
    ops.append("ET")
    return "\n".join(ops).encode("ascii")


def render_scan(lines: list[str]) -> bytes:
    """Render realistic print with the installed Windows font, without adding a text layer."""
    result = subprocess.run(
        ["powershell.exe", "-NoProfile", "-NonInteractive", "-File", str(HERE / "render_scan.ps1")],
        input=json.dumps(lines).encode("ascii"), stdout=subprocess.PIPE, check=True,
    )
    stride = (SCAN_W * 3 + 3) & ~3
    assert len(result.stdout) == stride * SCAN_H
    return b"".join(result.stdout[y:y + SCAN_W * 3:3] for y in range(0, len(result.stdout), stride))


class PdfWriter:
    def __init__(self, title: str):
        self.title = title
        self.objects: list[bytes] = []

    def add(self, body: bytes) -> int:
        self.objects.append(body)
        return len(self.objects)

    def stream(self, entries: str, data: bytes) -> int:
        head = f"<< {entries} /Length {len(data)} >>".encode("ascii")
        return self.add(head + b"\nstream\n" + data + b"\nendstream")

    def render(self, pages: list[tuple[bytes, list[tuple[str, int]]]]) -> bytes:
        catalog = self.add(b"")
        pages_root = self.add(b"")
        info = self.add(
            f"<< /Title ({pdf_escape(self.title)}) /Producer (CourseworkAgent fixture generator) "
            f"/CreationDate (D:20261228000000Z) >>".encode("ascii"))
        f1 = self.add(b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>")
        f2 = self.add(b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>")
        page_ids = []
        for content, images in pages:
            contents = self.stream("", content)
            xobjects = "".join(f"/{name} {oid} 0 R " for name, oid in images)
            resources = f"<< /Font << /F1 {f1} 0 R /F2 {f2} 0 R >>"
            if images:
                resources += f" /XObject << {xobjects}>>"
            resources += " >>"
            page_ids.append(self.add(
                f"<< /Type /Page /Parent {pages_root} 0 R /MediaBox [0 0 612 792] "
                f"/Contents {contents} 0 R /Resources {resources} >>".encode("ascii")))
        kids = " ".join(f"{pid} 0 R" for pid in page_ids)
        self.objects[pages_root - 1] = f"<< /Type /Pages /Kids [{kids}] /Count {len(page_ids)} >>".encode("ascii")
        self.objects[catalog - 1] = f"<< /Type /Catalog /Pages {pages_root} 0 R >>".encode("ascii")
        out = bytearray(b"%PDF-1.7\n%\xe2\xe3\xcf\xd3\n")
        offsets = []
        for number, body in enumerate(self.objects, start=1):
            offsets.append(len(out))
            out += f"{number} 0 obj\n".encode("ascii") + body + b"\nendobj\n"
        xref_at = len(out)
        out += f"xref\n0 {len(self.objects) + 1}\n0000000000 65535 f \n".encode("ascii")
        for off in offsets:
            out += f"{off:010d} 00000 n \n".encode("ascii")
        out += (f"trailer\n<< /Size {len(self.objects) + 1} /Root {catalog} 0 R /Info {info} 0 R >>\n"
                f"startxref\n{xref_at}\n%%EOF\n").encode("ascii")
        return bytes(out)


def image_page_pdf(title: str, scan_lines: list[str]) -> bytes:
    writer = PdfWriter(title)
    image = writer.stream(
        f"/Type /XObject /Subtype /Image /Width {SCAN_W} /Height {SCAN_H} "
        "/ColorSpace /DeviceGray /BitsPerComponent 8 /Filter /FlateDecode",
        zlib.compress(render_scan(scan_lines), 9))
    return writer.render([(b"q 612 0 0 792 0 0 cm /Im1 Do Q", [("Im1", image)])])


# ---------------------------------------------------------------- coursework text
BRIEF_PAGES = [
    [H("LSD210 Library Services Design: assessment brief"), L(""),
     L("Module: LSD210 Library Services Design, Alder Park College (fictional)"),
     L("Assessment: Accessible Study Room Booking Guide (100 percent)"), L(""),
     L("Submission deadline: 16:00 UK time (GMT) on Friday 12 March 2027."),
     L("Submit through the course portal as two Word documents."),
     L("Late work loses 5 percent of the mark per working day, up to 5 working days."), L(""),
     L("Deliverable 1: booking guide, Word document, up to 2 pages."),
     L("Deliverable 2: rationale, Word document, 600 words (540 to 660 accepted)."),
     L("Use room-schedule.xlsx and room-calendar.csv for rooms and sessions."),
     L("Use booking-supplement.docx for the booking calendar.")],
    [H("Marking criteria"), L(""),
     L("Criterion A: Accessibility, 40 percent."),
     L("Criterion B: Booking information, 30 percent."),
     L("Criterion C: Rationale, 30 percent."),
     L("Pass mark: 40 percent."), L(""),
     H("Booking rules to apply"), L(""),
     L("Bookings open at 08:00, 14 days before the session date."),
     L("Each student may book up to 2 hours per day."),
     L("Cancel at least 2 hours before the start time."),
     L("Friday closes at 17:00.")],
]

MIXED_PAGES = [
    ("native", [H("Submission reminder"), L(""),
                L("Friday 12 March 2027, 16:00 UK time (GMT). Upload to the course portal."),
                L("Check each booking date and time against page 2 before you write.")]),
    ("scan", ["ROOM AVAILABILITY WEEK OF 8 MARCH 2027", "",
              "MON 08 MAR 09:00 TO 11:00 ROOM 1.08",
              "MON 08 MAR 11:00 TO 13:00 ROOM 2.14",
              "FRI 12 MAR 13:00 TO 15:00 ROOM 2.14",
              "FRI 12 MAR 15:00 TO 17:00 ROOM 1.08", "",
              "BOOKINGS FOR 8 MAR OPEN 08:00 ON 22 FEB",
              "BOOKINGS FOR 12 MAR OPEN 08:00 ON 26 FEB"]),
    ("native", [H("Submission checklist"), L(""),
                L("1. Booking guide: up to 2 pages, Word."),
                L("2. Rationale: 600 words (540 to 660 accepted), Word."),
                L("3. Every time matches room-calendar.csv."),
                L("4. Submit by 16:00 GMT on Friday 12 March 2027.")]),
]

IMAGE_ONLY_LINES = [
    "ALDER PARK COLLEGE LIBRARY",
    "ACCESSIBLE STUDY ROOM BOOKING NOTICE", "",
    "BOOKINGS OPEN AT 08:00 14 DAYS BEFORE",
    "THE SESSION DATE",
    "MAXIMUM 2 HOURS PER STUDENT PER DAY",
    "FRIDAY CLOSING TIME 17:00", "",
    "STEP-FREE ROOMS: 1.08 AND 2.14",
    "ROOM 3.02 IS REACHED BY STAIRS ONLY", "",
    "SUBMIT BOOKING GUIDE BY 16:00 GMT",
    "ON FRIDAY 12 MARCH 2027",
]


def brief_native_pdf() -> bytes:
    writer = PdfWriter("LSD210 assessment brief")
    return writer.render([(text_content(page), []) for page in BRIEF_PAGES])


def brief_mixed_pdf() -> bytes:
    writer = PdfWriter("LSD210 submission pack")
    pages = []
    for kind, content in MIXED_PAGES:
        if kind == "native":
            pages.append((text_content(content), []))
        else:
            image_id = writer.stream(
                f"/Type /XObject /Subtype /Image /Width {SCAN_W} /Height {SCAN_H} "
                "/ColorSpace /DeviceGray /BitsPerComponent 8 /Filter /FlateDecode",
                zlib.compress(render_scan(content), 9))
            pages.append((b"q 612 0 0 792 0 0 cm /Im1 Do Q", [("Im1", image_id)]))
    return writer.render(pages)


# ---------------------------------------------------------------- Word (.docx)
def run_text(text: str) -> str:
    return f'<w:r><w:t xml:space="preserve">{escape(text)}</w:t></w:r>'


def para(text: str, style: str | None = None, extra: str = "") -> str:
    ppr = f'<w:pPr><w:pStyle w:val="{style}"/></w:pPr>' if style else ""
    return f"<w:p>{ppr}{run_text(text) if text else ''}{extra}</w:p>"


def table(rows: list[list[str]], widths=(3800, 5200)) -> str:
    borders = "".join(
        f'<w:{side} w:val="single" w:sz="4" w:space="0" w:color="808080"/>'
        for side in ("top", "left", "bottom", "right", "insideH", "insideV"))
    grid = "".join(f'<w:gridCol w:w="{w}"/>' for w in widths)
    out = (f'<w:tbl><w:tblPr><w:tblW w:w="{sum(widths)}" w:type="dxa"/>'
           f"<w:tblBorders>{borders}</w:tblBorders></w:tblPr><w:tblGrid>{grid}</w:tblGrid>")
    for index, row in enumerate(rows):
        trpr = "<w:trPr><w:tblHeader/></w:trPr>" if index == 0 else ""
        cells = "".join(
            f'<w:tc><w:tcPr><w:tcW w:w="{w}" w:type="dxa"/></w:tcPr>{para(cell)}</w:tc>'
            for cell, w in zip(row, widths))
        out += f"<w:tr>{trpr}{cells}</w:tr>"
    return out + "</w:tbl>"


STYLES_XML = (
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
    f"<w:styles {W_NS}>"
    '<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri"/>'
    '<w:sz w:val="22"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="120"/>'
    "</w:pPr></w:pPrDefault></w:docDefaults>"
    '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>'
    '<w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:basedOn w:val="Normal"/>'
    '<w:qFormat/><w:rPr><w:b/><w:sz w:val="36"/></w:rPr></w:style>'
    '<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/>'
    '<w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="240"/>'
    '<w:outlineLvl w:val="0"/></w:pPr><w:rPr><w:b/><w:sz w:val="30"/></w:rPr></w:style>'
    '<w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:basedOn w:val="Normal"/>'
    '<w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="200"/>'
    '<w:outlineLvl w:val="1"/></w:pPr><w:rPr><w:b/><w:sz w:val="26"/></w:rPr></w:style>'
    # Custom heading: not a built-in heading name, but the outline level makes it a section heading.
    '<w:style w:type="paragraph" w:customStyle="1" w:styleId="RubricHeading"><w:name w:val="Rubric Heading"/>'
    '<w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/>'
    '<w:spacing w:before="200"/><w:outlineLvl w:val="1"/></w:pPr><w:rPr><w:b/><w:color w:val="1F3864"/>'
    "<w:sz w:val=\"24\"/></w:rPr></w:style>"
    '<w:style w:type="paragraph" w:styleId="FootnoteText"><w:name w:val="footnote text"/>'
    '<w:basedOn w:val="Normal"/><w:pPr><w:spacing w:after="0"/></w:pPr><w:rPr><w:sz w:val="18"/></w:rPr></w:style>'
    "</w:styles>"
)


def build_docx(title: str, body: str, header_text: str | None = None,
               footnote: bool = False) -> bytes:
    sect_header = '<w:headerReference w:type="default" r:id="rIdHeader1"/>' if header_text else ""
    sect = (f"<w:sectPr>{sect_header}<w:pgSz w:w=\"11906\" w:h=\"16838\"/>"
            '<w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" '
            'w:header="708" w:footer="708" w:gutter="0"/></w:sectPr>')
    document = (f'<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
                f"<w:document {W_NS}><w:body>{body}{sect}</w:body></w:document>")
    doc_rels = ['<Relationship Id="rIdStyles" Type="%s/styles" Target="styles.xml"/>' % REL_DOC]
    overrides = [
        ("/word/document.xml", "application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"),
        ("/word/styles.xml", "application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"),
        ("/docProps/core.xml", "application/vnd.openxmlformats-package.core-properties+xml"),
    ]
    entries = {}
    if header_text:
        doc_rels.append('<Relationship Id="rIdHeader1" Type="%s/header" Target="header1.xml"/>' % REL_DOC)
        overrides.append(("/word/header1.xml",
                          "application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml"))
        entries["word/header1.xml"] = (
            f'<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:hdr {W_NS}>'
            f"{para(header_text)}</w:hdr>")
    if footnote:
        doc_rels.append('<Relationship Id="rIdFootnotes" Type="%s/footnotes" Target="footnotes.xml"/>' % REL_DOC)
        overrides.append(("/word/footnotes.xml",
                          "application/vnd.openxmlformats-officedocument.wordprocessingml.footnotes+xml"))
        entries["word/footnotes.xml"] = (
            f'<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:footnotes {W_NS}>'
            '<w:footnote w:type="separator" w:id="-1"><w:p><w:r><w:separator/></w:r></w:p></w:footnote>'
            '<w:footnote w:type="continuationSeparator" w:id="0"><w:p><w:r><w:continuationSeparator/></w:r></w:p></w:footnote>'
            '<w:footnote w:id="1"><w:p><w:pPr><w:pStyle w:val="FootnoteText"/></w:pPr>'
            '<w:r><w:rPr><w:vertAlign w:val="superscript"/></w:rPr><w:footnoteRef/></w:r>'
            f"{run_text(' ' + FOOTNOTE_TEXT)}</w:p></w:footnote></w:footnotes>")
    content_types = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
        '<Default Extension="xml" ContentType="application/xml"/>'
        + "".join(f'<Override PartName="{part}" ContentType="{ctype}"/>' for part, ctype in overrides)
        + "</Types>")
    root_rels = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
        f'<Relationships xmlns="{PKG_REL}">'
        f'<Relationship Id="rId1" Type="{REL_DOC}/officeDocument" Target="word/document.xml"/>'
        '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>'
        "</Relationships>")
    core = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
        '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" '
        'xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" '
        'xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">'
        f"<dc:title>{escape(title)}</dc:title><dc:creator>Synthetic fixture generator</dc:creator>"
        f'<dcterms:created xsi:type="dcterms:W3CDTF">{CREATED}</dcterms:created>'
        f'<dcterms:modified xsi:type="dcterms:W3CDTF">{CREATED}</dcterms:modified></cp:coreProperties>')
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=9) as zf:
        def put(name: str, text: str) -> None:
            info = zipfile.ZipInfo(name, date_time=ZIP_TIME)
            info.compress_type = zipfile.ZIP_DEFLATED
            zf.writestr(info, text.encode("utf-8"))
        put("[Content_Types].xml", content_types)
        put("_rels/.rels", root_rels)
        put("docProps/core.xml", core)
        put("word/document.xml", document)
        put("word/styles.xml", STYLES_XML)
        put("word/_rels/document.xml.rels",
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
            f'<Relationships xmlns="{PKG_REL}">' + "".join(doc_rels) + "</Relationships>")
        for name, text in entries.items():
            put(name, text)
    return buffer.getvalue()


def rubric_docx() -> bytes:
    body = "".join([
        para("Accessible Study Room Booking Guide: marking rubric", "Title"),
        para("Alder Park College, LSD210 Library Services Design (fictional)."),
        para("Assessment overview", "Heading1"),
        para("Submit by 16:00 UK time (GMT) on Friday 12 March 2027 through the course portal."),
        para("Criterion A: Accessibility (40 percent)", "RubricHeading"),
        para("Each recommended room must show a step-free route, an induction loop or a reason for not "
             "offering one, and an accessible booking channel."),
        para("Criterion B: Booking information (30 percent)", "RubricHeading"),
        para("Use this fact table for every date and time in the guide. Each value must match the room schedule."),
        table([
            ["Fact", "Value"],
            ["Booking opens", "08:00, 14 days before the session"],
            ["Maximum per student per day", "2 hours"],
            ["Friday closing time", "17:00"],
            ["Cancellation notice", "2 hours before the start time"],
        ]),
        para("Criterion C: Rationale (30 percent)", "RubricHeading"),
        para("Write 600 words (540 to 660 accepted). Cite the room schedule by sheet and cell, "
             "for example Rooms sheet, cell B3.",
             extra='<w:r><w:rPr><w:vertAlign w:val="superscript"/></w:rPr><w:footnoteReference w:id="1"/></w:r>'),
        para("Pass mark: 40 percent. Late work loses 5 percent of the mark per working day, up to 5 working days."),
    ])
    return build_docx("Accessible Study Room Booking Guide: marking rubric", body,
                      header_text="Internal moderation copy: do not issue to students", footnote=True)


def supplement_docx() -> bytes:
    body = "".join([
        para("Room booking supplement", "Title"),
        para("Alder Park College library, synthetic example for LSD210."),
        para("Booking calendar supplement", "Heading1"),
        para("Bookings for Monday 8 March 2027 open at 08:00 on Monday 22 February 2027."),
        para("Bookings for Friday 12 March 2027 open at 08:00 on Friday 26 February 2027."),
        para("Room access", "Heading2"),
        para("Rooms 1.08 and 2.14 are step-free. Room 3.02 is reached by stairs only."),
        para("Monday to Thursday slots run from 09:00 to 19:00 in two-hour blocks. Friday closes at 17:00."),
    ])
    return build_docx("Room booking supplement", body)


# ---------------------------------------------------------------- Excel (.xlsx)
EXCEL_EPOCH = dt.datetime(1899, 12, 30)


def col_letter(index: int) -> str:
    return chr(ord("A") + index)


def excel_value(value) -> tuple[str, str, int]:
    """Return (kind, text, style index). kind is 's' for shared string or 'n' for number."""
    if isinstance(value, dt.datetime):
        delta = value - EXCEL_EPOCH
        return "n", repr(delta.days + delta.seconds / 86400), 3
    if isinstance(value, dt.date):
        return "n", str((value - EXCEL_EPOCH.date()).days), 1
    if isinstance(value, tuple) and value[0] == "time":
        hours, minutes = map(int, value[1].split(":"))
        return "n", repr((hours * 60 + minutes) / 1440), 2
    if isinstance(value, int):
        return "n", str(value), 0
    return "s", str(value), 0


def build_xlsx(sheets: list[tuple[str, list[list]]]) -> bytes:
    shared: list[str] = []
    shared_index: dict[str, int] = {}
    sheet_xml = []
    for number, (name, rows) in enumerate(sheets, start=1):
        cols = "".join(
            f'<col min="{i}" max="{i}" width="{18 if i > 1 else 12}" customWidth="1"/>'
            for i in range(1, max(len(r) for r in rows) + 1))
        data = []
        for r_index, row in enumerate(rows, start=1):
            cells = []
            for c_index, value in enumerate(row):
                ref = f"{col_letter(c_index)}{r_index}"
                kind, text, style = excel_value(value)
                if r_index == 1 and kind == "s":
                    style = 4  # bold header
                if kind == "s":
                    if text not in shared_index:
                        shared_index[text] = len(shared)
                        shared.append(text)
                    cells.append(f'<c r="{ref}" t="s" s="{style}"><v>{shared_index[text]}</v></c>')
                else:
                    cells.append(f'<c r="{ref}" s="{style}"><v>{text}</v></c>')
            data.append(f'<row r="{r_index}">{"".join(cells)}</row>')
        sheet_xml.append(
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
            f'<worksheet xmlns="{M_NS}" xmlns:r="{R_NS}"><cols>{cols}</cols>'
            f"<sheetData>{''.join(data)}</sheetData></worksheet>")
    styles = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
        f'<styleSheet xmlns="{M_NS}">'
        '<numFmts count="3"><numFmt numFmtId="164" formatCode="dd/mm/yyyy"/>'
        '<numFmt numFmtId="165" formatCode="hh:mm"/><numFmt numFmtId="166" formatCode="dd/mm/yyyy hh:mm"/></numFmts>'
        '<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font>'
        '<font><b/><sz val="11"/><name val="Calibri"/></font></fonts>'
        '<fills count="2"><fill><patternFill patternType="none"/></fill>'
        '<fill><patternFill patternType="gray125"/></fill></fills>'
        '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>'
        '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
        '<cellXfs count="5">'
        '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'
        '<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>'
        '<xf numFmtId="165" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>'
        '<xf numFmtId="166" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>'
        '<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>'
        '</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>'
        "</styleSheet>")
    shared_xml = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
        f'<sst xmlns="{M_NS}" count="{len(shared)}" uniqueCount="{len(shared)}">'
        + "".join(f"<si><t>{escape(s)}</t></si>" for s in shared) + "</sst>")
    workbook = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
        f'<workbook xmlns="{M_NS}" xmlns:r="{R_NS}"><sheets>'
        + "".join(f'<sheet name="{escape(name)}" sheetId="{i}" r:id="rId{i}"/>'
                  for i, (name, _) in enumerate(sheets, start=1))
        + "</sheets></workbook>")
    sheet_count = len(sheets)
    wb_rels = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
        f'<Relationships xmlns="{PKG_REL}">'
        + "".join(f'<Relationship Id="rId{i}" Type="{REL_DOC}/worksheet" Target="worksheets/sheet{i}.xml"/>'
                  for i in range(1, sheet_count + 1))
        + f'<Relationship Id="rId{sheet_count + 1}" Type="{REL_DOC}/styles" Target="styles.xml"/>'
        + f'<Relationship Id="rId{sheet_count + 2}" Type="{REL_DOC}/sharedStrings" Target="sharedStrings.xml"/>'
        + "</Relationships>")
    root_rels = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
        f'<Relationships xmlns="{PKG_REL}">'
        f'<Relationship Id="rId1" Type="{REL_DOC}/officeDocument" Target="xl/workbook.xml"/>'
        "</Relationships>")
    overrides = [
        ("/xl/workbook.xml", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"),
        ("/xl/styles.xml", "application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"),
        ("/xl/sharedStrings.xml", "application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"),
    ] + [(f"/xl/worksheets/sheet{i}.xml",
          "application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml")
         for i in range(1, sheet_count + 1)]
    content_types = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
        '<Default Extension="xml" ContentType="application/xml"/>'
        + "".join(f'<Override PartName="{p}" ContentType="{c}"/>' for p, c in overrides)
        + "</Types>")
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=9) as zf:
        def put(name: str, text: str) -> None:
            info = zipfile.ZipInfo(name, date_time=ZIP_TIME)
            info.compress_type = zipfile.ZIP_DEFLATED
            zf.writestr(info, text.encode("utf-8"))
        put("[Content_Types].xml", content_types)
        put("_rels/.rels", root_rels)
        put("xl/workbook.xml", workbook)
        put("xl/_rels/workbook.xml.rels", wb_rels)
        for i, xml_text in enumerate(sheet_xml, start=1):
            put(f"xl/worksheets/sheet{i}.xml", xml_text)
        put("xl/styles.xml", styles)
        put("xl/sharedStrings.xml", shared_xml)
    return buffer.getvalue()


def schedule_workbook() -> bytes:
    rooms_rows = [["Room", "Seats", "Step-free access", "Induction loop", "Adjustable desk", "Notes"]]
    for room, seats, step_free, loop, desk, note in ROOMS:
        rooms_rows.append([room, seats, step_free, loop, desk, note])
    booking_rows = [["Session date", "Start", "End", "Room", "Booking opens"]]
    for session_date, start, end, room, opens in SESSIONS:
        booking_rows.append([session_date, ("time", start), ("time", end), room, opens])
    return build_xlsx([("Rooms", rooms_rows), ("Bookings", booking_rows)])


# ---------------------------------------------------------------- CSV and TSV
def calendar_csv() -> bytes:
    buffer = io.StringIO()
    writer = csv.writer(buffer, lineterminator="\r\n")
    writer.writerow(["Session date", "Start", "End", "Room", "Seats", "Step-free access",
                     "Booking opens", "Notes"])
    for session_date, start, end, room, opens in SESSIONS:
        writer.writerow([
            session_date.strftime("%d/%m/%Y"), start, end, room, SEATS[room],
            next(r[2] for r in ROOMS if r[0] == room),
            opens.strftime("%d/%m/%Y %H:%M"), NOTE[room],
        ])
    return buffer.getvalue().encode("utf-8")


def requests_tsv() -> bytes:
    lines = ["\t".join(["Request ID", "Room", "Session date", "Start", "End", "Access need", "Status"])]
    lines += ["\t".join(row) for row in REQUESTS]
    return ("\n".join(lines) + "\n").encode("utf-8")


# ---------------------------------------------------------------- build
def build_all() -> dict[str, bytes]:
    return {
        "brief-native.pdf": brief_native_pdf(),
        "brief-image-only.pdf": image_page_pdf("Scanned booking notice", IMAGE_ONLY_LINES),
        "brief-mixed-native-image.pdf": brief_mixed_pdf(),
        "rubric-criteria.docx": rubric_docx(),
        "booking-supplement.docx": supplement_docx(),
        "room-schedule.xlsx": schedule_workbook(),
        "room-calendar.csv": calendar_csv(),
        "booking-requests.tsv": requests_tsv(),
    }


# ---------------------------------------------------------------- verification (reads back the bytes)
TJ = re.compile(rb"\(((?:\\.|[^\\)])*)\)\s*Tj")


def unescape_pdf(raw: bytes) -> str:
    return re.sub(rb"\\(.)", lambda m: m.group(1), raw).decode("latin-1")


def pdf_objects(data: bytes) -> list[tuple[int, bytes, bytes | None]]:
    """Return (object number, dictionary bytes, decoded stream or None) in file order."""
    out = []
    for m in re.finditer(rb"(\d+) 0 obj\n(.*?)\nendobj", data, re.S):
        body = m.group(2)
        if b"\nstream\n" in body:
            head, rest = body.split(b"\nstream\n", 1)
            raw = rest[: rest.rindex(b"\nendstream")]
            decoded = zlib.decompress(raw) if b"/FlateDecode" in head else raw
            out.append((int(m.group(1)), head, decoded))
        else:
            out.append((int(m.group(1)), body, None))
    return out


def check_pdf_structure(name: str, data: bytes, problems: list[str]) -> None:
    startxref = int(re.search(rb"startxref\n(\d+)\n%%EOF\n$", data).group(1))
    if data[startxref:startxref + 4] != b"xref":
        problems.append(f"{name}: startxref does not point to xref")
        return
    table = data[startxref:].split(b"\n")
    count = int(table[1].split()[1])
    for number in range(1, count):
        entry = table[2 + number]
        offset = int(entry[:10])
        if not data[offset:].startswith(f"{number} 0 obj".encode("ascii")):
            problems.append(f"{name}: xref entry {number} is wrong")


def pdf_page_texts(name: str, data: bytes, problems: list[str]) -> tuple[list[str], int]:
    check_pdf_structure(name, data, problems)
    pages, images = [], 0
    for _, head, decoded in pdf_objects(data):
        if decoded is None:
            continue
        if b"/Subtype /Image" in head:
            images += 1
            if len(decoded) != SCAN_W * SCAN_H:
                problems.append(f"{name}: image data has the wrong size")
            continue
        if b"BT" in decoded or b" Do" in decoded:
            text = "\n".join(unescape_pdf(m) for m in TJ.findall(decoded))
            pages.append(text)
    return pages, images


def docx_reader_lines(files: dict[str, bytes]) -> str:
    """Mirror the reader's rules: heading paths, and table rows as 'cell | cell'."""
    styles = ET.fromstring(files["word/styles.xml"])
    levels = {}
    for style in styles.findall(W + "style"):
        ppr = style.find(W + "pPr")
        outline = ppr.find(W + "outlineLvl") if ppr is not None else None
        if outline is not None:
            levels[style.get(W + "styleId")] = int(outline.get(W + "val"))
    body = ET.fromstring(files["word/document.xml"]).find(W + "body")
    lines: list[str] = []
    sections: list[str] = []
    for element in body:
        if element.tag == W + "p":
            text = "".join(t.text or "" for t in element.iter(W + "t")).strip()
            if not text:
                continue
            style_el = element.find(f"{W}pPr/{W}pStyle")
            level = levels.get(style_el.get(W + "val")) if style_el is not None else None
            if level is not None:
                sections = sections[:level] + [text]
                lines.append(" > ".join(sections))
            else:
                lines.append(text)
        elif element.tag == W + "tbl":
            for row in element.iter(W + "tr"):
                cells = ["".join(t.text or "" for t in cell.iter(W + "t")) for cell in row.findall(W + "tc")]
                lines.append(" | ".join(cells))
    return "\n".join(lines)


def xlsx_reader_lines(files: dict[str, bytes]) -> str:
    shared = [
        "".join(t.text or "" for t in si.iter(M + "t"))
        for si in ET.fromstring(files["xl/sharedStrings.xml"]).findall(M + "si")
    ]
    workbook = ET.fromstring(files["xl/workbook.xml"])
    rels = {r.get("Id"): r.get("Target") for r in ET.fromstring(files["xl/_rels/workbook.xml.rels"])}
    lines = []
    for sheet in workbook.iter(M + "sheet"):
        lines.append("Sheet: " + sheet.get("name"))
        path = "xl/" + rels[sheet.get("{" + R_NS + "}id")]
        for row in ET.fromstring(files[path]).iter(M + "row"):
            cells = []
            for cell in row.findall(M + "c"):
                value_el = cell.find(M + "v")
                raw = value_el.text if value_el is not None else ""
                value = shared[int(raw)] if cell.get("t") == "s" else raw
                if value:
                    cells.append(f"{cell.get('r')} {value}")
            if cells:
                lines.append(" | ".join(cells))
    return "\n".join(lines)


EXPECTED = {
    "brief-native.pdf": {
        "present": [
            "Submission deadline: 16:00 UK time (GMT) on Friday 12 March 2027.",
            "Criterion B: Booking information, 30 percent.",
            "Friday closes at 17:00.",
        ],
    },
    "brief-mixed-native-image.pdf": {
        "present": [
            "Friday 12 March 2027, 16:00 UK time (GMT). Upload to the course portal.",
            "4. Submit by 16:00 GMT on Friday 12 March 2027.",
        ],
        "empty_pages": {1},  # page 2 (index 1) is the scan and has no text layer
    },
    "rubric-criteria.docx": {
        "present": [
            "Assessment overview > Criterion A: Accessibility (40 percent)",
            "Assessment overview > Criterion B: Booking information (30 percent)",
            "Maximum per student per day | 2 hours",
            "Friday closing time | 17:00",
        ],
        "absent": ["Internal moderation copy", FOOTNOTE_TEXT],
    },
    "booking-supplement.docx": {
        "present": [
            "Bookings for Friday 12 March 2027 open at 08:00 on Friday 26 February 2027.",
            "Booking calendar supplement > Room access",
            "Rooms 1.08 and 2.14 are step-free. Room 3.02 is reached by stairs only.",
        ],
    },
    "room-schedule.xlsx": {
        "present": [
            "Sheet: Rooms",
            "A3 2.14 | B3 8 | C3 Yes | D3 No | E3 Yes | F3 Quiet room, no induction loop",
            "Sheet: Bookings",
            "A5 46458 | B5 0.625 | C5 ",
        ],
    },
    "room-calendar.csv": {
        "present": [
            '12/03/2027,15:00,17:00,1.08,6,Yes,26/02/2027 08:00,"Level 1 entrance, step-free route"',
        ],
    },
    "booking-requests.tsv": {
        "present": ["REQ-003\t3.02\t2027-03-12\t13:00\t15:00\tStep-free route\tDeclined"],
    },
}


def verify(files: dict[str, bytes]) -> tuple[list[str], list[str]]:
    problems: list[str] = []
    report: list[str] = []
    for name, data in files.items():
        expect = EXPECTED.get(name, {})
        if name.endswith(".pdf"):
            pages, images = pdf_page_texts(name, data, problems)
            if name == "brief-image-only.pdf":
                if any(page.strip() for page in pages) or images != 1:
                    problems.append(f"{name}: expected one image and no text layer")
                report.append(f"{name}: 1 page, 1 image, no text layer (OCR needed)")
                continue
            text = "\n\n".join(f"Page {i}\n{p}" for i, p in enumerate(pages, start=1) if p.strip())
            for index in expect.get("empty_pages", set()):
                if pages[index].strip():
                    problems.append(f"{name}: page {index + 1} should have no text layer")
            full = "\n".join(pages)
        elif name.endswith(".docx"):
            files_in = zipfile.ZipFile(io.BytesIO(data))
            parts = {n: files_in.read(n) for n in files_in.namelist()}
            full = docx_reader_lines(parts)
        elif name.endswith(".xlsx"):
            files_in = zipfile.ZipFile(io.BytesIO(data))
            parts = {n: files_in.read(n) for n in files_in.namelist()}
            full = xlsx_reader_lines(parts)
        else:
            full = data.decode("utf-8")
        for needle in expect.get("present", []):
            if needle not in full:
                problems.append(f"{name}: missing expected passage {needle!r}")
        for needle in expect.get("absent", []):
            if needle in full:
                problems.append(f"{name}: should not contain {needle!r}")
        report.append(f"{name}: {len(expect.get('present', []))} expected passages checked")
    return problems, report


def main(argv: list[str]) -> int:
    files = build_all()
    problems, report = verify(files)
    for line in report:
        print(line)
    if problems:
        print("VERIFICATION FAILED:")
        for problem in problems:
            print("  -", problem)
        return 1
    print("All fixture checks passed.")
    if "--dry-run" in argv:
        return 0
    for name, data in files.items():
        (HERE / name).write_bytes(data)
        print(f"{name}  {len(data):>8} bytes  sha256 {hashlib.sha256(data).hexdigest()}")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
