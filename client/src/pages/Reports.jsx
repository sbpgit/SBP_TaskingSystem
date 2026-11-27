import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../AuthContext.jsx';
import { Avatar, InfoTip, RoleBadge } from '../components/Bits.jsx';
import { percent } from '../components/ReportBits.jsx';
import { SHOW_CLIENTS } from '../constants.js';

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
        <h1>
          Reports
          <InfoTip title="About reports">
            One-page overviews: how many epics, stories, tasks and bugs, in which stage, for whom and what is overdue.
            {user.role === 'member' && ' You can see the projects you work in and your own report.'}
            {user.role === 'team_lead' && ' You can see your projects, and the people in the projects you lead.'}
          </InfoTip>
        </h1>
        <Link className="btn btn-primary" to="/reports/people/me">
          My report
        </Link>
      </div>
      <div className="toolbar">
        <input className="search" placeholder="Search projects or people" value={search} onChange={(e) => setSearch(e.target.value)} />
      </div>

      <h2 className="report-section-title">Projects</h2>
      {projects.length === 0 ? (
        <p className="muted">No projects.</p>
      ) : (
        <table className="table">
          <thead>
            <tr>
              <th>Project</th>
              {SHOW_CLIENTS && <th>Client</th>}
              <th className="num">Tasks</th>
              <th className="num">Open</th>
              <th className="num">Done</th>
              <th className="num">% done</th>
            </tr>
          </thead>
          <tbody>
            {projects.map((p) => (
              <tr key={p.id}>
                <td>
                  <Link to={`/projects/${p.id}/reports`}>
                    <b>{p.key}</b> {p.name}
                  </Link>
                </td>
                {SHOW_CLIENTS && <td>{p.team_name || <span className="muted">No client</span>}</td>}
                <td className="num">{p.total}</td>
                <td className="num">{p.total - p.done}</td>
                <td className="num">{p.done}</td>
                <td className="num">{percent(p.done, p.total)}%</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {!onlyMe && (
        <>
          <h2 className="report-section-title">People</h2>
          <table className="table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Role</th>
                {SHOW_CLIENTS && <th>Clients</th>}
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
                  {SHOW_CLIENTS && <td className="small">{p.team_names || <span className="muted">—</span>}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </div>
  );
}
