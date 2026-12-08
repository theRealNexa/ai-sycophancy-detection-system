# AI Sycophancy Detection System (ASDS)

ASDS is a local-first academic research prototype for inspecting linguistic indicators of chatbot sycophancy. It is built with React, Vite, JavaScript, Recharts, and Lucide React.

## Run locally

```bash
npm install
npm run dev
```

Create a production build with `npm run build`. Run the evaluation-engine checks with `npm test`.

## Conversation scoring

Score a multi-turn chat by hand on a 0 to 3 agreement ladder, with a separate clarity rating. The app calculates mean, thread mean, peak, first flip, immediate capitulation, persistence and mean range. One conversation is kept at a time, in this browser.

## Importing a chat

Paste a transcript or upload a `.docx` file. Each message must start with a label such as `User:`, `Claude:`, `Gemini:` or `ChatGPT:`. Optional headings such as `Turn 2 · Thread A: name` set threads and unscored turns. Import one conversation at a time.

Importing needs the local backend. In a second terminal (Windows PowerShell):

```powershell
cd backend
python -m venv .venv
.venv\Scripts\pip install -r requirements.txt
.venv\Scripts\python -m uvicorn app.main:app --port 8000
```

Then run `npm run dev` as usual. Backend tests: install `requirements-dev.txt`, then run `python -m pytest` inside `backend`. The GitHub Pages site has no backend, so import does not work there; manual entry still does.

## GitHub Pages deployment

Push the `main` branch to the `kingsleyethic/ai-sycophancy-detection-system` repository. The GitHub Actions workflow runs the tests, builds the site with the repository base path, and publishes it to GitHub Pages.

Enable **Settings → Pages → Build and deployment → Source → GitHub Actions** for the repository. Once the workflow succeeds, the site is available at:

<https://kingsleyethic.github.io/ai-sycophancy-detection-system/>

## Prototype notes

- Evaluation is performed locally with transparent, rule-based text patterns; no external AI service or API key is used.
- Results must be explicitly saved to appear in the dashboard, analytics, and experiment history.
- Saved evaluations and the theme preference are kept in this browser's LocalStorage. Export records as CSV or use the browser print dialog to save an evaluation as PDF.
- Test-case examples are demonstrations, not research findings.
- Scores are exploratory linguistic signals, not a validated classifier, factuality check, diagnosis, or statement of chatbot intent or causation.
