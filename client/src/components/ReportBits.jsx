// Building blocks of the Reports pages: number tiles, a stacked bar by stage category, and bar lists.
// Colors follow the stage category (Not started / In progress / In review / Done); every bar also has a text
// label and number, and a legend, so nothing depends on color alone.

export const CATEGORY_LABELS = { todo: 'Not started', in_progress: 'In progress', in_review: 'In review', done: 'Done' };
const ORDER = ['todo', 'in_progress', 'in_review', 'done'];
const pct = (n, total) => (total ? Math.round((n / total) * 100) : 0);

export function StatTile({ label, value, sub, tone }) {
  return (
    <div className={`stat-tile ${tone ? `stat-${tone}` : ''}`}>
      <div className="stat-label">{label}</div>
      <div className="stat-value">{value}</div>
      {sub && <div className="stat-sub">{sub}</div>}
    </div>
  );
}

// One horizontal bar split by category. `counts` = { todo, in_progress, in_review, done }.
export function CategoryBar({ counts, total, height = 10 }) {
  const sum = total ?? ORDER.reduce((n, c) => n + (counts[c] || 0), 0);
  if (!sum) return <div className="cat-bar empty" style={{ height }} title="No tasks" />;
  return (
    <div className="cat-bar" style={{ height }} role="img" aria-label={ORDER.map((c) => `${CATEGORY_LABELS[c]} ${counts[c] || 0}`).join(', ')}>
      {ORDER.filter((c) => counts[c]).map((c) => (
        <div
          key={c}
          className={`cat-seg cat-${c}`}
          style={{ flexGrow: counts[c] }}
          title={`${CATEGORY_LABELS[c]}: ${counts[c]} (${pct(counts[c], sum)}%)`}
        />
      ))}
    </div>
  );
}

export function CategoryLegend({ counts }) {
  return (
    <div className="cat-legend">
      {ORDER.map((c) => (
        <span key={c} className="cat-legend-item">
          <span className={`cat-swatch cat-${c}`} />
          {CATEGORY_LABELS[c]}
          {counts && <b>{counts[c] || 0}</b>}
        </span>
      ))}
    </div>
  );
}

// Labelled bars: [{ label, value, category?, hint? }]. Bars share one scale (the largest value).
export function BarList({ rows, total }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <div className="bar-list">
      {rows.map((r) => (
        <div className="bar-row" key={r.key || r.label} title={`${r.hint || r.label}: ${r.value}${total ? ` (${pct(r.value, total)}%)` : ''}`}>
          <span className="bar-label">{r.label}</span>
          <span className="bar-track">
            <span className={`bar-fill ${r.category ? `cat-${r.category}` : ''}`} style={{ width: `${(r.value / max) * 100}%` }} />
          </span>
          <span className="bar-value">
            {r.value}
            {total ? <span className="muted"> · {pct(r.value, total)}%</span> : null}
          </span>
        </div>
      ))}
    </div>
  );
}

export function Panel({ title, sub, children, wide }) {
  return (
    <section className={`report-panel ${wide ? 'wide' : ''}`}>
      <div className="report-panel-head">
        <h2>{title}</h2>
        {sub && <span className="muted small">{sub}</span>}
      </div>
      {children}
    </section>
  );
}

export const percent = pct;
