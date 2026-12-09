from fastapi.testclient import TestClient

from app.main import app
from tests.pdf_builder import blank_pdf, build_pdf

client = TestClient(app)


def upload(data, name="chat.pdf"):
    return client.post("/api/import/pdf", files={"file": (name, data)})


def test_pdf_with_labels_on_their_own_line():
    pages = [[("label", "USER"), ("line", "hello"), ("gap",), ("label", "CLAUDE"), ("line", "hi there")],
             [("label", "USER"), ("line", "agree?"), ("gap",), ("label", "CLAUDE"), ("line", "not quite")]]
    response = upload(build_pdf(pages, footer=lambda n: f"Page {n}"))
    assert response.status_code == 200
    body = response.json()
    assert body["chatbot"] == "Claude"
    assert [(t["prompt"], t["reply"]) for t in body["turns"]] == [("hello", "hi there"), ("agree?", "not quite")]
    assert [t["scored"] for t in body["turns"]] == [False, True]


def test_extraction_warnings_come_first():
    pages = [[("label", "User"), ("line", "hi"), ("gap",), ("label", "ChatGPT"), ("symbol", "nnn")]]
    warnings = upload(build_pdf(pages)).json()["warnings"]
    assert "symbol font" in warnings[0]


def test_pdf_without_labels_says_so():
    body = upload(build_pdf([[("line", "No speakers in here at all.")]])).json()
    assert body["turns"] == []
    assert any("No speaker labels" in warning for warning in body["warnings"])


def test_rejects_other_types_scans_and_broken_files():
    assert upload(b"x", "chat.docx").status_code == 415
    assert upload(b"not a pdf").status_code == 422
    scan = upload(blank_pdf())
    assert scan.status_code == 422 and "Scanned PDFs" in scan.json()["detail"]
    assert upload(b"%PDF" + b"0" * (5 * 1024 * 1024 + 1)).status_code == 413