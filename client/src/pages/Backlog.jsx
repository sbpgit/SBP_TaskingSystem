import { useCallback, useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { api } from '../api.js';
import { PRIORITIES, TYPES, SHOW_CLIENTS } from '../constants.js';
import { useEpics, useProject, useUsers, useVersion } from '../hooks.js';
import CreateIssueModal from '../components/CreateIssueModal.jsx';
import IssueDetailModal from '../components/IssueDetailModal.jsx';
import IssueTable from '../components/IssueTable.jsx';
import VersionBar from '../components/VersionBar.jsx';

const EMPTY = { search: '', status: '', type: '', priority: '', assignee: '', epic: '' };

export default function Backlog() {
  const { projectId } = useParams();
  const { project, reload: reloadProject } = useProject(projectId);
  const [version, selectVersion] = useVersion(project);
  const versionId = version?.id;
  const users = useUsers(project?.team_id);
  const [epicsVersion, setEpicsVersion] = useState(0);
  const epics = useEpics(projectId, epicsVersion, versionId);
  const [filters, setFilters] = useState(EMPTY);
  const [issues, setIssues] = useState(null);
  const [error, setError] = useState('');
  const [creating, setCreating] = useState(false);
  const [selected, setSelected] = useState(null);

  const load = useCallback(() => {
    if (!versionId) return;
    const qs = new URLSearchParams({ version: versionId, ...Object.fromEntries(Object.entries(filters).filter(([, v]) => v)) });
    api(`/projects/${projectId}/issues?${qs}`)
      .then((data) => {
        setIssues(data);
        setError('');
      })
      .catch((e) => setError(e.message));
  }, [projectId, filters, versionId]);
  useEffect(() => setFilters((f) => (f.epic ? { ...f, epic: '' } : f)), [versionId]); // epics belong to one version

  useEffect(() => {
    const t = setTimeout(load, 250);
    return () => clearTimeout(t);
  }, [load]);

  const set = (k) => (e) => setFilters({ ...filters, [k]: e.target.value });

  return (
    <div className="page">
      <div className="breadcrumbs muted small">{SHOW_CLIENTS && `${project?.team_name || 'No client'} / `}{project?.name}</div>
      <div className="page-header">
        <h1>Backlog</h1>
        {project?.can_create_issues && (
          <button className="btn btn-primary" onClick={() => setCreating(true)}>
            Create task
          </button>
        )}
      </div>
      <VersionBar project={project} version={version} onSelect={selectVersion} />
      <div className="toolbar">
        <input className="search" placeholder="Search by key or text" value={filters.search} onChange={set('search')} />
        <select value={filters.status} onChange={set('status')}>
          <option value="">All stages</option>
          {(project?.stages || []).map((s) => (
            <option key={s.key} value={s.key}>
              {s.name}
            </option>
          ))}
        </select>
        <select value={filters.type} onChange={set('type')}>
          <option value="">All types</option>
          {TYPES.map((t) => (
            <option key={t.value} value={t.value}>
              {t.label}
            </option>
          ))}
        </select>
        <select value={filters.priority} onChange={set('priority')}>
          <option value="">All priorities</option>
          {PRIORITIES.map((p) => (
            <option key={p.value} value={p.value}>
              {p.label}
            </option>
          ))}
        </select>
        <select value={filters.assignee} onChange={set('assignee')}>
          <option value="">All assignees</option>
          <option value="me">Assigned to me</option>
          <option value="unassigned">Unassigned</option>
          {users.map((u) => (
            <option key={u.id} value={u.id}>
              {u.name}
            </option>
          ))}
        </select>
        <select value={filters.epic} onChange={set('epic')}>
          <option value="">All epics</option>
          <option value="none">Not in an epic</option>
          {epics.map((ep) => (
            <option key={ep.id} value={ep.id}>
              {ep.key} · {ep.title}
            </option>
          ))}
        </select>
        {Object.values(filters).some(Boolean) && (
          <button className="link-btn" onClick={() => setFilters(EMPTY)}>
            Clear filters
          </button>
        )}
      </div>
      {error && <div className="alert">{error}</div>}
      {!issues ? (
        <p className="muted">Loading…</p>
      ) : issues.length === 0 ? (
        <div className="empty">No tasks match.</div>
      ) : (
        <>
          <p className="muted small">{issues.length} task{issues.length === 1 ? '' : 's'}</p>
          <IssueTable issues={issues} onSelect={(i) => setSelected(i.id)} />
        </>
      )}

      {creating && (
        <CreateIssueModal
          projectId={projectId}
          users={users}
          canManage={!!project?.can_manage_issues}
          versionId={versionId}
          onClose={() => setCreating(false)}
          onCreated={() => {
            setCreating(false);
            setEpicsVersion((v) => v + 1);
            load();
            reloadProject();
          }}
        />
      )}
      {selected && (
        <IssueDetailModal
          issueId={selected}
          onClose={() => {
            setSelected(null);
            setEpicsVersion((v) => v + 1);
            load();
            reloadProject();
          }}
          onChanged={(u) =>
            setIssues((prev) =>
              prev.flatMap((i) => (i.id !== u.id ? [i] : u.version_id && u.version_id !== versionId ? [] : [{ ...i, ...u }]))
            )
          }
          onDeleted={(id) => setIssues((prev) => prev.filter((i) => i.id !== id))}
        />
      )}
    </div>
  );
}
