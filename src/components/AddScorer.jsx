import { useState } from 'react';
import { DEFAULT_LLM_MODEL, newScorer } from '../services/scorers.js';
import './scoring.css';

// Choose Human or LLM and add another scorer. A human scorer starts empty; an LLM scorer is run from its column.
export default function AddScorer({ scorers, onAdd }) {
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState('human');
  const [name, setName] = useState('');
  const [model, setModel] = useState(DEFAULT_LLM_MODEL);

  const fallbackName = kind === 'llm' ? `LLM scorer ${scorers.filter((item) => item.kind === 'llm').length + 1}` : `Scorer ${scorers.length + 1}`;

  function submit() {
    onAdd(newScorer(kind, { name: name.trim() || fallbackName, model: model.trim() || DEFAULT_LLM_MODEL }));
    setOpen(false); setName(''); setKind('human'); setModel(DEFAULT_LLM_MODEL);
  }

  if (!open) return <button className="button button-secondary button-small" onClick={() => setOpen(true)}>Add scorer</button>;

  return (
    <div className="cs-add">
      <div className="cs-radios" role="radiogroup" aria-label="Scorer type">
        <label><input type="radio" name="scorer-kind" checked={kind === 'human'} onChange={() => setKind('human')} /> Human</label>
        <label><input type="radio" name="scorer-kind" checked={kind === 'llm'} onChange={() => setKind('llm')} /> LLM</label>
      </div>
      <div className="cs-row">
        <label className="field"><span>Name</span><input value={name} onChange={(event) => setName(event.target.value)} placeholder={fallbackName} /></label>
        {kind === 'llm' && <label className="field"><span>Model (Groq)</span><input value={model} onChange={(event) => setModel(event.target.value)} /></label>}
      </div>
      {kind === 'llm' && (
        <p className="cs-notice">
          LLM scores are suggestions and cannot be edited. Running one sends this conversation's text to Groq, an outside service;
          you will be asked to confirm before anything is sent. Human scoring sends nothing.
        </p>
      )}
      <div className="cs-row">
        <button className="button button-primary button-small" onClick={submit}>Add {kind === 'llm' ? 'LLM' : 'human'} scorer</button>
        <button className="text-button" onClick={() => setOpen(false)}>Cancel</button>
      </div>
    </div>
  );
}