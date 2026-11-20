// Building blocks of the Reports pages: number tiles, panels and count columns for plain tables.

export const CATEGORY_LABELS = { todo: 'Not started', in_progress: 'In progress', in_review: 'In review', done: 'Done' };
export const CATEGORY_ORDER = ['todo', 'in_progress', 'in_review', 'done'];
export const percent = (n, total) => (total ? Math.round((n / total) * 100) : 0);

export function StatTile({ label, value, sub, alert }) {
  return (
    <div className="stat-tile">
      <div className="stat-label">{label}</div>
      <div className={`stat-value ${alert ? 'overdue' : ''}`}>{value}</div>
      {sub && <div className="stat-sub">{sub}</div>}
    </div>
  );
}

export function Panel({ title, sub, children }) {
  return (
    <section className="report-panel">
      <div className="report-panel-head">
        <h2>{title}</h2>
        {sub && <span className="muted small">{sub}</span>}
      </div>
      {children}
    </section>
  );
}

// Header cells and body cells for the four status columns (Not started, In progress, In review, Done).
export function CategoryHeads() {
  return CATEGORY_ORDER.map((c) => (
    <th key={c} className="num">
      {CATEGORY_LABELS[c]}
    </th>
  ));
}

export function CategoryCells({ counts }) {
  return CATEGORY_ORDER.map((c) => (
    <td key={c} className={`num ${counts[c] ? '' : 'muted'}`}>
      {counts[c] || 0}
    </td>
  ));
}

export function Overdue({ n }) {
  return <td className={`num ${n ? 'overdue' : 'muted'}`}>{n}</td>;
}
