import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Modal } from './Bits.jsx';

// The workflow (like Jira). Every project has five stages (the Board columns): To Do, In Design, In Progress,
// In Testing and Done. Inside its stage a task has a status, e.g. In Progress: In Development, Unit Testing or
// Research. A task moves only through the named transitions between statuses. The workflow comes from the server
// (project.workflow / issue.workflow = { statuses, transitions }), so the task menu, the card dropdown and
// drag-and-drop on the Board all use the same rules.

export function StatusChip({ status, small }) {
  if (!status) return null;
  return <span className={`stage-chip stage-${status.category} ${small ? 'small' : ''}`}>{status.name}</span>;
}
export const StageChip = StatusChip;

// Hold and Cancelled can be reached from (almost) any status; Resume / Reopen go back to the status before.
export const SIDE_STATUSES = ['hold', 'cancelled'];
const PREVIOUS = '@previous';

// A task's status: its own when it belongs to its stage (Hold belongs to every stage), else the first status of its stage.
export function statusOf(workflow, issue) {
  const all = workflow?.statuses || [];
  const own = all.find((s) => s.key === issue.substatus && (s.stage_key === issue.status || s.stage_key === null));
  return own || all.find((s) => s.stage_key === issue.status) || null;
}

// Where Resume / Reopen take a task: the status before Hold / Cancelled, else the first status of its stage (Hold)
// or the first status (Cancelled).
function previousOf(workflow, issue) {
  const all = workflow?.statuses || [];
  const before = all.find((s) => s.key === issue?.substatus_before && !SIDE_STATUSES.includes(s.key));
  if (before) return before;
  if (issue?.substatus === 'hold') return all.find((s) => s.stage_key === issue.status) || all[0];
  return all[0];
}

// The moves from a status: [{ name, to, side }] (to = a status), the usual moves first, then Hold / Cancel.
// With a task, Resume / Reopen point at its previous status; without one (the workflow overview) at "previous status".
export function movesFrom(workflow, fromKey, issue) {
  const byKey = Object.fromEntries((workflow?.statuses || []).map((s) => [s.key, s]));
  const prev = issue ? previousOf(workflow, issue) : { key: PREVIOUS, name: 'the status before', category: 'todo', stage_key: undefined };
  const moves = (workflow?.transitions || [])
    .filter((t) => t.from === fromKey && (t.to === PREVIOUS || byKey[t.to]))
    .map((t) => ({ name: t.name, to: t.to === PREVIOUS ? prev : byKey[t.to], side: SIDE_STATUSES.includes(t.to) }));
  return [...moves.filter((m) => !m.side), ...moves.filter((m) => m.side)];
}

// When to use each transition (for Explain workflow).
const WHEN = {
  'Mark as Ready': 'the task is understood and agreed, and can be picked up.',
  'Back to Backlog': 'the task is not ready to be picked up after all.',
  'Start Design': 'the task needs design work (screens, data model or approach) before it is built.',
  'Start Development': 'the task is clear enough to be built right away, without a design step.',
  'Back to To Do': 'design work stopped; the task goes back to the backlog.',
  'Design Complete': 'the design is agreed and development can start.',
  'Start Unit Testing': 'the code is written and the developer is writing or running unit tests.',
  'Back to Development': 'unit tests found something to change in the code.',
  'Start Research': 'something must be investigated (a library, an approach, a bug cause) before going on.',
  'Research Complete': 'the investigation is done and development continues.',
  'Back to Design': 'the design has to change.',
  'Ready for Testing': 'development (and unit testing) is finished and the task can be tested.',
  'Rework due to testing failures': 'testing found problems that must be fixed first.',
  'Testing is Complete': 'testing passed and the task is finished.',
  Reopen: 'a finished or cancelled task needs more work (a cancelled task goes back to the status it had).',
  'Put on Hold': 'work has to pause (waiting for someone or something); the task stays in its stage.',
  Cancel: 'the task will not be done; it is closed as Cancelled (its tests need not pass).',
  Resume: 'the reason for the hold is gone; the task goes back to the status it had.',
};
const MEANING = { todo: 'not started yet', in_progress: 'being worked on', in_review: 'being tested', done: 'finished', hold: 'on hold', cancelled: 'cancelled (closed)' };

// The stages with their usual statuses (Hold and Cancelled are shown apart).
const stagesOf = (workflow) => {
  const seen = [];
  const main = (workflow?.statuses || []).filter((s) => !SIDE_STATUSES.includes(s.key));
  for (const s of main) if (!seen.some((x) => x.key === s.stage_key)) seen.push({ key: s.stage_key, category: s.category, statuses: [] });
  for (const s of main) seen.find((x) => x.key === s.stage_key).statuses.push(s);
  return seen;
};
const sideOf = (workflow) => (workflow?.statuses || []).filter((s) => SIDE_STATUSES.includes(s.key));

// The order of the status list in View workflow. Only the display order: stages and transitions are unchanged.
// Statuses not listed here (e.g. Hold, Cancelled) follow in their usual order.
const VIEW_ORDER = ['backlog', 'ready', 'research', 'selected_for_development', 'in_development', 'unit_testing', 'in_testing', 'done'];
const inViewOrder = (statuses) => {
  const rank = (s) => (VIEW_ORDER.includes(s.key) ? VIEW_ORDER.indexOf(s.key) : VIEW_ORDER.length);
  return statuses.map((s, i) => [s, i]).sort((a, b) => rank(a[0]) - rank(b[0]) || a[1] - b[1]).map(([s]) => s);
};

// The stages with their statuses, and for each status the transitions out of it.
function WorkflowMap({ workflow, stages, current }) {
  const groups = stagesOf(workflow);
  const stageName = (key) => (stages || []).find((s) => s.key === key)?.name || key;
  return (
    <>
      <div className="wf-flow">
        {groups.map((g, i) => (
          <span key={g.key} className="wf-flow-item">
            <span className="wf-flow-stage">
              <span className={`wf-stage-name stage-text-${g.category}`}>{stageName(g.key)}</span>
              <span className="wf-flow-statuses">
                {g.statuses.map((s) => (
                  <StatusChip key={s.key} status={s} small />
                ))}
              </span>
            </span>
            {i < groups.length - 1 && <span className="wf-flow-arrow">→</span>}
          </span>
        ))}
        {sideOf(workflow).length > 0 && (
          <span className="wf-flow-side">
            <span className="wf-stage-name">From any status (not Done)</span>
            <span className="wf-flow-statuses">
              {sideOf(workflow).map((s) => (
                <StatusChip key={s.key} status={s} small />
              ))}
            </span>
          </span>
        )}
      </div>
      <div className="wf-view">
        {inViewOrder(workflow?.statuses || []).map((s) => {
          const side = SIDE_STATUSES.includes(s.key);
          const moves = movesFrom(workflow, s.key).filter((m) => side || !m.side);
          return (
            <div key={s.key} className={`wf-view-stage ${s.key === current ? 'current' : ''}`}>
              <div className="wf-view-head">
                <span>
                  <StatusChip status={s} />{' '}
                  <span className="muted small">{s.stage_key === null ? 'stays in its stage' : `in ${stageName(s.stage_key)}`}</span>
                </span>
                {s.key === current && <span className="wf-here">Task is here</span>}
              </div>
              {moves.length === 0 ? (
                <p className="muted small">No transitions out of this status.</p>
              ) : (
                <ul>
                  {moves.map((m) => (
                    <li key={m.to.key}>
                      <span className="wf-name">{m.name}</span>
                      <span className="wf-arrow">→</span>
                      <StatusChip status={m.to} small />
                    </li>
                  ))}
                </ul>
              )}
              {!side && s.category !== 'done' && <p className="muted small wf-side-note">Also: Put on Hold, Cancel</p>}
            </div>
          );
        })}
      </div>
    </>
  );
}

// View workflow: the stages, their statuses and the allowed transitions.
export function WorkflowView({ workflow, stages, current, onClose }) {
  return (
    <Modal wide title="Workflow" onClose={onClose}>
      <p className="muted small">
        The Board has five stages; inside each stage a task has a status. A task moves only through these named
        transitions. {current ? 'The status the task is in now is highlighted.' : ''}
      </p>
      <WorkflowMap workflow={workflow} stages={stages} current={current} />
      <div className="form-actions">
        <button type="button" className="btn btn-primary" onClick={onClose}>
          Close
        </button>
      </div>
    </Modal>
  );
}

// The tests part of Explain workflow. The task panel has the test scripts (test_runs); a Board card only has the
// counts of test steps (test_steps / test_passed).
function testSummary(issue, runs, passed) {
  if (runs.length) {
    return `${issue.key} has ${runs.length} test script${runs.length === 1 ? '' : 's'}; ${passed} passed${passed < runs.length ? ' — the rest must pass before Done.' : '.'}`;
  }
  if (issue.test_steps > 0) {
    const left = issue.test_steps - (issue.test_passed || 0);
    return `${issue.key} has ${issue.test_steps} test step${issue.test_steps === 1 ? '' : 's'}; ${issue.test_passed || 0} passed${left ? ` — ${left} more must pass before Done.` : '.'}`;
  }
  return `${issue.key} has no test scripts, so nothing blocks it.`;
}

// Explain workflow: what the stages and statuses mean, where this task is, what it can do next and the rules.
export function ExplainWorkflow({ issue, workflow, stages, canMove, onClose }) {
  const current = statusOf(workflow, issue);
  const moves = current ? movesFrom(workflow, current.key, issue) : [];
  const runs = issue.test_runs || [];
  const passed = runs.filter((r) => r.status === 'passed').length;
  const groups = stagesOf(workflow);
  const stageName = (key) => (stages || []).find((s) => s.key === key)?.name || key;
  const toDone = moves.find((m) => m.to.category === 'done');
  return (
    <Modal wide title="Explain workflow" onClose={onClose}>
      <div className="wf-explain">
        <section>
          <h4>How work moves</h4>
          <p>
            The Board has five stages, and inside each stage a task has a status:{' '}
            {groups.map((g, i) => (
              <span key={g.key}>
                {i > 0 && ' → '}
                <b>{stageName(g.key)}</b> ({g.statuses.map((s) => s.name).join(', ')})
              </span>
            ))}
            . A task changes status only through a named transition, so it cannot skip steps: it reaches Done only from In
            Testing, after <i>Testing is Complete</i>. In Design is optional (<i>Start Development</i> goes from To Do
            straight to In Development). Inside In Progress a task can go to Unit Testing or Research and back. From any
            status except Done a task can be put on <b>Hold</b> (it stays in its stage; <i>Resume</i> takes it back) or
            <b> Cancelled</b> (it is closed in Done; <i>Reopen</i> takes it back to the status it had).
          </p>
        </section>
        <section>
          <h4>
            Where {issue.key} is now: <StatusChip status={current} /> <span className="muted small">in {stageName(issue.status)}</span>
          </h4>
          <p>
            The task is {MEANING[current?.category] || 'in this stage'}.{' '}
            {!canMove && 'You can see the workflow, but only the assignee, the person who created the task, the Team Lead or a Manager can move it.'}
          </p>
          {moves.length === 0 ? (
            <p className="muted">There are no transitions out of this status.</p>
          ) : (
            <ul className="wf-explain-moves">
              {moves.map((m) => (
                <li key={m.to.key}>
                  <b>{m.name}</b> <span className="wf-arrow">→</span> <StatusChip status={m.to} small />
                  {m.to.stage_key && m.to.stage_key !== issue.status && <span className="muted small"> (moves to {stageName(m.to.stage_key)})</span>}
                  <div className="muted small">Use it when {WHEN[m.name] || `the task should move to ${m.to.name}.`}</div>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section>
          <h4>Rules</h4>
          <ul>
            <li>A task can enter Done only when every step of the test scripts on it has passed. {testSummary(issue, runs, passed)}</li>
            <li>Cancelling closes a task without delivering it, so its tests do not need to pass. Hold and Cancel are in this menu only, not by drag-and-drop.</li>
            {toDone && (
              <li>
                From here, <i>{toDone.name}</i> moves the task to Done.
              </li>
            )}
            <li>
              A finished task goes back to In Development with <i>Reopen</i>.
            </li>
            <li>On the Board, a card can be dropped only on the stages its next steps lead to; the others are greyed out.</li>
          </ul>
        </section>
      </div>
      <div className="form-actions">
        <button type="button" className="btn btn-primary" onClick={onClose}>
          Got it
        </button>
      </div>
    </Modal>
  );
}

// The status button of a task with its menu: the transitions from the current status ("Start Unit Testing →
// Unit Testing"), then View workflow and Explain workflow. onMove(statusKey) returns a promise; when it fails the
// error is shown here. compact: the small version on Board cards (the menu opens over the page).
export function StatusMenu({ issue, workflow, stages, canMove, onMove, compact = false }) {
  const [open, setOpen] = useState(false);
  const [dialog, setDialog] = useState(null); // 'view' | 'explain'
  const [moving, setMoving] = useState(null); // the status being moved to
  const [error, setError] = useState('');
  const [active, setActive] = useState(0);
  const [pos, setPos] = useState(null);
  const ref = useRef(null);
  const btn = useRef(null);
  const pop = useRef(null);
  const current = statusOf(workflow, issue) || { key: issue.substatus, name: issue.substatus_name || issue.status_name || issue.status, category: issue.status_category || 'todo' };
  const moves = canMove ? movesFrom(workflow, current.key, issue) : [];
  const stageName = (key) => (stages || []).find((s) => s.key === key)?.name || issue.status_name;

  // Place the menu next to the button, inside the window: below it when it fits, else above it (whichever side has
  // more room), scrolling inside when even that is too small. Measured after it renders, hidden until then.
  const place = () => {
    if (!btn.current || !pop.current) return;
    const r = btn.current.getBoundingClientRect();
    const gap = 6;
    const margin = 8;
    const h = pop.current.scrollHeight;
    const w = pop.current.offsetWidth;
    const below = window.innerHeight - r.bottom - gap - margin;
    const above = r.top - gap - margin;
    const up = h > below && above > below;
    const maxHeight = Math.max(120, up ? above : below);
    const height = Math.min(h, maxHeight);
    setPos({
      top: up ? r.top - gap - height : r.bottom + gap,
      left: Math.max(margin, Math.min(r.left, window.innerWidth - w - margin)),
      maxHeight,
      up,
    });
  };
  useLayoutEffect(() => {
    if (!open) {
      setPos(null);
      return;
    }
    place();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, error, moves.length]);

  useEffect(() => {
    if (!open) return undefined;
    setActive(0);
    const onDown = (e) => ref.current && !ref.current.contains(e.target) && setOpen(false);
    const onKey = (e) => {
      if (e.key === 'Escape') setOpen(false);
      if (e.key === 'ArrowDown') setActive((a) => Math.min(a + 1, moves.length + 1));
      if (e.key === 'ArrowUp') setActive((a) => Math.max(a - 1, 0));
    };
    // The page (or the task window) scrolled: close, as the menu would no longer sit at its button. Scrolling inside
    // the menu itself is fine.
    const onScroll = (e) => !(pop.current && pop.current.contains(e.target)) && setOpen(false);
    const onResize = () => place();
    // Capture phase: runs before a menu (or card) stops the click, so a click on another menu closes this one too.
    document.addEventListener('mousedown', onDown, true);
    // Another status menu opened: only one menu is open at a time.
    const onOther = (e) => e.detail !== ref.current && setOpen(false);
    window.addEventListener('statusmenu:open', onOther);
    document.addEventListener('keydown', onKey);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', onResize);
    return () => {
      document.removeEventListener('mousedown', onDown, true);
      window.removeEventListener('statusmenu:open', onOther);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', onResize);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, moves.length]);

  const take = async (m) => {
    setOpen(false);
    setError('');
    setMoving(m.to);
    try {
      await onMove(m.to.key, m.to.stage_key);
    } catch (e) {
      setError(e.message);
      if (compact) setOpen(true); // show the reason in the menu
    } finally {
      setMoving(null);
    }
  };

  const stop = (e) => e.stopPropagation(); // on a Board card: do not open the task or start a drag
  return (
    <div className={`status-menu ${compact ? 'compact' : ''}`} ref={ref} onClick={stop} onMouseDown={stop} onDragStart={(e) => e.preventDefault()} draggable={false}>
      <button
        ref={btn}
        type="button"
        className={`status-btn stage-${(moving || current).category} ${compact ? 'small' : ''}`}
        disabled={!!moving}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Status: ${current.name} (${stageName(issue.status)}). Change status`}
        title={`${stageName(issue.status)} › ${current.name}`}
        onClick={() => {
          if (!open) window.dispatchEvent(new CustomEvent('statusmenu:open', { detail: ref.current }));
          setOpen((o) => !o);
        }}
      >
        {moving ? `Moving to ${moving.name}…` : current.name} <span className="status-caret">▾</span>
      </button>
      {!compact && error && <div className="status-error">{error}</div>}
      {open && (
        <div
          ref={pop}
          className={`status-pop ${pos?.up ? 'up' : ''}`}
          role="menu"
          style={
            pos
              ? { position: 'fixed', top: pos.top, left: pos.left, maxHeight: pos.maxHeight, overflowY: 'auto' }
              : { position: 'fixed', top: 0, left: 0, visibility: 'hidden' }
          }
        >
          <div className="status-head">
            <span className="muted small">Now in {stageName(issue.status)} ›</span> <StatusChip status={current} small />
          </div>
          {compact && error && <div className="status-error in-menu">{error}</div>}
          {!canMove ? (
            <div className="status-empty muted small">You cannot move this task.</div>
          ) : moves.length === 0 ? (
            <div className="status-empty muted small">No transitions from {current.name}.</div>
          ) : (
            moves.map((m, i) => (
              <button
                key={m.to.key + m.name}
                type="button"
                role="menuitem"
                className={`status-item ${i === active ? 'active' : ''} ${m.side && !moves[i - 1]?.side && i > 0 ? 'first-side' : ''}`}
                onMouseEnter={() => setActive(i)}
                onClick={() => take(m)}
              >
                <span className="status-item-name">{m.name}</span>
                <span className="status-item-arrow">→</span>
                <StatusChip status={m.to} small />
              </button>
            ))
          )}
          <div className="status-sep" />
          <button
            type="button"
            role="menuitem"
            className={`status-item status-link ${active === moves.length ? 'active' : ''}`}
            onMouseEnter={() => setActive(moves.length)}
            onClick={() => {
              setOpen(false);
              setDialog('view');
            }}
          >
            View workflow
          </button>
          <button
            type="button"
            role="menuitem"
            className={`status-item status-link ${active === moves.length + 1 ? 'active' : ''}`}
            onMouseEnter={() => setActive(moves.length + 1)}
            onClick={() => {
              setOpen(false);
              setDialog('explain');
            }}
          >
            Explain workflow
          </button>
        </div>
      )}
      {dialog === 'view' && <WorkflowView workflow={workflow} stages={stages} current={current.key} onClose={() => setDialog(null)} />}
      {dialog === 'explain' && <ExplainWorkflow issue={issue} workflow={workflow} stages={stages} canMove={canMove} onClose={() => setDialog(null)} />}
    </div>
  );
}

// Project settings and the new-project wizard: the fixed stages, statuses and workflow, read-only.
export function WorkflowSummary({ workflow, stages }) {
  return (
    <div className="wf-summary">
      <WorkflowMap workflow={workflow} stages={stages} />
    </div>
  );
}

// The standard workflow, for a project that does not exist yet (the new-project wizard). The server has the same
// definition in server/src/stages.js and sends each project's own workflow; this copy is only for that summary.
export const STANDARD_STAGES = [
  { key: 'todo', name: 'To Do', category: 'todo' },
  { key: 'in_design', name: 'In Design', category: 'in_progress' },
  { key: 'in_progress', name: 'In Progress', category: 'in_progress' },
  { key: 'in_review', name: 'In Testing', category: 'in_review' },
  { key: 'done', name: 'Done', category: 'done' },
];
const S = (key, name, stage_key, category) => ({ key, name, stage_key, category });
export const STANDARD_WORKFLOW = {
  statuses: [
    S('backlog', 'Backlog', 'todo', 'todo'),
    S('ready', 'Ready', 'todo', 'todo'),
    S('selected_for_development', 'Selected for Development', 'in_design', 'in_progress'),
    S('in_development', 'In Development', 'in_progress', 'in_progress'),
    S('unit_testing', 'Unit Testing', 'in_progress', 'in_progress'),
    S('research', 'Research', 'in_progress', 'in_progress'),
    S('in_testing', 'In Testing', 'in_review', 'in_review'),
    S('done', 'Done', 'done', 'done'),
    S('hold', 'Hold', null, 'hold'),
    S('cancelled', 'Cancelled', 'done', 'cancelled'),
  ],
  transitions: [
    ['backlog', 'ready', 'Mark as Ready'],
    ['backlog', 'selected_for_development', 'Start Design'],
    ['backlog', 'in_development', 'Start Development'],
    ['ready', 'backlog', 'Back to Backlog'],
    ['ready', 'selected_for_development', 'Start Design'],
    ['ready', 'in_development', 'Start Development'],
    ['selected_for_development', 'backlog', 'Back to To Do'],
    ['selected_for_development', 'in_development', 'Design Complete'],
    ['in_development', 'unit_testing', 'Start Unit Testing'],
    ['in_development', 'research', 'Start Research'],
    ['in_development', 'selected_for_development', 'Back to Design'],
    ['in_development', 'in_testing', 'Ready for Testing'],
    ['unit_testing', 'in_development', 'Back to Development'],
    ['unit_testing', 'in_testing', 'Ready for Testing'],
    ['research', 'in_development', 'Research Complete'],
    ['research', 'selected_for_development', 'Back to Design'],
    ['in_testing', 'in_development', 'Rework due to testing failures'],
    ['in_testing', 'done', 'Testing is Complete'],
    ['done', 'in_development', 'Reopen'],
    ...['backlog', 'ready', 'selected_for_development', 'in_development', 'unit_testing', 'research', 'in_testing'].flatMap((k) => [
      [k, 'hold', 'Put on Hold'],
      [k, 'cancelled', 'Cancel'],
    ]),
    ['hold', PREVIOUS, 'Resume'],
    ['hold', 'cancelled', 'Cancel'],
    ['cancelled', PREVIOUS, 'Reopen'],
  ].map(([from, to, name]) => ({ from, to, name })),
};
