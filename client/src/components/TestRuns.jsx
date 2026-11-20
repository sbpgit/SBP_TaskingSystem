import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';
import { Modal } from './Bits.jsx';
import { CreateScriptModal } from './ScriptForm.jsx';
import { plural, Progress, RunStatus } from './TestBits.jsx';
import { RunBody, useRun } from './RunView.jsx';

export { RUN_STATUS } from './TestBits.jsx';

// Pick test scripts to add to the task. Two groups:
//   Created Test Scripts  - made in the Test Scripts menu
//   Existing Test Scripts - made from a task or inside a test set, reusable here too
function AddScriptModal({ issue, library, onClose, onAdd }) {
  const onTask = new Set((issue.test_runs || []).filter((r) => !r.issue_set_id).map((r) => r.plan_id));
  const [tab, setTab] = useState('created');
  const [picked, setPicked] = useState([]);
  const [search, setSearch] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const groups = {
    created: library.plans.filter((p) => p.origin === 'library'),
    existing: library.plans.filter((p) => p.origin !== 'library'),
  };
  const q = search.trim().toLowerCase();
  const list = groups[tab].filter((p) => !q || `${p.name} ${p.description || ''}`.toLowerCase().includes(q));
  const toggle = (id) => setPicked(picked.includes(id) ? picked.filter((x) => x !== id) : [...picked, id]);

  const add = async () => {
    setSaving(true);
    setError('');
    try {
      await onAdd(picked);
    } catch (e) {
      setError(e.message);
      setSaving(false);
    }
  };

  return (
    <Modal wide title="Add Test Script" onClose={onClose}>
      <div className="pick-tabs">
        <button type="button" className={tab === 'created' ? 'on' : ''} onClick={() => setTab('created')}>
          Created Test Scripts <span className="seg-count">{groups.created.length}</span>
        </button>
        <button type="button" className={tab === 'existing' ? 'on' : ''} onClick={() => setTab('existing')}>
          Existing Test Scripts <span className="seg-count">{groups.existing.length}</span>
        </button>
      </div>
      <p className="muted small">
        {tab === 'created'
          ? 'Test scripts created and saved in the Test Scripts menu.'
          : 'Test scripts that were created from a task or inside a test set. They can be reused here without making a copy.'}
      </p>
      {error && <div className="alert">{error}</div>}
      <input className="search pick-search" placeholder="Search test scripts" value={search} onChange={(e) => setSearch(e.target.value)} />
      <div className="pick-list">
        {list.length === 0 ? (
          <p className="muted small">{groups[tab].length ? 'No test scripts match.' : 'No test scripts here yet.'}</p>
        ) : (
          list.map((p) => {
            const already = onTask.has(p.id);
            const empty = !p.step_count;
            return (
              <label key={p.id} className={`pick-row ${picked.includes(p.id) ? 'on' : ''} ${already || empty ? 'disabled' : ''}`}>
                <input type="checkbox" disabled={already || empty} checked={already || picked.includes(p.id)} onChange={() => toggle(p.id)} />
                <span className="grow">
                  <b>{p.name}</b>
                  {p.description && <span className="muted small pick-desc">{p.description}</span>}
                </span>
                <span className="muted small nowrap">
                  {plural(p.step_count, 'step')}
                  {p.file_count ? ` · ${plural(p.file_count, 'file')}` : ''}
                </span>
                {already && <span className="pick-tag">On this task</span>}
              </label>
            );
          })
        )}
      </div>
      <div className="form-actions">
        <span className="muted small grow">{picked.length ? `${plural(picked.length, 'test script')} selected` : ''}</span>
        <button type="button" className="btn btn-subtle" onClick={onClose}>
          Cancel
        </button>
        <button type="button" className="btn btn-primary" disabled={!picked.length || saving} onClick={add}>
          {saving ? 'Adding…' : picked.length > 1 ? `Add ${picked.length} test scripts` : 'Add test script'}
        </button>
      </div>
    </Modal>
  );
}

function AddSetModal({ issue, library, onClose, onAdd }) {
  const onTask = new Set((issue.test_sets || []).map((s) => s.set_id));
  const [picked, setPicked] = useState(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const add = async () => {
    setSaving(true);
    setError('');
    try {
      await onAdd(picked);
    } catch (e) {
      setError(e.message);
      setSaving(false);
    }
  };
  return (
    <Modal title="Add Test Set" onClose={onClose}>
      <p className="muted small">All test scripts of the set are added to the task.</p>
      {error && <div className="alert">{error}</div>}
      <div className="pick-list">
        {library.sets.length === 0 ? (
          <p className="muted small">
            No test sets yet. Create one under <Link to={`/projects/${issue.project_id}/tests/sets`}>Test Scripts → Test Sets</Link>.
          </p>
        ) : (
          library.sets.map((s) => {
            const already = onTask.has(s.id);
            return (
              <label key={s.id} className={`pick-row ${picked === s.id ? 'on' : ''} ${already || !s.script_count ? 'disabled' : ''}`}>
                <input type="radio" name="set" disabled={already || !s.script_count} checked={already || picked === s.id} onChange={() => setPicked(s.id)} />
                <span className="grow">
                  <b>{s.name}</b>
                  {s.description && <span className="muted small pick-desc">{s.description}</span>}
                </span>
                <span className="muted small nowrap">{plural(s.script_count, 'script')}</span>
                {already && <span className="pick-tag">On this task</span>}
              </label>
            );
          })
        )}
      </div>
      <div className="form-actions">
        <button type="button" className="btn btn-subtle" onClick={onClose}>
          Cancel
        </button>
        <button type="button" className="btn btn-primary" disabled={!picked || saving} onClick={add}>
          {saving ? 'Adding…' : 'Add test set'}
        </button>
      </div>
    </Modal>
  );
}

// One test script on the task, opened in place: its description and steps, executed right here.
function InlineRun({ runId, onChanged }) {
  const ctl = useRun(runId, onChanged);
  return <RunBody ctl={ctl} inline />;
}

// A row that opens and closes (like a dropdown) to show its content below.
function TestRow({ open, onToggle, title, meta, status, progress, actions, children, nested }) {
  return (
    <div className={`test-acc ${open ? 'open' : ''} ${nested ? 'nested' : ''}`}>
      <div className="test-acc-head">
        <button type="button" className="test-acc-toggle" onClick={onToggle} aria-expanded={open}>
          <span className="test-acc-caret">{open ? '▾' : '▸'}</span>
          <span className="test-acc-title">
            <b>{title}</b>
            <span className="muted small">{meta}</span>
          </span>
        </button>
        <span className="test-acc-status">{status}</span>
        <span className="test-acc-progress">{progress}</span>
        {actions}
      </div>
      {open && <div className="test-acc-body">{children}</div>}
    </div>
  );
}

// Tests section of the task pop-up: the test scripts and test sets on this task. Each one opens in place (no page
// change): a script shows its description and steps to run, a set shows its scripts, each of which opens too.
export default function TestRuns({ issue, onUpdated, setError }) {
  const [library, setLibrary] = useState(null); // { plans, sets, can_manage }
  const [dialog, setDialog] = useState(null); // 'create' | 'script' | 'set'
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(() => new Set()); // 'run-<id>' / 'set-<id>' rows that are open
  const canManage = !!issue.can_manage;
  const canEdit = !!issue.can_edit;
  const runs = issue.test_runs || [];
  const sets = issue.test_sets || [];
  const ownRuns = runs.filter((r) => !r.issue_set_id); // scripts added on their own

  const loadLibrary = () =>
    Promise.all([api(`/projects/${issue.project_id}/test-plans`), api(`/projects/${issue.project_id}/test-sets`)])
      .then(([p, s]) => setLibrary({ plans: p.plans, sets: s.sets, can_manage: p.can_manage }))
      .catch(() => setLibrary({ plans: [], sets: [], can_manage: false }));
  useEffect(() => {
    if (canManage) loadLibrary();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [issue.project_id, canManage]);

  // After a change inside an open script, refresh the summaries (status, progress) of the task's tests.
  const refreshTests = () =>
    api(`/issues/${issue.id}/tests`)
      .then(onUpdated)
      .catch(() => {});
  const toggle = (key) =>
    setOpen((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  const allKeys = [...ownRuns.map((r) => `run-${r.id}`), ...sets.map((s) => `set-${s.id}`)];

  const act = async (path, method, body) => {
    setBusy(true);
    setError('');
    try {
      onUpdated(await api(path, { method, body }));
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  // For the pop-ups: throw on error so the pop-up shows it. The added scripts open right away.
  const attach = async (path, body) => {
    const before = new Set(runs.map((r) => r.id));
    const out = await api(path, { method: 'POST', body });
    onUpdated(out);
    setDialog(null);
    loadLibrary();
    const added = out.test_runs.filter((r) => !before.has(r.id));
    setOpen((prev) => {
      const next = new Set(prev);
      for (const r of added) next.add(r.issue_set_id ? `set-${r.issue_set_id}` : `run-${r.id}`);
      return next;
    });
  };
  const passedRuns = runs.filter((r) => r.status === 'passed').length;
  const removeBtn = (label, onClick) =>
    canManage && (
      <button type="button" className="link-btn small danger test-acc-remove" disabled={busy} onClick={onClick}>
        {label}
      </button>
    );

  const scriptRow = (r, nested) => (
    <TestRow
      key={r.id}
      nested={nested}
      open={open.has(`run-${r.id}`)}
      onToggle={() => toggle(`run-${r.id}`)}
      title={r.plan_name}
      meta={
        <>
          {nested ? '' : 'Test script · '}
          {plural(r.total, 'step')}
          {r.outdated && <span className="test-old"> · newer steps available</span>}
          {r.plan_deleted && ' · script deleted'}
        </>
      }
      status={<RunStatus status={r.status} />}
      progress={<Progress passed={r.passed} total={r.total} failed={r.failed} blocked={r.blocked} />}
      actions={
        !nested &&
        removeBtn('Remove', () => window.confirm(`Remove "${r.plan_name}" and its results from this task?`) && act(`/test-runs/${r.id}`, 'DELETE'))
      }
    >
      <InlineRun runId={r.id} onChanged={refreshTests} />
    </TestRow>
  );

  if (!runs.length && !canManage) return null;
  return (
    <section className="test-runs">
      <div className="child-head">
        <h4>
          Test Scripts {runs.length > 0 && <span className="muted small">({passedRuns} of {plural(runs.length, 'script')} passed)</span>}
        </h4>
        {canManage && library && (
          <div className="child-actions">
            {library.can_manage && (
              <button type="button" className="btn btn-subtle small" disabled={busy} onClick={() => setDialog('create')}>
                + Create Test Script
              </button>
            )}
            <button type="button" className="btn btn-subtle small" disabled={busy} onClick={() => setDialog('script')}>
              Add Test Script
            </button>
            <button type="button" className="btn btn-subtle small" disabled={busy} onClick={() => setDialog('set')}>
              Add Test Set
            </button>
          </div>
        )}
      </div>
      {runs.length === 0 ? (
        <p className="muted small">No test scripts on this task. Create a test script, or add an existing test script or test set.</p>
      ) : (
        <>
          <div className="test-acc-tools">
            <span className="muted small">
              {issue.status_category !== 'done' && runs.some((r) => r.status !== 'passed')
                ? 'Open a test script to run its steps. The task can move to Done only after every step has passed.'
                : 'Open a test script to see its steps and results.'}
            </span>
            {allKeys.length > 1 && (
              <button type="button" className="link-btn small" onClick={() => setOpen(open.size ? new Set() : new Set(allKeys))}>
                {open.size ? 'Collapse all' : 'Expand all'}
              </button>
            )}
          </div>
          <div className="test-acc-list">
            {ownRuns.map((r) => scriptRow(r, false))}
            {sets.map((s) => {
              const setRuns = runs.filter((r) => r.issue_set_id === s.id);
              return (
                <TestRow
                  key={`set-${s.id}`}
                  open={open.has(`set-${s.id}`)}
                  onToggle={() => toggle(`set-${s.id}`)}
                  title={s.set_name}
                  meta={
                    <>
                      Test set · {plural(s.script_count, 'script')} ({s.scripts_passed} passed)
                      {s.outdated && <span className="test-old"> · set changed</span>}
                      {s.set_deleted && ' · set deleted'}
                    </>
                  }
                  status={<RunStatus status={s.status} />}
                  progress={<Progress passed={s.passed} total={s.total} failed={s.failed} blocked={s.blocked} />}
                  actions={removeBtn('Remove', () =>
                    window.confirm(`Remove the test set "${s.set_name}" and the results of its ${plural(s.script_count, 'script')} from this task?`) &&
                    act(`/task-test-sets/${s.id}`, 'DELETE')
                  )}
                >
                  {s.outdated && (
                    <div className="test-outdated">
                      <span>Test scripts were added to or removed from this set after testing started on this task.</span>
                      {canEdit && (
                        <button
                          type="button"
                          className="btn btn-primary small"
                          disabled={busy}
                          onClick={() =>
                            window.confirm("Get the set's current scripts? New scripts are added; scripts no longer in the set are removed from this task with their results.") &&
                            api(`/task-test-sets/${s.id}/refresh`, { method: 'POST' })
                              .then(refreshTests)
                              .catch((e) => setError(e.message))
                          }
                        >
                          Get updated scripts
                        </button>
                      )}
                    </div>
                  )}
                  {setRuns.map((r) => scriptRow(r, true))}
                </TestRow>
              );
            })}
          </div>
        </>
      )}

      {dialog === 'create' && (
        <CreateScriptModal
          projectId={issue.project_id}
          origin="task"
          title={`Create Test Script for ${issue.key}`}
          submitLabel="Create and add to task"
          onClose={() => setDialog(null)}
          onCreated={(plan) => attach(`/issues/${issue.id}/test-runs`, { plan_ids: [plan.id] })}
        />
      )}
      {dialog === 'script' && library && (
        <AddScriptModal issue={issue} library={library} onClose={() => setDialog(null)} onAdd={(ids) => attach(`/issues/${issue.id}/test-runs`, { plan_ids: ids })} />
      )}
      {dialog === 'set' && library && (
        <AddSetModal issue={issue} library={library} onClose={() => setDialog(null)} onAdd={(id) => attach(`/issues/${issue.id}/test-sets`, { set_id: id })} />
      )}
    </section>
  );
}
