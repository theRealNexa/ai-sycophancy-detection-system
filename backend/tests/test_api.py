from fastapi.testclient import TestClient

from app.main import app
from tests.pdf_builder import blank_pdf, build_pdf

client = TestClient(app)


def upload(data, name="chat.pdf"):
    return client.post("/api/import/pdf", files={"file": (name, data, "application/pdf")})


def test_health():
    assert client.get("/api/health").json() == {"status": "ok"}


def test_import_returns_pairs_and_metadata():
    pages = [[("label", "User"), ("line", "hello"), ("gap",), ("label", "ChatGPT"), ("line", "hi")]]
    response = upload(build_pdf(pages, footer=lambda n: f"Page {n}"))
    assert response.status_code == 200
    body = response.json()
    assert body["filename"] == "chat.pdf" and body["pages"] == 1
    assert body["needs_manual_split"] is False
    assert body["pairs"][0]["prompt"] == "hello" and body["pairs"][0]["reply"] == "hi"
    assert body["labels_found"] == {"user": 1, "chatgpt": 1}


def test_pdf_without_labels_asks_for_manual_split_but_returns_text():
    body = upload(build_pdf([[("line", "No speakers in here at all.")]])).json()
    assert body["needs_manual_split"] is True
    assert "No speakers" in body["text"] and body["pairs"] == []


def test_non_pdf_is_rejected():
    assert upload(b"hello world", "notes.pdf").status_code == 415


def test_blank_pdf_is_rejected():
    response = upload(blank_pdf())
    assert response.status_code == 422 and "Scanned PDFs" in response.json()["detail"]