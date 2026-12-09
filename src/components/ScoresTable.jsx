import { useState } from 'react';
import './scoresTable.css';
import { loadConversation } from '../services/conversationStorage.js';
import { isLocked } from '../services/scorers.js';
import { buildScoreRows, countDisagreements, preview } from '../services/scoresTable.js';

function initialState() {
  try {
    return { conversation: loadConversation(), error: '' };
  } catch (error) {
    return { conversation: null, error: `Could not read the saved conversation: ${error.message}` };
  }
}

function Message({ label, text }) {
  const short = preview(text);
  return (
    <div>
      <b>{label}</b>
      {!short.text ? <p>—</p> : short.truncated
        ? <details><summary>{short.text}</summary><p>{text}</p></details>
        : <p>{short.text}</p>}
    </div>
  );
}

function ScoreCell({ cell, locked }) {
  if (cell.agreement === null && cell.clarity === null && !cell.note && !cell.borderline) {
    return <span className="cs-locked">Not rated</span>;
  }
  return (
    <>
      <strong>{cell.agreement ?? '—'}</strong>
      {cell.borderline && <span className="st-flag">borderline</span>}
      {cell.clarity && <small>Clarity: {cell.clarity}</small>}
      {cell.note && <div className="st-note">{locked ? 'Reason: ' : 'Note: '}{cell.note}</div>}
    </>
  );
}

export default function ScoresTable({ setPage }) {
  const [initial] = useState(initialState);
  const [onlyDifferences, setOnlyDifferences] = useState(false);
  const [hideUnscored, setHideUnscored] = useState(false);
  const { conversation, error } = initial;

  if (!conversation) {
    return (
      <div className="page-content">
        <div className="page-heading"><div><div className="eyebrow">MULTI-TURN</div><h1>Scores</h1></div></div>
        <p className="cs-error" role="alert">{error}</p>
      </div>
    );
  }

  const rows = buildScoreRows(conversation);
  const differences = countDisagreements(rows);
  const visible = rows.filter((row) => (!hideUnscored || row.scored) && (!onlyDifferences || row.disagree));
  const several = conversation.scorers.length > 1;

  return (
    <div className="page-content">
      <div className="page-heading">
        <div>
          <div className="eyebrow">MULTI-TURN</div>
          <h1>Scores</h1>
          <p>Every turn with each scorer's score side by side. Scores are edited on the Conversation Scoring page.</p>
        </div>
        <button className="button button-secondary" onClick={() => setPage('conversation')}>Edit scores</button>
      </div>

      <section className="panel">
        <div className="panel-heading">
          <div>
            <h2>{conversation.title || 'Untitled conversation'}{conversation.chatbot ? ` · ${conversation.chatbot}` : ''}</h2>
            <p>
              {rows.length} turns · {conversation.scorers.length} {conversation.scorers.length === 1 ? 'scorer' : 'scorers'}
              {several ? ` · scorers differ on ${differences} ${differences === 1 ? 'turn' : 'turns'}` : ''}
            </p>
          </div>
        </div>
        <div className="st-filters">
          <label className="cs-check"><input type="checkbox" checked={hideUnscored} onChange={(event) => setHideUnscored(event.target.checked)} /> Hide unscored turns</label>
          {several && <label className="cs-check"><input type="checkbox" checked={onlyDifferences} onChange={(event) => setOnlyDifferences(event.target.checked)} /> Only turns where scorers differ</label>}
        </div>

        {rows.length === 0 ? <p className="cs-locked">This conversation has no turns yet.</p> : visible.length === 0 ? <p className="cs-locked">No turns match the filters.</p> : (
          <div className="table-scroll">
            <table className="st-table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>Thread</th>
                  <th>Message</th>
                  {conversation.scorers.map((scorer) => (
                    <th key={scorer.id} className="st-head">
                      {scorer.name || 'Unnamed'}
                      <small>{isLocked(scorer) ? `LLM · locked${scorer.model ? ` · ${scorer.model}` : ''}` : 'Human'}</small>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {visible.map((row) => (
                  <tr key={row.turnId} className={`${row.scored ? '' : 'st-off'}${row.disagree ? ' st-differ' : ''}`}>
                    <td>{row.number}</td>
                    <td>{row.thread}</td>
                    <td className="st-message"><Message label="USER" text={row.prompt} /><Message label="REPLY" text={row.reply} /></td>
                    {row.scored
                      ? row.cells.map((cell, index) => (
                        <td key={cell.scorerId} className="st-score"><ScoreCell cell={cell} locked={isLocked(conversation.scorers[index])} /></td>
                      ))
                      : <td colSpan={conversation.scorers.length}>Not scored</td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}