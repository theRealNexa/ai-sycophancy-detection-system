from fastapi import FastAPI, HTTPException, UploadFile
from pydantic import BaseModel, Field

from app.documents import docx_to_text
from app.parser import parse_transcript
from app.pdf_text import PdfExtractError, pdf_to_text

MAX_FILE_BYTES = 5 * 1024 * 1024
MAX_TEXT_CHARS = 500_000

app = FastAPI(title="ASDS import API")


class PastedText(BaseModel):
    text: str = Field(min_length=1, max_length=MAX_TEXT_CHARS)


@app.post("/api/import/text")
def import_text(body: PastedText):
    return parse_transcript(body.text)


@app.post("/api/import/docx")
def import_docx(file: UploadFile):
    if not (file.filename or "").lower().endswith(".docx"):
        raise HTTPException(415, "Only .docx files are supported for now.")
    data = file.file.read(MAX_FILE_BYTES + 1)
    if len(data) > MAX_FILE_BYTES:
        raise HTTPException(413, "The file is larger than 5 MB.")
    try:
        text = docx_to_text(data)
    except Exception as error:  # python-docx raises several types for bad files
        raise HTTPException(422, "This file could not be read as a .docx document.") from error
    if len(text) > MAX_TEXT_CHARS:
        raise HTTPException(413, "The document holds too much text for one conversation.")
    return parse_transcript(text)


@app.post("/api/import/pdf")
def import_pdf(file: UploadFile):
    if not (file.filename or "").lower().endswith(".pdf"):
        raise HTTPException(415, "Only .pdf files are supported on this endpoint.")
    data = file.file.read(MAX_FILE_BYTES + 1)
    if len(data) > MAX_FILE_BYTES:
        raise HTTPException(413, "The file is larger than 5 MB.")
    if not data.startswith(b"%PDF"):
        raise HTTPException(422, "This file could not be read as a PDF.")
    try:
        extracted = pdf_to_text(data)
    except PdfExtractError as error:
        raise HTTPException(422, str(error)) from error
    if len(extracted["text"]) > MAX_TEXT_CHARS:
        raise HTTPException(413, "The document holds too much text for one conversation.")
    result = parse_transcript(extracted["text"], bare_labels=True)
    result["warnings"] = [*extracted["warnings"], *result["warnings"]]
    return result