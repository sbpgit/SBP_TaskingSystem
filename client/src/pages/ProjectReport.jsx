import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../api.js';
import { PRIORITIES, TYPES, SHOW_CLIENTS } from '../constants.js';
import { formatDate } from '../hooks.js';
import { PriorityIcon, TypeIcon } from '../components/Bits.jsx';
import {
  CATEGORY_LABELS,
  CATEGORY_ORDER,
  CategoryCells,
  CategoryHeads,
  Overdue,
  Panel,
  StatTile,
  percent,
} from '../components/ReportBits.jsx';
import { VERSION_STATUS } from '../components/VersionBar.jsx';

const TYPE_ORDER = ['epic', 'story', 'task', 'bug'];
const typeLabel = (t) => TYPES.find((x) => x.value === t)?.label || t;
const priorityLabel = (p) => PRIORITIES.find((x) => x.value === p)?.label || p;
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

// Project report: everything about one project (or one of its versions) on one page, as tables.
export default function ProjectReport() {
  const { projectId } = useParams();
  const [versionId, setVersionId] = useState('');
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    api(`/reports/projects/${projectId}${versionId ? `?version=${versionId}` : ''}`)
      .then((d) => {
        setData(d);
        setError('');
      })
      .catch((e) => setError(e.message));
  }, [projectId, versionId]);

  if (error && !data) return <div className="page"><div className="alert">{error}</div></div>;
  if (!data) return <div className="page muted">Loading…</div>;

  const { project, totals: t, stages } = data;
  const open = t.total - t.done;
  const version = data.versions.find((v) => v.id === Number(versionId));

  return (
    <div className="page report-page">
      <div className="breadcrumbs muted small">
        <Link to="/reports">Reports</Link> / {SHOW_CLIENTS && `${project.team_name || 'No client'} / `}{project.name}
      </div>
      <div className="page-header">
        <div>
          <h1>{project.key} report</h1>
          <div className="muted small">
            {project.name} · Lead: {project.lead_name || 'none'}
            {version && ` · ${version.name}: ${formatDate(version.start_date)} – ${formatDate(version.end_date)}`}
          </div>
        </div>
        <label className="report-filter">
          <span className="muted small">Version</span>
          <select value={versionId} onChange={(e) => setVersionId(e.target.value)}>
            <option value="">All versions</option>
            {data.versions.map((v) => (
              <option key={v.id} value={v.id}>
                {v.name} ({VERSION_STATUS[v.status]})
              </option>
            ))}
          </select>
        </label>
      </div>
      {error && <div className="alert">{error}</div>}

      <div className="stat-grid">
        <StatTile label="Total tasks" value={t.total} sub={`${plural(data.by_type.epic.total, 'epic')} · ${t.total - data.by_type.epic.total} other`} />
        <StatTile label="Open" value={open} sub={`${t.in_progress} in progress · ${t.in_review} in review`} />
        <StatTile label="Done" value={`${percent(t.done, t.total)}%`} sub={`${t.done} of ${t.total} tasks`} />
        <StatTile label="Overdue" value={t.overdue} sub="open, past the due date" alert={t.overdue > 0} />
        <StatTile label="Due in 7 days" value={t.due_soon} sub="open, due this week" />
        <StatTile label="Unassigned" value={t.unassigned} sub="open, no assignee" />
      </div>

      <div className="report-grid">
        <Panel title="Status summary" sub={version ? version.name : 'All versions'}>
          <table className="table report-table">
            <thead>
              <tr>
                <th>Status</th>
                <th className="num">Tasks</th>
                <th className="num">Share</th>
              </tr>
            </thead>
            <tbody>
              {CATEGORY_ORDER.map((c) => (
                <tr key={c}>
                  <td>{CATEGORY_LABELS[c]}</td>
                  <td className="num">{t[c]}</td>
                  <td className="num muted">{percent(t[c], t.total)}%</td>
                </tr>
              ))}
              <tr className="total-row">
                <td>Total</td>
                <td className="num">{t.total}</td>
                <td className="num">100%</td>
              </tr>
            </tbody>
          </table>
        </Panel>

        <Panel title="By stage" sub="Board order">
          <table className="table report-table">
            <thead>
              <tr>
                <th>Stage</th>
                <th>Counts as</th>
                <th className="num">Tasks</th>
                <th className="num">Share</th>
              </tr>
            </thead>
            <tbody>
              {data.by_stage.map((s) => (
                <tr key={s.key}>
                  <td>{s.name}</td>
                  <td className="muted">{CATEGORY_LABELS[s.category]}</td>
                  <td className="num">{s.count}</td>
                  <td className="num muted">{percent(s.count, t.total)}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Panel>
      </div>

      <Panel title="By type">
        <div className="table-scroll">
          <table className="table report-table">
            <thead>
              <tr>
                <th>Type</th>
                <th className="num">Total</th>
                <CategoryHeads />
                <th className="num">% done</th>
                <th className="num">Overdue</th>
              </tr>
            </thead>
            <tbody>
              {TYPE_ORDER.map((type) => {
                const c = data.by_type[type];
                return (
                  <tr key={type}>
                    <td>
                      <span className="inline-user">
                        <TypeIcon type={type} /> {typeLabel(type)}
                      </span>
                    </td>
                    <td className="num">
                      <b>{c.total}</b>
                    </td>
                    <CategoryCells counts={c} />
                    <td className="num">{percent(c.done, c.total)}%</td>
                    <Overdue n={c.overdue} />
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Panel>

      <Panel title="Type × stage" sub="How many of each type are in each stage">
        <div className="table-scroll">
          <table className="table report-table">
            <thead>
              <tr>
                <th>Type</th>
                {stages.map((s) => (
                  <th key={s.key} className="num">
                    {s.name}
                  </th>
                ))}
                <th className="num">Total</th>
              </tr>
            </thead>
            <tbody>
              {TYPE_ORDER.map((type) => (
                <tr key={type}>
                  <td>
                    <span className="inline-user">
                      <TypeIcon type={type} /> {typeLabel(type)}
                    </span>
                  </td>
                  {stages.map((s) => {
                    const n = data.by_type[type].stages[s.key] || 0;
                    return (
                      <td key={s.key} className={`num ${n ? '' : 'muted'}`}>
                        {n || '–'}
                      </td>
                    );
                  })}
                  <td className="num">
                    <b>{data.by_type[type].total}</b>
                  </td>
                </tr>
              ))}
              <tr className="total-row">
                <td>All</td>
                {data.by_stage.map((s) => (
                  <td key={s.key} className="num">
                    {s.count}
                  </td>
                ))}
                <td className="num">{t.total}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </Panel>

      <Panel
        title={data.sees_everyone ? 'By person' : 'Your tasks'}
        sub={data.sees_everyone ? 'Stories, tasks and bugs (epics not counted)' : 'Only your own numbers are shown'}
      >
        {data.people.length === 0 ? (
          <p className="muted small">No tasks yet.</p>
        ) : (
          <div className="table-scroll">
            <table className="table report-table">
              <thead>
                <tr>
                  <th>Person</th>
                  <th className="num">Tasks</th>
                  <CategoryHeads />
                  <th className="num">% done</th>
                  <th className="num">Overdue</th>
                </tr>
              </thead>
              <tbody>
                {data.people.map((p) => (
                  <tr key={p.user_id || 0}>
                    <td>{p.user_id ? <Link to={`/reports/people/${p.user_id}`}>{p.name}</Link> : <span className="muted">Unassigned</span>}</td>
                    <td className="num">
                      <b>{p.total}</b>
                    </td>
                    <CategoryCells counts={p} />
                    <td className="num">{percent(p.done, p.total)}%</td>
                    <Overdue n={p.overdue} />
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      <div className="report-grid">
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
                      <PriorityIcon priority={p.priority} /> {priorityLabel(p.priority)}
                    </span>
                  </td>
                  <td className="num">{p.open}</td>
                  <td className="num muted">{p.total}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Panel>

        {data.by_version.length > 1 ? (
          <Panel title="By version">
            <table className="table report-table">
              <thead>
                <tr>
                  <th>Version</th>
                  <th className="num">Tasks</th>
                  <th className="num">Done</th>
                  <th className="num">Overdue</th>
                </tr>
              </thead>
              <tbody>
                {data.by_version.map((v) => (
                  <tr key={v.id}>
                    <td>
                      <b>{v.name}</b> <span className="muted small">{VERSION_STATUS[v.status]}</span>
                      <div className="muted small">
                        {formatDate(v.start_date)} – {formatDate(v.end_date)}
                      </div>
                    </td>
                    <td className="num">{v.total}</td>
                    <td className="num">
                      {v.done} <span className="muted">({percent(v.done, v.total)}%)</span>
                    </td>
                    <Overdue n={v.overdue} />
                  </tr>
                ))}
              </tbody>
            </table>
          </Panel>
        ) : (
          <div />
        )}
      </div>

      <Panel title="Epics" sub={plural(data.epics.length, 'epic')}>
        {data.epics.length === 0 ? (
          <p className="muted small">No epics{version ? ` in ${version.name}` : ''}.</p>
        ) : (
          <div className="table-scroll">
            <table className="table report-table">
              <thead>
                <tr>
                  <th>Epic</th>
                  <th>Assignee</th>
                  <th>Stage</th>
                  {!version && <th>Version</th>}
                  <th className="num">Child tasks</th>
                  <th className="num">Done</th>
                  <th>Due</th>
                </tr>
              </thead>
              <tbody>
                {data.epics.map((e) => (
                  <tr key={e.id}>
                    <td>
                      <span className="card-key">{e.key}</span> {e.title}
                    </td>
                    <td>{e.assignee_name || <span className="muted">Unassigned</span>}</td>
                    <td>{e.status_name}</td>
                    {!version && <td className="muted">{e.version_name}</td>}
                    <td className="num">{e.total}</td>
                    <td className="num">
                      {e.done} <span className="muted">({percent(e.done, e.total)}%)</span>
                    </td>
                    <td className="nowrap">{formatDate(e.due_date) || <span className="muted">—</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
      <p className="muted small">Overdue = open, with a due date before today.</p>
    </div>
  );
}
