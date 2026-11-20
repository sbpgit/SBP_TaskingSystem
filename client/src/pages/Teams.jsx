import { useEffect, useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../AuthContext.jsx';
import { InfoTip, Modal } from '../components/Bits.jsx';

// In the code a client is stored as a "team" (teams table, /api/teams).
export function TeamFields({ form, setForm, autoFocus }) {
  return (
    <>
      <label>
        Client name *
        <input
          value={form.name}
          onChange={(e) => setForm({ ...form, name: e.target.value })}
          required
          autoFocus={autoFocus}
          placeholder="e.g. VCP, Ricola"
        />
      </label>
      <label>
        Description
        <textarea rows={3} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
      </label>
    </>
  );
}

function CreateTeamModal({ onClose, onCreated }) {
  const { isSuperAdmin } = useAuth();
  const [form, setForm] = useState({ name: '', description: '' });
  const [error, setError] = useState('');

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    try {
      onCreated(await api('/teams', { method: 'POST', body: form }));
    } catch (err) {
      setError(err.message);
    }
  };

  return (
    <Modal title="Create client" onClose={onClose}>
      <form className="form" onSubmit={submit}>
        {error && <div className="alert">{error}</div>}
        <TeamFields form={form} setForm={setForm} autoFocus />
        <p className="muted small">
          {isSuperAdmin
            ? 'After creating the client, add its Managers, Team Leads and Team Members.'
            : 'You will be the Manager of this client. After creating it, add its Team Leads and Team Members.'}
        </p>
        <div className="form-actions">
          <button type="button" className="btn btn-subtle" onClick={onClose}>
            Cancel
          </button>
          <button className="btn btn-primary">Create client</button>
        </div>
      </form>
    </Modal>
  );
}

// Super Admins see every client. Managers see their clients and can create new ones. Everyone else sees their
// clients, or goes straight to their only client.
export default function Teams() {
  const { user, isSuperAdmin, refreshUser } = useAuth();
  const navigate = useNavigate();
  const [teams, setTeams] = useState(null);
  const [error, setError] = useState('');
  const [creating, setCreating] = useState(false);
  const mine = user.teams || [];
  const canCreate = isSuperAdmin || user.role === 'manager';
  const showList = canCreate || mine.length > 1;

  useEffect(() => {
    if (showList) api('/teams').then(setTeams).catch((e) => setError(e.message));
  }, [showList, mine.length]);

  const onCreated = async (t) => {
    await refreshUser().catch(() => {}); // a Manager now belongs to the new client
    navigate(`/clients/${t.id}`);
  };

  if (!showList && mine.length === 1) return <Navigate to={`/clients/${mine[0].id}`} replace />;
  if (!showList) {
    return (
      <div className="page">
        <h1>My client</h1>
        <div className="empty">You are not assigned to a client yet. Ask a Super Admin or your Manager to add you.</div>
      </div>
    );
  }

  return (
    <div className="page">
      <div className="page-header">
        <h1>
          {isSuperAdmin ? 'Clients' : 'My clients'}
          <InfoTip title="About clients">
            Each client has its own Managers, Team Leads, Team Members and projects. People only see the clients they belong to.
          </InfoTip>
        </h1>
        {canCreate && (
          <button className="btn btn-primary" onClick={() => setCreating(true)}>
            Create client
          </button>
        )}
      </div>
      {error && <div className="alert">{error}</div>}
      {!teams ? (
        <p className="muted">Loading…</p>
      ) : teams.length === 0 ? (
        <div className="empty">
          <p>{isSuperAdmin ? 'No clients yet.' : 'You are not managing any client yet.'}</p>
          {canCreate && (
            <button className="btn btn-primary" onClick={() => setCreating(true)}>
              Create your first client
            </button>
          )}
        </div>
      ) : (
        <div className="team-grid">
          {teams.map((t) => (
            <Link key={t.id} to={`/clients/${t.id}`} className="team-card">
              <div className="team-card-head">
                <span className="project-badge">{t.name.slice(0, 2).toUpperCase()}</span>
                <div>
                  <div className="team-name">{t.name}</div>
                  <div className="team-stats">
                    <span>
                      {t.project_count} project{t.project_count === 1 ? '' : 's'}
                    </span>
                    <span>
                      {t.member_count} {t.member_count === 1 ? 'person' : 'people'}
                    </span>
                  </div>
                </div>
              </div>
              {t.description && <p className="team-desc muted">{t.description}</p>}
              <div className="team-lead">
                <span className="muted small">Manager{t.manager_names?.includes(',') ? 's' : ''}</span>
                <span className="small">{t.manager_names || <span className="muted">Not assigned</span>}</span>
              </div>
            </Link>
          ))}
        </div>
      )}
      {creating && <CreateTeamModal onClose={() => setCreating(false)} onCreated={onCreated} />}
    </div>
  );
}
