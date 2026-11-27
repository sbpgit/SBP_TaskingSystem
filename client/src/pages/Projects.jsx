import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../AuthContext.jsx';
import { formatDate, useTeams, useUsers } from '../hooks.js';
import { Avatar, Modal } from '../components/Bits.jsx';
import { STANDARD_STAGES, STANDARD_WORKFLOW, WorkflowSummary } from '../components/Workflow.jsx';
import { newVersionDraft, VersionFields } from '../components/VersionsSettings.jsx';
import { SHOW_CLIENTS } from '../constants.js';

function suggestKey(name) {
  const words = name.toUpperCase().replace(/[^A-Z0-9 ]/g, '').split(/\s+/).filter(Boolean);
  if (!words.length) return '';
  const key = words.length > 1 ? words.map((w) => w[0]).join('') : words[0].slice(0, 4);
  return /^[A-Z]/.test(key) ? key.slice(0, 10) : '';
}

const WIZARD_STEPS = [
  { title: 'Details', sub: SHOW_CLIENTS ? 'Client, name, key and lead' : 'Name, key and lead' },
  { title: 'First version', sub: 'The first sprint and its dates' },
  { title: 'Workflow', sub: 'Stages and summary' },
];

// Checks one step of the wizard; returns an error message or ''.
function checkStep(step, { teamId, name, key, version }) {
  if (step === 0) {
    if (!teamId) return 'Select the client this project belongs to';
    if (!name.trim()) return 'Enter the project name';
    if (!/^[A-Z][A-Z0-9]{1,9}$/.test(key)) return 'The key must be 2–10 capital letters or digits and start with a letter';
  }
  if (step === 1) {
    if (!version.name.trim()) return 'Enter a name for the first version';
    if (!version.start_date || !version.end_date) return 'Choose the start and end date of the first version';
    if (version.end_date < version.start_date) return 'The end date must be on or after the start date';
  }
  return '';
}

// Which step a server error belongs to, so the wizard can go back to it.
const stepOfError = (msg) => (/version|date/i.test(msg) ? 1 : /stage/i.test(msg) ? 2 : 0);

// Create project as a 3-step wizard: Details → First version → Stages.
// Super Admins pick any client; Managers pick one of their clients. teamId fixes the client.
export function CreateProjectModal({ teams, teamId: fixedTeamId, onClose, onCreated }) {
  const [step, setStep] = useState(0);
  const [reached, setReached] = useState(0); // furthest step opened, so the header can jump back and forth
  const [teamId, setTeamId] = useState(fixedTeamId ? String(fixedTeamId) : '');
  // While clients are hidden the picker only shows when there is a real choice; a single client is picked automatically.
  const showClientPicker = SHOW_CLIENTS || (!fixedTeamId && teams.length !== 1);
  useEffect(() => {
    if (!SHOW_CLIENTS && !teamId && teams.length === 1) setTeamId(String(teams[0].id));
  }, [teams, teamId]);
  const [name, setName] = useState('');
  const [key, setKey] = useState('');
  const [keyTouched, setKeyTouched] = useState(false);
  const [description, setDescription] = useState('');
  const [leadId, setLeadId] = useState('');
  const [version, setVersion] = useState(() => newVersionDraft()); // first version (sprint): Version 1, two weeks from today
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const people = useUsers(teamId);
  const leads = people.filter((u) => u.role === 'team_lead' || u.role === 'manager');
  const values = { teamId, name, key, version };
  const last = step === WIZARD_STEPS.length - 1;

  const goTo = (target) => {
    // Moving forward checks every step on the way; moving back is always allowed.
    for (let s = step; s < target; s++) {
      const msg = checkStep(s, values);
      if (msg) {
        setStep(s);
        return setError(msg);
      }
    }
    setError('');
    setStep(target);
    setReached((r) => Math.max(r, target));
  };

  const create = async () => {
    for (let s = 0; s < WIZARD_STEPS.length; s++) {
      const msg = checkStep(s, values);
      if (msg) {
        setStep(s);
        return setError(msg);
      }
    }
    setError('');
    setSaving(true);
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
            version,
          },
        })
      );
    } catch (err) {
      setError(err.message);
      setStep(stepOfError(err.message));
      setSaving(false);
    }
  };

  const submit = (e) => {
    e.preventDefault();
    if (last) create();
    else goTo(step + 1);
  };

  const clientName = teams.find((t) => String(t.id) === String(teamId))?.name;
  const leadName = leads.find((u) => String(u.id) === String(leadId))?.name;

  return (
    <Modal title="Create project" onClose={onClose}>
      <ol className="wizard-steps">
        {WIZARD_STEPS.map((s, i) => (
          <li key={s.title} className={i === step ? 'current' : i < step ? 'done' : ''}>
            <button type="button" disabled={i > reached || saving} onClick={() => goTo(i)}>
              <span className="wizard-num">{i < step ? '✓' : i + 1}</span>
              <span className="wizard-label">
                <b>{s.title}</b>
                <span className="muted small">{s.sub}</span>
              </span>
            </button>
          </li>
        ))}
      </ol>

      <form className="form" onSubmit={submit} noValidate>
        {error && <div className="alert">{error}</div>}

        {step === 0 && (
          <>
            {showClientPicker && (
            <label>
              Client *
              <select
                value={teamId}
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
            )}
            <label>
              Name *
              <input
                autoFocus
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
                value={key}
                maxLength={10}
                placeholder="e.g. VCPWEB"
                onChange={(e) => {
                  setKeyTouched(true);
                  setKey(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''));
                }}
              />
              <span className="muted small hint">
                A short, unique code (capital letters and numbers, max 10, starts with a letter). Task IDs use it with a
                letter for the type: {key || 'KEY'}-E1 (epic), {key || 'KEY'}-S2 (story), {key || 'KEY'}-T3 (task),{' '}
                {key || 'KEY'}-B4 (bug). Filled in from the name; it cannot be changed later.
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
              <span className="muted small hint">
                A Team Lead set as project lead manages all epics and tasks in this project and can change its name and
                description.
              </span>
            </label>
          </>
        )}

        {step === 1 && (
          <>
            <p className="muted small hint">
              The period the first epics, stories, tasks and bugs are planned for (like a sprint). Task due dates must fall
              inside it. Add more versions later in Project settings.
            </p>
            <VersionFields value={version} onChange={setVersion} />
          </>
        )}

        {step === 2 && (
          <>
            <p className="muted small hint">
              Every project uses these stages and statuses, and a task moves between them only through the named transitions.
            </p>
            <WorkflowSummary stages={STANDARD_STAGES} workflow={STANDARD_WORKFLOW} />
            <div className="wizard-summary">
              <div className="form-section-title">Summary</div>
              <dl>
                <dt>Project</dt>
                <dd>
                  <b>{key}</b> {name}
                  {SHOW_CLIENTS && ` · ${clientName || 'No client'}`}
                </dd>
                <dt>Lead</dt>
                <dd>{leadName || 'No lead'}</dd>
                <dt>First version</dt>
                <dd>
                  {version.name} · {formatDate(version.start_date)} – {formatDate(version.end_date)}
                </dd>
                <dt>Stages</dt>
                <dd>{STANDARD_STAGES.map((s) => s.name).join(' → ')}</dd>
              </dl>
            </div>
          </>
        )}

        <div className="form-actions wizard-actions">
          <button type="button" className="btn btn-subtle" onClick={onClose}>
            Cancel
          </button>
          <span className="grow muted small">
            Step {step + 1} of {WIZARD_STEPS.length}
          </span>
          {step > 0 && (
            <button type="button" className="btn btn-outline" disabled={saving} onClick={() => goTo(step - 1)}>
              ← Back
            </button>
          )}
          <button className="btn btn-primary" disabled={saving}>
            {last ? (saving ? 'Creating…' : 'Create project') : 'Next →'}
          </button>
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
  // While clients are hidden everything is one flat list.
  const groups = [];
  for (const p of filtered) {
    const key = SHOW_CLIENTS ? p.team_id || 0 : 'all';
    let g = groups.find((x) => x.key === key);
    if (!g) groups.push((g = { key, teamId: p.team_id, name: p.team_name || 'No client', projects: [] }));
    g.projects.push(p);
  }

  return (
    <div className="page">
      <div className="page-header">
        <h1>{isSuperAdmin ? 'All projects' : SHOW_CLIENTS && myTeams.length === 1 ? `${myTeams[0].name} projects` : 'My projects'}</h1>
        {canCreate && (
          <button className="btn btn-primary" onClick={() => setCreating(true)}>
            Create project
          </button>
        )}
      </div>
      {!isSuperAdmin && myTeams.length === 0 && (
        <div className="alert alert-info">
          {SHOW_CLIENTS
            ? 'You are not assigned to a client yet. Ask a Super Admin or your Manager to add you to one.'
            : 'You do not have access to any projects yet. Ask a Super Admin or your Manager to add you.'}
        </div>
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
            {SHOW_CLIENTS && (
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
            )}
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
