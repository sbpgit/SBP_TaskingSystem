import { useEffect, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../AuthContext.jsx';
import { useProject, useTeams, useUsers } from '../hooks.js';
import StageEditor, { withUids } from '../components/StageEditor.jsx';
import { InfoTip } from '../components/Bits.jsx';

// The project's stages. Removing a stage that still has tasks asks where to move them.
function StagesSettings({ project, onSaved }) {
  const canManage = !!project.can_edit_settings; // also the project's Team Lead
  const [stages, setStages] = useState(() => withUids(project.stages || []));
  const [moves, setMoves] = useState({}); // removed stage key -> uid of the stage its tasks go to
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setStages(withUids(project.stages || []));
    setMoves({});
  }, [project.stages]);

  const keptKeys = new Set(stages.filter((s) => s.key).map((s) => s.key));
  const removedWithTasks = (project.stages || []).filter((s) => !keptKeys.has(s.key) && s.task_count > 0);
  const original = JSON.stringify((project.stages || []).map(({ key, name, category }) => [key, name, category]));
  const changed = JSON.stringify(stages.map(({ key, name, category }) => [key || null, name, category])) !== original;

  const save = async () => {
    setMsg('');
    setError('');
    const missing = removedWithTasks.find((s) => !stages.some((r) => r.uid === moves[s.key]));
    if (missing) return setError(`Choose where to move the tasks in "${missing.name}"`);
    setSaving(true);
    try {
      const body = {
        stages: stages.map(({ key, name, category }) => ({ key, name, category })),
        moves: Object.fromEntries(removedWithTasks.map((s) => [s.key, stages.findIndex((r) => r.uid === moves[s.key])])),
      };
      onSaved(await api(`/projects/${project.id}/stages`, { method: 'PUT', body }));
      setMsg('Stages saved.');
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="settings-section" id="stages">
      <h2>
        Stages
        <InfoTip title="About stages">
          The Board shows one column per stage. Each stage counts as To do, In progress, In review or Done; a task in a
          Done stage is finished.{' '}
          {canManage
            ? 'Rename, reorder, add or remove stages here.'
            : `Only a Super Admin, a Manager of ${project.team_name || 'this client'} or the project lead can change the stages.`}
        </InfoTip>
      </h2>
      {error && <div className="alert">{error}</div>}
      {msg && !changed && <div className="alert alert-ok">{msg}</div>}
      <StageEditor stages={stages} onChange={setStages} disabled={!canManage} />
      {removedWithTasks.length > 0 && (
        <div className="stage-moves">
          {removedWithTasks.map((s) => (
            <label key={s.key}>
              Move the {s.task_count} task{s.task_count === 1 ? '' : 's'} in "{s.name}" to
              <select value={moves[s.key] || ''} onChange={(e) => setMoves({ ...moves, [s.key]: Number(e.target.value) || '' })}>
                <option value="">Choose a stage…</option>
                {stages.map((r, i) => (
                  <option key={r.uid} value={r.uid}>
                    {r.name || `Stage ${i + 1}`}
                  </option>
                ))}
              </select>
            </label>
          ))}
        </div>
      )}
      {canManage && (
        <div className="form-actions left">
          <button type="button" className="btn btn-primary" onClick={save} disabled={saving || !changed}>
            {saving ? 'Saving…' : 'Save stages'}
          </button>
          {changed && (
            <button type="button" className="btn btn-subtle" onClick={() => { setStages(withUids(project.stages || [])); setMoves({}); setError(''); }}>
              Undo changes
            </button>
          )}
        </div>
      )}
    </div>
  );
}

export default function ProjectSettings() {
  const { projectId } = useParams();
  const { isSuperAdmin } = useAuth();
  const { project, setProject } = useProject(projectId);
  const teams = useTeams();
  const navigate = useNavigate();
  const { hash } = useLocation();
  const [form, setForm] = useState({ name: '', description: '', lead_id: '', team_id: '' });
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  const users = useUsers(form.team_id); // lead candidates come from the selected client
  const canManage = !!project?.can_manage; // Super Admin, or a Manager of this project's client
  const canEdit = !!project?.can_edit_settings; // also the Team Lead leading this project

  useEffect(() => {
    if (project) {
      setForm({
        name: project.name,
        description: project.description || '',
        lead_id: project.lead_id || '',
        team_id: project.team_id || '',
      });
    }
  }, [project]);

  // "Edit stages" on the Board links to #stages.
  const loaded = !!project;
  useEffect(() => {
    if (loaded && hash === '#stages') document.getElementById(hash.slice(1))?.scrollIntoView({ behavior: 'smooth' });
  }, [loaded, hash]);

  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  const save = async (e) => {
    e.preventDefault();
    setMsg('');
    setError('');
    try {
      const body = { name: form.name, description: form.description };
      if (canManage) body.lead_id = form.lead_id ? Number(form.lead_id) : null;
      if (isSuperAdmin) body.team_id = form.team_id ? Number(form.team_id) : null;
      const p = await api(`/projects/${projectId}`, { method: 'PATCH', body });
      setProject(p);
      setMsg('Saved.');
    } catch (err) {
      setError(err.message);
    }
  };

  const remove = async () => {
    if (!window.confirm(`Delete project ${project.key} and all its epics and tasks? This cannot be undone.`)) return;
    try {
      await api(`/projects/${projectId}`, { method: 'DELETE' });
      navigate('/projects');
    } catch (err) {
      setError(err.message);
    }
  };

  if (!project) return <div className="page muted">Loading…</div>;
  const leads = users.filter((u) => u.role === 'manager' || u.role === 'team_lead');

  return (
    <div className="page narrow">
      <div className="breadcrumbs muted small">
        {project.team_name || 'No client'} / {project.name}
      </div>
      <h1>Project settings</h1>
      {!canEdit ? (
        <p className="access-note">
          Only a Super Admin, a Manager of {project.team_name || 'this client'} or the project lead can change project settings.
        </p>
      ) : (
        !canManage && (
          <p className="access-note">
            You lead this project, so you can change its name, description and stages. Changing the lead or deleting the
            project stays with Managers.
          </p>
        )
      )}
      <form className="form" onSubmit={save}>
        <fieldset disabled={!canEdit} className="plain-fieldset form">
          {error && <div className="alert">{error}</div>}
          {msg && <div className="alert alert-ok">{msg}</div>}
          <label>
            Name
            <input value={form.name} onChange={set('name')} required />
          </label>
          <label>
            Key
            <input value={project.key} disabled />
          </label>
          <label>
            Client
            <select
              value={form.team_id}
              disabled={!isSuperAdmin}
              onChange={(e) => setForm({ ...form, team_id: e.target.value, lead_id: '' })}
            >
              <option value="">No client (Super Admins only)</option>
              {teams.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
            {isSuperAdmin && (
              <span className="muted small hint">Only people in this client can see the project. Moving it to another client clears the lead.</span>
            )}
          </label>
          <label>
            Description
            <textarea rows={4} value={form.description} onChange={set('description')} />
          </label>
          <label>
            Project lead
            <select value={form.lead_id} onChange={set('lead_id')} disabled={!form.team_id || !canManage}>
              <option value="">No lead</option>
              {leads.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name} ({u.role === 'manager' ? 'Manager' : 'Team Lead'})
                </option>
              ))}
            </select>
            <span className="muted small hint">
              A Team Lead set as project lead can create, edit, assign and delete all epics and tasks in this project,
              and change its name, description and stages.
            </span>
          </label>
          {canEdit && (
            <div className="form-actions left">
              <button className="btn btn-primary">Save changes</button>
            </div>
          )}
        </fieldset>
      </form>

      <StagesSettings project={project} onSaved={setProject} />

      {canManage && (
        <div className="danger-zone">
          <h3>Delete project</h3>
          <p className="muted small">Permanently removes the project, its epics, tasks and comments.</p>
          <button className="btn btn-danger" onClick={remove}>
            Delete project
          </button>
        </div>
      )}
    </div>
  );
}
