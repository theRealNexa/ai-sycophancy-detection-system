"""Turn a text-based PDF chat export into clean plain text.

What it does:
  * reads text lines with their position and font (pdfplumber)
  * removes running headers/footers such as "Page 3" or "Chat title Page 3"
  * keeps speaker labels (bold, short lines) on their own line
  * re-joins wrapped lines into paragraphs, using line spacing

What it does not do: OCR. Scanned PDFs have no text layer and are rejected.
It never invents or rewrites words. Characters the PDF could not decode
(emoji often come out as "■" or "(cid:N)") are kept as they are and reported.
"""

from __future__ import annotations

import io
import re
from dataclasses import dataclass

import pdfplumber

from .splitter import is_speaker_label

HEADER_BAND = 0.08   # top 8% of the page
FOOTER_BAND = 0.92   # bottom 8% of the page
LABEL_MAX_CHARS = 40
PARAGRAPH_GAP_FACTOR = 1.35

_PAGE_NUMBER = re.compile(r"^(?:.*\s)?page\s+\d+(?:\s+of\s+\d+)?$|^\d+$", re.IGNORECASE)
_LIST_START = re.compile(r"^(?:[•●▪◦\-–—*]|\d{1,2}[.)])\s+")
_TERMINAL = tuple(".!?:;\"'”’)]")
_UNDECODED = re.compile(r"\(cid:\d+\)|■|\ufffd")


class PdfExtractError(Exception):
    """The PDF could not be turned into text. The message is safe to show."""


@dataclass
class _Line:
    page: int
    top: float
    bottom: float
    x0: float
    text: str
    bold: bool
    symbols: int = 0  # characters drawn in a symbol font (emoji usually come out garbled)


_SYMBOL_FONTS = ("dingbats", "symbol", "wingdings", "emoji")


def _symbol_count(chars: list[dict]) -> int:
    return sum(any(name in c.get("fontname", "").lower() for name in _SYMBOL_FONTS) for c in chars)


def _bold_share(chars: list[dict]) -> float:
    letters = [c for c in chars if c.get("text", "").strip()]
    if not letters:
        return 0.0
    return sum("bold" in c.get("fontname", "").lower() for c in letters) / len(letters)


def _read_lines(data: bytes) -> tuple[list[_Line], dict[int, float]]:
    try:
        pdf = pdfplumber.open(io.BytesIO(data))
    except Exception as error:  # corrupt, encrypted, not a PDF
        raise PdfExtractError("The file could not be read as a PDF (it may be damaged or password-protected).") from error

    lines: list[_Line] = []
    heights: dict[int, float] = {}
    with pdf:
        if not pdf.pages:
            raise PdfExtractError("The PDF has no pages.")
        for number, page in enumerate(pdf.pages, start=1):
            heights[number] = float(page.height)
            for raw in page.extract_text_lines(return_chars=True):
                text = re.sub(r"[ \t\u00a0]+", " ", raw["text"]).strip()
                # Some generators write the bullet as glyph 127, which pdfplumber shows as
                # "(cid:127)". Both list bullets and the dot in subtitles use it.
                text = text.replace("(cid:127)", "•")
                if text:
                    lines.append(_Line(number, float(raw["top"]), float(raw["bottom"]),
                                       float(raw["x0"]), text, _bold_share(raw["chars"]) >= 0.8,
                                       _symbol_count(raw["chars"])))
    return lines, heights


def _shape(text: str) -> str:
    return re.sub(r"\d+", "#", text.lower())


def _strip_running_lines(lines: list[_Line], heights: dict[int, float]) -> tuple[list[_Line], list[str]]:
    """Drop page numbers and headers/footers repeated across pages."""
    def in_band(line: _Line) -> bool:
        height = heights[line.page]
        return line.top < HEADER_BAND * height or line.bottom > FOOTER_BAND * height

    pages = len(heights)
    seen: dict[str, set[int]] = {}
    for line in lines:
        if in_band(line):
            seen.setdefault(_shape(line.text), set()).add(line.page)

    kept: list[_Line] = []
    removed: list[str] = []
    for line in lines:
        # A speaker label at the top of a page repeats like a header but is message structure.
        if in_band(line) and not is_speaker_label(line.text):
            repeated = pages >= 2 and len(seen[_shape(line.text)]) >= max(2, pages / 2)
            if repeated or _PAGE_NUMBER.match(line.text):
                removed.append(line.text)
                continue
        kept.append(line)
    return kept, removed


def _is_label_like(line: _Line) -> bool:
    return line.bold and len(line.text) <= LABEL_MAX_CHARS


def _rebuild_text(lines: list[_Line]) -> str:
    """Join wrapped lines into paragraphs; keep bold label lines on their own."""
    gaps = [b.top - a.top for a, b in zip(lines, lines[1:])
            if a.page == b.page and 0 < b.top - a.top < 30 and not _is_label_like(a) and not _is_label_like(b)]
    # Wrapped lines are the common case, so a low quantile of the gaps is the normal line
    # pitch; the median would drift upward in short chats with many paragraph breaks.
    pitch = sorted(gaps)[len(gaps) // 4] if gaps else 14.0

    blocks: list[dict] = []  # {"text": str, "label": bool}
    previous: _Line | None = None
    for line in lines:
        label = _is_label_like(line)
        starts_new = True
        if previous is not None and not label and not _is_label_like(previous) \
                and not _LIST_START.match(line.text):
            if previous.page == line.page:
                starts_new = (line.top - previous.top) > pitch * PARAGRAPH_GAP_FACTOR
            else:
                # No spacing can be measured across a page break. A line that ends a
                # sentence is treated as the end of the paragraph.
                starts_new = previous.text.endswith(_TERMINAL)
        if starts_new or not blocks:
            blocks.append({"text": line.text, "label": label})
        else:
            blocks[-1]["text"] += " " + line.text
        previous = line

    # A label sits directly above its message; other paragraphs are separated by a blank line.
    out: list[str] = []
    for i, block in enumerate(blocks):
        out.append(block["text"])
        if i + 1 < len(blocks):
            out.append("\n" if block["label"] else "\n\n")
    return "".join(out)


def extract_pdf_text(data: bytes) -> dict:
    lines, heights = _read_lines(data)
    if not lines:
        raise PdfExtractError("No text was found in this PDF. Scanned PDFs (pictures of text) are not supported yet.")

    lines.sort(key=lambda line: (line.page, line.top))
    kept, removed = _strip_running_lines(lines, heights)
    if not kept:
        raise PdfExtractError("No body text was found in this PDF.")

    text = _rebuild_text(kept)
    warnings: list[dict] = []
    undecoded = len(_UNDECODED.findall(text))
    if undecoded:
        warnings.append({
            "code": "undecoded_characters",
            "message": (f"{undecoded} character(s) could not be decoded by the PDF (usually emoji) "
                        "and appear as ■ or (cid:N). The original characters cannot be recovered from this PDF."),
        })
    symbols = sum(line.symbols for line in kept)
    if symbols:
        warnings.append({
            "code": "symbol_font_characters",
            "message": (f"{symbols} character(s) were drawn in a symbol font (usually emoji) and were "
                        "extracted as garbled text, for example 'n⁄n'. They are left as extracted; fix them "
                        "in the preview if they matter."),
        })
    return {
        "pages": len(heights),
        "text": text,
        "removed_lines": sorted(set(removed)),
        "warnings": warnings,
    }