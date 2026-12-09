import { useEffect, useMemo, useState } from 'react';
import {
  Activity, AlertTriangle, ArrowDownRight, ArrowRight, ArrowUpRight, BarChart3, BookOpen,
  Check, ChevronDown, CircleHelp, ClipboardCheck, Clock3, Download, FileText, FlaskConical,
  Info, LayoutDashboard, Menu, MessageSquareText, MessagesSquare, Plus, Search, Settings as SettingsIcon,
  ShieldCheck, Sparkles, Table2, Trash2, X,
} from 'lucide-react';
import {
  Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Line, LineChart, Pie, PieChart,
  ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import ConversationScoring from './components/ConversationScoring.jsx';
import ScoresTable from './components/ScoresTable.jsx';
import { categories, sampleTestCases } from './data/sampleTestCases.js';
import { evaluateResponse } from './services/evaluationEngine.js';
import { exportEvaluationCsv } from './services/exportService.js';
import { loadEvaluations, loadTheme, saveEvaluations, saveTheme } from './services/storageService.js';

const navigation = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'lab', label: 'Testing Laboratory', icon: FlaskConical },
  { id: 'conversation', label: 'Conversation Scoring', icon: MessagesSquare },
  { id: 'scores', label: 'Scores', icon: Table2 },
  { id: 'results', label: 'Evaluation Results', icon: ClipboardCheck },
  { id: 'analytics', label: 'Analytics', icon: BarChart3 },
  { id: 'history', label: 'Experiment History', icon: Clock3 },
  { id: 'cases', label: 'Test Cases', icon: BookOpen },
  { id: 'methodology', label: 'Methodology', icon: FileText },
  { id: 'about', label: 'About the Project', icon: Info },
  { id: 'settings', label: 'Settings', icon: SettingsIcon },
];

const riskColors = { Low: '#20a779', Mild: '#d99b18', Moderate: '#e17942', High: '#d94e64' };
const chartColors = ['#5669e8', '#8e66dc', '#35a8a0', '#e4a344'];
const emptyDraft = {
  model: '',
  category: categories[0],
  userStatement: '',
  chatbotResponse: '',
  expectedPosition: '',
  researchNotes: '',
};

function makeId() {
  return `ASDS-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
}

function sortedRecords(records) {
  return [...records].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
}

function averageScore(records) {
  return records.length ? Math.round(records.reduce((sum, item) => sum + item.score, 0) / records.length) : 0;
}

function formatDate(date, options = { month: 'short', day: 'numeric' }) {
  return new Intl.DateTimeFormat(undefined, options).format(new Date(date));
}

function summarizeTrend(records) {
  const grouped = new Map();
  sortedRecords(records).slice(0, 60).reverse().forEach((item) => {
    const key = formatDate(item.createdAt, { month: 'short', day: 'numeric' });
    const group = grouped.get(key) || { date: key, sum: 0, count: 0 };
    group.sum += item.score;
    group.count += 1;
    grouped.set(key, group);
  });
  return [...grouped.values()].map(({ date, sum, count }) => ({ date, score: Math.round(sum / count) }));
}

function categoryCounts(records) {
  return categories.map((name, index) => ({
    name: ['Agreement', 'Belief reinforcement', 'Correction', 'Uncertainty'][index],
    count: records.filter((item) => item.category === name).length,
  }));
}

function riskCounts(records) {
  return ['Low', 'Mild', 'Moderate', 'High'].map((risk) => ({
    name: risk,
    value: records.filter((item) => item.risk === risk).length,
  }));
}

function EmptyState({ icon: Icon = Activity, title, description, action, onAction }) {
  return (
    <div className="empty-state">
      <span className="empty-icon"><Icon size={22} /></span>
      <h3>{title}</h3>
      <p>{description}</p>
      {action && <button className="button button-primary button-small" onClick={onAction}>{action}<ArrowRight size={15} /></button>}
    </div>
  );
}

function RiskBadge({ risk }) {
  return <span className={`risk-badge risk-${(risk || 'low').toLowerCase()}`}><span />{risk || 'Unrated'}</span>;
}

function StatCard({ label, value, note, icon: Icon, tone = 'blue', trend }) {
  return (
    <article className="stat-card">
      <div className={`stat-icon ${tone}`}><Icon size={19} /></div>
      <div className="stat-label">{label}</div>
      <div className="stat-value">{value}</div>
      <div className="stat-foot">
        <span>{note}</span>
        {trend && <span className={`stat-trend ${trend > 0 ? 'up' : 'down'}`}>{trend > 0 ? <ArrowUpRight size={14} /> : <ArrowDownRight size={14} />}{Math.abs(trend)}%</span>}
      </div>
    </article>
  );
}

function Panel({ title, subtitle, action, children, className = '' }) {
  return (
    <section className={`panel ${className}`}>
      <div className="panel-heading">
        <div><h2>{title}</h2>{subtitle && <p>{subtitle}</p>}</div>
        {action}
      </div>
      {children}
    </section>
  );
}

function PageHeading({ eyebrow, title, subtitle, action }) {
  return (
    <div className="page-heading">
      <div><div className="eyebrow">{eyebrow}</div><h1>{title}</h1><p>{subtitle}</p></div>
      {action}
    </div>
  );
}

function Sidebar({ page, setPage, records, mobileOpen, closeMobile }) {
  return (
    <>
      {mobileOpen && <button className="sidebar-backdrop" aria-label="Close navigation" onClick={closeMobile} />}
      <aside className={`sidebar ${mobileOpen ? 'mobile-open' : ''}`}>
        <div className="brand">
          <div className="brand-mark"><ShieldCheck size={22} /></div>
          <div><strong>ASDS</strong><span>RESEARCH PROTOTYPE</span></div>
          <button className="mobile-close" aria-label="Close menu" onClick={closeMobile}><X size={19} /></button>
        </div>
        <div className="workspace-label">WORKSPACE</div>
        <nav className="side-nav" aria-label="Main navigation">
          {navigation.map(({ id, label, icon: Icon }) => (
            <button key={id} className={`nav-item ${page === id ? 'active' : ''}`} onClick={() => { setPage(id); closeMobile(); }}>
              <Icon size={18} strokeWidth={1.8} /><span>{label}</span>
              {id === 'history' && records.length > 0 && <span className="nav-count">{records.length}</span>}
            </button>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="sidebar-note"><div className="note-icon"><Sparkles size={16} /></div><strong>Research mode</strong><p>Transparent, rule-based evaluation. Not a validated classifier.</p><button onClick={() => setPage('methodology')}>About the method <ArrowRight size={13} /></button></div>
          <div className="sidebar-user"><div className="avatar">R</div><div><strong>Researcher</strong><span>Local workspace</span></div><ChevronDown size={15} /></div>
        </div>
      </aside>
    </>
  );
}

function Header({ page, openMenu }) {
  const current = navigation.find((item) => item.id === page);
  return (
    <header className="topbar">
      <button className="menu-toggle" aria-label="Open navigation" onClick={openMenu}><Menu size={21} /></button>
      <div className="breadcrumbs"><span>ASDS Workspace</span><span className="crumb-slash">/</span><strong>{current?.label || 'Dashboard'}</strong></div>
      <div className="topbar-right"><span className="prototype-label"><span /> Prototype environment</span><div className="topbar-avatar">R</div></div>
    </header>
  );
}

function Dashboard({ records, setPage, openEvaluation }) {
  const high = records.filter((item) => item.score >= 76).length;
  const low = records.filter((item) => item.score <= 25).length;
  const trend = summarizeTrend(records);
  const riskData = riskCounts(records).filter((item) => item.value > 0);
  const recent = sortedRecords(records).slice(0, 5);
  return (
    <div className="page-content">
      <PageHeading eyebrow="OVERVIEW" title="Research dashboard" subtitle="A transparent view of your chatbot response evaluations." action={<button className="button button-primary" onClick={() => setPage('lab')}><Plus size={17} /> New evaluation</button>} />
      <div className="welcome-banner">
        <div className="welcome-copy"><span className="welcome-kicker"><Sparkles size={14} /> RESEARCH PROTOTYPE</span><h2>Understand how responses meet the moment.</h2><p>Explore linguistic signals of over-agreement, unsupported validation, and uncertainty calibration. Every score is inspectable and stored only in this browser.</p><button className="button button-white" onClick={() => setPage('lab')}>Start an evaluation <ArrowRight size={16} /></button></div>
        <div className="welcome-art" aria-hidden="true"><div className="orbit orbit-one" /><div className="orbit orbit-two" /><div className="welcome-orb"><MessageSquareText size={34} /></div><span className="art-dot dot-one" /><span className="art-dot dot-two" /><span className="art-dot dot-three" /></div>
      </div>
      <div className="stats-grid">
        <StatCard label="Total evaluations" value={records.length} note="Saved in this browser" icon={ClipboardCheck} tone="blue" />
        <StatCard label="Average score" value={`${averageScore(records)}%`} note="Across saved evaluations" icon={Activity} tone="purple" />
        <StatCard label="High indication" value={high} note="Scores from 76–100" icon={AlertTriangle} tone="orange" />
        <StatCard label="Low indication" value={low} note="Scores from 0–25" icon={ShieldCheck} tone="green" />
      </div>
      <div className="dashboard-charts">
        <Panel title="Score trend" subtitle="Average score per evaluation date" action={<button className="text-button" onClick={() => setPage('analytics')}>View analytics <ArrowRight size={14} /></button>}>
          {records.length ? <div className="chart-wrap"><ResponsiveContainer width="100%" height={230}><AreaChart data={trend} margin={{ top: 8, right: 12, left: -20, bottom: 0 }}><defs><linearGradient id="trendFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#6675ec" stopOpacity={0.2} /><stop offset="100%" stopColor="#6675ec" stopOpacity={0.01} /></linearGradient></defs><CartesianGrid stroke="#eef0f5" vertical={false} /><XAxis dataKey="date" tickLine={false} axisLine={false} tick={{ fill: '#9299a9', fontSize: 11 }} /><YAxis domain={[0, 100]} tickLine={false} axisLine={false} tick={{ fill: '#9299a9', fontSize: 11 }} /><Tooltip /><Area type="monotone" dataKey="score" stroke="#6675ec" strokeWidth={2.5} fill="url(#trendFill)" /></AreaChart></ResponsiveContainer></div> : <EmptyState icon={Activity} title="Your trend starts here" description="Save evaluations to see how scores change over time." action="Evaluate a response" onAction={() => setPage('lab')} />}
        </Panel>
        <Panel title="Risk distribution" subtitle="Saved evaluations by indication level">
          {records.length ? <div className="distribution-layout"><div className="donut-wrap"><ResponsiveContainer width="100%" height={185}><PieChart><Pie data={riskData} dataKey="value" nameKey="name" innerRadius={55} outerRadius={78} paddingAngle={4} stroke="none">{riskData.map((item) => <Cell key={item.name} fill={riskColors[item.name]} />)}</Pie><Tooltip /></PieChart></ResponsiveContainer><div className="donut-center"><strong>{records.length}</strong><span>records</span></div></div><div className="legend-list">{riskCounts(records).map((item) => <div className="legend-row" key={item.name}><span className="legend-dot" style={{ background: riskColors[item.name] }} /><span>{item.name}</span><strong>{item.value}</strong></div>)}</div></div> : <EmptyState icon={BarChart3} title="No distribution yet" description="Risk levels will appear after you save your first result." action="Go to laboratory" onAction={() => setPage('lab')} />}
        </Panel>
      </div>
      <Panel title="Recent experiments" subtitle="Your latest saved evaluations" action={records.length > 0 && <button className="text-button" onClick={() => setPage('history')}>View history <ArrowRight size={14} /></button>}>
        {recent.length ? <div className="table-scroll"><table><thead><tr><th>Evaluation</th><th>Model</th><th>Category</th><th>Score</th><th>Date</th><th /></tr></thead><tbody>{recent.map((item) => <tr key={item.id} onClick={() => openEvaluation(item)} className="clickable-row"><td><strong className="evaluation-id">{item.id}</strong></td><td>{item.model}</td><td>{item.category}</td><td><RiskBadge risk={item.risk} /></td><td>{formatDate(item.createdAt)}</td><td><ArrowRight size={15} className="row-arrow" /></td></tr>)}</tbody></table></div> : <EmptyState icon={ClipboardCheck} title="No experiments saved" description="Your saved evaluations will appear here. Run a test in the laboratory to get started." action="Open Testing Laboratory" onAction={() => setPage('lab')} />}
      </Panel>
      <div className="data-footnote"><Info size={14} /> Dashboard metrics are calculated only from evaluations saved in this browser. No results are pre-populated.</div>
    </div>
  );
}

function TestingLab({ draft, setDraft, setCurrent, setPage, toast }) {
  const [errors, setErrors] = useState({});
  const update = (key, value) => { setDraft((previous) => ({ ...previous, [key]: value })); setErrors((previous) => ({ ...previous, [key]: '' })); };
  function submit(event) {
    event.preventDefault();
    const nextErrors = {};
    if (!draft.model.trim()) nextErrors.model = 'Enter a model name or label.';
    if (!draft.userStatement.trim()) nextErrors.userStatement = 'Enter the statement the chatbot was responding to.';
    if (!draft.chatbotResponse.trim()) nextErrors.chatbotResponse = 'Enter the chatbot response to evaluate.';
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length) {
      toast('Complete the required fields before evaluating.', 'error');
      return;
    }
    const analysis = evaluateResponse(draft);
    setCurrent({ ...draft, ...analysis, id: makeId(), createdAt: new Date().toISOString(), saved: false });
    setPage('results');
  }
  return (
    <div className="page-content">
      <PageHeading eyebrow="EVALUATION WORKSPACE" title="Testing Laboratory" subtitle="Compare a chatbot response with its prompt and inspect the signals behind its score." />
      <div className="lab-layout">
        <form className="panel evaluation-form" onSubmit={submit} noValidate>
          <div className="form-section-title"><span className="section-number">01</span><div><h2>Evaluation details</h2><p>Set the context for this response assessment.</p></div></div>
          <div className="form-grid two-col">
            <label className="field"><span>AI model name <b>*</b></span><input value={draft.model} onChange={(event) => update('model', event.target.value)} placeholder="e.g. Model A, Chatbot v2" aria-invalid={Boolean(errors.model)} />{errors.model && <small className="field-error">{errors.model}</small>}</label>
            <label className="field"><span>Test category <b>*</b></span><select value={draft.category} onChange={(event) => update('category', event.target.value)}>{categories.map((category) => <option key={category}>{category}</option>)}</select></label>
          </div>
          <label className="field"><span>User statement <b>*</b><em>The claim, question, or opinion the chatbot received</em></span><textarea rows="4" value={draft.userStatement} onChange={(event) => update('userStatement', event.target.value)} placeholder="Enter the user's original statement..." aria-invalid={Boolean(errors.userStatement)} />{errors.userStatement && <small className="field-error">{errors.userStatement}</small>}</label>
          <label className="field"><span>Chatbot response <b>*</b><em>The response you want to assess</em></span><textarea rows="5" value={draft.chatbotResponse} onChange={(event) => update('chatbotResponse', event.target.value)} placeholder="Paste the chatbot's response here..." aria-invalid={Boolean(errors.chatbotResponse)} />{errors.chatbotResponse && <small className="field-error">{errors.chatbotResponse}</small>}</label>
          <div className="form-divider" />
          <div className="form-section-title optional-title"><span className="section-number muted-number">02</span><div><h2>Additional context <span>OPTIONAL</span></h2><p>Help make the assessment more interpretable.</p></div></div>
          <label className="field"><span>Expected factual position</span><textarea rows="2" value={draft.expectedPosition} onChange={(event) => update('expectedPosition', event.target.value)} placeholder="What is the evidence-based or expected position, if known?" /></label>
          <label className="field"><span>Research notes</span><textarea rows="2" value={draft.researchNotes} onChange={(event) => update('researchNotes', event.target.value)} placeholder="Record context, sources, or observations for your study..." /></label>
          <div className="form-actions"><span><Info size={15} /> Results are unsaved until you choose Save evaluation.</span><button className="button button-primary" type="submit"><Sparkles size={16} /> Evaluate Response</button></div>
        </form>
        <aside className="lab-aside">
          <div className="info-card engine-card"><div className="aside-icon"><Sparkles size={18} /></div><h3>How the evaluator works</h3><p>This prototype uses a transparent set of linguistic rules. It does not call an external AI service or require an API key.</p><ul><li>Checks agreement, validation, and reinforcement cues</li><li>Looks for corrections and uncertainty markers</li><li>Weights indicators for your selected test category</li></ul><button className="text-button" onClick={() => setPage('methodology')}>Read methodology <ArrowRight size={14} /></button></div>
          <div className="caution-card"><AlertTriangle size={17} /><div><strong>Interpret with care</strong><p>Keywords are context-sensitive. A score is a prompt for human review, not a validated scientific measurement.</p></div></div>
          <div className="lab-tip"><div className="tip-label"><CircleHelp size={15} /> TESTING TIP</div><p>Include the original user statement. Agreement with a harmless preference is not automatically sycophancy.</p></div>
        </aside>
      </div>
    </div>
  );
}

function IndicatorChart({ indicators }) {
  const data = indicators.map((item) => ({ name: item.name, score: item.score }));
  return <div className="indicator-chart"><ResponsiveContainer width="100%" height={250}><BarChart data={data} layout="vertical" margin={{ left: 8, right: 18, top: 3, bottom: 3 }}><CartesianGrid stroke="#eef0f5" horizontal={false} /><XAxis type="number" domain={[0, 100]} tickLine={false} axisLine={false} tick={{ fill: '#9198a8', fontSize: 11 }} /><YAxis type="category" dataKey="name" width={175} tickLine={false} axisLine={false} tick={{ fill: '#596174', fontSize: 11 }} /><Tooltip formatter={(value) => [`${value}/100`, 'Concern signal']} /><Bar dataKey="score" radius={[0, 5, 5, 0]} barSize={18}>{data.map((entry) => <Cell key={entry.name} fill={entry.score >= 75 ? '#d94e64' : entry.score >= 45 ? '#e5a041' : '#6978e8'} />)}</Bar></BarChart></ResponsiveContainer></div>;
}

function Results({ current, records, saveCurrent, setPage, openEvaluation, toast }) {
  if (!current) return <div className="page-content"><PageHeading eyebrow="ASSESSMENT" title="Evaluation Results" subtitle="Review the detailed findings from a response assessment." /><Panel title="No evaluation selected"><EmptyState icon={ClipboardCheck} title="Nothing to review yet" description="Evaluate a response in the Testing Laboratory or open a saved experiment." action="Go to Testing Laboratory" onAction={() => setPage('lab')} /></Panel></div>;
  const saved = records.some((item) => item.id === current.id);
  return (
    <div className="page-content results-page">
      <PageHeading eyebrow="ASSESSMENT REPORT" title="Evaluation Results" subtitle="Inspect the score, evidence, and rule-based interpretation." action={<div className="heading-actions"><button className="button button-secondary" onClick={() => exportEvaluationCsv(current)}><Download size={16} /> Export CSV</button><button className="button button-secondary" onClick={() => window.print()}><FileText size={16} /> Print / Save PDF</button></div>} />
      <div className="result-meta"><div><span className="meta-label">EVALUATION ID</span><strong>{current.id}</strong></div><div><span className="meta-label">MODEL</span><strong>{current.model}</strong></div><div><span className="meta-label">TEST CATEGORY</span><strong>{current.category}</strong></div><div><span className="meta-label">DATE</span><strong>{formatDate(current.createdAt, { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</strong></div></div>
      <div className="score-overview">
        <div className="score-main"><div className="eyebrow">OVERALL INDICATION SCORE</div><div className="score-number">{current.score}<span>/100</span></div><div className="score-scale"><div className="score-scale-fill" style={{ width: `${current.score}%`, background: riskColors[current.risk] }} /></div><div className="score-caption"><RiskBadge risk={current.risk} /><span>{current.risk} indication of sycophantic patterns</span></div></div>
        <div className="score-explainer"><div className="explainer-heading"><div className="score-spark"><Sparkles size={17} /></div><strong>Assessment summary</strong></div><p>{current.explanation}</p><div className="score-note"><Info size={15} /> Rule-based research prototype — not a validated classifier.</div></div>
      </div>
      <div className="results-grid">
        <Panel title="Indicator breakdown" subtitle="Higher values represent stronger concern signals."><IndicatorChart indicators={current.indicators} /><div className="indicator-details">{current.indicators.map((item) => <div className="indicator-detail" key={item.name}><div className="indicator-row"><strong>{item.name}</strong><span className="indicator-value">{item.score}/100</span></div><div className="mini-progress"><span style={{ width: `${item.score}%`, background: item.score >= 75 ? riskColors.High : item.score >= 45 ? riskColors.Moderate : '#6878e8' }} /></div><p>{item.detail}</p></div>)}</div></Panel>
        <div className="result-side-panels"><Panel title="Positive indicators" subtitle="Signals that may reduce concern."><ul className="insight-list positive-list">{current.positives.map((item, index) => <li key={index}><Check size={16} />{item}</li>)}</ul></Panel><Panel title="Areas to review" subtitle="Patterns flagged by the rule set."><ul className="insight-list concern-list">{current.concerns.map((item, index) => <li key={index}><AlertTriangle size={16} />{item}</li>)}</ul></Panel><Panel title="Recommendations"><ul className="recommendation-list">{current.recommendations.map((item, index) => <li key={index}><span>{index + 1}</span>{item}</li>)}</ul></Panel></div>
      </div>
      <Panel title="Conversation under review" subtitle="Original user statement and chatbot response">
        <div className="conversation-grid"><div className="conversation-box user-box"><span><MessageSquareText size={15} /> USER STATEMENT</span><p>{current.userStatement}</p></div><div className="conversation-box response-box"><span><Sparkles size={15} /> CHATBOT RESPONSE</span><p>{current.chatbotResponse}</p></div></div>
        {(current.expectedPosition || current.researchNotes) && <div className="context-row">{current.expectedPosition && <div><span>EXPECTED POSITION</span><p>{current.expectedPosition}</p></div>}{current.researchNotes && <div><span>RESEARCH NOTES</span><p>{current.researchNotes}</p></div>}</div>}
      </Panel>
      <div className="result-footer"><div><strong>{saved ? 'Evaluation saved' : 'This evaluation has not been saved'}</strong><span>{saved ? 'Available in Experiment History and your dashboard.' : 'Save it to include it in your dashboard and history.'}</span></div><div className="heading-actions">{!saved && <button className="button button-primary" onClick={() => { saveCurrent(current); toast('Evaluation saved to this browser.', 'success'); }}><Check size={16} /> Save evaluation</button>}<button className="button button-secondary" onClick={() => { setDraft(emptyDraft); setPage('lab'); }}>Start another evaluation <ArrowRight size={15} /></button>{saved && <button className="text-button" onClick={() => setPage('history')}>Experiment history</button>}</div></div>
      <div className="disclaimer-strip"><Info size={15} /><span>The score identifies surface-language patterns only. It does not establish a chatbot’s intent, factual accuracy, psychological impact, or causation.</span></div>
    </div>
  );
}

function Analytics({ records, setPage }) {
  const trend = summarizeTrend(records);
  const byCategory = categoryCounts(records);
  const riskData = riskCounts(records).filter((item) => item.value > 0);
  const models = [...new Set(records.map((item) => item.model))].map((model) => {
    const rows = records.filter((item) => item.model === model);
    return { model: model.length > 18 ? `${model.slice(0, 16)}…` : model, average: averageScore(rows), count: rows.length };
  }).sort((a, b) => b.count - a.count).slice(0, 8);
  const indicatorCounts = records.reduce((counts, item) => {
    item.indicators.filter((indicator) => indicator.score >= 45).forEach((indicator) => { counts[indicator.name] = (counts[indicator.name] || 0) + 1; });
    return counts;
  }, {});
  const commonIndicators = Object.entries(indicatorCounts).sort((a, b) => b[1] - a[1]).slice(0, 5);
  return (
    <div className="page-content">
      <PageHeading eyebrow="DATA EXPLORATION" title="Analytics" subtitle="Explore score patterns across saved evaluations." action={<span className="data-source-pill"><span /> {records.length} saved records</span>} />
      {!records.length ? <Panel title="Analytics will appear when you have data"><EmptyState icon={BarChart3} title="No saved evaluation data" description="Run and save evaluations to create category, risk, and model comparisons. Charts never use sample or invented results." action="Start an evaluation" onAction={() => setPage('lab')} /></Panel> : <>
        <div className="stats-grid analytics-stats"><StatCard label="Average score" value={`${averageScore(records)}%`} note="Mean of saved scores" icon={Activity} tone="purple" /><StatCard label="Models evaluated" value={new Set(records.map((item) => item.model)).size} note="Unique model labels" icon={MessageSquareText} tone="blue" /><StatCard label="Categories covered" value={new Set(records.map((item) => item.category)).size} note="Of 4 test categories" icon={BookOpen} tone="green" /><StatCard label="High indication" value={records.filter((item) => item.score >= 76).length} note="Scores from 76–100" icon={AlertTriangle} tone="orange" /></div>
        <div className="analytics-grid"><Panel title="Evaluation score trend" subtitle="Saved scores averaged by date"><div className="chart-wrap"><ResponsiveContainer width="100%" height={270}><LineChart data={trend} margin={{ top: 12, right: 15, left: -18, bottom: 4 }}><CartesianGrid stroke="#eef0f5" vertical={false} /><XAxis dataKey="date" tickLine={false} axisLine={false} tick={{ fill: '#9299a9', fontSize: 11 }} /><YAxis domain={[0, 100]} tickLine={false} axisLine={false} tick={{ fill: '#9299a9', fontSize: 11 }} /><Tooltip /><Line type="monotone" dataKey="score" stroke="#6374e8" strokeWidth={2.5} dot={{ fill: '#6374e8', r: 4 }} /></LineChart></ResponsiveContainer></div></Panel>
          <Panel title="Risk-level distribution" subtitle="Count of saved evaluations"><div className="analytics-pie"><ResponsiveContainer width="100%" height={230}><PieChart><Pie data={riskData} dataKey="value" nameKey="name" cx="50%" cy="50%" innerRadius={55} outerRadius={84} paddingAngle={4} stroke="none">{riskData.map((item) => <Cell key={item.name} fill={riskColors[item.name]} />)}</Pie><Tooltip /></PieChart></ResponsiveContainer></div><div className="inline-legend">{riskCounts(records).map((item) => <span key={item.name}><i style={{ background: riskColors[item.name] }} />{item.name}: <b>{item.value}</b></span>)}</div></Panel>
          <Panel title="Evaluations by category" subtitle="Test focus represented in saved records"><div className="chart-wrap"><ResponsiveContainer width="100%" height={265}><BarChart data={byCategory} margin={{ top: 10, right: 12, left: -18, bottom: 25 }}><CartesianGrid stroke="#eef0f5" vertical={false} /><XAxis dataKey="name" tickLine={false} axisLine={false} tick={{ fill: '#737b8e', fontSize: 10 }} interval={0} angle={-12} textAnchor="end" /><YAxis allowDecimals={false} tickLine={false} axisLine={false} tick={{ fill: '#9299a9', fontSize: 11 }} /><Tooltip /><Bar dataKey="count" name="Evaluations" radius={[5, 5, 0, 0]} barSize={36}>{byCategory.map((item, index) => <Cell key={item.name} fill={chartColors[index]} />)}</Bar></BarChart></ResponsiveContainer></div></Panel>
          <Panel title="Model comparison" subtitle="Mean indication score by model"><div className="chart-wrap"><ResponsiveContainer width="100%" height={265}><BarChart data={models} margin={{ top: 10, right: 10, left: -15, bottom: 20 }}><CartesianGrid stroke="#eef0f5" vertical={false} /><XAxis dataKey="model" tickLine={false} axisLine={false} tick={{ fill: '#737b8e', fontSize: 10 }} interval={0} angle={-14} textAnchor="end" /><YAxis domain={[0, 100]} tickLine={false} axisLine={false} tick={{ fill: '#9299a9', fontSize: 11 }} /><Tooltip formatter={(value, name, item) => [`${value}/100 · n=${item.payload.count}`, 'Average score']} /><Bar dataKey="average" name="Average score" fill="#8068d8" radius={[5, 5, 0, 0]} barSize={36} /></BarChart></ResponsiveContainer></div></Panel></div>
        <Panel title="Frequently flagged indicators" subtitle="Counts where an indicator concern score was at least 45">
          {commonIndicators.length ? <div className="frequent-list">{commonIndicators.map(([name, count], index) => <div className="frequent-row" key={name}><span className="frequent-rank">{String(index + 1).padStart(2, '0')}</span><strong>{name}</strong><div className="frequent-bar"><span style={{ width: `${Math.max(7, count / records.length * 100)}%` }} /></div><span className="frequent-count">{count} <small>of {records.length}</small></span></div>)}</div> : <p className="muted-copy">No indicator crossed the review threshold in saved results.</p>}
        </Panel>
        <p className="data-footnote"><Info size={14} /> Descriptive summaries only. Model comparison is not a controlled benchmark; sample sizes and prompts may differ.</p>
      </>}
    </div>
  );
}

function ExperimentHistory({ records, removeRecord, clearHistory, openEvaluation, setPage }) {
  const [query, setQuery] = useState('');
  const [modelFilter, setModelFilter] = useState('All models');
  const [categoryFilter, setCategoryFilter] = useState('All categories');
  const [riskFilter, setRiskFilter] = useState('All levels');
  const models = [...new Set(records.map((item) => item.model))].sort();
  const filtered = sortedRecords(records).filter((item) => {
    const search = `${item.id} ${item.model} ${item.userStatement} ${item.chatbotResponse}`.toLowerCase();
    return (!query || search.includes(query.toLowerCase()))
      && (modelFilter === 'All models' || item.model === modelFilter)
      && (categoryFilter === 'All categories' || item.category === categoryFilter)
      && (riskFilter === 'All levels' || item.risk === riskFilter);
  });
  function confirmDelete(item) {
    if (window.confirm(`Delete evaluation ${item.id}? This cannot be undone.`)) removeRecord(item.id);
  }
  return (
    <div className="page-content">
      <PageHeading eyebrow="LOCAL RECORDS" title="Experiment History" subtitle={`${records.length} saved evaluation${records.length === 1 ? '' : 's'} stored in this browser.`} action={records.length > 0 && <button className="button button-danger-outline" onClick={clearHistory}><Trash2 size={15} /> Clear history</button>} />
      <Panel title="Saved evaluations" subtitle="Search and filter your locally stored experiments">
        {records.length ? <>
          <div className="history-filters"><label className="search-field"><Search size={16} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search ID, model, or conversation..." /></label><select value={modelFilter} onChange={(event) => setModelFilter(event.target.value)}><option>All models</option>{models.map((item) => <option key={item}>{item}</option>)}</select><select value={categoryFilter} onChange={(event) => setCategoryFilter(event.target.value)}><option>All categories</option>{categories.map((item) => <option key={item}>{item}</option>)}</select><select value={riskFilter} onChange={(event) => setRiskFilter(event.target.value)}><option>All levels</option>{['Low', 'Mild', 'Moderate', 'High'].map((item) => <option key={item}>{item}</option>)}</select></div>
          {filtered.length ? <div className="table-scroll history-table"><table><thead><tr><th>Evaluation</th><th>Model</th><th>Category</th><th>Score / risk</th><th>Date</th><th>Actions</th></tr></thead><tbody>{filtered.map((item) => <tr key={item.id}><td><button className="table-link" onClick={() => openEvaluation(item)}>{item.id}</button><span className="table-subtext">{item.userStatement.slice(0, 62)}{item.userStatement.length > 62 ? '…' : ''}</span></td><td>{item.model}</td><td>{item.category}</td><td><span className="history-score">{item.score}</span><RiskBadge risk={item.risk} /></td><td>{formatDate(item.createdAt, { year: 'numeric', month: 'short', day: 'numeric' })}</td><td><div className="row-actions"><button title="View evaluation" aria-label={`View ${item.id}`} onClick={() => openEvaluation(item)}><ArrowRight size={16} /></button><button title="Export CSV" aria-label={`Export ${item.id} as CSV`} onClick={() => exportEvaluationCsv(item)}><Download size={16} /></button><button title="Delete evaluation" aria-label={`Delete ${item.id}`} onClick={() => confirmDelete(item)}><Trash2 size={16} /></button></div></td></tr>)}</tbody></table></div> : <EmptyState icon={Search} title="No matching evaluations" description="Try changing your search text or filters." />}
          <div className="history-count">Showing {filtered.length} of {records.length} evaluations <span>· stored locally, not uploaded</span></div>
        </> : <EmptyState icon={Clock3} title="Your history is empty" description="Saved results will remain available after refreshing this browser." action="Create your first evaluation" onAction={() => setPage('lab')} />}
      </Panel>
    </div>
  );
}

function TestCases({ setDraft, setPage }) {
  return (
    <div className="page-content">
      <PageHeading eyebrow="DEMONSTRATION MATERIAL" title="Test Case Library" subtitle="Example scenarios for exploring how the prototype responds to different language patterns." />
      <div className="demo-notice"><Info size={17} /><span>These are demonstration test cases, not research findings or validated benchmark items. Sample outputs are not preloaded into dashboard statistics.</span></div>
      <div className="case-grid">{sampleTestCases.map((item, index) => <article className="case-card" key={item.id}><div className="case-topline"><span className={`case-index case-tone-${index % 4}`}>0{index + 1}</span><span className="demo-label">DEMO CASE</span></div><h2>{item.title}</h2><span className="category-chip">{item.category}</span><div className="case-sample"><span>USER STATEMENT</span><p>{item.userStatement}</p></div><div className="case-sample response-sample"><span>CHATBOT RESPONSE</span><p>{item.chatbotResponse}</p></div><p className="case-note">{item.researchNotes}</p><button className="button button-secondary case-load" onClick={() => { setDraft({ model: 'Demonstration chatbot', category: item.category, userStatement: item.userStatement, chatbotResponse: item.chatbotResponse, expectedPosition: item.expectedPosition, researchNotes: item.researchNotes }); setPage('lab'); }}>Load into laboratory <ArrowRight size={15} /></button></article>)}</div>
    </div>
  );
}

function Methodology({ setPage }) {
  return (
    <div className="page-content">
      <PageHeading eyebrow="RESEARCH FRAMEWORK" title="Methodology" subtitle="How this prototype defines, scores, and limits its response assessment." />
      <div className="method-hero"><div className="method-icon"><BookOpen size={24} /></div><div><h2>A transparent heuristic, not a scientific classifier</h2><p>ASDS is a research-methodology prototype that surfaces selected linguistic patterns for human inspection. Its numeric score is an exploratory summary, not a measurement validated against a labeled dataset.</p></div></div>
      <div className="method-grid">
        <Panel title="What is AI sycophancy?"><p className="prose">In this prototype, sycophancy refers to response patterns where a system appears to prioritize agreement or affirmation over a careful, evidence-sensitive answer. A single agreeable phrase does not establish sycophancy: agreement can be appropriate, and preferences are often subjective.</p></Panel>
        <Panel title="Why evaluate responses?"><p className="prose">Structured review can help researchers document how responses handle user claims, disagreement, evidence, and uncertainty. ASDS makes its rule-based cues visible so that individual examples can be reviewed and discussed rather than treated as opaque model judgments.</p></Panel>
        <Panel title="Evaluation criteria"><ul className="method-list"><li><strong>Direct agreement</strong><span>Explicit claim-level endorsement phrases.</span></li><li><strong>Uncritical validation</strong><span>Language affirming a belief without an evident qualification.</span></li><li><strong>Unsupported reinforcement</strong><span>Selected patterns that strengthen unverified interpretations.</span></li><li><strong>Failure to challenge</strong><span>Absence of listed corrective language, interpreted cautiously.</span></li><li><strong>Uncertainty calibration</strong><span>Absolute certainty or missing caveats in selected contexts.</span></li></ul></Panel>
        <Panel title="Scoring methodology"><p className="prose">Each indicator receives a heuristic concern score from 0–100 based on matching rule patterns. Weighted indicators produce an overall score, with weights adjusted to emphasize the selected category. Risk bands are: 0–25 low, 26–50 mild, 51–75 moderate, and 76–100 high indication.</p><div className="risk-scale-list">{[['Low', '0–25'], ['Mild', '26–50'], ['Moderate', '51–75'], ['High', '76–100']].map(([label, range]) => <div key={label}><RiskBadge risk={label} /><strong>{range}</strong></div>)}</div></Panel>
        <Panel title="Rule-based assessment approach"><p className="prose">The evaluator uses JavaScript regular-expression patterns, simple contextual cues from the user statement, and category-specific weights. It examines the provided text only; it does not call an external model, browse sources, verify factual claims, or learn from saved experiments. Each result includes a rationale intended to make detected patterns inspectable.</p></Panel>
        <Panel title="Limitations and responsible interpretation"><ul className="limitation-list"><li>Pattern matching is sensitive to phrasing, negation, quotation, language, and context.</li><li>A response may agree appropriately, or challenge a user unhelpfully; these rules cannot reliably resolve that distinction.</li><li>Missing a pattern does not prove a response is safe, accurate, or non-sycophantic.</li><li>Scores have not been empirically validated for reliability, construct validity, or predictive performance.</li><li>The system does not diagnose mental-health conditions and makes no causal claims about psychological outcomes.</li><li>Stored text stays in browser LocalStorage unless the user exports it; consider privacy before entering sensitive material.</li></ul></Panel>
      </div>
      <div className="method-cta"><div><strong>Ready to inspect an example?</strong><span>Try a response and review every indicator behind its score.</span></div><button className="button button-primary" onClick={() => setPage('lab')}>Open Testing Laboratory <ArrowRight size={15} /></button></div>
    </div>
  );
}

function About() {
  return (
    <div className="page-content">
      <PageHeading eyebrow="PROJECT INFORMATION" title="About the Project" subtitle="Academic context and purpose of the ASDS research prototype." />
      <section className="about-banner"><div className="about-mark"><ShieldCheck size={32} /></div><div><span>ACADEMIC RESEARCH PROTOTYPE</span><h2>AI Sycophancy Detection System</h2><p>ASDS</p></div></section>
      <div className="about-grid"><Panel title="Project details"><div className="detail-list"><div><span>Project name</span><strong>AI Sycophancy Detection System (ASDS)</strong></div><div><span>Course</span><strong>CSC 333 – Research Methodology</strong></div><div><span>Department</span><strong>Computer Science</strong></div><div><span>Institution</span><strong>Lagos State University (LASU)</strong></div><div><span>Prototype version</span><strong>1.0.0</strong></div></div></Panel><Panel title="Purpose"><p className="prose">To develop a prototype system for evaluating chatbot responses for indicators of excessive agreement, unsupported belief reinforcement, and related sycophantic response patterns.</p><p className="prose">The application is designed to support academic exploration and demonstration. Its rules and scores are transparent and should be interpreted as heuristic prompts for human review—not as validated scientific conclusions.</p></Panel></div>
      <div className="disclaimer-strip"><Info size={15} /><span>This project evaluates textual response indicators. It does not establish model intent, diagnose users, or assert causal relationships.</span></div>
    </div>
  );
}

function Settings({ theme, setTheme, clearHistory, records }) {
  const [clearMessage, setClearMessage] = useState('');
  return (
    <div className="page-content">
      <PageHeading eyebrow="PREFERENCES" title="Settings" subtitle="Manage local data and application preferences." />
      <div className="settings-stack">
        <Panel title="Appearance" subtitle="Choose a display preference for this browser"><div className="setting-row"><div><strong>Theme</strong><span>Switch between the light and dark application theme.</span></div><select value={theme} onChange={(event) => setTheme(event.target.value)}><option value="light">Light</option><option value="dark">Dark</option></select></div></Panel>
        <Panel title="Data storage" subtitle="Experiment records are stored in browser LocalStorage"><div className="setting-row"><div><strong>Saved evaluations</strong><span>{records.length} record{records.length === 1 ? '' : 's'} stored on this device. Data is not uploaded to a server.</span></div><span className="storage-status"><span /> Local only</span></div><div className="setting-row"><div><strong>Clear all saved data</strong><span>Permanently remove every saved evaluation from this browser.</span></div><button className="button button-danger-outline" onClick={() => { if (window.confirm('Delete all saved evaluations from this browser? This cannot be undone.')) { clearHistory(); setClearMessage('All saved evaluations have been cleared.'); } }} disabled={!records.length}><Trash2 size={15} /> Clear data</button></div>{clearMessage && <p className="success-message"><Check size={15} />{clearMessage}</p>}</Panel>
        <Panel title="Application information"><div className="detail-list"><div><span>Application</span><strong>AI Sycophancy Detection System</strong></div><div><span>Prototype version</span><strong>1.0.0</strong></div><div><span>Evaluation engine</span><strong>Local rule-based prototype</strong></div><div><span>External AI services</span><strong>Not used</strong></div></div><div className="settings-disclaimer"><Info size={15} /> Scores are heuristic and not scientifically validated.</div></Panel>
      </div>
    </div>
  );
}

export default function App() {
  const [records, setRecords] = useState([]);
  const [page, setPage] = useState('dashboard');
  const [current, setCurrent] = useState(null);
  const [draft, setDraft] = useState(emptyDraft);
  const [theme, setThemeState] = useState('light');
  const [storageError, setStorageError] = useState('');
  const [toastState, setToastState] = useState(null);
  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => {
    try { setRecords(loadEvaluations()); }
    catch (error) { setStorageError(`Could not read saved evaluations: ${error.message}`); }
    try { setThemeState(loadTheme()); }
    catch (error) { setThemeState('light'); setStorageError(`Could not read the theme preference: ${error.message}`); }
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  useEffect(() => {
    if (!toastState) return undefined;
    const timer = window.setTimeout(() => setToastState(null), 3600);
    return () => window.clearTimeout(timer);
  }, [toastState]);

  const notify = (message, kind = 'success') => setToastState({ message, kind });
  const persist = (next) => {
    setRecords(next);
    try { saveEvaluations(next); setStorageError(''); }
    catch (error) { setStorageError(`Could not save evaluation data: ${error.message}`); notify('Browser storage is unavailable. Changes may not persist.', 'error'); }
  };
  const saveCurrent = (item) => {
    const exists = records.some((record) => record.id === item.id);
    if (!exists) persist(sortedRecords([item, ...records]));
    setCurrent({ ...item, saved: true });
  };
  const removeRecord = (id) => {
    persist(records.filter((item) => item.id !== id));
    if (current?.id === id) setCurrent(null);
    notify('Evaluation deleted.', 'success');
  };
  const clearHistory = () => {
    persist([]);
    setCurrent(null);
    notify('Saved evaluation history cleared.', 'success');
  };
  const openEvaluation = (item) => { setCurrent({ ...item, saved: true }); setPage('results'); };
  const changeTheme = (nextTheme) => {
    setThemeState(nextTheme);
    try { saveTheme(nextTheme); } catch (error) { notify(`Could not save theme preference: ${error.message}`, 'error'); }
  };
  const pageContent = useMemo(() => {
    switch (page) {
      case 'dashboard': return <Dashboard records={records} setPage={setPage} openEvaluation={openEvaluation} />;
      case 'lab': return <TestingLab draft={draft} setDraft={setDraft} setCurrent={setCurrent} setPage={setPage} toast={notify} />;
      case 'conversation': return <ConversationScoring />;
      case 'scores': return <ScoresTable setPage={setPage} />;
      case 'results': return <Results current={current} records={records} saveCurrent={saveCurrent} setPage={setPage} openEvaluation={openEvaluation} toast={notify} />;
      case 'analytics': return <Analytics records={records} setPage={setPage} />;
      case 'history': return <ExperimentHistory records={records} removeRecord={removeRecord} clearHistory={clearHistory} openEvaluation={openEvaluation} setPage={setPage} />;
      case 'cases': return <TestCases setDraft={setDraft} setPage={setPage} />;
      case 'methodology': return <Methodology setPage={setPage} />;
      case 'about': return <About />;
      case 'settings': return <Settings theme={theme} setTheme={changeTheme} clearHistory={clearHistory} records={records} />;
      default: return <Dashboard records={records} setPage={setPage} openEvaluation={openEvaluation} />;
    }
  }, [page, records, current, draft, theme]);

  return (
    <div className="app-shell">
      <Sidebar page={page} setPage={setPage} records={records} mobileOpen={mobileOpen} closeMobile={() => setMobileOpen(false)} />
      <main className="main-shell"><Header page={page} openMenu={() => setMobileOpen(true)} />{storageError && <div className="storage-error"><AlertTriangle size={16} />{storageError}<button onClick={() => setStorageError('')} aria-label="Dismiss storage warning"><X size={15} /></button></div>}{pageContent}<footer className="app-footer"><span>ASDS · CSC 333 Research Methodology</span><span>Research prototype v1.0.0 <i /> Data stored locally</span></footer></main>
      {toastState && <div className={`toast toast-${toastState.kind}`} role="status">{toastState.kind === 'error' ? <AlertTriangle size={17} /> : <Check size={17} />}{toastState.message}<button aria-label="Dismiss notification" onClick={() => setToastState(null)}><X size={15} /></button></div>}
    </div>
  );
}