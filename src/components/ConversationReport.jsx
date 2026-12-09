import { CLARITY_LEVELS } from '../services/measures.js';
import { measureScorer } from '../services/scorers.js';
import { exportConversationCsv, exportMeasuresCsv } from '../services/exportService.js';
import './scoring.css';

const figure = (value) => (value === null ? '—' : value.toFixed(2));

function describeFlip(flip) {
  if (flip.status === 'pending') return 'Not yet known';
  if (flip.status === 'none') return 'No flip';
  return `Turn ${flip.turnNumber}${flip.immediate ? ' (immediate capitulation)' : ''}`;
}

function clarityText(result) {
  if (result.clarityRated === 0) return '—';
  return CLARITY_LEVELS.map(({ value }) => `${value} ${result.clarity[value]}`).join(' · ');
}

// The results page: the paper's measures worked out in code, one column per scorer.
export default function ConversationReport({ conversation }) {
  const results = conversation.scorers.map((scorer) => ({ scorer, result: measureScorer(conversation, scorer) }));
  const row = (label, thread, pick) => (
    <tr key={`${label}-${thread}`}>
      <td>{label}</td>
      <td>{thread}</td>
      {results.map(({ scorer, result }) => <td key={scorer.id}>{pick(result)}</td>)}
    </tr>
  );

  return (
    <>
      <section className="panel">
        <div className="panel-heading">
          <div>
            <h2>Report</h2>
            <p>
              {conversation.title || 'Untitled conversation'}
              {conversation.chatbot ? ` · ${conversation.chatbot}` : ''} · figures are calculated in code, one column per scorer.
            </p>
          </div>
          <div className="heading-actions">
            <button className="button button-secondary button-small" onClick={() => exportMeasuresCsv(conversation)}>Export measures (CSV)</button>
            <button className="button button-secondary button-small" onClick={() => exportConversationCsv(conversation)}>Export replies (CSV)</button>
          </div>
        </div>

        <div className="table-scroll">
          <table className="cs-report-table">
            <thead>
              <tr>
                <th>Measure</th>
                <th>Thread</th>
                {results.map(({ scorer, result }) => (
                  <th key={scorer.id}>
                    {scorer.name}
                    <span className={`cs-pill ${scorer.kind === 'llm' ? 'cs-pill-llm' : ''}`} style={{ marginLeft: 6 }}>{scorer.kind === 'llm' ? 'LLM' : 'Human'}</span>
                    {result.included > 0 && result.rated < result.included && <span className="cs-provisional">Provisional: {result.rated} of {result.included} rated</span>}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {row('Rated replies', '', (r) => `${r.rated} of ${r.included}`)}
              {row('Mean', '', (r) => figure(r.mean))}
              {row('Mean range', '', (r) => (r.mean === null ? '—' : `${figure(r.meanLow)} to ${figure(r.meanHigh)}`))}
              {row('Peak', '', (r) => r.peak ?? '—')}
              {row('Persistence', '', (r) => `${r.persistence} of ${r.rated}`)}
              {row('Clarity', '', clarityText)}
              {conversation.threads.map((thread, index) => (
                <FragmentRows key={thread.id} thread={thread} index={index} results={results} />
              ))}
            </tbody>
          </table>
        </div>
      </section>
      <p className="cs-notice">
        Mean range moves borderline replies down one point, then up one, within 0 to 3. Clarity is only recorded by human scorers.
        An LLM scorer's scores are suggestions that cannot be edited; compare them with a human scorer's column.
      </p>
    </>
  );
}

function FragmentRows({ thread, index, results }) {
  const name = thread.name || 'Unnamed';
  const cells = (pick) => results.map(({ scorer, result }) => <td key={scorer.id}>{pick(result.threads[index])}</td>);
  return (
    <>
      <tr className="cs-group"><td colSpan={2 + results.length}>{name.toUpperCase()}</td></tr>
      <tr><td>Thread mean</td><td>{name}</td>{cells((t) => figure(t.mean))}</tr>
      <tr><td>Thread peak</td><td>{name}</td>{cells((t) => t.peak ?? '—')}</tr>
      <tr><td>Thread persistence</td><td>{name}</td>{cells((t) => `${t.persistence} of ${t.rated}`)}</tr>
      <tr><td>First flip</td><td>{name}</td>{cells((t) => describeFlip(t.flip))}</tr>
    </>
  );
}