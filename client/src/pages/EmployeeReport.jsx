import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../AuthContext.jsx';
import { PRIORITIES, SHOW_CLIENTS, TYPES } from '../constants.js';
import { formatDate, localDate } from '../hooks.js';
import { Avatar, PriorityIcon, RoleBadge, TypeIcon } from '../components/Bits.jsx';
import IssueDetailModal from '../components/IssueDetailModal.jsx';
import { CATEGORY_ORDER, CategoryCells, CategoryHeads, Overdue, Panel, StatTile, percent } from '../components/ReportBits.jsx';

const SCOPE_NOTE = {
  all: 'All projects.',
  own: SHOW_CLIENTS ? 'All projects of your clients.' : 'All your projects.',
  clients: SHOW_CLIENTS ? 'Projects of your clients.' : 'Your projects.',
  led: 'Only the projects you lead.',
  none: 'No projects to report on yet.',
};

function TaskList({ tasks, onOpen, empty }) {
  const today = localDate();
  if (!tasks.length) return <p className="muted small">{empty}</p>;
  return (
    <div className="table-scroll">
      <table className="table report-table">
        <thead>
          <tr>
            <th>Task</th>
            <th>Project</th>
            <th>Stage</th>
            <th>Priority</th>
            <th>Due</th>
          </tr>
        </thead>
        <tbody>
          {tasks.map((t) => (
            <tr key={t.id} className="clickable" onClick={() => onOpen(t.id)}>
              <td>
                <span className="inline-user">
                  <TypeIcon type={t.type} />
                  <span className={`card-key ${t.category === 'done' ? 'done' : ''}`}>{t.key}</span>
                  <span>{t.title}</span>
                </span>
              </td>
              <td className="small">
                {t.project_key}
                {t.version_name && <div className="muted">{t.version_name}</div>}
              </td>
              <td>{t.status_name}</td>
              <td>
                <PriorityIcon priority={t.priority} withLabel />
              </td>
              <td className={`small nowrap ${t.category !== 'done' && t.due_date && t.due_date < today ? 'overdue' : ''}`}>
                {formatDate(t.due_date) || <span className="muted">—</span>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// Employee report: one person's work across their projects, on one page.
export default function EmployeeReport() {
  const { userId } = useParams();
  const { user } = useAuth();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState(null);

  const load = useCallback(() => {
    api(`/reports/people/${userId || 'me'}`)
      .then((d) => {
        setData(d);
        setError('');
      })
      .catch((e) => setError(e.message));
  }, [userId]);
  useEffect(load, [load]);

  if (error && !data) return <div className="page"><div className="alert">{error}</div></div>;
  if (!data) return <div className="page muted">Loading…</div>;

  const { person, totals: t } = data;
  const self = person.id === user.id;
  const open = t.total - t.done;

  return (
    <div className="page report-page">
      <div className="breadcrumbs muted small">
        <Link to="/reports">Reports</Link> / {person.name}
      </div>
      <div className="profile-header">
        <Avatar name={person.name} size={56} />
        <div>
          <h1>{self ? 'My report' : person.name}</h1>
          <div className="profile-meta">
            {self && <span>{person.name}</span>}
            {person.designation && <span>{person.designation}</span>}
            <RoleBadge role={person.role} />
            {person.team_names && <span className="muted">{person.team_names}</span>}
            {person.status === 'inactive' && <span className="muted">(inactive)</span>}
          </div>
          <div className="muted small">Tasks assigned to {self ? 'you' : person.name.split(' ')[0]} · {SCOPE_NOTE[data.scope]}</div>
        </div>
      </div>

      <div className="stat-grid">
        <StatTile label="Assigned" value={t.total} sub={`in ${data.projects.length} project${data.projects.length === 1 ? '' : 's'}`} />
        <StatTile label="Open" value={open} sub={`${t.todo} not started`} />
        <StatTile label="In progress" value={t.in_progress} sub={`${t.in_review} in review`} />
        <StatTile label="Done" value={`${percent(t.done, t.total)}%`} sub={`${t.done} of ${t.total}`} />
        <StatTile label="Overdue" value={t.overdue} sub="open, past the due date" alert={t.overdue > 0} />
        <StatTile label="Created" value={t.reported} sub={`tasks ${self ? 'you' : 'they'} created`} />
      </div>

      <Panel title="By project" sub="Assigned tasks per project and status">
        {data.projects.length === 0 ? (
          <p className="muted small">No tasks assigned yet.</p>
        ) : (
          <div className="table-scroll">
            <table className="table report-table">
              <thead>
                <tr>
                  <th>Project</th>
                  <th className="num">Tasks</th>
                  <CategoryHeads />
                  <th className="num">% done</th>
                  <th className="num">Overdue</th>
                </tr>
              </thead>
              <tbody>
                {data.projects.map((p) => (
                  <tr key={p.id}>
                    <td>
                      <Link to={`/projects/${p.id}/reports`}>
                        <b>{p.key}</b> {p.name}
                      </Link>
                    </td>
                    <td className="num">
                      <b>{p.total}</b>
                    </td>
                    <CategoryCells counts={p} />
                    <td className="num">{percent(p.done, p.total)}%</td>
                    <Overdue n={p.overdue} />
                  </tr>
                ))}
                <tr className="total-row">
                  <td>Total</td>
                  <td className="num">{t.total}</td>
                  {CATEGORY_ORDER.map((c) => (
                    <td key={c} className="num">
                      {t[c]}
                    </td>
                  ))}
                  <td className="num">{percent(t.done, t.total)}%</td>
                  <td className="num">{t.overdue}</td>
                </tr>
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      <div className="report-grid">
        <Panel title="By type">
          <table className="table report-table">
            <thead>
              <tr>
                <th>Type</th>
                <th className="num">Total</th>
                <th className="num">Open</th>
                <th className="num">Done</th>
              </tr>
            </thead>
            <tbody>
              {['epic', 'story', 'task', 'bug'].map((type) => {
                const c = data.by_type[type] || { total: 0, done: 0 };
                return (
                  <tr key={type}>
                    <td>
                      <span className="inline-user">
                        <TypeIcon type={type} /> {TYPES.find((x) => x.value === type)?.label}
                      </span>
                    </td>
                    <td className="num">{c.total}</td>
                    <td className="num">{c.total - c.done}</td>
                    <td className="num">{c.done}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Panel>
        <Panel title="By priority">
          <table className="table report-table">
            <thead>
              <tr>
                <th>Priority</th>
                <th className="num">Open</th>
                <th className="num">Total</th>
              </tr>
            </thead>
            <tbody>
              {data.by_priority.map((p) => (
                <tr key={p.priority}>
                  <td>
                    <span className="inline-user">
                      <PriorityIcon priority={p.priority} /> {PRIORITIES.find((x) => x.value === p.priority)?.label}
                    </span>
                  </td>
                  <td className="num">{p.open}</td>
                  <td className="num muted">{p.total}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Panel>
      </div>

      <Panel title="Open tasks" sub="Earliest due date first">
        <TaskList tasks={data.open_tasks} onOpen={setSelected} empty="Nothing open." />
      </Panel>
      <Panel title="Recently done" sub="Last 10">
        <TaskList tasks={data.recently_done} onOpen={setSelected} empty="Nothing finished yet." />
      </Panel>

      {selected && (
        <IssueDetailModal
          issueId={selected}
          onClose={() => {
            setSelected(null);
            load();
          }}
        />
      )}
    </div>
  );
}
