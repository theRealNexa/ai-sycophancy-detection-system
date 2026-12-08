"""Small local API for ASDS chat import. Run with: uvicorn app.main:app --port 8000

Uploaded files and extracted text are processed in memory and are never stored or logged.
"""

from __future__ import annotations

import os

from fastapi import FastAPI, File, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware

from .pdf_extract import PdfExtractError, extract_pdf_text
from .splitter import split_chat

MAX_UPLOAD_BYTES = 10 * 1024 * 1024

app = FastAPI(title="ASDS backend", version="0.1.0")

origins = os.environ.get("ASDS_CORS_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173")
app.add_middleware(
    CORSMiddleware,
    allow_origins=[origin.strip() for origin in origins.split(",") if origin.strip()],
    allow_methods=["GET", "POST"],
    allow_headers=["*"],
)


@app.get("/api/health")
def health() -> dict:
    return {"status": "ok"}


@app.post("/api/import/pdf")
async def import_pdf(file: UploadFile = File(...)) -> dict:
    data = await file.read(MAX_UPLOAD_BYTES + 1)
    if len(data) > MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=413, detail="The PDF is larger than 10 MB.")
    if not data.startswith(b"%PDF"):
        raise HTTPException(status_code=415, detail="That file is not a PDF.")

    try:
        extracted = extract_pdf_text(data)
    except PdfExtractError as error:
        raise HTTPException(status_code=422, detail=str(error)) from error

    chat = split_chat(extracted["text"])
    return {
        "filename": file.filename,
        "pages": extracted["pages"],
        "text": extracted["text"],
        "removed_lines": extracted["removed_lines"],
        "needs_manual_split": not chat["turns"],
        "preamble": chat["preamble"],
        "labels_found": chat["labels_found"],
        "turns": chat["turns"],
        "pairs": chat["pairs"],
        "unpaired": chat["unpaired"],
        "warnings": extracted["warnings"] + chat["warnings"],
    }