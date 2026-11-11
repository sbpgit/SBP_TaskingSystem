import { useState } from 'react';
import { api } from '../api.js';
import { useAuth } from '../AuthContext.jsx';
import { PRIORITIES, TYPES } from '../constants.js';
import { useEpics, useProject } from '../hooks.js';
import { Modal } from './Bits.jsx';

// Creates a task, bug, story or epic ("issue" in the code).
// canManage: the user manages the project's (or this epic's) tasks: they can create epics and assign anyone.
// Everyone else in the client creates tasks, bugs and (Team Leads only) stories and can assign them only to themselves.
// Team Members can create only tasks and bugs.
const MEMBER_TYPES = ['task', 'bug'];
export default function CreateIssueModal({
  projectId,
  users,
  canManage = false,
  defaultStatus = '', // a stage key of the project; empty = the project's first stage
  defaultType = 'task',
  defaultEpicId = '',
  childOfEpic = false, // created from an epic: type cannot be epic and the epic is fixed
  versionId = null, // the version (sprint) it goes into; a task in an epic always goes into the epic's version
  onClose,
  onCreated,
}) {
  const { user } = useAuth();
  const epics = useEpics(projectId, 0, versionId);
  const project = useProject(projectId).project;
  const stages = project?.stages || [];
  const version = project?.versions?.find((v) => v.id === Number(versionId));
  const typeAllowed = (t) =>
    canManage ? t !== 'epic' || !childOfEpic : user.role === 'member' ? MEMBER_TYPES.includes(t) : t !== 'epic';
  const [form, setForm] = useState({
    title: '',
    description: '',
    type: typeAllowed(defaultType) ? defaultType : 'task',
    priority: 'medium',
    status: defaultStatus,
    assignee_id: '',
    due_date: '',
    epic_id: defaultEpicId ? String(defaultEpicId) : '',
  });
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const isEpic = form.type === 'epic';

  // A Team Lead assigned to the chosen epic manages its tasks, so they may assign anyone.
  const selectedEpic = epics.find((ep) => String(ep.id) === String(form.epic_id));
  const assignsAnyone = canManage || (user.role === 'team_lead' && selectedEpic?.assignee_id === user.id);
  const assignees = assignsAnyone ? users : users.filter((u) => u.id === user.id);
  const types = TYPES.filter((t) => typeAllowed(t.value));

  const submit = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      const issue = await api(`/projects/${projectId}/issues`, {
        method: 'POST',
        body: {
          ...form,
          assignee_id: form.assignee_id && assignees.some((u) => String(u.id) === form.assignee_id) ? Number(form.assignee_id) : null,
          epic_id: !isEpic && form.epic_id ? Number(form.epic_id) : null,
          version_id: versionId || undefined,
        },
      });
      onCreated(issue);
    } catch (err) {
      setError(err.message);
      setSaving(false);
    }
  };

  return (
    <Modal title={isEpic ? 'Create epic' : 'Create task'} onClose={onClose}>
      <form onSubmit={submit} className="form">
        {error && <div className="alert">{error}</div>}
        <div className="form-row">
          <label>
            Type
            <select value={form.type} onChange={set('type')}>
              {types.map((t) => (
                <option key={t.value} value={t.value}>
                  {t.label}
                </option>
              ))}
            </select>
          </label>
          <label>
            Status
            <select value={form.status} onChange={set('status')}>
              {stages.map((s) => (
                <option key={s.key} value={s.key}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
          {!isEpic && (
            <label>
              Epic
              <select value={form.epic_id} onChange={set('epic_id')} disabled={childOfEpic}>
                <option value="">None</option>
                {epics.map((ep) => (
                  <option key={ep.id} value={ep.id}>
                    {ep.key} · {ep.title}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
        {version && (
          <p className="muted small hint">
            Goes into <b>{version.name}</b>{childOfEpic ? ' with its epic' : ''}.
          </p>
        )}
        {isEpic && (
          <p className="muted small hint">
            An epic is a large piece of work. After creating it, add stories, tasks and bugs to it to track progress.
          </p>
        )}
        <label>
          Summary *
          <input
            autoFocus
            value={form.title}
            onChange={set('title')}
            placeholder={isEpic ? 'e.g. Customer portal v2' : 'What needs to be done?'}
            required
          />
        </label>
        <label>
          Description
          <textarea rows={5} value={form.description} onChange={set('description')} />
        </label>
        <div className="form-row">
          <label>
            Assignee
            <select value={form.assignee_id} onChange={set('assignee_id')}>
              <option value="">Unassigned</option>
              {assignees.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.id === user.id ? `${u.name} (me)` : u.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Priority
            <select value={form.priority} onChange={set('priority')}>
              {PRIORITIES.map((p) => (
                <option key={p.value} value={p.value}>
                  {p.label}
                </option>
              ))}
            </select>
          </label>
          <label>
            Due date
            <input type="date" value={form.due_date} onChange={set('due_date')} />
          </label>
        </div>
        {!assignsAnyone && (
          <p className="muted small hint">
            You can assign this to yourself or leave it unassigned. A Manager or Team Lead can assign it to someone else.
          </p>
        )}
        <div className="form-actions">
          <button type="button" className="btn btn-subtle" onClick={onClose}>
            Cancel
          </button>
          <button className="btn btn-primary" disabled={saving}>
            {saving ? 'Creating…' : 'Create'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
