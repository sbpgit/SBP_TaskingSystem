import { useState } from 'react';
import { api } from '../api.js';
import { addDays, formatDate, localDate } from '../hooks.js';
import { Modal } from './Bits.jsx';

// Name, dates and goal of a version. Used when creating a project and on the Versions page.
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

export function VersionModal({ title, initial, onSubmit, onClose }) {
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

// Delete a version: its tasks (if any) are moved to the version chosen here; nothing is deleted.
export function DeleteVersionModal({ project, version, onDone, onClose }) {
  const others = project.versions.filter((v) => v.id !== version.id);
  const [target, setTarget] = useState(String(others.find((v) => v.status !== 'completed')?.id || others[0]?.id || ''));
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    setSaving(true);
    try {
      const qs = version.task_count ? `?move_to=${target}` : '';
      onDone(await api(`/projects/${project.id}/versions/${version.id}${qs}`, { method: 'DELETE' }));
    } catch (err) {
      setError(err.message);
      setSaving(false);
    }
  };

  return (
    <Modal title={`Delete ${version.name}`} onClose={onClose}>
      <form className="form" onSubmit={submit}>
        {error && <div className="alert">{error}</div>}
        <p>
          {version.task_count
            ? `${version.name} has ${version.task_count} task${version.task_count === 1 ? '' : 's'}. They are moved to the version you choose; nothing is deleted.`
            : `${version.name} has no tasks.`}
        </p>
        {version.task_count > 0 && (
          <label>
            Move its tasks to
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
          <button className="btn btn-danger" disabled={saving}>
            {saving ? 'Deleting…' : 'Delete version'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
