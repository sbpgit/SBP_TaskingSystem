import { useState } from 'react';
import { ROLES, SHOW_CLIENTS } from '../constants.js';

const BLANK = {
  name: '',
  email: '',
  employee_code: '',
  phone: '',
  designation: '',
  department: '',
  team_ids: [],
  role: 'member',
  status: 'active',
  joined_on: '',
  password: '',
};

// Shared by the "Add employee" modal and the employee detail page.
export default function EmployeeForm({ initial, teams, isCreate, readOnly, onSubmit, onCancel, submitLabel = 'Save' }) {
  const [form, setForm] = useState(() => {
    const base = { ...BLANK };
    for (const k of Object.keys(BLANK)) if (initial?.[k] != null) base[k] = initial[k];
    base.team_ids = (base.team_ids || []).map(String);
    return base;
  });
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const isSuper = form.role === 'super_admin';
  // While clients are hidden, the client checkboxes only show when there is more than one client.
  const showClients = SHOW_CLIENTS || teams.length > 1;
  const setRole = (e) => setForm({ ...form, role: e.target.value });
  const toggleTeam = (id) =>
    setForm({ ...form, team_ids: form.team_ids.includes(id) ? form.team_ids.filter((t) => t !== id) : [...form.team_ids, id] });

  const submit = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    const { password, ...rest } = form;
    // With a single hidden client, everyone who is not a Super Admin belongs to it.
    const teamIds = !showClients && teams.length === 1 ? [teams[0].id] : form.team_ids.map(Number);
    const payload = { ...rest, team_ids: isSuper ? [] : teamIds, joined_on: form.joined_on || null };
    if (isCreate) payload.password = password;
    try {
      await onSubmit(payload);
    } catch (err) {
      setError(err.message);
    }
    setSaving(false);
  };

  return (
    <form className="form" onSubmit={submit}>
      {error && <div className="alert">{error}</div>}
      <fieldset disabled={readOnly} className="plain-fieldset form">
        <div className="form-section-title">Personal details</div>
        <div className="form-row">
          <label>
            Full name *
            <input value={form.name} onChange={set('name')} required autoFocus={isCreate} />
          </label>
          <label>
            Employee ID
            <input
              value={form.employee_code}
              onChange={(e) => setForm({ ...form, employee_code: e.target.value.toUpperCase() })}
              placeholder={isCreate ? 'Auto-generated if blank' : ''}
              maxLength={20}
            />
          </label>
        </div>
        <div className="form-row">
          <label>
            Email (login) *
            <input type="email" value={form.email} onChange={set('email')} required />
          </label>
          <label>
            Phone
            <input value={form.phone} onChange={set('phone')} maxLength={30} />
          </label>
        </div>

        <div className="form-section-title">Job details</div>
        <div className="form-row">
          <label>
            Designation
            <input value={form.designation} onChange={set('designation')} placeholder="e.g. Software Engineer" />
          </label>
          <label>
            Department
            <input value={form.department} onChange={set('department')} placeholder="e.g. Engineering" />
          </label>
        </div>
        <div className="form-row">
          <label>
            Joining date
            <input type="date" value={form.joined_on} onChange={set('joined_on')} />
          </label>
        </div>

        <div className="form-section-title">Access</div>
        <div className="role-options">
          {ROLES.map((r) => (
            <label key={r.value} className={`role-option ${form.role === r.value ? 'selected' : ''}`}>
              <input type="radio" name="role" value={r.value} checked={form.role === r.value} onChange={setRole} />
              <span>
                <b>{r.label}</b>
                <span className="muted small">{r.hint}</span>
              </span>
            </label>
          ))}
        </div>
        {!showClients ? null : !isSuper ? (
          <fieldset className="plain-fieldset">
            <legend className="field-label">Clients</legend>
            <div className="check-grid">
              {teams.map((t) => (
                <label key={t.id} className="check-item">
                  <input type="checkbox" checked={form.team_ids.includes(String(t.id))} onChange={() => toggleTeam(String(t.id))} />
                  {t.name}
                </label>
              ))}
              {teams.length === 0 && <span className="muted small">No clients yet.</span>}
            </div>
            <span className="muted small hint">Pick every client this person works for. They see the projects of all selected clients.</span>
          </fieldset>
        ) : (
          <label>
            Client
            <select value="" disabled>
              <option value="">All clients (Super Admin)</option>
            </select>
          </label>
        )}
        <div className="form-row">
          {isCreate ? (
            <label>
              Initial password *
              <input type="text" value={form.password} onChange={set('password')} minLength={6} required />
              <span className="muted small hint">Share this with the employee so they can log in.</span>
            </label>
          ) : (
            <label>
              Status
              <select value={form.status} onChange={set('status')}>
                <option value="active">Active</option>
                <option value="inactive">Inactive (cannot log in)</option>
              </select>
            </label>
          )}
        </div>
      </fieldset>
      {!readOnly && (
        <div className="form-actions">
          {onCancel && (
            <button type="button" className="btn btn-subtle" onClick={onCancel}>
              Cancel
            </button>
          )}
          <button className="btn btn-primary" disabled={saving}>
            {saving ? 'Saving…' : submitLabel}
          </button>
        </div>
      )}
    </form>
  );
}
