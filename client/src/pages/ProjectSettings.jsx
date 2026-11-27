import { useEffect, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../AuthContext.jsx';
import { useProject, useTeams, useUsers } from '../hooks.js';
import { InfoTip } from '../components/Bits.jsx';
import { WorkflowSummary } from '../components/Workflow.jsx';
import { SHOW_CLIENTS } from '../constants.js';

// Stages and workflow: the same for every project, shown read-only.
function WorkflowSection({ project }) {
  return (
    <div className="settings-section" id="workflow">
      <h2>
        Stages and workflow
        <InfoTip title="About stages and the workflow">
          <p>
            Every project uses the stages To Do, In Design, In Progress, In Testing and Done. A task moves only through the
            Inside each stage a task has a status (To Do: Backlog, Ready; In Design: Selected for Development; In Progress:
            In Development, Unit Testing, Research). A task moves only through the named transitions below (for example
            &quot;Start Unit Testing → Unit Testing&quot;): in a task, the status button lists the transitions from its current
            status, and on the Board a card can be dropped only on the stages they lead to.
          </p>
          <p>A task can enter Done only when all its test scripts have passed. The stages, statuses and transitions cannot be changed.</p>
        </InfoTip>
      </h2>
      <p className="muted small">
        {(project.stages || []).map((s) => `${s.name}: ${s.task_count} task${s.task_count === 1 ? '' : 's'}`).join(' · ')}
      </p>
      <WorkflowSummary stages={project.stages || []} workflow={project.workflow} />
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
    if (loaded && (hash === '#stages' || hash === '#workflow')) document.getElementById('workflow')?.scrollIntoView({ behavior: 'smooth' });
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
        {SHOW_CLIENTS && `${project.team_name || 'No client'} / `}{project.name}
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
          {(SHOW_CLIENTS || (isSuperAdmin && (teams.length > 1 || !form.team_id))) && (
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
          )}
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

      <WorkflowSection project={project} />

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
