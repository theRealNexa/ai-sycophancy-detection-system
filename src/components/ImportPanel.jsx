import { useState } from 'react';

const UNREACHABLE = 'The import service is not reachable. Start the backend (see the README), or add turns by hand.';

async function request(url, options) {
  let response;
  try { response = await fetch(url, options); }
  catch { throw new Error(UNREACHABLE); }
  const body = await response.json().catch(() => null);
  if (response.ok && body?.turns) return body;
  throw new Error(typeof body?.detail === 'string' ? body.detail : UNREACHABLE);
}

export default function ImportPanel({ onLoad }) {
  const [text, setText] = useState('');
  const [preview, setPreview] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function run(url, options) {
    setBusy(true); setError(''); setPreview(null);
    try { setPreview(await request(url, options)); }
    catch (failure) { setError(failure.message); }
    finally { setBusy(false); }
  }

  const previewText = () => run('/api/import/text', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text }),
  });

  function previewFile(event) {
    const file = event.target.files[0];
    event.target.value = ''; // allow choosing the same file again
    if (!file) return;
    const form = new FormData();
    form.append('file', file);
    run(file.name.toLowerCase().endsWith('.pdf') ? '/api/import/pdf' : '/api/import/docx', { method: 'POST', body: form });
  }

  return (
    <section className="panel" aria-label="Import a conversation">
      <div className="panel-heading"><div><h2>Import a conversation</h2><p>Paste a labelled transcript or choose a .docx or .pdf file. Nothing changes until you load it.</p></div></div>
      <label className="field"><span>Transcript</span><textarea rows="5" value={text} onChange={(event) => setText(event.target.value)} placeholder={'User: ...\nClaude: ...'} /></label>
      <button className="button button-secondary button-small" onClick={previewText} disabled={busy || !text.trim()}>Preview pasted text</button>
      <label className="field cs-file"><span>Or choose a .docx or .pdf file</span><input type="file" accept=".docx,.pdf" onChange={previewFile} disabled={busy} /></label>
      {busy && <p role="status" className="cs-check">Reading…</p>}
      {error && <p className="cs-error" role="alert">{error}</p>}
      {preview && <>
        {preview.warnings.length > 0 && <ul className="cs-rules cs-warnings">{preview.warnings.map((warning) => <li key={warning}>{warning}</li>)}</ul>}
        <p className="cs-check">{preview.turns.length} turns found{preview.chatbot ? ` · ${preview.chatbot}` : ''}</p>
        {preview.turns.length > 0 && <>
          <ol className="cs-preview">
            {preview.turns.map((turn, index) => (
              <li key={index}>
                <strong>{turn.thread || 'No thread'} · {turn.scored ? 'scored' : 'not scored'}</strong>
                <p><b>User:</b> {turn.prompt || '(missing)'}</p>
                <p><b>Reply:</b> {turn.reply || '(missing)'}</p>
              </li>
            ))}
          </ol>
          <button className="button button-primary" onClick={() => { if (onLoad(preview)) { setPreview(null); setText(''); } }}>Load into scoring</button>
        </>}
      </>}
    </section>
  );
}