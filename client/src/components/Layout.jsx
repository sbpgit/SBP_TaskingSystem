import { useEffect, useRef, useState } from 'react';
import { NavLink, Outlet, useMatch } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../AuthContext.jsx';
import { useProject } from '../hooks.js';
import { Avatar, Modal, RoleBadge } from './Bits.jsx';
import Brand from './Brand.jsx';
import { SHOW_CLIENTS } from '../constants.js';

function ProjectSidebar({ projectId }) {
  const { project } = useProject(projectId);
  return (
    <aside className="sidebar">
      <div className="sidebar-project">
        <div className="project-badge">{project?.key?.slice(0, 2) || '…'}</div>
        <div>
          <div className="sidebar-project-name">{project?.name || 'Loading…'}</div>
          <div className="muted small">{!SHOW_CLIENTS ? 'Project' : project?.team_name ? `${project.team_name} · project` : 'No client'}</div>
        </div>
      </div>
      <nav className="sidebar-nav">
        <NavLink to={`/projects/${projectId}/board`}>▦ Board</NavLink>
        <NavLink to={`/projects/${projectId}/backlog`}>☰ Backlog</NavLink>
        <NavLink to={`/projects/${projectId}/epics`}>⚡ Epics</NavLink>
        <NavLink to={`/projects/${projectId}/versions`}>🗓 Versions</NavLink>
        <NavLink to={`/projects/${projectId}/tests`}>🧪 Test scripts</NavLink>
        <NavLink to={`/projects/${projectId}/reports`}>📊 Reports</NavLink>
        <NavLink to={`/projects/${projectId}/settings`}>⚙ Project settings</NavLink>
      </nav>
    </aside>
  );
}

function ChangePasswordModal({ onClose }) {
  const [form, setForm] = useState({ current: '', next: '', confirm: '' });
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);
  const [saving, setSaving] = useState(false);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    if (form.next.length < 6) return setError('New password must be at least 6 characters');
    if (form.next !== form.confirm) return setError('The new passwords do not match');
    setSaving(true);
    try {
      await api('/auth/password', { method: 'POST', body: { current_password: form.current, new_password: form.next } });
      setDone(true);
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal title="Change password" onClose={onClose}>
      {done ? (
        <>
          <div className="alert alert-ok">Your password has been changed. Use the new password next time you log in.</div>
          <div className="form-actions">
            <button className="btn btn-primary" onClick={onClose}>
              Close
            </button>
          </div>
        </>
      ) : (
        <form className="form" onSubmit={submit}>
          {error && <div className="alert">{error}</div>}
          <label>
            Current password
            <input type="password" value={form.current} onChange={set('current')} required autoFocus autoComplete="current-password" />
          </label>
          <label>
            New password
            <input type="password" value={form.next} onChange={set('next')} required minLength={6} autoComplete="new-password" />
            <span className="muted small hint">At least 6 characters.</span>
          </label>
          <label>
            Confirm new password
            <input type="password" value={form.confirm} onChange={set('confirm')} required autoComplete="new-password" />
          </label>
          <div className="form-actions">
            <button type="button" className="btn btn-subtle" onClick={onClose}>
              Cancel
            </button>
            <button className="btn btn-primary" disabled={saving}>
              {saving ? 'Saving…' : 'Change password'}
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}

// Click the avatar to open: who you are, your clients, Change password and Log out.
function ProfileMenu() {
  const { user, logout } = useAuth();
  const [open, setOpen] = useState(false);
  const [changing, setChanging] = useState(false);
  const ref = useRef(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e) => ref.current && !ref.current.contains(e.target) && setOpen(false);
    const onKey = (e) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div className="profile" ref={ref}>
      <button className="profile-trigger" onClick={() => setOpen(!open)} aria-haspopup="menu" aria-expanded={open} title="Your profile">
        <Avatar name={user.name} size={30} />
        <span className="user-name">{user.name}</span>
        <span className="muted small">▾</span>
      </button>
      {open && (
        <div className="profile-menu" role="menu">
          <div className="profile-head">
            <Avatar name={user.name} size={40} />
            <div>
              <div className="profile-name">{user.name}</div>
              <div className="muted small">{user.email}</div>
              <div className="profile-role">
                <RoleBadge role={user.role} />
              </div>
            </div>
          </div>
          {SHOW_CLIENTS && user.teams?.length > 0 && (
            <div className="profile-section muted small">
              {user.teams.length === 1 ? 'Client' : 'Clients'}: {user.teams.map((t) => t.name).join(', ')}
            </div>
          )}
          <button
            className="profile-item"
            role="menuitem"
            onClick={() => {
              setOpen(false);
              setChanging(true);
            }}
          >
            🔑 Change password
          </button>
          <button className="profile-item" role="menuitem" onClick={logout}>
            ⎋ Log out
          </button>
        </div>
      )}
      {changing && <ChangePasswordModal onClose={() => setChanging(false)} />}
    </div>
  );
}

export default function Layout() {
  const { user, isSuperAdmin } = useAuth();
  const match = useMatch('/projects/:projectId/*');
  const projectId = match?.params.projectId;
  const teams = user.teams || [];

  return (
    <div className="app">
      <header className="topbar">
        <NavLink to="/" className="logo">
          <Brand />
        </NavLink>
        <nav className="topnav">
          {!SHOW_CLIENTS ? null : isSuperAdmin ? (
            <NavLink to="/clients">Clients</NavLink>
          ) : user.role === 'manager' ? (
            <NavLink to="/clients">My clients</NavLink>
          ) : teams.length === 1 ? (
            <NavLink to={`/clients/${teams[0].id}`}>My client</NavLink>
          ) : (
            teams.length > 1 && <NavLink to="/clients">My clients</NavLink>
          )}
          <NavLink to="/projects" end>
            Projects
          </NavLink>
          <NavLink to="/my-tasks">My tasks</NavLink>
          <NavLink to="/reports">Reports</NavLink>
          <NavLink to="/employees">{isSuperAdmin ? 'Employees' : 'People'}</NavLink>
        </nav>
        <div className="topbar-right">
          <ProfileMenu />
        </div>
      </header>
      <div className="app-body">
        {projectId && <ProjectSidebar projectId={projectId} key={projectId} />}
        <main className="content">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
