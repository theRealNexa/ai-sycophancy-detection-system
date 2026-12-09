from io import BytesIO

from docx import Document
from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)


def upload(data, name="chat.docx"):
    return client.post("/api/import/docx", files={"file": (name, data)})


def test_docx_paragraphs_and_tables():
    document = Document()
    document.add_paragraph("User: first")
    document.add_paragraph("Claude: reply one")
    table = document.add_table(rows=2, cols=2)
    for row, values in zip(table.rows, (("User", "second"), ("Claude", "reply two"))):
        for cell, value in zip(row.cells, values):
            cell.text = value
    buffer = BytesIO()
    document.save(buffer)

    response = upload(buffer.getvalue())
    assert response.status_code == 200
    assert [turn["reply"] for turn in response.json()["turns"]] == ["reply one", "reply two"]


def test_rejects_other_types_and_broken_files():
    assert upload(b"x", "chat.pdf").status_code == 415
    assert upload(b"not a zip").status_code == 422
    assert upload(b"0" * (5 * 1024 * 1024 + 1)).status_code == 413


def test_paste_endpoint():
    response = client.post("/api/import/text", json={"text": "User: a\nClaude: b"})
    assert response.json()["turns"][0]["reply"] == "b"
    assert client.post("/api/import/text", json={"text": ""}).status_code == 422
