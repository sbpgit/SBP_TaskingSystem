// Shared pieces of the test screens: statuses, and a step shown the Jira (Xray) way: Action / Data / Expected Result.

export const RUN_STATUS = {
  not_started: 'Not started',
  in_progress: 'In progress',
  passed: 'Passed',
  failed: 'Failed',
  blocked: 'Blocked',
};
export const RESULT_LABEL = { not_run: 'Not run', pass: 'Passed', fail: 'Failed', blocked: 'Blocked' };

export function RunStatus({ status }) {
  return <span className={`test-status test-${status}`}>{RUN_STATUS[status] || status}</span>;
}

export const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

// "3/5 steps passed · 1 failed"
export function Progress({ passed, total, failed, blocked }) {
  const pct = total ? Math.round((passed / total) * 100) : 0;
  return (
    <div className="test-progress">
      <div className="version-bar-track">
        <div className="version-bar-fill" style={{ width: `${pct}%` }} />
      </div>
      <span className="muted small nowrap">
        {passed}/{total} passed
        {failed ? ` · ${failed} failed` : ''}
        {blocked ? ` · ${blocked} blocked` : ''}
      </span>
    </div>
  );
}

// Multi-line text: one paragraph per line.
export function Lines({ text }) {
  const lines = String(text || '')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  return (
    <div className="tstep-lines">
      {lines.map((l, i) => (
        <p key={i}>{l}</p>
      ))}
    </div>
  );
}

// Test data: "Key: value" lines are shown as a label with the value in a chip; other lines as they are.
export function DataList({ text }) {
  const lines = String(text || '')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  return (
    <div className="tstep-lines">
      {lines.map((l, i) => {
        const at = l.indexOf(':');
        if (at <= 0) return <p key={i}>{l}</p>;
        const value = l.slice(at + 1).trim();
        return (
          <p key={i}>
            {l.slice(0, at)}: <span className="data-chip">{value || 'None'}</span>
          </p>
        );
      })}
    </div>
  );
}

// The fixed part of a step card. `children` go below (execution bar of a run).
export function StepCard({ number, step, result = 'not_run', highlight, children }) {
  return (
    <div className={`tstep tstep-${result} ${highlight ? 'tstep-next' : ''}`}>
      <div className="tstep-num">{number}</div>
      <div className="tstep-body">
        <section>
          <h4>Action</h4>
          <Lines text={step.action} />
        </section>
        {step.test_data && (
          <section>
            <h4>Data</h4>
            <DataList text={step.test_data} />
          </section>
        )}
        <section>
          <h4>Expected Result</h4>
          <Lines text={step.expected} />
        </section>
        {children}
      </div>
    </div>
  );
}
