import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../api.js';
import { formatDateTime, useProject } from '../hooks.js';
import IssueDetailModal from '../components/IssueDetailModal.jsx';
import { StatusPill } from '../components/Bits.jsx';
import { plural, Progress, RunStatus } from '../components/TestBits.jsx';
import { restartRun, RunBody, useRun } from '../components/RunView.jsx';
import { SHOW_CLIENTS } from '../constants.js';

function Crumbs({ project, issue, onOpenTask, extra }) {
  return (
    <div className="breadcrumbs muted small">
      {SHOW_CLIENTS && `${project?.team_name || 'No client'} / `}{project?.name} / <Link to={`/projects/${project?.id}/tests/scripts`}>Tests</Link> /{' '}
      {issue && (
        <button type="button" className="link-btn small" onClick={onOpenTask} title="Open the task">
          {issue.key} {issue.title}
        </button>
      )}
      {extra}
    </div>
  );
}

function TaskLine({ issue, onOpenTask }) {
  return (
    <p className="test-task-line">
      On task{' '}
      <button type="button" className="link-btn" onClick={onOpenTask}>
        <span className="card-key">{issue.key}</span> {issue.title}
      </button>{' '}
      <StatusPill category={issue.status_category} label={issue.status_name || issue.status} />
      {issue.assignee_name && <span className="muted small"> · assigned to {issue.assignee_name}</span>}
    </p>
  );
}

// /projects/:projectId/tests/runs/:runId — one test script on a task, executed step by step.
export function TestRunPage() {
  const { projectId, runId } = useParams();
  const { project } = useProject(projectId);
  const ctl = useRun(runId);
  const [task, setTask] = useState(null); // task opened in the detail modal
  const { run, error, busy } = ctl;

  if (!run) return <div className="page">{error ? <div className="alert">{error}</div> : <p className="muted">Loading…</p>}</div>;
  const canEdit = !!run.issue.can_edit;

  return (
    <div className="page test-run-page">
      <Crumbs
        project={project}
        issue={run.issue}
        onOpenTask={() => setTask(run.issue.id)}
        extra={
          <>
            {run.issue_set_id && (
              <>
                {' '}
                / <Link to={`/projects/${projectId}/tests/task-sets/${run.issue_set_id}`}>{run.set_name}</Link>
              </>
            )}{' '}
            / {run.plan_name}
          </>
        }
      />
      <div className="page-header">
        <h1 className="version-title">
          {run.plan_name} <RunStatus status={run.status} />
        </h1>
        {canEdit && run.status !== 'not_started' && (
          <button type="button" className="btn btn-outline" disabled={busy} onClick={() => restartRun(ctl)}>
            Restart
          </button>
        )}
      </div>
      <TaskLine issue={run.issue} onOpenTask={() => setTask(run.issue.id)} />
      <div className="test-summary">
        <Progress passed={run.passed} total={run.total} failed={run.failed} blocked={run.blocked} />
        <span className="muted small">
          {run.issue_set_id ? `Part of test set "${run.set_name}"` : 'Added on its own'} · added by {run.created_by_name || '—'} {formatDateTime(run.created_at)}
        </span>
      </div>
      <RunBody ctl={ctl} onOpenTask={setTask} />
      {task && (
        <IssueDetailModal
          issueId={task}
          onClose={() => {
            setTask(null);
            ctl.load();
          }}
        />
      )}
    </div>
  );
}

// /projects/:projectId/tests/task-sets/:taskSetId — a test set on a task: its scripts and their progress.
export function TaskSetPage() {
  const { projectId, taskSetId } = useParams();
  const { project } = useProject(projectId);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [task, setTask] = useState(null);

  const load = useCallback(() => {
    api(`/task-test-sets/${taskSetId}`)
      .then((d) => {
        setData(d);
        setError('');
      })
      .catch((e) => setError(e.message));
  }, [taskSetId]);
  useEffect(() => {
    setData(null);
    load();
  }, [load]);

  const refresh = async () => {
    setBusy(true);
    setError('');
    try {
      setData(await api(`/task-test-sets/${taskSetId}/refresh`, { method: 'POST' }));
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  if (!data) return <div className="page">{error ? <div className="alert">{error}</div> : <p className="muted">Loading…</p>}</div>;
  const canEdit = !!data.issue.can_edit;

  return (
    <div className="page">
      <Crumbs project={project} issue={data.issue} onOpenTask={() => setTask(data.issue.id)} extra={<> / 🗂 {data.set_name}</>} />
      <div className="page-header">
        <h1 className="version-title">
          🗂 {data.set_name} <RunStatus status={data.status} />
        </h1>
      </div>
      <TaskLine issue={data.issue} onOpenTask={() => setTask(data.issue.id)} />
      {data.description && <p>{data.description}</p>}

      <div className="stat-grid">
        <div className="stat-tile">
          <div className="stat-label">Test scripts</div>
          <div className="stat-value">{data.script_count}</div>
          <div className="stat-sub">{data.scripts_passed} passed</div>
        </div>
        <div className="stat-tile">
          <div className="stat-label">Steps</div>
          <div className="stat-value">{data.total}</div>
          <div className="stat-sub">{data.passed} passed</div>
        </div>
        <div className="stat-tile">
          <div className="stat-label">Failed / blocked</div>
          <div className={`stat-value ${data.failed + data.blocked ? 'overdue' : ''}`}>{data.failed + data.blocked}</div>
          <div className="stat-sub">
            {data.failed} failed · {data.blocked} blocked
          </div>
        </div>
      </div>

      {data.outdated && (
        <div className="test-outdated">
          <span>Test scripts were added to or removed from this set after testing started on this task.</span>
          {canEdit && (
            <button
              type="button"
              className="btn btn-primary small"
              disabled={busy}
              onClick={() =>
                window.confirm('Get the set\'s current scripts? New scripts are added; scripts no longer in the set are removed from this task with their results. Results of the other scripts are kept.') &&
                refresh()
              }
            >
              Get updated scripts
            </button>
          )}
        </div>
      )}
      {data.set_deleted && <div className="test-outdated muted">The test set was deleted. Its scripts are kept on this task.</div>}
      {error && <div className="alert">{error}</div>}

      <div className="report-panel">
        <div className="report-panel-head">
          <h2>Test scripts</h2>
          <span className="muted small">Click a script to run its steps</span>
        </div>
        <table className="table test-list">
          <thead>
            <tr>
              <th className="num">#</th>
              <th>Test script</th>
              <th>Status</th>
              <th style={{ width: 220 }}>Progress</th>
              <th>Last run</th>
            </tr>
          </thead>
          <tbody>
            {data.runs.map((r, i) => (
              <tr key={r.id}>
                <td className="num">{i + 1}</td>
                <td>
                  <Link className="test-link" to={`/projects/${projectId}/tests/runs/${r.id}`}>
                    🧪 {r.plan_name}
                  </Link>
                  <div className="muted small">
                    {plural(r.total, 'step')}
                    {r.outdated && <span className="test-old"> · newer steps available</span>}
                  </div>
                </td>
                <td>
                  <RunStatus status={r.status} />
                </td>
                <td>
                  <Progress passed={r.passed} total={r.total} failed={r.failed} blocked={r.blocked} />
                </td>
                <td className="muted small">
                  {r.last_executed_at ? `${r.last_executed_by_name || '—'} · ${formatDateTime(r.last_executed_at)}` : 'Not started'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {task && (
        <IssueDetailModal
          issueId={task}
          onClose={() => {
            setTask(null);
            load();
          }}
        />
      )}
    </div>
  );
}
