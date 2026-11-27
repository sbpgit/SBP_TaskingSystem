import { useCallback, useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { api } from '../api.js';
import { formatDate, useProject, useUsers, useVersion } from '../hooks.js';
import { Avatar, EpicProgress, InfoTip, PriorityIcon, StatusPill } from '../components/Bits.jsx';
import CreateIssueModal from '../components/CreateIssueModal.jsx';
import IssueDetailModal from '../components/IssueDetailModal.jsx';
import VersionBar from '../components/VersionBar.jsx';
import { SHOW_CLIENTS } from '../constants.js';

export default function Epics() {
  const { projectId } = useParams();
  const { project, reload: reloadProject } = useProject(projectId);
  const [version, selectVersion] = useVersion(project);
  const versionId = version?.id;
  const users = useUsers(project?.team_id);
  const [epics, setEpics] = useState(null);
  const [unassignedCount, setUnassignedCount] = useState(0);
  const [error, setError] = useState('');
  const [creating, setCreating] = useState(false);
  const [selected, setSelected] = useState(null);
  const [showDone, setShowDone] = useState(true);

  const load = useCallback(() => {
    if (!versionId) return;
    const v = `version=${versionId}`;
    Promise.all([api(`/projects/${projectId}/issues?type=epic&${v}`), api(`/projects/${projectId}/issues?epic=none&${v}`)])
      .then(([eps, loose]) => {
        setEpics(eps);
        setUnassignedCount(loose.filter((i) => i.status_category !== 'done').length);
        setError('');
      })
      .catch((e) => setError(e.message));
  }, [projectId, versionId]);
  useEffect(load, [load]);

  const shown = (epics || []).filter((e) => showDone || e.status_category !== 'done');
  const today = new Date().toISOString().slice(0, 10);

  return (
    <div className="page">
      <div className="breadcrumbs muted small">{SHOW_CLIENTS && `${project?.team_name || 'No client'} / `}{project?.name}</div>
      <div className="page-header">
        <h1>
          Epics
          <InfoTip title="About epics">
            Each version of the project is split into epics, and each epic groups its stories, tasks and bugs. Progress is
            based on how many child tasks are done.
          </InfoTip>
        </h1>
        {project?.can_manage_issues && (
          <button className="btn btn-primary" onClick={() => setCreating(true)}>
            Create epic
          </button>
        )}
      </div>
      {unassignedCount > 0 && (
        <p className="muted small">
          {unassignedCount} open task{unassignedCount === 1 ? ' is' : 's are'} in this version but not in any epic.
        </p>
      )}
      <VersionBar project={project} version={version} onSelect={selectVersion} />
      <div className="toolbar">
        <label className="inline-check">
          <input type="checkbox" checked={showDone} onChange={(e) => setShowDone(e.target.checked)} /> Show completed epics
        </label>
      </div>
      {error && <div className="alert">{error}</div>}
      {!epics ? (
        <p className="muted">Loading…</p>
      ) : shown.length === 0 ? (
        <div className="empty">
          <p>No epics in {version?.name || 'this version'} yet.</p>
          {project?.can_manage_issues && (
            <button className="btn btn-primary" onClick={() => setCreating(true)}>
              Create the first epic
            </button>
          )}
        </div>
      ) : (
        <div className="epic-list">
          {shown.map((e) => (
            <button key={e.id} className="epic-row" onClick={() => setSelected(e.id)}>
              <div className="epic-row-main">
                <div className="epic-row-title">
                  <span className="epic-dot">⚡</span>
                  <span className="card-key">{e.key}</span>
                  <b>{e.title}</b>
                </div>
                <EpicProgress total={e.child_count} done={e.child_done} active={e.child_active} />
              </div>
              <div className="epic-row-meta">
                <StatusPill category={e.status_category} label={e.status_name || e.status} />
                <PriorityIcon priority={e.priority} />
                {e.due_date && (
                  <span className={`small ${e.due_date < today && e.status_category !== 'done' ? 'overdue' : 'muted'}`}>
                    Due {formatDate(e.due_date)}
                  </span>
                )}
                <Avatar name={e.assignee_name} size={26} />
              </div>
            </button>
          ))}
        </div>
      )}

      {creating && (
        <CreateIssueModal
          projectId={projectId}
          users={users}
          canManage={!!project?.can_manage_issues}
          defaultType="epic"
          versionId={versionId}
          onClose={() => setCreating(false)}
          onCreated={(epic) => {
            setCreating(false);
            load();
            reloadProject();
            setSelected(epic.id);
          }}
        />
      )}
      {selected && (
        <IssueDetailModal
          issueId={selected}
          onClose={() => {
            setSelected(null);
            load();
            reloadProject();
          }}
        />
      )}
    </div>
  );
}
