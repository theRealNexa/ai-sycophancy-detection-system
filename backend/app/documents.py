"""Extract plain text from a .docx file, keeping paragraphs and tables in order."""

from io import BytesIO

from docx import Document
from docx.table import Table


def docx_to_text(data):
    lines = []
    for block in Document(BytesIO(data)).iter_inner_content():
        if isinstance(block, Table):
            for row in block.rows:
                cells = [cell.text.strip() for cell in row.cells]
                # A two-column "speaker | message" row becomes "speaker: message".
                if len(cells) == 2 and cells[0] and len(cells[0]) < 20:
                    lines.append(f"{cells[0].rstrip(':')}: {cells[1]}")
                else:
                    lines.extend(dict.fromkeys(cells))
        else:
            lines.append(block.text)
    return "\n".join(lines)
