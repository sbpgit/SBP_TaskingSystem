import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../AuthContext.jsx';
import { TYPES } from '../constants.js';
import { useProject, useUsers, useVersion } from '../hooks.js';
import { Avatar, EpicChip, EpicProgress, PriorityIcon, TypeIcon } from '../components/Bits.jsx';
import CreateIssueModal from '../components/CreateIssueModal.jsx';
import IssueDetailModal from '../components/IssueDetailModal.jsx';
import VersionBar from '../components/VersionBar.jsx';

export default function Board() {
  const { projectId } = useParams();
  const { user } = useAuth();
  const { project, reload: reloadProject } = useProject(projectId);
  const [version, selectVersion] = useVersion(project); // the board shows one version (sprint) at a time
  const versionId = version?.id;
  const canManage = !!project?.can_manage_issues; // Manager / Super Admin, or the project's Team Lead
  const canCreate = !!project?.can_create_issues; // everyone in the client (tasks, bugs, stories)
  const users = useUsers(project?.team_id);
  const stages = project?.stages || []; // this project's own stages, in board order
  const [issues, setIssues] = useState([]);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [assignee, setAssignee] = useState('');
  const [type, setType] = useState('');
  const [epicFilter, setEpicFilter] = useState('');
  const [selected, setSelected] = useState(null);
  const [creatingIn, setCreatingIn] = useState(null);
  const [dragId, setDragId] = useState(null);
  const [dropTarget, setDropTarget] = useState(null); // { status, index }

  const load = useCallback(() => {
    if (!versionId) return;
    api(`/projects/${projectId}/issues?version=${versionId}`)
      .then((data) => {
        setIssues(data);
        setError('');
      })
      .catch((e) => setError(e.message));
  }, [projectId, versionId]);

  useEffect(load, [load]);
  useEffect(() => setEpicFilter(''), [versionId]); // epics belong to one version

  const visible = issues.filter((i) => {
    if (search && !`${i.key} ${i.title}`.toLowerCase().includes(search.toLowerCase())) return false;
    if (assignee === 'unassigned' && i.assignee_id) return false;
    if (assignee && assignee !== 'unassigned' && String(i.assignee_id) !== assignee) return false;
    if (type && i.type !== type) return false;
    if (epicFilter === 'none' && (i.epic_id || i.type === 'epic')) return false;
    if (epicFilter && epicFilter !== 'none' && String(i.epic_id) !== epicFilter && String(i.id) !== epicFilter) return false;
    return true;
  });
  const epics = issues.filter((i) => i.type === 'epic');

  const column = (status) =>
    visible.filter((i) => i.status === status).sort((a, b) => a.position - b.position || b.id - a.id);

  const onDrop = async (status) => {
    const id = dragId;
    const target = dropTarget;
    setDragId(null);
    setDropTarget(null);
    if (!id || !target) return;

    // Translate the index within the (possibly filtered) column to an index within the full column.
    const fullCol = issues
      .filter((i) => i.status === status && i.id !== id)
      .sort((a, b) => a.position - b.position || b.id - a.id);
    const visibleCol = column(status).filter((i) => i.id !== id);
    const anchor = visibleCol[target.index];
    const position = anchor ? fullCol.findIndex((i) => i.id === anchor.id) : fullCol.length;

    // Optimistic update
    const moved = issues.find((i) => i.id === id);
    const reordered = [...fullCol];
    reordered.splice(position, 0, { ...moved, status });
    const positions = new Map(reordered.map((i, idx) => [i.id, idx]));
    setIssues((prev) =>
      prev.map((i) => (positions.has(i.id) ? { ...i, status: i.id === id ? status : i.status, position: positions.get(i.id) } : i))
    );

    try {
      await api(`/issues/${id}/move`, { method: 'PATCH', body: { status, position } });
    } catch (e) {
      setError(e.message);
    }
    load();
  };

  const onDragOverCard = (e, status, index) => {
    e.preventDefault();
    const rect = e.currentTarget.getBoundingClientRect();
    const after = e.clientY > rect.top + rect.height / 2;
    const visibleCol = column(status).filter((i) => i.id !== dragId);
    const cardId = Number(e.currentTarget.dataset.id);
    let idx = visibleCol.findIndex((i) => i.id === cardId);
    if (idx === -1) idx = index;
    const next = { status, index: after ? idx + 1 : idx };
    if (dropTarget?.status !== next.status || dropTarget?.index !== next.index) setDropTarget(next);
  };

  return (
    <div className="page board-page">
      <div className="breadcrumbs muted small">{project?.team_name || 'No client'} / {project?.name}</div>
      <div className="page-header">
        <h1>{project?.key} board</h1>
        {canCreate && (
          <button className="btn btn-primary" onClick={() => setCreatingIn(stages[0]?.key)}>
            Create task
          </button>
        )}
      </div>
      {project && !canManage && (
        <p className="access-note">
          {user.role === 'team_lead'
            ? 'You can create tasks, edit the ones assigned to you or created by you, and manage epics assigned to you with their child tasks. Everything else is read-only (🔒).'
            : 'You can create tasks and bugs, and move and edit the ones assigned to you or created by you. Everything else is read-only (🔒).'}
        </p>
      )}
      {canManage && !project.can_manage && (
        <p className="access-note">You lead this project, so you can create, edit, assign and delete all of its epics and tasks, and change its settings and stages.</p>
      )}
      <VersionBar project={project} version={version} onSelect={selectVersion} />

      <div className="toolbar">
        <input className="search" placeholder="Search this board" value={search} onChange={(e) => setSearch(e.target.value)} />
        <div className="avatar-filter">
          {users.slice(0, 8).map((u) => (
            <button
              key={u.id}
              className={`avatar-btn ${assignee === String(u.id) ? 'active' : ''}`}
              onClick={() => setAssignee(assignee === String(u.id) ? '' : String(u.id))}
              title={u.name}
            >
              <Avatar name={u.name} size={30} />
            </button>
          ))}
        </div>
        <button
          className={`btn btn-subtle ${assignee === String(user.id) ? 'btn-selected' : ''}`}
          onClick={() => setAssignee(assignee === String(user.id) ? '' : String(user.id))}
        >
          Only my issues
        </button>
        <select value={type} onChange={(e) => setType(e.target.value)}>
          <option value="">All types</option>
          {TYPES.map((t) => (
            <option key={t.value} value={t.value}>
              {t.label}
            </option>
          ))}
        </select>
        <select value={epicFilter} onChange={(e) => setEpicFilter(e.target.value)}>
          <option value="">All epics</option>
          <option value="none">Not in an epic</option>
          {epics.map((ep) => (
            <option key={ep.id} value={ep.id}>
              {ep.key} · {ep.title}
            </option>
          ))}
        </select>
        {(search || assignee || type || epicFilter) && (
          <button
            className="link-btn"
            onClick={() => {
              setSearch('');
              setAssignee('');
              setType('');
              setEpicFilter('');
            }}
          >
            Clear filters
          </button>
        )}
      </div>

      {error && <div className="alert">{error}</div>}

      {project?.can_edit_settings && (
        <p className="muted small">
          {stages.length} stages · <Link to={`/projects/${projectId}/settings#stages`}>Edit stages</Link>
        </p>
      )}
      <div className="board">
        {stages.map((s) => {
          const items = column(s.key);
          return (
            <div
              key={s.key}
              className={`column ${dropTarget?.status === s.key ? 'drop-active' : ''}`}
              onDragOver={(e) => {
                e.preventDefault();
                if (e.target === e.currentTarget || e.target.classList.contains('column-cards')) {
                  const count = items.filter((i) => i.id !== dragId).length;
                  if (dropTarget?.status !== s.key || dropTarget?.index !== count) setDropTarget({ status: s.key, index: count });
                }
              }}
              onDrop={(e) => {
                e.preventDefault();
                onDrop(s.key);
              }}
            >
              <div className="column-header">
                <span className={`stage-dot stage-${s.category}`} />
                {s.name} <span className="count">{items.length}</span>
              </div>
              <div className="column-cards">
                {items.map((issue, index) => (
                  <div
                    key={issue.id}
                    data-id={issue.id}
                    className={`card ${dragId === issue.id ? 'dragging' : ''} ${
                      dropTarget?.status === s.key &&
                      items.filter((i) => i.id !== dragId)[dropTarget.index]?.id === issue.id
                        ? 'drop-before'
                        : ''
                    }`}
                    draggable={issue.can_edit}
                    onDragStart={(e) => {
                      e.dataTransfer.effectAllowed = 'move';
                      e.dataTransfer.setData('text/plain', String(issue.id));
                      setDragId(issue.id);
                    }}
                    onDragEnd={() => {
                      setDragId(null);
                      setDropTarget(null);
                    }}
                    onDragOver={(e) => onDragOverCard(e, s.key, index)}
                    onClick={() => setSelected(issue.id)}
                  >
                    <div className="card-title">{issue.title}</div>
                    {issue.epic_id && (
                      <div className="card-epic">
                        <EpicChip title={issue.epic_title} epicKey={issue.epic_key} onClick={() => setEpicFilter(String(issue.epic_id))} />
                      </div>
                    )}
                    {issue.type === 'epic' && (
                      <EpicProgress compact total={issue.child_count} done={issue.child_done} active={issue.child_active} />
                    )}
                    <div className="card-footer">
                      <span className="inline-user">
                        <TypeIcon type={issue.type} />
                        <span className={`card-key ${issue.status_category === 'done' ? 'done' : ''}`}>{issue.key}</span>
                      </span>
                      <span className="inline-user">
                        {!issue.can_edit && (
                          <span className="muted small" title="Read-only: not assigned to you">
                            🔒
                          </span>
                        )}
                        {issue.test_steps > 0 && (
                          <span
                            className={`small ${issue.test_problems ? 'overdue' : issue.test_passed === issue.test_steps ? 'test-done' : 'muted'}`}
                            title={`Test steps passed: ${issue.test_passed} of ${issue.test_steps}`}
                          >
                            🧪 {issue.test_passed}/{issue.test_steps}
                          </span>
                        )}
                        {issue.comment_count > 0 && <span className="muted small">💬 {issue.comment_count}</span>}
                        {issue.attachment_count > 0 && <span className="muted small" title="Attachments">📎 {issue.attachment_count}</span>}
                        <PriorityIcon priority={issue.priority} />
                        <Avatar name={issue.assignee_name} size={24} />
                      </span>
                    </div>
                  </div>
                ))}
                {dropTarget?.status === s.key &&
                  dropTarget.index >= items.filter((i) => i.id !== dragId).length && <div className="drop-indicator" />}
              </div>
              {canCreate && (
                <button className="add-card" onClick={() => setCreatingIn(s.key)}>
                  + Create task
                </button>
              )}
            </div>
          );
        })}
      </div>

      {creatingIn && (
        <CreateIssueModal
          projectId={projectId}
          users={users}
          canManage={canManage}
          defaultStatus={creatingIn}
          versionId={versionId}
          onClose={() => setCreatingIn(null)}
          defaultEpicId={epicFilter && epicFilter !== 'none' ? epicFilter : ''}
          onCreated={() => {
            setCreatingIn(null);
            load();
            reloadProject(); // version task counts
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
          onChanged={(u) =>
            // A task moved to another version leaves this board.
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
