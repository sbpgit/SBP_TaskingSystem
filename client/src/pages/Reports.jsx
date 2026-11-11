import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../AuthContext.jsx';
import { Avatar, RoleBadge } from '../components/Bits.jsx';
import { percent } from '../components/ReportBits.jsx';

// Reports home: the projects and people the user may see reports for.
export default function Reports() {
  const { user } = useAuth();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');

  useEffect(() => {
    api('/reports').then(setData).catch((e) => setError(e.message));
  }, []);

  if (error) return <div className="page"><div className="alert">{error}</div></div>;
  if (!data) return <div className="page muted">Loading…</div>;

  const q = search.toLowerCase();
  const projects = data.projects.filter((p) => !q || `${p.key} ${p.name} ${p.team_name || ''}`.toLowerCase().includes(q));
  const people = data.people.filter((p) => !q || `${p.name} ${p.designation || ''} ${p.team_names || ''}`.toLowerCase().includes(q));
  const onlyMe = data.people.length === 1 && data.people[0].id === user.id;

  return (
    <div className="page">
      <div className="page-header">
        <h1>Reports</h1>
        <Link className="btn btn-primary" to="/reports/people/me">
          My report
        </Link>
      </div>
      <p className="muted">
        One-page overviews: how many epics, stories, tasks and bugs, in which stage, for whom and what is overdue.
        {user.role === 'member' && ' You can see the projects you work in and your own report.'}
        {user.role === 'team_lead' && ' You can see your projects, and the people in the projects you lead.'}
      </p>
      <div className="toolbar">
        <input className="search" placeholder="Search projects or people" value={search} onChange={(e) => setSearch(e.target.value)} />
      </div>

      <h2 className="report-section-title">Projects</h2>
      {projects.length === 0 ? (
        <p className="muted">No projects.</p>
      ) : (
        <div className="report-cards">
          {projects.map((p) => (
            <Link key={p.id} to={`/projects/${p.id}/reports`} className="report-card">
              <div className="report-card-head">
                <span className="project-badge sm">{p.key.slice(0, 2)}</span>
                <div>
                  <b>{p.name}</b>
                  <div className="muted small">
                    {p.key} · {p.team_name || 'No client'}
                  </div>
                </div>
              </div>
              <div className="version-bar-track" title={`${p.done} of ${p.total} done`}>
                <div className="version-bar-fill" style={{ width: `${percent(p.done, p.total)}%` }} />
              </div>
              <div className="muted small">
                {p.done} of {p.total} done · {p.total - p.done} open · {percent(p.done, p.total)}%
              </div>
            </Link>
          ))}
        </div>
      )}

      {!onlyMe && (
        <>
          <h2 className="report-section-title">People</h2>
          <table className="table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Role</th>
                <th>Clients</th>
              </tr>
            </thead>
            <tbody>
              {people.map((p) => (
                <tr key={p.id}>
                  <td>
                    <span className="inline-user">
                      <Avatar name={p.name} size={24} />
                      <Link to={`/reports/people/${p.id}`}>{p.name}</Link>
                      {p.id === user.id && <span className="muted small">(you)</span>}
                      {p.status === 'inactive' && <span className="muted small">(inactive)</span>}
                    </span>
                    {p.designation && <div className="muted small">{p.designation}</div>}
                  </td>
                  <td>
                    <RoleBadge role={p.role} />
                  </td>
                  <td className="small">{p.team_names || <span className="muted">—</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </div>
  );
}
