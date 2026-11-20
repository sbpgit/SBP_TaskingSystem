import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, apiUpload } from '../api.js';
import { useAuth } from '../AuthContext.jsx';
import { formatDateTime } from '../hooks.js';
import { StatusPill } from './Bits.jsx';
import { ACCEPT, MAX_MB, download, fileSize, iconFor, isImage, namePasted, Preview, Thumb } from './Attachments.jsx';
import { plural, RESULT_LABEL, StepCard } from './TestBits.jsx';
import { ScriptFiles } from './ScriptForm.jsx';

// Running a test script on a task: the step cards with Pass / Fail / Blocked, Actual Result, Comment, Defects and
// Evidence. Used on the test run page and inside the task pop-up (each test script opens in place).

// A text note on a step (actual result, comment), saved when the field loses focus.
function NoteField({ value, disabled, placeholder, onSave }) {
  const [text, setText] = useState(value || '');
  useEffect(() => setText(value || ''), [value]);
  return (
    <textarea
      className="tstep-note"
      rows={2}
      value={text}
      disabled={disabled}
      placeholder={placeholder}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => text.trim() !== (value || '').trim() && onSave(text)}
    />
  );
}

// Defects: bugs linked to the step. Create a new bug, or link one of the project's bugs.
function Defects({ step, run, canEdit, busy, onLink, onUnlink, onOpenTask, setError }) {
  const [bugs, setBugs] = useState(null);
  const [title, setTitle] = useState(`Defect: ${run.plan_name} – step ${step.position}`);
  const [creating, setCreating] = useState(false);
  useEffect(() => {
    if (!canEdit) return;
    api(`/projects/${run.issue.project_id}/issues?type=bug`)
      .then(setBugs)
      .catch(() => setBugs([]));
  }, [canEdit, run.issue.project_id]);

  const create = async () => {
    if (!title.trim()) return;
    setCreating(true);
    setError('');
    try {
      const bug = await api(`/projects/${run.issue.project_id}/issues`, {
        method: 'POST',
        body: {
          title: title.trim(),
          type: 'bug',
          priority: 'high',
          version_id: run.issue.version_id || undefined,
          description: `Found while testing ${run.issue.key} with "${run.plan_name}", step ${step.position}.\n\nExpected: ${step.expected}${step.actual ? `\nActual: ${step.actual}` : ''}`,
        },
      });
      await onLink(bug.id);
    } catch (e) {
      setError(e.message);
    } finally {
      setCreating(false);
    }
  };

  const linked = new Set(step.defects.map((d) => d.id));
  return (
    <div className="tstep-panel">
      {step.defects.length === 0 ? (
        <p className="muted small">No defects linked to this step.</p>
      ) : (
        <ul className="defect-list">
          {step.defects.map((d) => (
            <li key={d.id}>
              {onOpenTask ? (
                <button type="button" className="link-btn" onClick={() => onOpenTask(d.id)}>
                  <span className="card-key">{d.key}</span> {d.title}
                </button>
              ) : (
                <span>
                  <span className="card-key">{d.key}</span> {d.title}
                </span>
              )}
              <StatusPill category={d.status_category} label={d.status_name} />
              {canEdit && (
                <button type="button" className="icon-btn" title="Unlink" disabled={busy} onClick={() => onUnlink(d.id)}>
                  ✕
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {canEdit && (
        <div className="defect-add">
          <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} placeholder="Bug summary" />
          <button type="button" className="btn btn-primary small" disabled={busy || creating || !title.trim()} onClick={create}>
            {creating ? 'Creating…' : 'Create bug'}
          </button>
          {bugs && bugs.filter((b) => !linked.has(b.id)).length > 0 && (
            <select value="" disabled={busy} onChange={(e) => e.target.value && onLink(Number(e.target.value))}>
              <option value="">or link an existing bug…</option>
              {bugs
                .filter((b) => !linked.has(b.id))
                .map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.key} · {b.title}
                  </option>
                ))}
            </select>
          )}
        </div>
      )}
    </div>
  );
}

// Evidence: files on the step. Upload with the button or by dropping files on the panel.
function Evidence({ step, canEdit, canModerate, busy, onUpload, onDelete, setError }) {
  const { user } = useAuth();
  const input = useRef(null);
  const [preview, setPreview] = useState(null);
  const [dragging, setDragging] = useState(false);
  const send = (files) => {
    const list = [...files].map(namePasted);
    if (!list.length) return;
    const big = list.find((f) => f.size > MAX_MB * 1024 * 1024);
    if (big) return setError(`"${big.name}" is larger than ${MAX_MB} MB`);
    onUpload(list);
  };
  return (
    <div
      className={`tstep-panel ${dragging ? 'dragging' : ''}`}
      onDragOver={(e) => {
        if (canEdit && [...e.dataTransfer.types].includes('Files')) {
          e.preventDefault();
          setDragging(true);
        }
      }}
      onDragLeave={(e) => e.currentTarget.contains(e.relatedTarget) || setDragging(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragging(false);
        if (canEdit) send(e.dataTransfer.files);
      }}
      onPaste={(e) => {
        if (canEdit && e.clipboardData?.files?.length) {
          e.preventDefault();
          send(e.clipboardData.files);
        }
      }}
      tabIndex={-1}
    >
      {step.evidence.length === 0 ? (
        <p className="muted small">No evidence yet{canEdit ? '. Add screenshots or files; you can also drop files here.' : '.'}</p>
      ) : (
        <div className="evidence-list">
          {step.evidence.map((a) => (
            <div key={a.id} className="evidence-item">
              {isImage(a) ? <Thumb a={a} onOpen={setPreview} /> : <span className="att-icon">{iconFor(a.name)}</span>}
              <div className="evidence-meta">
                <button type="button" className="link-btn att-name" title="Download" onClick={() => download(a).catch((e) => setError(e.message))}>
                  {a.name}
                </button>
                <span className="muted small">
                  {fileSize(a.size)} · {a.user_name || 'Deleted user'}
                </span>
                {(a.user_id === user.id || canModerate) && (
                  <button type="button" className="link-btn small danger" disabled={busy} onClick={() => onDelete(a)}>
                    Delete
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
      {canEdit && (
        <>
          <input ref={input} type="file" multiple accept={ACCEPT} hidden onChange={(e) => { send(e.target.files); e.target.value = ''; }} />
          <button type="button" className="btn btn-subtle small" disabled={busy} onClick={() => input.current.click()}>
            📎 Add evidence
          </button>
        </>
      )}
      {preview && <Preview a={preview} onClose={() => setPreview(null)} />}
    </div>
  );
}

// The execution bar under a step: result, then Actual Result / Comment / Defects / Evidence (each opens a panel).
function StepExecution({ run, step, canEdit, busy, act, onOpenTask, setError }) {
  const isNext = step.id === run.next_step_id;
  const lastExecuted = [...run.steps].reverse().find((s) => s.result !== 'not_run');
  const [open, setOpen] = useState(() => ({
    actual: !!step.actual || (isNext && canEdit),
    comment: !!step.comment,
    defects: step.defects.length > 0,
    evidence: step.evidence.length > 0,
  }));
  const toggle = (k) => setOpen((o) => ({ ...o, [k]: !o[k] }));
  const path = `/test-runs/${run.id}/steps/${step.id}`;

  return (
    <div className="tstep-exec">
      <div className="tstep-result">
        {step.result !== 'not_run' ? (
          <>
            <span className={`test-result test-${step.result}`}>{RESULT_LABEL[step.result]}</span>
            <span className="muted small">
              {step.executed_by_name} · {formatDateTime(step.executed_at)}
            </span>
            {canEdit && lastExecuted?.id === step.id && (
              <button type="button" className="link-btn small" disabled={busy} onClick={() => act(path, 'PATCH', { result: 'not_run' })}>
                Undo
              </button>
            )}
          </>
        ) : isNext && canEdit ? (
          <>
            <span className="muted small">Result:</span>
            <button type="button" className="btn small test-btn-pass" disabled={busy} onClick={() => act(path, 'PATCH', { result: 'pass' })}>
              ✔ Pass
            </button>
            <button type="button" className="btn small test-btn-fail" disabled={busy} onClick={() => act(path, 'PATCH', { result: 'fail' })}>
              ✖ Fail
            </button>
            <button type="button" className="btn small btn-outline" disabled={busy} onClick={() => act(path, 'PATCH', { result: 'blocked' })}>
              ⛔ Blocked
            </button>
          </>
        ) : (
          <span className="muted small">{isNext ? 'Next step' : `Not run · runs after step ${step.position - 1}`}</span>
        )}
      </div>

      <div className="tstep-tools">
        <button type="button" className={`tstep-tool tstep-tool-main ${open.actual ? 'on' : ''}`} onClick={() => toggle('actual')}>
          Actual Result {open.actual ? '▴' : '▾'}
        </button>
        <button type="button" className={`tstep-tool ${open.comment ? 'on' : ''}`} onClick={() => toggle('comment')}>
          Comment <span className="tool-icon">✎</span>
          {step.comment && <span className="tool-count">1</span>}
        </button>
        <button type="button" className={`tstep-tool ${open.defects ? 'on' : ''}`} onClick={() => toggle('defects')}>
          Defects <span className="tool-icon">⊕</span>
          {step.defects.length > 0 && <span className="tool-count">{step.defects.length}</span>}
        </button>
        <button type="button" className={`tstep-tool ${open.evidence ? 'on' : ''}`} onClick={() => toggle('evidence')}>
          Evidence <span className="tool-icon">⊕</span> <span className="tool-icon">👁</span>
          <span className="tool-count">({step.evidence.length})</span>
        </button>
      </div>

      {open.actual && (
        <div className="tstep-panel">
          <div className="tstep-panel-title">Actual result</div>
          <NoteField value={step.actual} disabled={!canEdit || busy} placeholder="What actually happened?" onSave={(t) => act(path, 'PATCH', { actual: t })} />
        </div>
      )}
      {open.comment && (
        <div className="tstep-panel">
          <div className="tstep-panel-title">Comment</div>
          <NoteField value={step.comment} disabled={!canEdit || busy} placeholder="Notes for this step" onSave={(t) => act(path, 'PATCH', { comment: t })} />
        </div>
      )}
      {open.defects && (
        <Defects
          step={step}
          run={run}
          canEdit={canEdit}
          busy={busy}
          setError={setError}
          onOpenTask={onOpenTask}
          onLink={(id) => act(`${path}/defects`, 'POST', { issue_id: id })}
          onUnlink={(id) => act(`${path}/defects/${id}`, 'DELETE')}
        />
      )}
      {open.evidence && (
        <Evidence
          step={step}
          canEdit={canEdit}
          busy={busy}
          setError={setError}
          canModerate={!!run.issue.can_moderate}
          onUpload={(files) => act(`${path}/evidence`, 'UPLOAD', files)}
          onDelete={async (a) => {
            if (!window.confirm(`Delete "${a.name}"?`)) return;
            await act(`/attachments/${a.id}`, 'DELETE', undefined, true);
          }}
        />
      )}
    </div>
  );
}


// Loads one test run and changes it. Every change returns the run again; onChanged(run) is told after each change.
export function useRun(runId, onChanged) {
  const [run, setRun] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => {
    api(`/test-runs/${runId}`)
      .then((r) => {
        setRun(r);
        setError('');
      })
      .catch((e) => setError(e.message));
  }, [runId]);
  useEffect(() => {
    setRun(null);
    load();
  }, [load]);
  // reload: the reply is something else (e.g. after deleting a file), so fetch the run again.
  const act = async (path, method, body, reload) => {
    setBusy(true);
    setError('');
    try {
      const out = method === 'UPLOAD' ? await apiUpload(path, body) : await api(path, { method, body });
      if (reload) load();
      else setRun(out);
      onChanged?.(out);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  return { run, error, setError, busy, act, load };
}

export const restartRun = (ctl) =>
  window.confirm(`Restart "${ctl.run.plan_name}"? All results, actual results, comments and evidence are cleared, and linked defects are unlinked (the bugs stay).`) &&
  ctl.act(`/test-runs/${ctl.run.id}/restart`, 'POST');

// The body of a test run: banners, the script's description and files, and the steps to execute.
// inline: shown inside the task pop-up (smaller headings, a Restart button on top).
export function RunBody({ ctl, inline = false, onOpenTask }) {
  const { run, error, setError, busy, act } = ctl;
  if (!run) return error ? <div className="alert">{error}</div> : <p className="muted small">Loading…</p>;
  const canEdit = !!run.issue.can_edit;
  const executed = run.total - run.not_run;
  return (
    <div className={inline ? 'run-inline' : ''}>
      {inline && (
        <div className="run-inline-bar">
          <span className="muted small">
            Steps run in order. {canEdit ? 'Mark each step Passed, Failed or Blocked.' : 'Only the assignee, the creator, a lead or a Manager can run these steps.'}
          </span>
          <div className="grow" />
          {canEdit && run.status !== 'not_started' && (
            <button type="button" className="btn btn-outline small" disabled={busy} onClick={() => restartRun(ctl)}>
              Restart
            </button>
          )}
          <Link className="small" to={`/projects/${run.issue.project_id}/tests/runs/${run.id}`} title="Open on its own page">
            Full page ↗
          </Link>
        </div>
      )}
      {run.outdated && (
        <div className="test-outdated">
          <span>The test script&apos;s steps were changed after testing started on this task. These results are for the older steps.</span>
          {canEdit && (
            <button
              type="button"
              className="btn btn-primary small"
              disabled={busy}
              onClick={() =>
                window.confirm(`Get the updated steps of "${run.plan_name}"? Everything recorded so far (${plural(executed, 'step')}) is cleared and testing starts again from step 1.`) &&
                act(`/test-runs/${run.id}/refresh`, 'POST')
              }
            >
              Get updated steps
            </button>
          )}
        </div>
      )}
      {run.plan_deleted && <div className="test-outdated muted">The test script was deleted. Its steps are kept on this task.</div>}
      {run.script && (run.script.description || run.script.files.length > 0 || !inline) && (
        <div className={`script-desc ${inline ? 'script-desc-inline' : 'report-panel'}`}>
          <div className="report-panel-head">
            {inline ? <h5>Description</h5> : <h2>Description</h2>}
            {!inline && (
              <Link className="small" to={`/projects/${run.issue.project_id}/tests/scripts/${run.plan_id}`}>
                Open test script
              </Link>
            )}
          </div>
          {run.script.description ? (
            <p className="script-desc-text">{run.script.description}</p>
          ) : (
            !run.script.files.length && <p className="muted small">No description.</p>
          )}
          <ScriptFiles files={run.script.files} setError={setError} />
        </div>
      )}
      {error && <div className="alert">{error}</div>}
      {!inline && !canEdit && <p className="access-note">Only the assignee, the creator, the Team Lead of this project or epic, or a Manager can run these tests.</p>}
      <div className="tstep-list">
        {inline ? (
          <h5 className="run-inline-steps">Steps ({run.total})</h5>
        ) : (
          <div className="tstep-list-head">
            <h2>Steps</h2> <span className="count-badge">{run.total}</span>
          </div>
        )}
        {run.steps.map((s) => (
          <StepCard key={s.id} number={s.position} step={s} result={s.result} highlight={s.id === run.next_step_id && canEdit}>
            <StepExecution run={run} step={s} canEdit={canEdit} busy={busy} act={act} onOpenTask={onOpenTask} setError={setError} />
          </StepCard>
        ))}
      </div>
    </div>
  );
}
