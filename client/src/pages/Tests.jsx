import { useCallback, useEffect, useState } from 'react';
import { Link, NavLink, useNavigate, useParams } from 'react-router-dom';
import { api, apiUpload } from '../api.js';
import { formatDate, useProject } from '../hooks.js';
import IssueDetailModal from '../components/IssueDetailModal.jsx';
import { InfoTip, StatusPill } from '../components/Bits.jsx';
import { plural, Progress, RunStatus, StepCard } from '../components/TestBits.jsx';
import { CreateScriptModal, createScript, ScriptFiles, ScriptForm } from '../components/ScriptForm.jsx';
import { SHOW_CLIENTS } from '../constants.js';

// Project → Test Scripts: two tabs (Test Scripts, Test Sets) and a detail page per script / set.
//   /projects/:id/tests/scripts[/:planId|new]   /projects/:id/tests/sets[/:setId|new]

function TestTabs({ projectId }) {
  return (
    <nav className="test-tabs">
      <NavLink to={`/projects/${projectId}/tests/scripts`}>Test Scripts</NavLink>
      <NavLink to={`/projects/${projectId}/tests/sets`}>Test Sets</NavLink>
    </nav>
  );
}

// Detail pages: breadcrumb, then the tabs.
function TestsHeader({ project, current }) {
  return (
    <>
      <div className="breadcrumbs muted small">
        {SHOW_CLIENTS && `${project?.team_name || 'No client'} / `}{project?.name} / Test Scripts{current ? ` / ${current}` : ''}
      </div>
      <TestTabs projectId={project?.id} />
    </>
  );
}

function useLoad(path) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const load = useCallback(() => {
    if (!path) return;
    api(path)
      .then((d) => {
        setData(d);
        setError('');
      })
      .catch((e) => setError(e.message));
  }, [path]);
  useEffect(load, [load]);
  return { data, setData, error, setError, load };
}

// ---------- Lists (the three tabs) ----------

// The landing look: "Test Scripts" title, three tabs, then a line of explanation with the Create button.
function TestsTop({ projectId, intro, action }) {
  return (
    <>
      <div className="tests-top">
        <h1 className="tests-title">
          Test Scripts
          <InfoTip title="About test scripts and test sets">
            <p>
              <b>Test script:</b> an ordered list of steps (action, data, expected result) that a tester runs on a task.
            </p>
            <p>
              <b>Test set:</b> a collection of test scripts, for a task that needs two or more. Adding the set adds all its scripts.
            </p>
            <p>
              Open a task on the Board to create a test script for it, or add existing test scripts and test sets. A task can
              move to Done only when every step has passed.
            </p>
            {intro && <p>{intro}</p>}
          </InfoTip>
        </h1>
        {action}
      </div>
      <TestTabs projectId={projectId} />
    </>
  );
}

function ListBody({ data, error, rows, empty, children }) {
  if (error) return <div className="alert">{error}</div>;
  if (!data) return <p className="muted">Loading…</p>;
  if (!rows.length) return <div className="empty">{empty}</div>;
  return children;
}

export function TestScripts() {
  const { projectId } = useParams();
  const navigate = useNavigate();
  const { data, error } = useLoad(`/projects/${projectId}/test-plans`);
  const open = (id) => navigate(`/projects/${projectId}/tests/scripts/${id}`);
  const plans = data?.plans || [];
  return (
    <div className="page tests-page">
      <TestsTop
        projectId={projectId}
        intro={data && !data.can_manage ? "Only a Manager or the project lead can create or change test scripts." : ""}
        action={
          data?.can_manage && (
            <button className="btn btn-primary btn-big" onClick={() => open('new')}>
              Create Test Script
            </button>
          )
        }
      />
      <ListBody data={data} error={error} rows={plans} empty="No test scripts yet.">
        <table className="table tests-table">
          <thead>
            <tr>
              <th>Name</th>
              <th className="num">Steps</th>
              <th>Created by</th>
              <th>Created</th>
            </tr>
          </thead>
          <tbody>
            {plans.map((p) => (
              <tr key={p.id} className="clickable" onClick={() => open(p.id)}>
                <td>
                  <b>{p.name}</b>
                  {p.description && <div className="muted small">{p.description}</div>}
                </td>
                <td className="num">
                  {p.step_count}
                  {p.file_count > 0 && <div className="muted small">📎 {p.file_count}</div>}
                </td>
                <td>{p.created_by_name || <span className="muted">—</span>}</td>
                <td>{formatDate(p.created_at)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </ListBody>
    </div>
  );
}

export function TestSets() {
  const { projectId } = useParams();
  const navigate = useNavigate();
  const { data, error } = useLoad(`/projects/${projectId}/test-sets`);
  const open = (id) => navigate(`/projects/${projectId}/tests/sets/${id}`);
  const sets = data?.sets || [];
  return (
    <div className="page tests-page">
      <TestsTop
        projectId={projectId}
        intro={data && !data.can_manage ? "Only a Manager or the project lead can create or change test sets." : ""}
        action={
          data?.can_manage && (
            <button className="btn btn-primary btn-big" onClick={() => open('new')}>
              Create Test Set
            </button>
          )
        }
      />
      <ListBody data={data} error={error} rows={sets} empty="No test sets yet.">
        <table className="table tests-table">
          <thead>
            <tr>
              <th>Name</th>
              <th className="num">Test scripts</th>
              <th>Created by</th>
              <th>Created</th>
            </tr>
          </thead>
          <tbody>
            {sets.map((s) => (
              <tr key={s.id} className="clickable" onClick={() => open(s.id)}>
                <td>
                  <b>{s.name}</b>
                  {s.description && <div className="muted small">{s.description}</div>}
                </td>
                <td className="num">{s.script_count}</td>
                <td>{s.created_by_name || <span className="muted">—</span>}</td>
                <td>{formatDate(s.created_at)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </ListBody>
    </div>
  );
}

// ---------- One test script ----------

function UsedOnTasks({ rows, onOpenTask, linkFor, columns }) {
  if (!rows.length) return <p className="muted small">Not added to any task yet. Add it from a task&apos;s pop-up on the Board (Add Test Script).</p>;
  return (
    <div className="table-scroll">
      <table className="table">
        <thead>
          <tr>
            <th>Task</th>
            {columns.includes('set') && <th>Through set</th>}
            <th>Version</th>
            <th>Stage</th>
            <th>Assignee</th>
            <th>Test result</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((t) => (
            <tr key={`${t.issue_id}-${t.run_id || t.task_set_id}`}>
              <td>
                <button type="button" className="link-btn" onClick={() => onOpenTask(t.issue_id)} title="Open the task">
                  <span className="card-key">{t.key}</span> {t.title}
                </button>
              </td>
              {columns.includes('set') && <td className="muted">{t.set_name || 'On its own'}</td>}
              <td className="muted">{t.version_name}</td>
              <td>
                <StatusPill category={t.status_category} label={t.status_name} />
              </td>
              <td>{t.assignee_name || <span className="muted">Unassigned</span>}</td>
              <td className="nowrap">
                <Link to={linkFor(t)} title="Open the test on this task">
                  <RunStatus status={t.run_status || t.status} />
                </Link>{' '}
                <span className="muted small">
                  {t.passed}/{t.total}
                </span>
                {t.outdated && <div className="small test-old">{t.run_id ? 'Older steps' : 'Older list of scripts'}</div>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const ORIGIN = { library: 'Created in Test Scripts', task: 'Created from a task', set: 'Created in a test set' };

// Test Script Details: description with its images and documents, the steps, the sets it is in and the tasks using it.
function ScriptPage() {
  const { projectId, planId } = useParams();
  const isNew = planId === 'new';
  const { project } = useProject(projectId);
  const navigate = useNavigate();
  const { data, setData, error, setError, load } = useLoad(isNew ? null : `/test-plans/${planId}`);
  const lib = useLoad(isNew ? `/projects/${projectId}/test-plans` : null); // can_manage for a new script
  const [editing, setEditing] = useState(false);
  const [msg, setMsg] = useState('');
  const [filesBusy, setFilesBusy] = useState(false);
  const [task, setTask] = useState(null);

  const canManage = isNew ? !!lib.data?.can_manage : !!data?.can_manage;
  const title = isNew ? 'Create Test Script' : data?.name;

  const addFiles = async (list) => {
    setFilesBusy(true);
    setError('');
    try {
      const files = await apiUpload(`/test-plans/${planId}/files`, list);
      setData((d) => ({ ...d, files }));
    } catch (e) {
      setError(e.message);
    } finally {
      setFilesBusy(false);
    }
  };
  const removeFile = async (f) => {
    if (!window.confirm(`Remove "${f.name}" from the description?`)) return;
    setFilesBusy(true);
    try {
      const files = await api(`/test-plan-files/${f.id}`, { method: 'DELETE' });
      setData((d) => ({ ...d, files }));
    } catch (e) {
      setError(e.message);
    } finally {
      setFilesBusy(false);
    }
  };
  const update = async (body) => {
    const saved = await api(`/test-plans/${planId}`, { method: 'PUT', body });
    const parts = ['Saved.'];
    if (saved.refreshed) parts.push(`${plural(saved.refreshed, 'task')} that had not started testing got the new steps.`);
    if (saved.outdated) parts.push(`${saved.outdated === 1 ? '1 task has' : `${saved.outdated} tasks have`} results and can get the new steps with "Get updated steps".`);
    setMsg(parts.join(' '));
    setEditing(false);
    load();
  };
  const remove = async () => {
    if (!window.confirm(`Delete "${data.name}"? Tasks that already use it keep their copy of the steps and results. It is taken out of its test sets.`)) return;
    try {
      await api(`/test-plans/${planId}`, { method: 'DELETE' });
      navigate(`/projects/${projectId}/tests/scripts`);
    } catch (err) {
      setError(err.message);
    }
  };

  let body;
  if (isNew) {
    body = (
      <>
        <div className="page-header">
          <h1>Create Test Script</h1>
        </div>
        {lib.data && !canManage ? (
          <p className="access-note">Only a Manager or the project lead can create test scripts.</p>
        ) : (
          <ScriptForm
            initial={{}}
            submitLabel="Create Test Script"
            onCancel={() => navigate(`/projects/${projectId}/tests/scripts`)}
            onSubmit={async (b, pending) => {
              const plan = await createScript(projectId, 'library', b, pending);
              navigate(`/projects/${projectId}/tests/scripts/${plan.id}`, { replace: true });
            }}
          />
        )}
      </>
    );
  } else if (!data) {
    body = error ? <div className="alert">{error}</div> : <p className="muted">Loading…</p>;
  } else if (editing) {
    body = (
      <>
        <div className="page-header">
          <h1>Edit {data.name}</h1>
        </div>
        {error && <div className="alert">{error}</div>}
        <ScriptForm
          initial={{ name: data.name, description: data.description || '', steps: data.steps }}
          submitLabel="Save changes"
          files={data.files}
          filesBusy={filesBusy}
          onAddFiles={addFiles}
          onRemoveFile={removeFile}
          onCancel={() => setEditing(false)}
          onSubmit={update}
        />
      </>
    );
  } else {
    body = (
      <>
        <div className="page-header">
          <h1>{data.name}</h1>
          {canManage && (
            <div className="version-actions">
              <button className="btn btn-outline" onClick={() => { setMsg(''); setEditing(true); }}>
                Edit
              </button>
              <button className="btn btn-outline btn-outline-danger" onClick={remove}>
                Delete
              </button>
            </div>
          )}
        </div>
        <p className="muted small">
          {plural(data.steps.length, 'step')} · {ORIGIN[data.origin] || ORIGIN.library} by {data.created_by_name || '—'} · updated{' '}
          {formatDate(data.updated_at)}
          {data.sets.length > 0 && (
            <>
              {' '}
              · in test sets:{' '}
              {data.sets.map((s, i) => (
                <span key={s.id}>
                  {i > 0 && ', '}
                  <Link to={`/projects/${projectId}/tests/sets/${s.id}`}>{s.name}</Link>
                </span>
              ))}
            </>
          )}
        </p>
        {msg && <div className="alert alert-ok">{msg}</div>}
        {error && <div className="alert">{error}</div>}

        <div className="report-panel script-desc">
          <div className="report-panel-head">
            <h2>Description</h2>
            {data.files.length > 0 && <span className="muted small">{plural(data.files.length, 'attachment')}</span>}
          </div>
          {data.description ? <p className="script-desc-text">{data.description}</p> : <p className="muted small">No description.</p>}
          <ScriptFiles files={data.files} busy={filesBusy} setError={setError} onAdd={canManage ? addFiles : undefined} onRemove={canManage ? removeFile : undefined} />
        </div>

        <div className="tstep-list">
          <div className="tstep-list-head">
            <h2>Steps</h2> <span className="count-badge">{data.steps.length}</span>
          </div>
          {data.steps.map((s) => (
            <StepCard key={s.id} number={s.position} step={s} />
          ))}
        </div>
        <div className="report-panel">
          <div className="report-panel-head">
            <h2>Used on tasks</h2>
            <span className="muted small">{data.used_by.length}</span>
          </div>
          <UsedOnTasks rows={data.used_by} columns={['set']} onOpenTask={setTask} linkFor={(t) => `/projects/${projectId}/tests/runs/${t.run_id}`} />
          {canManage && data.used_by.length > 0 && (
            <p className="muted small">
              When you save new steps, tasks that have not started testing get them automatically. Tasks with results keep
              their steps and can get the new ones with &quot;Get updated steps&quot;.
            </p>
          )}
        </div>
      </>
    );
  }

  return (
    <div className="page test-run-page">
      <TestsHeader project={project} current={title} />
      {body}
      {task && (
        <IssueDetailModal
          issueId={task}
          onClose={() => {
            setTask(null);
            if (!isNew) load();
          }}
        />
      )}
    </div>
  );
}

// ---------- One test set ----------

function SetPage() {
  const { projectId, setId } = useParams();
  const isNew = setId === 'new';
  const { project } = useProject(projectId);
  const navigate = useNavigate();
  const { data, error, setError, load } = useLoad(isNew ? null : `/test-sets/${setId}`);
  const scripts = useLoad(`/projects/${projectId}/test-plans`);
  const [form, setForm] = useState(isNew ? { name: '', description: '', ids: [] } : null);
  const [msg, setMsg] = useState('');
  const [saving, setSaving] = useState(false);
  const [task, setTask] = useState(null);
  const [creatingScript, setCreatingScript] = useState(false);

  const all = scripts.data?.plans || [];
  const byId = Object.fromEntries(all.map((p) => [p.id, p]));
  const edit = () => setForm({ name: data.name, description: data.description || '', ids: data.scripts.map((s) => s.id) });
  const move = (i, d) => {
    const ids = [...form.ids];
    const [x] = ids.splice(i, 1);
    ids.splice(i + d, 0, x);
    setForm({ ...form, ids });
  };

  const save = async (e) => {
    e.preventDefault();
    setError('');
    setMsg('');
    setSaving(true);
    try {
      const body = { name: form.name, description: form.description, script_ids: form.ids };
      const saved = await api(isNew ? `/projects/${projectId}/test-sets` : `/test-sets/${setId}`, { method: isNew ? 'POST' : 'PUT', body });
      if (isNew) return navigate(`/projects/${projectId}/tests/sets/${saved.id}`, { replace: true });
      const parts = ['Saved.'];
      if (saved.refreshed) parts.push(`${plural(saved.refreshed, 'task')} that had not started testing got the new list of scripts.`);
      if (saved.outdated) parts.push(`${saved.outdated === 1 ? '1 task has' : `${saved.outdated} tasks have`} results and can get it with "Get updated scripts".`);
      setMsg(parts.join(' '));
      setForm(null);
      load();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };
  const remove = async () => {
    if (!window.confirm(`Delete the test set "${data.name}"? Tasks that have it keep its scripts and results. The scripts themselves are not deleted.`)) return;
    try {
      await api(`/test-sets/${setId}`, { method: 'DELETE' });
      navigate(`/projects/${projectId}/tests/sets`);
    } catch (err) {
      setError(err.message);
    }
  };

  const canManage = isNew ? !!scripts.data?.can_manage : !!data?.can_manage;
  const title = isNew ? 'New test set' : data?.name;
  const addable = form ? all.filter((p) => !form.ids.includes(p.id) && p.step_count > 0) : [];

  return (
    <div className="page">
      <TestsHeader project={project} current={title} />
      {!isNew && !data ? (
        error ? <div className="alert">{error}</div> : <p className="muted">Loading…</p>
      ) : form ? (
        <form className="form" onSubmit={save}>
          <div className="page-header">
            <h1>{isNew ? 'New test set' : `Edit ${data.name}`}</h1>
          </div>
          {error && <div className="alert">{error}</div>}
          <label>
            Name *
            <input value={form.name} maxLength={120} required onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="e.g. MRP regression" />
          </label>
          <label>
            Description
            <textarea rows={2} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="When to use this set" />
          </label>
          <div className="form-section">
            <div className="form-section-title">Test scripts ({form.ids.length})</div>
            <p className="muted small hint">The scripts are shown on the task in this order.</p>
            {form.ids.length === 0 ? (
              <p className="muted small">No scripts yet. Add at least one.</p>
            ) : (
              <ol className="set-script-list">
                {form.ids.map((id, i) => (
                  <li key={id}>
                    <span className="grow">
                      🧪 {byId[id]?.name || `Script ${id}`} <span className="muted small">({plural(byId[id]?.step_count || 0, 'step')})</span>
                    </span>
                    <button type="button" className="icon-btn" title="Move up" disabled={i === 0} onClick={() => move(i, -1)}>
                      ▲
                    </button>
                    <button type="button" className="icon-btn" title="Move down" disabled={i === form.ids.length - 1} onClick={() => move(i, 1)}>
                      ▼
                    </button>
                    <button type="button" className="icon-btn" title="Remove from the set" onClick={() => setForm({ ...form, ids: form.ids.filter((x) => x !== id) })}>
                      ✕
                    </button>
                  </li>
                ))}
              </ol>
            )}
            <div className="set-add-row">
            {canManage && (
              <button type="button" className="btn btn-subtle small" onClick={() => setCreatingScript(true)}>
                + Create new test script
              </button>
            )}
            {addable.length > 0 ? (
              <select value="" onChange={(e) => e.target.value && setForm({ ...form, ids: [...form.ids, Number(e.target.value)] })}>
                <option value="">+ Add a test script…</option>
                {addable.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({plural(p.step_count, 'step')})
                  </option>
                ))}
              </select>
            ) : (
              all.length === 0 && (
                <p className="muted small">
                  This project has no test scripts yet. Create one with the button.
                </p>
              )
            )}
            </div>
          </div>
          <div className="form-actions left">
            <button className="btn btn-primary" disabled={saving || !form.ids.length}>
              {saving ? 'Saving…' : 'Save test set'}
            </button>
            <button type="button" className="btn btn-subtle" onClick={() => (isNew ? navigate(`/projects/${projectId}/tests/sets`) : setForm(null))}>
              Cancel
            </button>
          </div>
          {isNew && scripts.data && !canManage && <p className="access-note">Only a Manager or the project lead can create test sets.</p>}
        </form>
      ) : (
        <>
          <div className="page-header">
            <h1>🗂 {data.name}</h1>
            {canManage && (
              <div className="version-actions">
                <button className="btn btn-outline" onClick={edit}>
                  Edit
                </button>
                <button className="btn btn-outline btn-outline-danger" onClick={remove}>
                  Delete
                </button>
              </div>
            )}
          </div>
          {data.description && <p>{data.description}</p>}
          <p className="muted small">
            {plural(data.scripts.length, 'test script')} · {plural(data.scripts.reduce((n, s) => n + s.step_count, 0), 'step')} · created by{' '}
            {data.created_by_name || '—'} · updated {formatDate(data.updated_at)}
          </p>
          {msg && <div className="alert alert-ok">{msg}</div>}
          {error && <div className="alert">{error}</div>}
          <div className="report-panel">
            <div className="report-panel-head">
              <h2>Test scripts</h2>
              <span className="muted small">in this order on a task</span>
            </div>
            <table className="table">
              <thead>
                <tr>
                  <th className="num">#</th>
                  <th>Test script</th>
                  <th className="num">Steps</th>
                </tr>
              </thead>
              <tbody>
                {data.scripts.map((s, i) => (
                  <tr key={s.id} className="clickable" onClick={() => navigate(`/projects/${projectId}/tests/scripts/${s.id}`)}>
                    <td className="num">{i + 1}</td>
                    <td>
                      <b>🧪 {s.name}</b>
                      {s.description && <div className="muted small">{s.description}</div>}
                    </td>
                    <td className="num">{s.step_count}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="report-panel">
            <div className="report-panel-head">
              <h2>Used on tasks</h2>
              <span className="muted small">{data.used_by.length}</span>
            </div>
            <UsedOnTasks rows={data.used_by} columns={[]} onOpenTask={setTask} linkFor={(t) => `/projects/${projectId}/tests/task-sets/${t.task_set_id}`} />
            {data.used_by.length > 0 && <Progress passed={data.used_by.reduce((n, t) => n + t.passed, 0)} total={data.used_by.reduce((n, t) => n + t.total, 0)} />}
          </div>
        </>
      )}
      {creatingScript && (
        <CreateScriptModal
          projectId={projectId}
          origin="set"
          title="Create new test script"
          submitLabel="Create and add to set"
          onClose={() => setCreatingScript(false)}
          onCreated={(plan) => {
            setCreatingScript(false);
            setForm((f) => ({ ...f, ids: [...f.ids, plan.id] }));
            scripts.load();
          }}
        />
      )}
      {task && (
        <IssueDetailModal
          issueId={task}
          onClose={() => {
            setTask(null);
            if (!isNew) load();
          }}
        />
      )}
    </div>
  );
}

// A fresh page per script / set (e.g. "new" → the saved script), so no state is carried over.
export function TestScriptPage() {
  const { planId } = useParams();
  return <ScriptPage key={planId} />;
}
export function TestSetPage() {
  const { setId } = useParams();
  return <SetPage key={setId} />;
}
