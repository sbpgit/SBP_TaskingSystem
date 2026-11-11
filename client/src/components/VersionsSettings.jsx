import { useState } from 'react';
import { api } from '../api.js';
import { addDays, formatDate, localDate } from '../hooks.js';
import { Modal } from './Bits.jsx';
import { VersionStatus, versionTiming } from './VersionBar.jsx';

// Name, dates and goal of a version. Used when creating a project and in Project settings.
export function VersionFields({ value, onChange, disabled }) {
  const set = (k) => (e) => onChange({ ...value, [k]: e.target.value });
  return (
    <>
      <div className="form-row">
        <label>
          Version name *
          <input value={value.name} onChange={set('name')} maxLength={60} required disabled={disabled} placeholder="e.g. Sprint 1" />
        </label>
        <label>
          Start date *
          <input type="date" value={value.start_date} onChange={set('start_date')} required disabled={disabled} />
        </label>
        <label>
          End date *
          <input type="date" value={value.end_date} min={value.start_date} onChange={set('end_date')} required disabled={disabled} />
        </label>
      </div>
      <label>
        Goal
        <input value={value.goal || ''} onChange={set('goal')} maxLength={1000} disabled={disabled} placeholder="What should be done by the end date?" />
      </label>
    </>
  );
}

export const newVersionDraft = (versions = []) => {
  const last = versions[versions.length - 1];
  const start = last && last.end_date >= localDate() ? addDays(last.end_date, 1) : localDate();
  return { name: `Version ${versions.length + 1}`, start_date: start, end_date: addDays(start, 13), goal: '' };
};

function VersionModal({ title, initial, onSubmit, onClose }) {
  const [form, setForm] = useState(initial);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const submit = async (e) => {
    e.preventDefault();
    setError('');
    setSaving(true);
    try {
      await onSubmit(form);
    } catch (err) {
      setError(err.message);
      setSaving(false);
    }
  };
  return (
    <Modal title={title} onClose={onClose}>
      <form className="form" onSubmit={submit}>
        {error && <div className="alert">{error}</div>}
        <VersionFields value={form} onChange={setForm} />
        <div className="form-actions">
          <button type="button" className="btn btn-subtle" onClick={onClose}>
            Cancel
          </button>
          <button className="btn btn-primary" disabled={saving}>
            {saving ? 'Saving…' : 'Save'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

// Delete a version, or move its unfinished work: both ask for a target version.
function TargetModal({ project, version, kind, onDone, onClose }) {
  const others = project.versions.filter((v) => v.id !== version.id);
  const [target, setTarget] = useState(String(others.find((v) => v.status !== 'completed')?.id || others[0]?.id || ''));
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const open = version.task_count - version.done_count;
  const isDelete = kind === 'delete';

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    setSaving(true);
    try {
      if (isDelete) {
        const qs = version.task_count ? `?move_to=${target}` : '';
        onDone(await api(`/projects/${project.id}/versions/${version.id}${qs}`, { method: 'DELETE' }), `${version.name} was deleted.`);
      } else {
        const r = await api(`/projects/${project.id}/versions/${version.id}/move-unfinished`, {
          method: 'POST',
          body: { to_version_id: Number(target) },
        });
        const name = project.versions.find((v) => v.id === Number(target))?.name;
        onDone(r.project, r.moved ? `${r.moved} task${r.moved === 1 ? '' : 's'} moved to ${name}.` : 'There was nothing unfinished to move.');
      }
    } catch (err) {
      setError(err.message);
      setSaving(false);
    }
  };

  return (
    <Modal title={isDelete ? `Delete ${version.name}` : `Move unfinished work of ${version.name}`} onClose={onClose}>
      <form className="form" onSubmit={submit}>
        {error && <div className="alert">{error}</div>}
        <p>
          {isDelete
            ? version.task_count
              ? `${version.name} has ${version.task_count} task${version.task_count === 1 ? '' : 's'}. They are moved to the version you choose; nothing is deleted.`
              : `${version.name} has no tasks.`
            : `Moves the ${open} unfinished task${open === 1 ? '' : 's'}: open epics with all their tasks, and open tasks that are not in an epic. Finished work stays in ${version.name}.`}
        </p>
        {(!isDelete || version.task_count > 0) && (
          <label>
            Move to
            <select value={target} onChange={(e) => setTarget(e.target.value)} required>
              {others.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name} ({formatDate(v.start_date)} – {formatDate(v.end_date)})
                </option>
              ))}
            </select>
          </label>
        )}
        <div className="form-actions">
          <button type="button" className="btn btn-subtle" onClick={onClose}>
            Cancel
          </button>
          <button className={`btn ${isDelete ? 'btn-danger' : 'btn-primary'}`} disabled={saving || (!isDelete && !others.length)}>
            {saving ? 'Working…' : isDelete ? 'Delete version' : 'Move tasks'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

// Project settings → Versions. Everyone sees the list; Super Admins and the client's Managers change it.
export default function VersionsSettings({ project, onSaved }) {
  const can = !!project.can_manage_versions;
  const versions = project.versions || [];
  const [editing, setEditing] = useState(null); // 'new' or a version
  const [action, setAction] = useState(null); // { kind: 'delete' | 'move', version }
  const [msg, setMsg] = useState('');

  const save = async (form) => {
    const body = { name: form.name, start_date: form.start_date, end_date: form.end_date, goal: form.goal };
    if (editing === 'new') {
      onSaved((await api(`/projects/${project.id}/versions`, { method: 'POST', body })).project);
      setMsg(`${form.name} was created.`);
    } else {
      onSaved(await api(`/projects/${project.id}/versions/${editing.id}`, { method: 'PATCH', body }));
      setMsg(`${form.name} was saved.`);
    }
    setEditing(null);
  };

  return (
    <div className="settings-section" id="versions">
      <h2>Versions</h2>
      <p className="muted small">
        A version is a time-boxed plan (like a sprint) with its own epics, stories, tasks and bugs. The Board, Backlog and
        Epics show one version at a time.{' '}
        {can ? 'Create the next version, move unfinished work into it, and switch between versions on the Board.' : `Only a Super Admin or a Manager of ${project.team_name || 'this client'} can change versions.`}
      </p>
      {msg && <div className="alert alert-ok">{msg}</div>}
      <table className="table versions-table">
        <thead>
          <tr>
            <th>Version</th>
            <th>Dates</th>
            <th>Status</th>
            <th>Done</th>
            {can && <th className="version-actions-head">Actions</th>}
          </tr>
        </thead>
        <tbody>
          {versions.map((v) => (
            <tr key={v.id}>
              <td>
                <b>{v.name}</b>
                {v.goal && <div className="muted small">{v.goal}</div>}
              </td>
              <td className="nowrap">
                {formatDate(v.start_date)} – {formatDate(v.end_date)}
                <div className="muted small">{versionTiming(v)}</div>
              </td>
              <td>
                <VersionStatus status={v.status} />
              </td>
              <td className="nowrap">
                {v.done_count}/{v.task_count}
              </td>
              {can && (
                <td>
                  {/* Buttons live in their own flex box: a flex <td> breaks the table layout. */}
                  <div className="version-actions">
                    <button type="button" className="btn btn-outline small" onClick={() => setEditing(v)}>
                      Edit
                    </button>
                    {versions.length > 1 && v.task_count > v.done_count && (
                      <button type="button" className="btn btn-outline small" onClick={() => setAction({ kind: 'move', version: v })}>
                        Move unfinished
                      </button>
                    )}
                    {versions.length > 1 && (
                      <button type="button" className="btn btn-outline small btn-outline-danger" onClick={() => setAction({ kind: 'delete', version: v })}>
                        Delete
                      </button>
                    )}
                  </div>
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
      {can && (
        <div className="form-actions left">
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => {
              setMsg('');
              setEditing('new');
            }}
          >
            + New version
          </button>
        </div>
      )}

      {editing && (
        <VersionModal
          title={editing === 'new' ? 'New version' : `Edit ${editing.name}`}
          initial={editing === 'new' ? newVersionDraft(versions) : { ...editing, goal: editing.goal || '' }}
          onSubmit={save}
          onClose={() => setEditing(null)}
        />
      )}
      {action && (
        <TargetModal
          project={project}
          version={action.version}
          kind={action.kind}
          onClose={() => setAction(null)}
          onDone={(p, text) => {
            onSaved(p);
            setMsg(text);
            setAction(null);
          }}
        />
      )}
    </div>
  );
}
