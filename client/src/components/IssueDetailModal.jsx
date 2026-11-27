import { useCallback, useEffect, useState } from 'react';
import { api } from '../api.js';
import { useAuth } from '../AuthContext.jsx';
import { PRIORITIES, TYPES } from '../constants.js';
import { formatDate, formatDateTime, useEpics, useUsers } from '../hooks.js';
import { Avatar, EpicChip, EpicProgress, Modal, PriorityIcon, StatusPill, TypeIcon } from './Bits.jsx';
import CreateIssueModal from './CreateIssueModal.jsx';
import TestRuns from './TestRuns.jsx';
import { StatusMenu } from './Workflow.jsx';
import Attachments from './Attachments.jsx';

// Creates a new epic (in this task's version or, for Super Admins and Managers, the active and upcoming ones) and
// moves the task into it.
function NewEpicModal({ issue, versionId: initialVersionId, onClose, onDone }) {
  const versions = epicTargetVersions(issue);
  const [title, setTitle] = useState('');
  const [versionId, setVersionId] = useState(String(initialVersionId || issue.version_id || versions[0]?.id || ''));
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const target = versions.find((v) => String(v.id) === versionId);
  const moves = target && target.id !== issue.version_id;

  const submit = async (e) => {
    e.preventDefault();
    if (!title.trim()) return setError('Enter a name for the epic');
    setError('');
    setSaving(true);
    try {
      const epic = await api(`/projects/${issue.project_id}/issues`, {
        method: 'POST',
        body: { title: title.trim(), type: 'epic', version_id: versionId ? Number(versionId) : null },
      });
      const updated = await api(`/issues/${issue.id}`, { method: 'PATCH', body: { epic_id: epic.id } });
      onDone(updated);
    } catch (err) {
      setError(err.message);
      setSaving(false);
    }
  };

  return (
    <Modal title={`Move ${issue.key} to a new epic`} onClose={onClose}>
      <form className="form" onSubmit={submit}>
        {error && <div className="alert">{error}</div>}
        <label>
          Epic name *
          <input value={title} onChange={(e) => setTitle(e.target.value)} autoFocus required />
        </label>
        <label>
          Version
          <select value={versionId} onChange={(e) => setVersionId(e.target.value)}>
            {versions.map((v) => (
              <option key={v.id} value={v.id}>
                {v.name}
                {v.id === issue.version_id ? ' (this version)' : ` (${VERSION_STATUS[v.status] || v.status})`}
              </option>
            ))}
          </select>
          {moves && <span className="muted small hint">{issue.key} moves to {target.name} with its new epic.</span>}
        </label>
        <div className="form-actions">
          <button type="button" className="btn btn-subtle" onClick={onClose}>
            Cancel
          </button>
          <button className="btn btn-primary" disabled={saving}>
            {saving ? 'Saving…' : 'Create epic and move task'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

const VERSION_STATUS = { active: 'Active', upcoming: 'Upcoming', completed: 'Completed' };

// Versions a task can move to through the Epic picker: its own version, plus (for Super Admins and Managers) every
// active and upcoming version. Completed versions are not offered.
function epicTargetVersions(issue) {
  return (issue.versions || []).filter(
    (v) => v.id === issue.version_id || (issue.can_move_version && v.status !== 'completed')
  );
}

export default function IssueDetailModal({ issueId, onClose, onChanged, onDeleted }) {
  const { user } = useAuth();
  // The modal can navigate between an epic and its child issues; `history` powers the Back button.
  const [currentId, setCurrentId] = useState(issueId);
  const [history, setHistory] = useState([]);
  const [issue, setIssue] = useState(null);
  const [error, setError] = useState('');
  const [title, setTitle] = useState('');
  const [editingDesc, setEditingDesc] = useState(false);
  const [desc, setDesc] = useState('');
  const [comment, setComment] = useState('');
  const [linkCandidates, setLinkCandidates] = useState(null);
  const [creatingChild, setCreatingChild] = useState(false);
  const [creatingEpic, setCreatingEpic] = useState(null); // the version of the new epic, or null
  const [epicsVersion, setEpicsVersion] = useState(0);
  const epics = useEpics(issue?.project_id, epicsVersion); // every epic of the project: a task can join one in another version
  const users = useUsers(issue?.project_team_id); // assignees come from the project's client

  const reload = useCallback(() => {
    return api(`/issues/${currentId}`)
      .then((data) => {
        setIssue(data);
        setTitle(data.title);
        setDesc(data.description || '');
        setError('');
      })
      .catch((e) => setError(e.message));
  }, [currentId]);

  useEffect(() => {
    setIssue(null);
    setEditingDesc(false);
    setLinkCandidates(null);
    reload();
  }, [reload]);

  const openIssue = (id) => {
    setHistory((h) => [...h, currentId]);
    setCurrentId(id);
  };
  const goBack = () => {
    setHistory((h) => {
      const prev = h[h.length - 1];
      if (prev) setCurrentId(prev);
      return h.slice(0, -1);
    });
  };

  const update = async (changes) => {
    setError('');
    try {
      const updated = await api(`/issues/${currentId}`, { method: 'PATCH', body: changes });
      setIssue((prev) => ({ ...prev, ...updated }));
      onChanged?.(updated);
      if (changes.type !== undefined) {
        setEpicsVersion((v) => v + 1);
        reload(); // child list appears/disappears when the type changes to/from epic
      }
      return true;
    } catch (e) {
      setError(e.message);
      return false;
    }
  };

  const saveTitle = () => {
    if (title.trim() && title.trim() !== issue.title) update({ title: title.trim() });
    else setTitle(issue.title);
  };

  const saveDesc = async () => {
    if (await update({ description: desc })) setEditingDesc(false);
  };

  const addComment = async (e) => {
    e.preventDefault();
    if (!comment.trim()) return;
    try {
      const c = await api(`/issues/${currentId}/comments`, { method: 'POST', body: { body: comment } });
      setIssue((prev) => ({ ...prev, comments: [...prev.comments, c], comment_count: prev.comment_count + 1 }));
      onChanged?.({ ...issue, comment_count: issue.comment_count + 1 });
      setComment('');
    } catch (e) {
      setError(e.message);
    }
  };

  const deleteComment = async (id) => {
    try {
      await api(`/comments/${id}`, { method: 'DELETE' });
      setIssue((prev) => ({
        ...prev,
        comments: prev.comments.filter((c) => c.id !== id),
        comment_count: prev.comment_count - 1,
      }));
    } catch (e) {
      setError(e.message);
    }
  };

  // ---- Epic children ----
  const setChildEpic = async (childId, epicId) => {
    setError('');
    try {
      await api(`/issues/${childId}`, { method: 'PATCH', body: { epic_id: epicId } });
      setLinkCandidates(null);
      await reload();
      onChanged?.({ id: childId });
    } catch (e) {
      setError(e.message);
    }
  };

  const showLinkPicker = async () => {
    try {
      // Super Admins and Managers can pull in tasks from other versions (they move to this epic's version).
      const query = issue.can_move_version ? '' : `?version=${issue.version_id}`;
      const all = await api(`/projects/${issue.project_id}/issues${query}`);
      setLinkCandidates(
        all
          .filter((i) => i.type !== 'epic' && i.epic_id !== issue.id)
          .sort((a, b) => (a.version_id === issue.version_id ? 0 : 1) - (b.version_id === issue.version_id ? 0 : 1))
      );
    } catch (e) {
      setError(e.message);
    }
  };

  // Super Admins and Managers move work to another version. An epic takes its tasks along.
  const moveToVersion = async (versionId) => {
    const target = issue.versions.find((v) => v.id === versionId);
    if (isEpic && issue.child_count && !window.confirm(`Move ${issue.key} and its ${issue.child_count} task(s) to ${target?.name}?`)) return;
    if (await update({ version_id: versionId })) reload();
  };

  // A task can join an epic in any version; it then moves to that epic's version.
  const moveToEpic = async (epicId) => {
    const epic = epics.find((ep) => ep.id === epicId);
    if (
      epic &&
      epic.version_id !== issue.version_id &&
      !window.confirm(
        `${epic.key} is in ${epic.version_name || 'another version'}. Move ${issue.key} to that version too?` +
          `

Its due date becomes ${formatDate(epicDue(epic)) || 'empty'} (the epic's end date).`
      )
    )
      return;
    await update({ epic_id: epicId });
  };

  // The due date a task gets when it moves into this epic from another version (same rule as the server).
  const epicDue = (epic) => {
    const v = issue?.versions?.find((x) => x.id === epic.version_id);
    const inside = epic.due_date && (!v || (epic.due_date >= v.start_date && epic.due_date <= v.end_date));
    return inside ? epic.due_date : v?.end_date || null;
  };

  // Adds an existing task to this epic; a task from another version moves to this epic's version.
  const addToThisEpic = (childId) => {
    const c = linkCandidates?.find((x) => x.id === childId);
    if (c && c.version_id !== issue.version_id && !window.confirm(`Move ${c.key} from ${c.version_name || 'its version'} to ${issue.version_name}?`)) return;
    setChildEpic(childId, issue.id);
  };

  // The Epic picker: this task's version first, then every active and upcoming version (also ones without epics yet,
  // so a new epic can be created there). Completed versions are left out.
  const epicGroups = (() => {
    if (!issue) return [];
    const targets = epicTargetVersions(issue);
    const own = targets.find((v) => v.id === issue.version_id);
    return [...(own ? [own] : []), ...targets.filter((v) => v.id !== issue.version_id)].map((v) => ({
      id: v.id,
      label: v.id === issue.version_id ? `${v.name} (this version)` : `${v.name} · ${VERSION_STATUS[v.status] || v.status}`,
      name: v.name,
      epics: epics.filter((ep) => ep.version_id === v.id),
    }));
  })();

  const taskVersion = issue?.versions?.find((v) => v.id === issue.version_id); // the due date must fall inside it
  const canEdit = !!issue?.can_edit;
  const canManage = !!issue?.can_manage; // Manager, or Team Lead of this project / epic
  const isEpic = issue?.type === 'epic';

  const remove = async () => {
    const extra = isEpic && issue.child_count ? ` Its ${issue.child_count} child task(s) will be kept but unlinked.` : '';
    if (!window.confirm(`Delete ${issue.key}? This cannot be undone.${extra}`)) return;
    try {
      await api(`/issues/${currentId}`, { method: 'DELETE' });
      onDeleted?.(issue.id);
      if (history.length) {
        goBack();
      } else {
        onClose();
      }
    } catch (e) {
      setError(e.message);
    }
  };

  return (
    <Modal
      wide
      onClose={onClose}
      title={
        issue ? (
          <span className="issue-modal-key">
            {history.length > 0 && (
              <button className="link-btn back-btn" onClick={goBack}>
                ← Back
              </button>
            )}
            {issue.epic_id && (
              <>
                <EpicChip title={issue.epic_title} epicKey={issue.epic_key} onClick={() => openIssue(issue.epic_id)} />
                <span className="muted">/</span>
              </>
            )}
            <TypeIcon type={issue.type} /> {issue.key}
          </span>
        ) : (
          'Loading…'
        )
      }
    >
      {error && <div className="alert">{error}</div>}
      {issue && !canEdit && (
        <div className="alert alert-info">
          🔒 View only — only the assignee, the person who created it, the Team Lead of this project or epic, or a Manager can edit this task. You can still comment.
        </div>
      )}
      {issue && (
        <div className="issue-detail">
          <div className="issue-main">
            <input
              className="title-input"
              readOnly={!canEdit}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              onBlur={saveTitle}
              onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
            />

            <h4>Description</h4>
            {editingDesc ? (
              <div>
                <textarea rows={7} value={desc} onChange={(e) => setDesc(e.target.value)} autoFocus />
                <div className="form-actions left">
                  <button className="btn btn-primary" onClick={saveDesc}>
                    Save
                  </button>
                  <button
                    className="btn btn-subtle"
                    onClick={() => {
                      setDesc(issue.description || '');
                      setEditingDesc(false);
                    }}
                  >
                    Cancel
                  </button>
                </div>
              </div>
            ) : (
              <div className={`description ${canEdit ? '' : 'readonly'}`} onClick={() => canEdit && setEditingDesc(true)}>
                {issue.description || <span className="muted">{canEdit ? 'Add a description…' : 'No description'}</span>}
              </div>
            )}

            <Attachments
              issue={issue}
              canModerate={!!issue.can_moderate}
              setError={setError}
              onCountChange={(n) => {
                setIssue((prev) => ({ ...prev, attachment_count: n }));
                onChanged?.({ id: issue.id, attachment_count: n });
              }}
            />

            <TestRuns
              issue={issue}
              setError={setError}
              onUpdated={({ test_runs, test_sets, issue: updated }) => {
                setIssue((prev) => ({ ...prev, ...updated, test_runs, test_sets }));
                onChanged?.(updated);
              }}
            />

            {isEpic && (
              <section className="child-issues">
                <div className="child-head">
                  <h4>Child tasks ({issue.children.length})</h4>
                  {(canManage || issue.can_create_child) && (
                    <div className="child-actions">
                      {canManage && (
                        <button className="btn btn-subtle small" onClick={showLinkPicker}>
                          Add existing
                        </button>
                      )}
                      <button className="btn btn-subtle small" onClick={() => setCreatingChild(true)}>
                        + Create task in this epic
                      </button>
                    </div>
                  )}
                </div>
                <EpicProgress total={issue.child_count} done={issue.child_done} active={issue.child_active} />

                {linkCandidates && (
                  <div className="link-picker">
                    <select
                      autoFocus
                      defaultValue=""
                      onChange={(e) => e.target.value && addToThisEpic(Number(e.target.value))}
                    >
                      <option value="">Select a task to add to this epic…</option>
                      {linkCandidates.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.key} · {c.title}
                          {c.epic_key ? ` (currently in ${c.epic_key})` : ''}
                          {c.version_id !== issue.version_id ? ` · ${c.version_name || 'no version'}` : ''}
                        </option>
                      ))}
                    </select>
                    <button className="link-btn small" onClick={() => setLinkCandidates(null)}>
                      Cancel
                    </button>
                  </div>
                )}

                {issue.children.length === 0 ? (
                  <p className="muted small">No tasks in this epic yet.</p>
                ) : (
                  <ul className="child-list">
                    {issue.children.map((c) => (
                      <li key={c.id} onClick={() => openIssue(c.id)}>
                        <TypeIcon type={c.type} />
                        <span className={`card-key ${c.status_category === 'done' ? 'done' : ''}`}>{c.key}</span>
                        <span className="child-title">{c.title}</span>
                        <PriorityIcon priority={c.priority} />
                        <Avatar name={c.assignee_name} size={22} />
                        <StatusPill category={c.status_category} label={c.status_name || c.status} />
                        {c.can_edit && (
                          <button
                            className="icon-btn small"
                            title="Remove from epic"
                            onClick={(e) => {
                              e.stopPropagation();
                              setChildEpic(c.id, null);
                            }}
                          >
                            ✕
                          </button>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            )}

            <h4>Comments ({issue.comments.length})</h4>
            <form onSubmit={addComment} className="comment-form">
              <Avatar name={user.name} size={32} />
              <div className="grow">
                <textarea rows={2} placeholder="Add a comment…" value={comment} onChange={(e) => setComment(e.target.value)} />
                {comment.trim() && (
                  <div className="form-actions left">
                    <button className="btn btn-primary">Save</button>
                  </div>
                )}
              </div>
            </form>
            <ul className="comments">
              {[...issue.comments].reverse().map((c) => (
                <li key={c.id}>
                  <Avatar name={c.user_name || 'Deleted user'} size={32} />
                  <div className="grow">
                    <div className="comment-head">
                      <b>{c.user_name || 'Deleted user'}</b>
                      <span className="muted small">{formatDateTime(c.created_at)}</span>
                      {(c.user_id === user.id || issue.can_moderate) && (
                        <button className="link-btn small" onClick={() => deleteComment(c.id)}>
                          Delete
                        </button>
                      )}
                    </div>
                    <div className="comment-body">{c.body}</div>
                  </div>
                </li>
              ))}
            </ul>
          </div>

          <div className="issue-side">
            <StatusMenu
              issue={issue}
              stages={issue.stages || []}
              workflow={issue.workflow}
              canMove={canEdit}
              onMove={async (substatus) => {
                setError('');
                const updated = await api(`/issues/${currentId}`, { method: 'PATCH', body: { substatus } });
                setIssue((prev) => ({ ...prev, ...updated }));
                onChanged?.(updated);
              }}
            />

            <div className="details-box">
              <div className="details-title">Details</div>
              <label>
                Assignee
                <select
                  value={issue.assignee_id || ''}
                  disabled={!canManage}
                  title={canManage ? '' : 'Only a Manager or the Team Lead of this project/epic can assign issues'}
                  onChange={(e) => update({ assignee_id: e.target.value ? Number(e.target.value) : null })}
                >
                  <option value="">Unassigned</option>
                  {users.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.name}
                    </option>
                  ))}
                </select>
              </label>
              {canManage && issue.assignee_id !== user.id && (
                <button className="link-btn small" onClick={() => update({ assignee_id: user.id })}>
                  Assign to me
                </button>
              )}
              <label>
                Type
                <select value={issue.type} disabled={!canEdit} onChange={(e) => update({ type: e.target.value })}>
                  {TYPES.filter(
                    (t) =>
                      issue.can_change_structure ||
                      (issue.type === 'epic'
                        ? t.value === 'epic'
                        : t.value !== 'epic' &&
                          // Team Members can switch only between Task and Bug (an existing story keeps showing).
                          (canManage || user.role !== 'member' || t.value !== 'story' || issue.type === 'story'))
                  ).map((t) => (
                    <option key={t.value} value={t.value}>
                      {t.label}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Version
                <select
                  value={issue.version_id || ''}
                  disabled={!issue.can_move_version || (!isEpic && !!issue.epic_id)}
                  title={issue.can_move_version ? '' : "Only a Super Admin or this client's Manager can move tasks to another version"}
                  onChange={(e) => moveToVersion(Number(e.target.value))}
                >
                  {(issue.versions || []).map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.name}
                    </option>
                  ))}
                </select>
              </label>
              {issue.can_move_version && !isEpic && issue.epic_id && (
                <span className="muted small hint">Moves with its epic {issue.epic_key}.</span>
              )}
              {!isEpic && (
                <label>
                  Epic
                  <select
                    value={issue.epic_id || ''}
                    disabled={!canEdit}
                    onChange={(e) => {
                      const v = e.target.value;
                      if (v.startsWith('new:')) return setCreatingEpic(Number(v.slice(4)));
                      moveToEpic(v ? Number(v) : null);
                    }}
                  >
                    <option value="">None</option>
                    {epicGroups.map((g) => (
                      <optgroup key={g.id} label={g.label}>
                        {g.epics.map((ep) => (
                          <option key={ep.id} value={ep.id}>
                            {ep.key} · {ep.title}
                          </option>
                        ))}
                        {issue.can_change_structure && <option value={`new:${g.id}`}>+ New epic in {g.name}…</option>}
                        {!g.epics.length && !issue.can_change_structure && (
                          <option disabled value="">
                            No epics yet
                          </option>
                        )}
                      </optgroup>
                    ))}
                  </select>
                  {canEdit && issue.can_move_version && (
                    <span className="muted small hint">Choosing an epic in another version moves the task to that version.</span>
                  )}
                </label>
              )}
              <label>
                Priority
                <select value={issue.priority} disabled={!canEdit} onChange={(e) => update({ priority: e.target.value })}>
                  {PRIORITIES.map((p) => (
                    <option key={p.value} value={p.value}>
                      {p.label}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Due date
                <input
                  type="date"
                  value={issue.due_date || ''}
                  disabled={!canEdit}
                  min={taskVersion?.start_date}
                  max={taskVersion?.end_date}
                  title={taskVersion ? `Within ${taskVersion.name}: ${formatDate(taskVersion.start_date)} – ${formatDate(taskVersion.end_date)}` : ''}
                  onChange={(e) => update({ due_date: e.target.value || null })}
                />
              </label>
              {taskVersion && canEdit && (
                <span className="muted small hint">
                  Within {taskVersion.name}: {formatDate(taskVersion.start_date)} – {formatDate(taskVersion.end_date)}
                </span>
              )}
              <div className="detail-line">
                <span className="muted">Reporter</span>
                <span className="inline-user">
                  <Avatar name={issue.reporter_name} size={20} /> {issue.reporter_name || '—'}
                </span>
              </div>
            </div>
            <div className="muted small meta">
              Created {formatDate(issue.created_at)}
              <br />
              Updated {formatDateTime(issue.updated_at)}
            </div>
            {canManage && (
              <button className="btn btn-danger-subtle" onClick={remove}>
                Delete {isEpic ? 'epic' : 'task'}
              </button>
            )}
          </div>
        </div>
      )}

      {creatingEpic && issue && (
        <NewEpicModal
          issue={issue}
          versionId={creatingEpic}
          onClose={() => setCreatingEpic(null)}
          onDone={(updated) => {
            setCreatingEpic(null);
            setIssue((prev) => ({ ...prev, ...updated }));
            setEpicsVersion((v) => v + 1);
            onChanged?.(updated);
          }}
        />
      )}
      {creatingChild && issue && (
        <CreateIssueModal
          projectId={issue.project_id}
          users={users}
          defaultType="story"
          defaultEpicId={issue.id}
          versionId={issue.version_id}
          canManage={canManage}
          childOfEpic
          onClose={() => setCreatingChild(false)}
          onCreated={(child) => {
            setCreatingChild(false);
            reload();
            onChanged?.(child);
          }}
        />
      )}
    </Modal>
  );
}
