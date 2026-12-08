# ASDS backend (local)

A small FastAPI service for importing chat exports. It runs on your machine only; GitHub Pages cannot host it.

This first piece reads **text-based PDF** chat exports and splits them into speaker turns and prompt-reply pairs. Scanned PDFs (pictures of text) are not supported. Uploaded files and extracted text are processed in memory and are not stored or logged. Nothing is sent to an LLM.

## Run

```bash
cd backend
python -m venv .venv && source .venv/bin/activate
pip install -r requirements-dev.txt
uvicorn app.main:app --port 8000
```

- `GET /api/health`
- `POST /api/import/pdf` with a multipart `file` field. Returns `turns`, `pairs`, `unpaired`, `warnings`, the cleaned `text`, and `needs_manual_split` when no speaker labels were found.

Set `ASDS_CORS_ORIGINS` (comma separated) to allow origins other than the Vite dev server at `http://localhost:5173`.

## Test

```bash
python -m pytest
```

Tests build their own small PDFs, so no real conversations are committed. To also check real exports kept outside the repo, point `ASDS_SAMPLE_DIR` at a folder with the PDFs named in `tests/test_sample_pdfs.py`.

## How the parser behaves

- Page numbers and headers/footers repeated across pages are removed and listed in `removed_lines`. Speaker labels are never treated as headers.
- Bold, short lines are kept on their own line, so `USER` / `Claude` labels survive. Wrapped lines are re-joined into paragraphs using line spacing; bullets start a new paragraph.
- A paragraph that runs over a page break is joined unless the last line ends a sentence. This is a heuristic, so check page boundaries in the preview.
- Speaker labels are recognised alone on a line (`USER`, `ChatGPT`, `You said:`) or with a colon (`User: ...`).
- Nothing is dropped or reworded. Odd cases come back as `warnings`: repeated prompts, replies with no prompt, a label inside a message, empty turns.
- Emoji in PDFs often come out garbled (for example `n⁄n`) or as `■`. They are left as extracted and reported in `warnings`.