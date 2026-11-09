import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../AuthContext.jsx';
import { useTeams } from '../hooks.js';
import { Avatar, EmployeeStatus, Modal, RoleBadge } from '../components/Bits.jsx';
import { TeamFields } from './Teams.jsx';
import { CreateProjectModal } from './Projects.jsx';

// Super Admins and the client's Managers can add any active employee. People can work for several clients,
// so adding someone keeps their other clients.
function AddMembersModal({ team, onClose, onAdded }) {
  const [candidates, setCandidates] = useState(null);
  const [selected, setSelected] = useState(new Set());
  const [search, setSearch] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    api(`/teams/${team.id}/candidates`)
      .then(setCandidates)
      .catch((e) => setError(e.message));
  }, [team.id]);

  const toggle = (id) => {
    const next = new Set(selected);
    next.has(id) ? next.delete(id) : next.add(id);
    setSelected(next);
  };

  const submit = async () => {
    try {
      await api(`/teams/${team.id}/members`, { method: 'POST', body: { user_ids: [...selected] } });
      onAdded();
    } catch (e) {
      setError(e.message);
    }
  };

  const shown = (candidates || []).filter(
    (c) => !search || `${c.name} ${c.email} ${c.employee_code} ${c.designation || ''}`.toLowerCase().includes(search.toLowerCase())
  );

  return (
    <Modal title={`Add people to ${team.name}`} onClose={onClose}>
      {error && <div className="alert">{error}</div>}
      <input className="search full" placeholder="Search employees" value={search} onChange={(e) => setSearch(e.target.value)} autoFocus />
      <div className="pick-list">
        {!candidates ? (
          <p className="muted">Loading…</p>
        ) : shown.length === 0 ? (
          <p className="muted">{search ? 'No one matches your search.' : 'No one available to add.'}</p>
        ) : (
          shown.map((c) => (
            <label key={c.id} className="pick-item">
              <input type="checkbox" checked={selected.has(c.id)} onChange={() => toggle(c.id)} />
              <Avatar name={c.name} size={28} />
              <span className="grow">
                <div>{c.name}</div>
                <div className="muted small">
                  {c.designation || c.email}
                  {c.team_names ? ` · also in ${c.team_names}` : ' · no client yet'}
                </div>
              </span>
              <RoleBadge role={c.role} />
            </label>
          ))
        )}
      </div>
      <p className="muted small">
        People can work for several clients: adding someone here keeps their other clients. Their role (Manager, Team
        Lead, Team Member) is set on the employee page by a Super Admin.
      </p>
      <div className="form-actions">
        <button className="btn btn-subtle" onClick={onClose}>
          Cancel
        </button>
        <button className="btn btn-primary" disabled={!selected.size} onClick={submit}>
          Add {selected.size || ''} {selected.size === 1 ? 'person' : 'people'}
        </button>
      </div>
    </Modal>
  );
}

const GROUPS = [
  ['manager', 'Managers'],
  ['team_lead', 'Team Leads'],
  ['member', 'Team Members'],
];

export default function TeamDetail() {
  const { teamId } = useParams();
  const { user, isSuperAdmin } = useAuth();
  const teams = useTeams();
  const navigate = useNavigate();
  const [team, setTeam] = useState(null);
  const [form, setForm] = useState(null);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const [adding, setAdding] = useState(false);
  const [creatingProject, setCreatingProject] = useState(false);

  const load = useCallback(() => {
    api(`/teams/${teamId}`)
      .then((t) => {
        setTeam(t);
        setForm({ name: t.name, description: t.description || '' });
        setError('');
      })
      .catch((e) => setError(e.message));
  }, [teamId]);
  useEffect(load, [load]);

  const save = async (e) => {
    e.preventDefault();
    setError('');
    setMsg('');
    try {
      await api(`/teams/${teamId}`, { method: 'PATCH', body: form });
      setMsg('Client saved.');
      load();
    } catch (err) {
      setError(err.message);
    }
  };

  const removeMember = async (m) => {
    if (!window.confirm(`Remove ${m.name} from ${team.name}? They will lose access to this client's projects.`)) return;
    try {
      await api(`/teams/${teamId}/members/${m.id}`, { method: 'DELETE' });
      load();
    } catch (e) {
      setError(e.message);
    }
  };

  const deleteTeam = async () => {
    if (!window.confirm(`Delete client ${team.name}? Its people will be removed from it, and its projects will only be visible to Super Admins.`)) return;
    try {
      await api(`/teams/${teamId}`, { method: 'DELETE' });
      navigate('/clients');
    } catch (e) {
      setError(e.message);
    }
  };

  if (error && !team) return <div className="page"><div className="alert">{error}</div></div>;
  if (!team) return <div className="page muted">Loading…</div>;

  const active = team.members.filter((m) => m.status === 'active');
  const inactive = team.members.filter((m) => m.status !== 'active');
  const showBreadcrumb = isSuperAdmin || user.role === 'manager' || (user.teams?.length || 0) > 1;

  return (
    <div className="page">
      {showBreadcrumb && (
        <div className="breadcrumbs muted small">
          <Link to="/clients">{isSuperAdmin ? 'Clients' : 'My clients'}</Link> / {team.name}
        </div>
      )}
      <div className="page-header">
        <div>
          <h1>{team.name}</h1>
          {team.description && <p className="muted">{team.description}</p>}
        </div>
      </div>
      {error && <div className="alert">{error}</div>}
      {msg && <div className="alert alert-ok">{msg}</div>}

      <div className="panel">
        <div className="panel-head">
          <div className="details-title flat">Projects ({team.projects.length})</div>
          {team.can_create_project && (
            <button className="btn btn-primary" onClick={() => setCreatingProject(true)}>
              Create project
            </button>
          )}
        </div>
        {team.projects.length === 0 ? (
          <p className="muted">
            {user.role === 'member' ? 'No tasks are assigned to you in this client yet.' : 'No projects yet.'}
          </p>
        ) : (
          <div className="project-cards">
            {team.projects.map((p) => (
              <Link key={p.id} to={`/projects/${p.id}/board`} className="project-card">
                <div className="project-card-head">
                  <span className="project-badge sm">{p.key.slice(0, 2)}</span>
                  <div>
                    <b>{p.name}</b>
                    <div className="muted small">{p.key}</div>
                  </div>
                </div>
                <div className="project-card-meta">
                  <span className="muted">
                    {p.epic_count} epics · {p.open_count} open / {p.issue_count} tasks
                  </span>
                </div>
                <div className="project-card-meta">
                  <span className="inline-user small">
                    <Avatar name={p.lead_name} size={20} /> {p.lead_name || <span className="muted">No lead</span>}
                  </span>
                  {p.can_manage ? (
                    <span className="team-tag">You manage</span>
                  ) : p.can_manage_issues ? (
                    <span className="team-tag">You lead</span>
                  ) : null}
                </div>
              </Link>
            ))}
          </div>
        )}
      </div>

      <div className="two-col">
        <div className="panel grow">
          <div className="panel-head">
            <div className="details-title flat">People ({active.length})</div>
            {team.can_manage_members && (
              <button className="btn btn-primary" onClick={() => setAdding(true)}>
                Add people
              </button>
            )}
          </div>
          <div className="role-groups">
            {GROUPS.map(([role, label]) => {
              const people = active.filter((m) => m.role === role);
              return (
                <div className="role-group" key={role}>
                  <h4>
                    {label} ({people.length})
                  </h4>
                  {people.length === 0 ? (
                    <p className="muted small">None</p>
                  ) : (
                    <ul>
                      {people.map((m) => (
                        <li key={m.id}>
                          <Link to={`/employees/${m.id}`} className="inline-user">
                            <Avatar name={m.name} size={26} />
                            <span>
                              <div>{m.name}</div>
                              <div className="muted small">
                                {m.designation || m.email}
                                {m.leads_projects && ` · leads ${m.leads_projects}`}
                                {m.other_teams && ` · also ${m.other_teams}`}
                              </div>
                            </span>
                          </Link>
                          {m.can_remove && m.id !== user.id && (
                            <button className="link-btn small danger-text" onClick={() => removeMember(m)}>
                              Remove
                            </button>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              );
            })}
          </div>
          {inactive.length > 0 && (
            <>
              <h4>Inactive ({inactive.length})</h4>
              <ul className="plain-list">
                {inactive.map((m) => (
                  <li key={m.id} className="inline-user row-inactive">
                    <Link to={`/employees/${m.id}`}>{m.name}</Link> <RoleBadge role={m.role} /> <EmployeeStatus status={m.status} />
                    {m.can_remove && (
                      <button className="link-btn small danger-text" onClick={() => removeMember(m)}>
                        Remove
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>

        {isSuperAdmin && (
          <div className="side-col">
            <form className="panel form" onSubmit={save}>
              <div className="details-title">Client details</div>
              <TeamFields form={form} setForm={setForm} />
              <button className="btn btn-primary">Save client</button>
            </form>
            <div className="panel">
              <div className="details-title">Delete client</div>
              <p className="muted small">People stay in the system but leave this client; projects are kept but hidden from everyone except Super Admins.</p>
              <button className="btn btn-danger" onClick={deleteTeam}>
                Delete client
              </button>
            </div>
          </div>
        )}
      </div>

      {adding && (
        <AddMembersModal
          team={team}
          onClose={() => setAdding(false)}
          onAdded={() => {
            setAdding(false);
            load();
          }}
        />
      )}
      {creatingProject && (
        <CreateProjectModal
          teams={teams}
          teamId={team.id}
          onClose={() => setCreatingProject(false)}
          onCreated={(p) => navigate(`/projects/${p.id}/board`)}
        />
      )}
    </div>
  );
}
