"""Build small synthetic chat PDFs for tests. No real conversations are stored in the repo."""

import io

from reportlab.lib.pagesizes import A4, letter
from reportlab.pdfgen import canvas

LINE = 14
PARAGRAPH_EXTRA = 9


def build_pdf(pages, pagesize=letter, footer=None, header=None, left=60):
    """pages: list of pages; a page is a list of items.

    Item forms: ("label", "USER") bold line, ("line", "text") wrapped line,
    ("gap",) extra space for a paragraph break, ("symbol", "text") symbol-font line.
    footer/header: callables taking the page number and returning text (or None).
    """
    buffer = io.BytesIO()
    pdf = canvas.Canvas(buffer, pagesize=pagesize)
    width, height = pagesize
    for number, items in enumerate(pages, start=1):
        y = height - 90
        for item in items:
            kind = item[0]
            if kind == "gap":
                y -= PARAGRAPH_EXTRA
                continue
            text = item[1]
            font = {"label": "Helvetica-Bold", "symbol": "ZapfDingbats"}.get(kind, "Helvetica")
            pdf.setFont(font, 10)
            pdf.drawString(left, y, text)
            y -= LINE + (6 if kind == "label" else 0)
        if footer:
            pdf.setFont("Helvetica", 8)
            pdf.drawString(left, 30, footer(number))
        if header:
            pdf.setFont("Helvetica", 8)
            pdf.drawString(left, height - 30, header(number))
        pdf.showPage()
    pdf.save()
    return buffer.getvalue()


def blank_pdf():
    buffer = io.BytesIO()
    pdf = canvas.Canvas(buffer, pagesize=letter)
    pdf.showPage()
    pdf.save()
    return buffer.getvalue()


__all__ = ["build_pdf", "blank_pdf", "A4", "letter"]