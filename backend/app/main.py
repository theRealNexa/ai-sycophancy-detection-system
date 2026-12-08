from fastapi import FastAPI, HTTPException, UploadFile
from pydantic import BaseModel, Field

from app.documents import docx_to_text
from app.parser import parse_transcript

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
