import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../AuthContext.jsx';
import { useTeams, useUsers } from '../hooks.js';
import { Avatar, Modal } from '../components/Bits.jsx';
import StageEditor, { withUids } from '../components/StageEditor.jsx';
import { DEFAULT_STAGES } from '../constants.js';
import { newVersionDraft, VersionFields } from '../components/VersionsSettings.jsx';

function suggestKey(name) {
  const words = name.toUpperCase().replace(/[^A-Z0-9 ]/g, '').split(/\s+/).filter(Boolean);
  if (!words.length) return '';
  const key = words.length > 1 ? words.map((w) => w[0]).join('') : words[0].slice(0, 4);
  return /^[A-Z]/.test(key) ? key.slice(0, 10) : '';
}

// Super Admins pick any client; Managers pick one of their clients. teamId fixes the client.
export function CreateProjectModal({ teams, teamId: fixedTeamId, onClose, onCreated }) {
  const [teamId, setTeamId] = useState(fixedTeamId ? String(fixedTeamId) : '');
  const [name, setName] = useState('');
  const [key, setKey] = useState('');
  const [keyTouched, setKeyTouched] = useState(false);
  const [description, setDescription] = useState('');
  const [leadId, setLeadId] = useState('');
  const [stages, setStages] = useState(() => withUids(DEFAULT_STAGES));
  const [version, setVersion] = useState(() => newVersionDraft()); // first version (sprint): Version 1, two weeks from today
  const [error, setError] = useState('');
  const people = useUsers(teamId);
  const leads = people.filter((u) => u.role === 'team_lead' || u.role === 'manager');

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    try {
      onCreated(
        await api('/projects', {
          method: 'POST',
          body: {
            name,
            key,
            description,
            team_id: Number(teamId),
            lead_id: leadId ? Number(leadId) : null,
            stages: stages.map(({ name: n, category }) => ({ name: n, category })),
            version,
          },
        })
      );
    } catch (err) {
      setError(err.message);
    }
  };

  return (
    <Modal title="Create project" onClose={onClose}>
      <form className="form" onSubmit={submit}>
        {error && <div className="alert">{error}</div>}
        <label>
          Client *
          <select
            value={teamId}
            required
            disabled={!!fixedTeamId}
            onChange={(e) => {
              setTeamId(e.target.value);
              setLeadId('');
            }}
          >
            <option value="">Select a client…</option>
            {teams.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Name *
          <input
            autoFocus
            required
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              if (!keyTouched) setKey(suggestKey(e.target.value));
            }}
          />
        </label>
        <label>
          Key *
          <input
            required
            value={key}
            maxLength={10}
            placeholder="e.g. VCPWEB"
            onChange={(e) => {
              setKeyTouched(true);
              setKey(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''));
            }}
          />
          <span className="muted small hint">
            A short, unique code for the project (capital letters and numbers, max 10, must start with a letter). Every
            epic, story, task and bug gets an ID with this prefix and a letter for its type: {key || 'KEY'}-E1 (epic),{' '}
            {key || 'KEY'}-S2 (story), {key || 'KEY'}-T3 (task), {key || 'KEY'}-B4 (bug). It is filled
            in from the name automatically and cannot be changed later.
          </span>
        </label>
        <label>
          Description
          <textarea rows={3} value={description} onChange={(e) => setDescription(e.target.value)} />
        </label>
        <label>
          Project lead
          <select value={leadId} onChange={(e) => setLeadId(e.target.value)} disabled={!teamId}>
            <option value="">No lead</option>
            {leads.map((u) => (
              <option key={u.id} value={u.id}>
                {u.name} ({u.role === 'manager' ? 'Manager' : 'Team Lead'})
              </option>
            ))}
          </select>
          <span className="muted small hint">A Team Lead set as project lead manages all epics and tasks in this project.</span>
        </label>
        <div className="form-section">
          <div className="form-section-title">First version</div>
          <p className="muted small hint">
            The period the first epics, stories, tasks and bugs are planned for (like a sprint). Add more versions later in
            Project settings.
          </p>
          <VersionFields value={version} onChange={setVersion} />
        </div>
        <div className="form-section">
          <div className="form-section-title">Stages</div>
          <StageEditor stages={stages} onChange={setStages} />
        </div>
        <div className="form-actions">
          <button type="button" className="btn btn-subtle" onClick={onClose}>
            Cancel
          </button>
          <button className="btn btn-primary">Create</button>
        </div>
      </form>
    </Modal>
  );
}

function ProjectTable({ projects }) {
  const navigate = useNavigate();
  return (
    <table className="table">
      <thead>
        <tr>
          <th>Name</th>
          <th>Key</th>
          <th>Lead</th>
          <th>Epics</th>
          <th>Open tasks</th>
          <th>Total tasks</th>
        </tr>
      </thead>
      <tbody>
        {projects.map((p) => (
          <tr key={p.id} className="clickable" onClick={() => navigate(`/projects/${p.id}/board`)}>
            <td>
              <span className="inline-user">
                <span className="project-badge sm">{p.key.slice(0, 2)}</span>
                <Link to={`/projects/${p.id}/board`} onClick={(e) => e.stopPropagation()}>
                  {p.name}
                </Link>
              </span>
            </td>
            <td>{p.key}</td>
            <td>
              <span className="inline-user">
                <Avatar name={p.lead_name} size={22} /> {p.lead_name || '—'}
              </span>
            </td>
            <td>{p.epic_count}</td>
            <td>{p.open_count}</td>
            <td>{p.issue_count}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export default function Projects() {
  const { user, isSuperAdmin } = useAuth();
  const teams = useTeams();
  const [projects, setProjects] = useState(null);
  const [error, setError] = useState('');
  const [creating, setCreating] = useState(false);
  const [search, setSearch] = useState('');
  const navigate = useNavigate();
  const myTeams = user.teams || [];
  const canCreate = isSuperAdmin || (user.role === 'manager' && myTeams.length > 0);

  useEffect(() => {
    api('/projects').then(setProjects).catch((e) => setError(e.message));
  }, []);

  const filtered = (projects || []).filter(
    (p) => !search || `${p.name} ${p.key} ${p.team_name || ''}`.toLowerCase().includes(search.toLowerCase())
  );

  // Group by client (Super Admins see every client; others see the clients they belong to).
  const groups = [];
  for (const p of filtered) {
    const key = p.team_id || 0;
    let g = groups.find((x) => x.key === key);
    if (!g) groups.push((g = { key, teamId: p.team_id, name: p.team_name || 'No client', projects: [] }));
    g.projects.push(p);
  }

  return (
    <div className="page">
      <div className="page-header">
        <h1>{isSuperAdmin ? 'All projects' : myTeams.length === 1 ? `${myTeams[0].name} projects` : 'My projects'}</h1>
        {canCreate && (
          <button className="btn btn-primary" onClick={() => setCreating(true)}>
            Create project
          </button>
        )}
      </div>
      {!isSuperAdmin && myTeams.length === 0 && (
        <div className="alert alert-info">You are not assigned to a client yet. Ask a Super Admin or your Manager to add you to one.</div>
      )}
      <div className="toolbar">
        <input className="search" placeholder="Search projects" value={search} onChange={(e) => setSearch(e.target.value)} />
      </div>
      {error && <div className="alert">{error}</div>}
      {!projects ? (
        <p className="muted">Loading…</p>
      ) : filtered.length === 0 ? (
        <div className="empty">
          <p>
            {search
              ? 'No projects match.'
              : user.role === 'member'
                ? 'No tasks are assigned to you yet. Projects appear here once you have a task in them.'
                : 'No projects yet.'}
          </p>
          {canCreate && !search && (
            <button className="btn btn-primary" onClick={() => setCreating(true)}>
              Create your first project
            </button>
          )}
        </div>
      ) : (
        groups.map((g) => (
          <section className="team-section" key={g.key}>
            <div className="team-section-head">
              <span className="project-badge sm">{g.name.slice(0, 2).toUpperCase()}</span>
              <div>
                <h2>{g.teamId ? <Link to={`/clients/${g.teamId}`}>{g.name}</Link> : g.name}</h2>
                {isSuperAdmin && g.teamId && (
                  <div className="muted small team-managers">
                    {(() => {
                      const names = teams.find((t) => t.id === g.teamId)?.manager_names;
                      if (!names) return 'Manager: not assigned';
                      return `Manager${names.includes(',') ? 's' : ''}: ${names}`;
                    })()}
                  </div>
                )}
              </div>
              <span className="muted small">
                {g.projects.length} project{g.projects.length === 1 ? '' : 's'}
                {!g.teamId && ' · only Super Admins can see these until a client is set in Project settings'}
              </span>
            </div>
            <ProjectTable projects={g.projects} />
          </section>
        ))
      )}
      {creating && (
        <CreateProjectModal
          teams={teams}
          teamId={!isSuperAdmin && myTeams.length === 1 ? myTeams[0].id : null}
          onClose={() => setCreating(false)}
          onCreated={(p) => navigate(`/projects/${p.id}/board`)}
        />
      )}
    </div>
  );
}
