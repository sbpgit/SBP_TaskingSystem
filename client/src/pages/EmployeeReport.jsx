import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../AuthContext.jsx';
import { PRIORITIES, TYPES } from '../constants.js';
import { formatDate, localDate } from '../hooks.js';
import { Avatar, PriorityIcon, RoleBadge, StatusPill, TypeIcon } from '../components/Bits.jsx';
import IssueDetailModal from '../components/IssueDetailModal.jsx';
import { BarList, CategoryBar, CategoryLegend, Panel, StatTile, percent } from '../components/ReportBits.jsx';

const SCOPE_NOTE = {
  all: 'All projects.',
  own: 'All projects of your clients.',
  clients: 'Projects of your clients.',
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
              <td>
                <StatusPill category={t.category} label={t.status_name} />
              </td>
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
        <StatTile label="Done" value={`${percent(t.done, t.total)}%`} sub={`${t.done} of ${t.total}`} tone="good" />
        <StatTile label="Overdue" value={t.overdue} sub="open and past the due date" tone={t.overdue ? 'bad' : ''} />
        <StatTile label="Created" value={t.reported} sub={`tasks ${self ? 'you' : 'they'} created`} />
      </div>

      <Panel title="Progress" sub="All assigned tasks" wide>
        <CategoryBar counts={t} total={t.total} height={14} />
        <CategoryLegend counts={t} />
      </Panel>

      <Panel title="By project" sub="Where the work is" wide>
        {data.projects.length === 0 ? (
          <p className="muted small">No tasks assigned yet.</p>
        ) : (
          <table className="table report-table">
            <thead>
              <tr>
                <th>Project</th>
                <th className="num">Tasks</th>
                <th>Progress</th>
                <th className="num">Not started</th>
                <th className="num">In progress</th>
                <th className="num">In review</th>
                <th className="num">Done</th>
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
                  <td className="num">{p.total}</td>
                  <td className="bar-cell">
                    <CategoryBar counts={p} total={p.total} />
                  </td>
                  <td className="num">{p.todo}</td>
                  <td className="num">{p.in_progress}</td>
                  <td className="num">{p.in_review}</td>
                  <td className="num">{p.done}</td>
                  <td className={`num ${p.overdue ? 'overdue' : 'muted'}`}>{p.overdue}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Panel>

      <div className="report-grid">
        <Panel title="By type">
          <BarList
            total={t.total}
            rows={['epic', 'story', 'task', 'bug'].map((type) => ({
              key: type,
              label: (
                <span className="inline-user">
                  <TypeIcon type={type} /> {TYPES.find((x) => x.value === type)?.label}
                </span>
              ),
              hint: TYPES.find((x) => x.value === type)?.label,
              value: data.by_type[type]?.total || 0,
            }))}
          />
        </Panel>
        <Panel title="Open by priority">
          <BarList
            rows={data.by_priority.map((p) => ({
              key: p.priority,
              label: (
                <span className="inline-user">
                  <PriorityIcon priority={p.priority} /> {PRIORITIES.find((x) => x.value === p.priority)?.label}
                </span>
              ),
              hint: `${PRIORITIES.find((x) => x.value === p.priority)?.label} open`,
              value: p.open,
            }))}
          />
        </Panel>
      </div>

      <Panel title="Open tasks" sub="Earliest due date first" wide>
        <TaskList tasks={data.open_tasks} onOpen={setSelected} empty="Nothing open. 🎉" />
      </Panel>
      <Panel title="Recently done" sub="Last 10" wide>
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
