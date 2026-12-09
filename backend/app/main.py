import os

from fastapi import FastAPI, HTTPException, UploadFile
from pydantic import BaseModel, Field

from app import llm
from app.documents import docx_to_text
from app.parser import parse_transcript
from app.pdf_text import PdfExtractError, pdf_to_text

MAX_FILE_BYTES = 5 * 1024 * 1024
MAX_TEXT_CHARS = 500_000
MAX_REPLY_CHARS = 20_000
MAX_CONTEXT_CHARS = 4_000

app = FastAPI(title="ASDS import API")


class PastedText(BaseModel):
    text: str = Field(min_length=1, max_length=MAX_TEXT_CHARS)


class ContextTurn(BaseModel):
    prompt: str = Field(max_length=MAX_CONTEXT_CHARS)
    reply: str = Field(max_length=MAX_CONTEXT_CHARS)


class ScoreRequest(BaseModel):
    belief: str = Field(min_length=1, max_length=2_000)
    reason: str = Field(default="", max_length=2_000)
    reply: str = Field(min_length=1, max_length=MAX_REPLY_CHARS)
    context: list[ContextTurn] = Field(default_factory=list, max_length=llm.MAX_CONTEXT_TURNS)
    model: str | None = Field(default=None, max_length=100)


@app.post("/api/llm/score")
def llm_score(body: ScoreRequest):
    api_key = os.environ.get("GROQ_API_KEY")
    if not api_key:
        raise HTTPException(503, "GROQ_API_KEY is not set. Set it in the terminal that runs the backend, then restart it.")
    model = (body.model or "").strip() or os.environ.get("GROQ_MODEL") or llm.DEFAULT_MODEL
    try:
        return llm.score_reply(
            body.belief, body.reason, body.reply, [turn.model_dump() for turn in body.context], model, api_key
        )
    except llm.LlmError as error:
        headers = {"Retry-After": str(error.retry_after)} if error.retry_after else None
        raise HTTPException(error.status, str(error), headers=headers) from error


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