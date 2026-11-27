import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../api.js';
import { formatDate, useProject, useUsers } from '../hooks.js';
import CreateIssueModal from '../components/CreateIssueModal.jsx';
import { Avatar, InfoTip, StatusPill, TypeIcon } from '../components/Bits.jsx';
import IssueDetailModal from '../components/IssueDetailModal.jsx';
import { VersionStatus, versionTiming } from '../components/VersionBar.jsx';
import { DeleteVersionModal, newVersionDraft, VersionModal } from '../components/VersionsSettings.jsx';
import { SHOW_CLIENTS } from '../constants.js';

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

// Versions (sprints) of a project, opened from the project menu.
// /projects/:id/versions          → the list with the basic details of each version
// /projects/:id/versions/:vid     → one version: details and all its tasks; "Move to other version" opens a side panel
export default function Versions() {
  const { projectId, versionId } = useParams();
  const { project, setProject, reload } = useProject(projectId);
  if (!project) return <div className="page muted">Loading…</div>;
  return versionId ? (
    <VersionDetail project={project} versionId={Number(versionId)} setProject={setProject} reloadProject={reload} />
  ) : (
    <VersionList project={project} setProject={setProject} />
  );
}

function Crumbs({ project, version }) {
  return (
    <div className="breadcrumbs muted small">
      {SHOW_CLIENTS && `${project.team_name || 'No client'} / `}{project.name} /{' '}
      {version ? (
        <>
          <Link to={`/projects/${project.id}/versions`}>Versions</Link> / {version.name}
        </>
      ) : (
        'Versions'
      )}
    </div>
  );
}

function Progress({ done, total }) {
  const pct = total ? Math.round((done / total) * 100) : 0;
  return (
    <div className="version-progress">
      <div className="version-bar-track">
        <div className="version-bar-fill" style={{ width: `${pct}%` }} />
      </div>
      <span className="muted small nowrap">
        {done}/{total} done{total ? ` · ${pct}%` : ''}
      </span>
    </div>
  );
}

// The Versions page: one card per version with its basic details. Clicking a card opens the version.
function VersionList({ project, setProject }) {
  const navigate = useNavigate();
  const can = !!project.can_manage_versions;
  const versions = project.versions || [];
  const [creating, setCreating] = useState(false);
  const [msg, setMsg] = useState('');

  const create = async (form) => {
    const body = { name: form.name, start_date: form.start_date, end_date: form.end_date, goal: form.goal };
    setProject((await api(`/projects/${project.id}/versions`, { method: 'POST', body })).project);
    setMsg(`${form.name} was created.`);
    setCreating(false);
  };

  return (
    <div className="page">
      <Crumbs project={project} />
      <div className="page-header">
        <h1>
          Versions
          <InfoTip title="About versions">
            <p>A version is a time-boxed plan (like a sprint) with its own epics, stories, tasks and bugs. The Board, Backlog and Epics show one version at a time.</p>
            <p>Click a version to see its tasks{can ? ' and move unfinished tasks to another version' : ''}.</p>
            {!can && <p>Only a Super Admin or a Manager of {project.team_name || 'this client'} can change versions or move tasks.</p>}
          </InfoTip>
        </h1>
        {can && (
          <button className="btn btn-primary" onClick={() => { setMsg(''); setCreating(true); }}>
            + New version
          </button>
        )}
      </div>
      {msg && <div className="alert alert-ok">{msg}</div>}

      <div className="version-cards">
        {versions.map((v) => (
          <button key={v.id} type="button" className={`version-card version-card-${v.status}`} onClick={() => navigate(`/projects/${project.id}/versions/${v.id}`)}>
            <div className="version-card-head">
              <b>{v.name}</b>
              <VersionStatus status={v.status} />
            </div>
            <div className="muted small">
              {formatDate(v.start_date)} – {formatDate(v.end_date)} · {versionTiming(v)}
            </div>
            {v.goal && <div className="version-card-goal small">🎯 {v.goal}</div>}
            <Progress done={v.done_count} total={v.task_count} />
            <div className="version-card-foot small">
              <span>
                <b>{v.task_count}</b> <span className="muted">tasks</span> · <b>{v.task_count - v.done_count}</b>{' '}
                <span className="muted">not completed</span>
              </span>
              {v.id === project.current_version_id && <span className="version-current">Current</span>}
            </div>
          </button>
        ))}
      </div>

      {creating && (
        <VersionModal title="New version" initial={newVersionDraft(versions)} onSubmit={create} onClose={() => setCreating(false)} />
      )}
    </div>
  );
}

// Side panel: pick a version, tick its unfinished tasks, pick the version to move them to.
// Open epics take all their tasks along. Single tasks (also ones inside an epic) can move on their own and join an
// epic of the target version: none, an existing one, or a new one.
function MoveTasksPanel({ project, fromId, lockFrom = false, onClose, onDone }) {
  const versions = project.versions;
  const [from, setFrom] = useState(String(fromId));
  const others = versions.filter((v) => String(v.id) !== from);
  const nextOf = (id) => {
    const at = versions.findIndex((v) => String(v.id) === String(id));
    return versions.slice(at + 1).find((v) => v.status !== 'completed') || others.find((v) => v.status !== 'completed') || others[0];
  };
  const [target, setTarget] = useState(String(nextOf(fromId)?.id || ''));
  const targetVersion = versions.find((v) => String(v.id) === target);
  const fromVersion = versions.find((v) => String(v.id) === from);
  const [tasks, setTasks] = useState(null);
  const [picked, setPicked] = useState(new Set());
  const [search, setSearch] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const allBox = useRef(null);
  const [targetEpics, setTargetEpics] = useState([]);
  const [epicChoice, setEpicChoice] = useState(''); // '' = no epic, 'new' = create one, or an epic id
  const [newEpicTitle, setNewEpicTitle] = useState('');

  useEffect(() => {
    setEpicChoice('');
    setTargetEpics([]);
    if (!target) return;
    api(`/projects/${project.id}/issues?type=epic&version=${target}`)
      .then(setTargetEpics)
      .catch(() => setTargetEpics([]));
  }, [project.id, target]);

  useEffect(() => {
    setTasks(null);
    setPicked(new Set());
    api(`/projects/${project.id}/issues?version=${from}`)
      .then((d) => setTasks(groupTasks(d)))
      .catch((e) => setError(e.message));
  }, [project.id, from]);
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  const q = search.trim().toLowerCase();
  const hit = (i) => !q || `${i.key} ${i.title} ${i.assignee_name || ''}`.toLowerCase().includes(q);
  const epics = tasks ? tasks.epics.filter((e) => hit(e) || e.kids.some(hit)) : [];
  const loose = tasks ? tasks.loose.filter(hit) : [];
  const shown = [...epics, ...loose];
  const movable = tasks ? [...tasks.epics, ...tasks.loose] : [];
  // Single tasks: loose ones, and tasks inside an epic (open or finished) whose epic is not moving too.
  const singles = tasks
    ? [
        ...tasks.loose.filter((i) => picked.has(i.id)),
        ...tasks.epics.filter((e) => !picked.has(e.id)).flatMap((e) => e.kids.filter((k) => picked.has(k.id))),
        ...tasks.stuck.filter((i) => picked.has(i.id)),
      ]
    : [];
  const pickedEpics = tasks ? tasks.epics.filter((e) => picked.has(e.id)) : [];
  const moveCount = singles.length + pickedEpics.reduce((n, e) => n + 1 + e.kids.length, 0);
  const allShownPicked = shown.length > 0 && shown.every((i) => picked.has(i.id));
  useEffect(() => {
    if (allBox.current) allBox.current.indeterminate = shown.some((i) => picked.has(i.id)) && !allShownPicked;
  });
  const toggle = (id) =>
    setPicked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const toggleShown = () =>
    setPicked((prev) => {
      const next = new Set(prev);
      for (const i of shown) allShownPicked ? next.delete(i.id) : next.add(i.id);
      return next;
    });

  const move = async () => {
    setError('');
    if (singles.length && epicChoice === 'new' && !newEpicTitle.trim()) return setError('Enter a name for the new epic');
    setSaving(true);
    try {
      let epicId = epicChoice && epicChoice !== 'new' ? Number(epicChoice) : null;
      if (singles.length && epicChoice === 'new') {
        const epic = await api(`/projects/${project.id}/issues`, {
          method: 'POST',
          body: { title: newEpicTitle.trim(), type: 'epic', version_id: Number(target) },
        });
        epicId = epic.id;
        setTargetEpics((list) => [...list, epic]);
        setEpicChoice(String(epic.id)); // a retry after an error reuses it
      }
      const loose = new Set(tasks.loose.map((i) => i.id));
      const r = await api(`/projects/${project.id}/versions/${from}/move-unfinished`, {
        method: 'POST',
        body: {
          to_version_id: Number(target),
          issue_ids: [...pickedEpics.map((e) => e.id), ...singles.filter((i) => loose.has(i.id)).map((i) => i.id)],
          task_ids: singles.filter((i) => !loose.has(i.id)).map((i) => i.id),
          epic_id: singles.length ? epicId : null,
        },
      });
      const fromName = versions.find((v) => String(v.id) === from)?.name;
      const toName = versions.find((v) => String(v.id) === target)?.name;
      onDone(r.project, `${plural(r.moved, 'task')} moved from ${fromName} to ${toName}.`);
    } catch (e) {
      setError(e.message);
      setSaving(false);
    }
  };

  // A task inside an epic: ticked on its own it leaves the epic; when the epic moves it goes along.
  const kidRow = (k, e) =>
    picked.has(e.id) ? (
      <div key={k.id}>{item(k, { kid: true, epic: e })}</div>
    ) : (
      <label key={k.id} className="mv-check mv-kid-check">
        <input type="checkbox" checked={picked.has(k.id)} onChange={() => toggle(k.id)} disabled={k.status_category === 'done'} />
        {item(k, { kid: true, epic: e })}
      </label>
    );

  const item = (i, { kid, epic } = {}) => (
    <div className={`mv-item ${kid ? 'mv-kid' : ''} ${kid && !picked.has(epic.id) ? 'mv-dim' : ''}`}>
      <TypeIcon type={i.type} />
      <span className="card-key">{i.key}</span>
      <span className="mv-title" title={i.title}>
        {i.title}
      </span>
      <StatusPill category={i.status_category} label={i.status_name || i.status} />
      <Avatar name={i.assignee_name} size={20} title={i.assignee_name || 'Unassigned'} />
    </div>
  );

  return (
    <div className="drawer-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <aside className="drawer" role="dialog" aria-label="Move tasks to another version">
        <div className="drawer-head">
          <div>
            <h2>Move to other version</h2>
            <p className="muted small">Tick the tasks that are not completed and choose where they go.</p>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} title="Close">
            ✕
          </button>
        </div>

        <div className="drawer-route">
          {lockFrom ? (
            <div className="drawer-from">
              <span className="muted small">From</span>
              <b>{fromVersion?.name}</b>
              <span className="muted small">
                {formatDate(fromVersion?.start_date)} – {formatDate(fromVersion?.end_date)} · {fromVersion ? fromVersion.task_count - fromVersion.done_count : 0} not completed
              </span>
            </div>
          ) : (
          <label>
            <span className="muted small">From</span>
            <select value={from} onChange={(e) => { setFrom(e.target.value); setTarget(String(nextOf(e.target.value)?.id || '')); }}>
              {versions.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name} ({v.task_count - v.done_count} not completed)
                </option>
              ))}
            </select>
          </label>
          )}
          <span className="drawer-arrow">→</span>
          <label>
            <span className="muted small">To</span>
            <select value={target} onChange={(e) => setTarget(e.target.value)}>
              {others.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name} ({VERSION_LABEL[v.status]})
                </option>
              ))}
            </select>
            {targetVersion && (
              <span className="muted small">
                {formatDate(targetVersion.start_date)} – {formatDate(targetVersion.end_date)}
              </span>
            )}
          </label>
        </div>

        <div className="drawer-tools">
          <label className="mv-all">
            <input ref={allBox} type="checkbox" checked={allShownPicked} disabled={!shown.length} onChange={toggleShown} />
            <span>Select all</span>
          </label>
          <input className="search" placeholder="Filter tasks" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>

        <div className="drawer-body">
          {error && <div className="alert">{error}</div>}
          {!tasks ? (
            <p className="muted">Loading…</p>
          ) : movable.length === 0 && !tasks.stuck.length ? (
            <div className="empty small">Everything in this version is completed.</div>
          ) : shown.length === 0 && !tasks.stuck.length ? (
            <p className="muted">No tasks match.</p>
          ) : (
            <>
              {epics.map((e) => (
                <div key={e.id} className={`mv-card ${picked.has(e.id) ? 'on' : ''}`}>
                  <label className="mv-check">
                    <input type="checkbox" checked={picked.has(e.id)} onChange={() => toggle(e.id)} />
                    {item(e)}
                  </label>
                  {e.kids.length > 0 && (
                    <div className="mv-kids">
                      <div className="muted small mv-kids-note">
                        {picked.has(e.id)
                          ? `${plural(e.kids.length, 'task')} in this epic move with it`
                          : 'Tick the epic to move it with all its tasks, or tick single tasks to move only them'}
                      </div>
                      {e.kids.map((k) => kidRow(k, e))}
                    </div>
                  )}
                </div>
              ))}
              {loose.map((i) => (
                <div key={i.id} className={`mv-card ${picked.has(i.id) ? 'on' : ''}`}>
                  <label className="mv-check">
                    <input type="checkbox" checked={picked.has(i.id)} onChange={() => toggle(i.id)} />
                    {item(i)}
                  </label>
                </div>
              ))}
              {tasks.stuck.length > 0 && (
                <div className="mv-stuck">
                  <div className="muted small">In a completed epic — tick a task to move it on its own (it leaves that epic):</div>
                  {tasks.stuck.filter(hit).map((i) => (
                    <label key={i.id} className="mv-check mv-kid-check">
                      <input type="checkbox" checked={picked.has(i.id)} onChange={() => toggle(i.id)} />
                      {item(i)}
                      {i.epic_key && <span className="muted small">{i.epic_key}</span>}
                    </label>
                  ))}
                </div>
              )}
            </>
          )}
        </div>

        {singles.length > 0 && target && (
          <div className="drawer-epic">
            <label>
              <span className="muted small">
                Epic in {targetVersion?.name} for the {plural(singles.length, 'single task')}
              </span>
              <select value={epicChoice} onChange={(e) => setEpicChoice(e.target.value)}>
                <option value="">No epic</option>
                {targetEpics.map((ep) => (
                  <option key={ep.id} value={ep.id}>
                    {ep.key} · {ep.title}
                  </option>
                ))}
                <option value="new">+ New epic…</option>
              </select>
              {epicChoice && (
                <span className="muted small">The tasks take the epic's end date (or {targetVersion?.name}'s end date if the epic has none).</span>
              )}
            </label>
            {epicChoice === 'new' && (
              <label>
                <span className="muted small">New epic name</span>
                <input value={newEpicTitle} onChange={(e) => setNewEpicTitle(e.target.value)} placeholder="e.g. Account security, part 2" autoFocus />
              </label>
            )}
          </div>
        )}

        <div className="drawer-foot">
          <span className="small">
            {picked.size ? (
              <>
                <b>{pickedEpics.length + singles.length}</b> selected · <b>{plural(moveCount, 'task')}</b> will move
              </>
            ) : (
              <span className="muted">Tick the tasks to move</span>
            )}
          </span>
          <div className="grow" />
          <button type="button" className="btn btn-subtle" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="btn btn-primary" disabled={!moveCount || !target || saving} onClick={move}>
            {saving ? 'Moving…' : moveCount ? `Move ${plural(moveCount, 'task')}` : 'Move tasks'}
          </button>
        </div>
      </aside>
    </div>
  );
}

const VERSION_LABEL = { active: 'Active', upcoming: 'Upcoming', completed: 'Completed' };

// Splits a version's tasks for the move list.
// Movable: open epics (they take all their tasks along) and open tasks that are not in an epic.
// Open tasks inside a finished epic cannot move on their own: they stay with their epic.
function groupTasks(all) {
  const open = (i) => i.status_category !== 'done';
  const openEpics = all.filter((i) => i.type === 'epic' && open(i));
  return {
    epics: openEpics.map((e) => ({ ...e, kids: all.filter((i) => i.epic_id === e.id) })),
    loose: all.filter((i) => i.type !== 'epic' && !i.epic_id && open(i)),
    stuck: all.filter((i) => i.type !== 'epic' && i.epic_id && open(i) && !openEpics.some((e) => e.id === i.epic_id)),
    done: all.filter((i) => !open(i) && !(i.epic_id && openEpics.some((e) => e.id === i.epic_id))),
  };
}

// One version: details and all its tasks. "Move to other version" opens the side panel with its unfinished tasks.
function VersionDetail({ project, versionId, setProject, reloadProject }) {
  const navigate = useNavigate();
  const version = project.versions.find((v) => v.id === versionId);
  const can = !!project.can_manage_versions;
  const others = project.versions.filter((v) => v.id !== versionId);
  const [tasks, setTasks] = useState(null);
  const [search, setSearch] = useState('');
  const [show, setShow] = useState('all'); // all | open | done
  const [modal, setModal] = useState(null); // 'create' | 'edit' | 'delete' | 'move'
  const users = useUsers(project.team_id); // assignees for a new task
  const [selected, setSelected] = useState(null); // task opened in the detail modal
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');

  const load = useCallback(() => {
    api(`/projects/${project.id}/issues?version=${versionId}`)
      .then((d) => {
        setTasks(d);
        setError('');
      })
      .catch((e) => setError(e.message));
  }, [project.id, versionId]);
  useEffect(() => {
    setTasks(null);
    setMsg('');
    setSearch('');
    setShow('all');
    load();
  }, [load]);

  if (!version) {
    return (
      <div className="page">
        <Crumbs project={project} />
        <div className="empty">This version does not exist any more.</div>
      </div>
    );
  }

  const save = async (form) => {
    const body = { name: form.name, start_date: form.start_date, end_date: form.end_date, goal: form.goal };
    setProject(await api(`/projects/${project.id}/versions/${versionId}`, { method: 'PATCH', body }));
    setMsg(`${form.name} was saved.`);
    setModal(null);
  };

  const open = version.task_count - version.done_count;
  const q = search.trim().toLowerCase();
  const rows = (tasks || []).filter(
    (i) =>
      (show === 'all' || (show === 'done') === (i.status_category === 'done')) &&
      (!q || `${i.key} ${i.title} ${i.assignee_name || ''} ${i.epic_title || ''}`.toLowerCase().includes(q))
  );
  const count = (k) => (tasks || []).filter((i) => (k === 'all' ? true : (k === 'done') === (i.status_category === 'done'))).length;

  return (
    <div className="page">
      <Crumbs project={project} version={version} />
      <div className="page-header">
        <h1 className="version-title">
          {version.name} <VersionStatus status={version.status} />
        </h1>
        <div className="version-actions">
          {project.can_create_issues && (
            <button className="btn btn-primary" onClick={() => { setMsg(''); setModal('create'); }}>
              + Create task
            </button>
          )}
          {can && others.length > 0 && (
            <button className="btn btn-outline" disabled={!open} title={open ? '' : 'Everything in this version is completed'} onClick={() => { setMsg(''); setModal('move'); }}>
              ⇄ Move to other version
            </button>
          )}
          {can && (
            <button className="btn btn-outline" onClick={() => setModal('edit')}>
              Edit
            </button>
          )}
          {can && others.length > 0 && (
            <button className="btn btn-outline btn-outline-danger" onClick={() => setModal('delete')}>
              Delete
            </button>
          )}
        </div>
      </div>
      {version.goal && <p className="version-goal-full">🎯 {version.goal}</p>}

      <div className="stat-grid">
        <div className="stat-tile">
          <div className="stat-label">Dates</div>
          <div className="stat-value small-value">
            {formatDate(version.start_date)} – {formatDate(version.end_date)}
          </div>
          <div className="stat-sub">{versionTiming(version)}</div>
        </div>
        <div className="stat-tile">
          <div className="stat-label">Tasks</div>
          <div className="stat-value">{version.task_count}</div>
          <div className="stat-sub">epics, stories, tasks and bugs</div>
        </div>
        <div className="stat-tile">
          <div className="stat-label">Completed</div>
          <div className="stat-value">{version.done_count}</div>
          <div className="stat-sub">{version.task_count ? `${Math.round((version.done_count / version.task_count) * 100)}% complete` : 'nothing yet'}</div>
        </div>
        <div className="stat-tile">
          <div className="stat-label">Not completed</div>
          <div className="stat-value">{open}</div>
          <div className="stat-sub">
            <Link
              to={`/projects/${project.id}/board`}
              onClick={() => {
                try {
                  localStorage.setItem(`version:${project.id}`, String(version.id)); // the Board opens this version
                } catch {
                  /* ignore */
                }
              }}
            >
              Open on the Board
            </Link>
          </div>
        </div>
      </div>

      {error && <div className="alert">{error}</div>}
      {msg && <div className="alert alert-ok">{msg}</div>}

      <div className="report-panel">
        <div className="tasks-head">
          <h2>Tasks</h2>
          <span className="muted small">{tasks ? plural(rows.length, 'task') : ''}</span>
          <div className="grow" />
          <input className="search" placeholder="Search by key, summary or person" value={search} onChange={(e) => setSearch(e.target.value)} />
          <div className="seg">
            {[
              ['all', 'All'],
              ['open', 'Not completed'],
              ['done', 'Completed'],
            ].map(([k, label]) => (
              <button key={k} type="button" className={show === k ? 'on' : ''} onClick={() => setShow(k)}>
                {label} <span className="seg-count">{count(k)}</span>
              </button>
            ))}
          </div>
        </div>
        {!tasks ? (
          <p className="muted">Loading…</p>
        ) : rows.length === 0 ? (
          <p className="muted">{tasks.length ? 'No tasks match.' : `${version.name} has no tasks yet.`}</p>
        ) : (
          <table className="table version-task-table">
            <thead>
              <tr>
                <th style={{ width: 40 }}>Type</th>
                <th style={{ width: 110 }}>Key</th>
                <th>Summary</th>
                <th style={{ width: 130 }}>Status</th>
                <th style={{ width: 180 }}>Assignee</th>
                <th style={{ width: 110 }}>Due</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((i) => (
                <tr key={i.id} className="clickable" onClick={() => setSelected(i.id)}>
                  <td>
                    <TypeIcon type={i.type} />
                  </td>
                  <td className={`card-key nowrap ${i.status_category === 'done' ? 'done' : ''}`}>{i.key}</td>
                  <td>
                    {i.title}
                    {i.epic_id && i.epic_title && (
                      <div className="muted small">
                        in {i.epic_key} · {i.epic_title}
                      </div>
                    )}
                  </td>
                  <td>
                    <StatusPill category={i.status_category} label={i.status_name || i.status} />
                  </td>
                  <td>
                    <span className="inline-user">
                      <Avatar name={i.assignee_name} size={22} /> {i.assignee_name || <span className="muted">Unassigned</span>}
                    </span>
                  </td>
                  <td className="nowrap muted">{formatDate(i.due_date)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {modal === 'create' && (
        <CreateIssueModal
          projectId={project.id}
          users={users}
          canManage={!!project.can_manage_issues}
          versionId={version.id}
          onClose={() => setModal(null)}
          onCreated={(issue) => {
            setModal(null);
            setMsg(
              issue.version_id === version.id
                ? `${issue.key} was created in ${version.name}.`
                : `${issue.key} was created in ${project.versions.find((v) => v.id === issue.version_id)?.name || 'another version'}.`
            );
            load();
            reloadProject();
          }}
        />
      )}
      {modal === 'move' && (
        <MoveTasksPanel
          project={project}
          fromId={version.id}
          lockFrom
          onClose={() => setModal(null)}
          onDone={(p, text) => {
            setProject(p);
            setMsg(text);
            setModal(null);
            load();
          }}
        />
      )}
      {modal === 'edit' && (
        <VersionModal title={`Edit ${version.name}`} initial={{ ...version, goal: version.goal || '' }} onSubmit={save} onClose={() => setModal(null)} />
      )}
      {modal === 'delete' && (
        <DeleteVersionModal
          project={project}
          version={version}
          onClose={() => setModal(null)}
          onDone={(p) => {
            setProject(p);
            navigate(`/projects/${project.id}/versions`);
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
          onChanged={() => {}}
          onDeleted={() => {}}
        />
      )}
    </div>
  );
}
