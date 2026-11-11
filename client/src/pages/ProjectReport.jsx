import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../api.js';
import { PRIORITIES, TYPES } from '../constants.js';
import { formatDate } from '../hooks.js';
import { Avatar, EpicProgress, PriorityIcon, StatusPill, TypeIcon } from '../components/Bits.jsx';
import { BarList, CategoryBar, CategoryLegend, Panel, StatTile, percent } from '../components/ReportBits.jsx';
import { VERSION_STATUS } from '../components/VersionBar.jsx';

const TYPE_ORDER = ['epic', 'story', 'task', 'bug'];
const typeLabel = (t) => TYPES.find((x) => x.value === t)?.label || t;
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

// Project report: everything about one project (or one of its versions) on one page.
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
        <Link to="/reports">Reports</Link> / {project.team_name || 'No client'} / {project.name}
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
        <StatTile label="Done" value={`${percent(t.done, t.total)}%`} sub={`${t.done} of ${t.total} tasks`} tone="good" />
        <StatTile label="Overdue" value={t.overdue} sub="open and past the due date" tone={t.overdue ? 'bad' : ''} />
        <StatTile label="Due in 7 days" value={t.due_soon} sub="open, due this week" tone={t.due_soon ? 'warn' : ''} />
        <StatTile label="Unassigned" value={t.unassigned} sub="open tasks without an assignee" />
      </div>

      <Panel title="Progress" sub={version ? version.name : 'All versions'} wide>
        <CategoryBar counts={t} total={t.total} height={14} />
        <CategoryLegend counts={t} />
      </Panel>

      <div className="report-grid">
        <Panel title="By stage" sub={`${plural(stages.length, 'stage')} · board order`}>
          <BarList
            total={t.total}
            rows={data.by_stage.map((s) => ({ key: s.key, label: s.name, value: s.count, category: s.category }))}
          />
        </Panel>

        <Panel title="By type">
          <table className="table report-table">
            <thead>
              <tr>
                <th>Type</th>
                <th className="num">Total</th>
                <th>Progress</th>
                <th className="num">Open</th>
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
                    <td className="num">{c.total}</td>
                    <td className="bar-cell">
                      <CategoryBar counts={c} total={c.total} />
                    </td>
                    <td className="num">{c.total - c.done}</td>
                    <td className={`num ${c.overdue ? 'overdue' : 'muted'}`}>{c.overdue}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Panel>
      </div>

      <Panel title="Type × stage" sub="How many of each type are in each stage" wide>
        <div className="table-scroll">
          <table className="table report-table matrix">
            <thead>
              <tr>
                <th>Type</th>
                {stages.map((s) => (
                  <th key={s.key} className="num">
                    <span className={`stage-dot stage-${s.category}`} />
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

      <div className="report-grid">
        <Panel title={data.sees_everyone ? 'By person' : 'Your tasks'} sub={data.sees_everyone ? 'Stories, tasks and bugs (epics not counted)' : 'Only your own numbers are shown'}>
          {data.people.length === 0 ? (
            <p className="muted small">No tasks yet.</p>
          ) : (
            <table className="table report-table">
              <thead>
                <tr>
                  <th>Person</th>
                  <th className="num">Tasks</th>
                  <th>Progress</th>
                  <th className="num">Open</th>
                  <th className="num">Overdue</th>
                </tr>
              </thead>
              <tbody>
                {data.people.map((p) => (
                  <tr key={p.user_id || 0}>
                    <td>
                      {p.user_id ? (
                        <span className="inline-user">
                          <Avatar name={p.name} size={22} />
                          <Link to={`/reports/people/${p.user_id}`}>{p.name}</Link>
                        </span>
                      ) : (
                        <span className="muted">Unassigned</span>
                      )}
                    </td>
                    <td className="num">{p.total}</td>
                    <td className="bar-cell">
                      <CategoryBar counts={p} total={p.total} />
                    </td>
                    <td className="num">{p.total - p.done}</td>
                    <td className={`num ${p.overdue ? 'overdue' : 'muted'}`}>{p.overdue}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Panel>

        <Panel title="By priority" sub="Open of total">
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
          <p className="muted small">
            {data.by_priority.map((p) => `${PRIORITIES.find((x) => x.value === p.priority)?.label} ${p.open}/${p.total}`).join(' · ')}
          </p>
        </Panel>
      </div>

      <Panel title="Epics" sub={plural(data.epics.length, 'epic')} wide>
        {data.epics.length === 0 ? (
          <p className="muted small">No epics{version ? ` in ${version.name}` : ''}.</p>
        ) : (
          <table className="table report-table">
            <thead>
              <tr>
                <th>Epic</th>
                <th>Assignee</th>
                <th>Stage</th>
                {!version && <th>Version</th>}
                <th className="progress-col">Progress</th>
                <th>Due</th>
              </tr>
            </thead>
            <tbody>
              {data.epics.map((e) => (
                <tr key={e.id}>
                  <td>
                    <span className="card-key">{e.key}</span> {e.title}
                  </td>
                  <td>
                    <span className="inline-user">
                      <Avatar name={e.assignee_name} size={22} /> {e.assignee_name || <span className="muted">Unassigned</span>}
                    </span>
                  </td>
                  <td>
                    <StatusPill category={e.category} label={e.status_name} />
                  </td>
                  {!version && <td className="muted small">{e.version_name}</td>}
                  <td className="progress-col">
                    <EpicProgress compact total={e.total} done={e.done} active={e.active} />
                  </td>
                  <td className="small">{formatDate(e.due_date) || <span className="muted">—</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Panel>

      {data.by_version.length > 1 && (
        <Panel title="By version" wide>
          <table className="table report-table">
            <thead>
              <tr>
                <th>Version</th>
                <th>Dates</th>
                <th className="num">Tasks</th>
                <th>Progress</th>
                <th className="num">Done</th>
                <th className="num">Overdue</th>
              </tr>
            </thead>
            <tbody>
              {data.by_version.map((v) => (
                <tr key={v.id} className="clickable" onClick={() => setVersionId(String(v.id))} title="Show this version only">
                  <td>
                    <b>{v.name}</b> <span className={`version-status version-${v.status}`}>{VERSION_STATUS[v.status]}</span>
                  </td>
                  <td className="small nowrap">
                    {formatDate(v.start_date)} – {formatDate(v.end_date)}
                  </td>
                  <td className="num">{v.total}</td>
                  <td className="bar-cell">
                    <CategoryBar counts={v} total={v.total} />
                  </td>
                  <td className="num">{percent(v.done, v.total)}%</td>
                  <td className={`num ${v.overdue ? 'overdue' : 'muted'}`}>{v.overdue}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Panel>
      )}
      <p className="muted small">
        Overdue = open with a due date before today. Hover a bar to see its numbers.
      </p>
    </div>
  );
}
