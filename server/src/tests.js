// Test scripts, test sets and test runs. (The tables keep their first names: a test script is a row of test_plans.)
//   Test script - a project's reusable, ordered list of steps: action, test data (optional), expected result.
//   Test set    - a named, ordered collection of test scripts, added to a task in one go.
//   Test run    - a script attached to a task (on its own or through a set). Its steps are a COPY of the script's
//                 steps at that moment, so a run already being executed is not changed by later edits.
// Steps of a run are executed strictly in order: a step can be marked only after every step before it has a result.
// Each step can also hold an actual result, a comment, defects (bugs linked to it) and evidence (files).
// A task with test runs can be moved to a Done stage only when every step of every run has passed.
const { sqlDateTime } = require('./sqlite');

const RESULTS = ['not_run', 'pass', 'fail', 'blocked'];
const MAX_STEPS = 100;
const LETTER = { epic: 'E', story: 'S', task: 'T', bug: 'B' };
const keyOf = (projectKey, type, number) => `${projectKey}-${LETTER[type] || 'T'}${number}`;

// not_started | in_progress | passed | failed | blocked
function runStatus(steps) {
  if (steps.some((s) => s.result === 'fail')) return 'failed';
  if (steps.some((s) => s.result === 'blocked')) return 'blocked';
  if (steps.length && steps.every((s) => s.result === 'pass')) return 'passed';
  if (steps.some((s) => s.result !== 'not_run')) return 'in_progress';
  return 'not_started';
}

// Status of several runs together (a test set on a task).
function groupStatus(runs) {
  if (!runs.length) return 'not_started';
  if (runs.some((r) => r.status === 'failed')) return 'failed';
  if (runs.some((r) => r.status === 'blocked')) return 'blocked';
  if (runs.every((r) => r.status === 'passed')) return 'passed';
  if (runs.some((r) => r.status !== 'not_started')) return 'in_progress';
  return 'not_started';
}

// Whether a run's steps are the same as the script's current steps (same order and words).
const norm = (v) => String(v ?? '').trim();
function sameSteps(runSteps, planSteps) {
  return (
    runSteps.length === planSteps.length &&
    runSteps.every(
      (s, i) => norm(s.action) === norm(planSteps[i].action) && norm(s.test_data) === norm(planSteps[i].test_data) && norm(s.expected) === norm(planSteps[i].expected)
    )
  );
}

// Current steps of the given scripts: { planId: [steps in order] }.
async function planStepsById(db, planIds) {
  const ids = [...new Set(planIds.filter(Boolean))];
  if (!ids.length) return {};
  const [rows] = await db.query(
    'SELECT plan_id, position, action, test_data, expected FROM test_plan_steps WHERE plan_id IN (?) ORDER BY plan_id, position',
    [ids]
  );
  const out = Object.fromEntries(ids.map((id) => [id, []]));
  for (const r of rows) out[r.plan_id].push(r);
  return out;
}

// Deletes the evidence files (on disk) of the run steps matched by `where` (a condition on test_run_steps s).
// The rows themselves go with the steps (ON DELETE CASCADE) or are deleted by the caller.
async function removeEvidenceFiles(db, where, params) {
  const { removeFilesWhere } = require('./routes/attachments'); // required here: attachments.js loads issues.js, which loads this file
  await removeFilesWhere(db, `run_step_id IN (SELECT s.id FROM test_run_steps s WHERE ${where})`, params);
}

// Replaces a run's steps with the script's current steps; results, notes, defects and evidence are cleared.
async function replaceRunSteps(conn, runId, planSteps) {
  await removeEvidenceFiles(conn, 's.run_id = ?', [runId]);
  await conn.query('DELETE FROM test_run_steps WHERE run_id = ?', [runId]);
  for (const s of planSteps) {
    await conn.query('INSERT INTO test_run_steps (run_id, position, action, test_data, expected) VALUES (?, ?, ?, ?, ?)', [
      runId, s.position, s.action, s.test_data, s.expected,
    ]);
  }
}

// Summary of one run from its steps.
function summarize(run, own, current) {
  const count = (res) => own.filter((s) => s.result === res).length;
  const last = own.filter((s) => s.executed_at).sort((a, b) => String(b.executed_at).localeCompare(String(a.executed_at)))[0];
  return {
    ...run,
    plan_deleted: !run.plan_id,
    // The script's steps were changed after testing started on this run (runs that had not started are updated
    // automatically when the script is saved).
    outdated: !!run.plan_id && !sameSteps(own, current[run.plan_id] || []),
    steps: own,
    status: runStatus(own),
    total: own.length,
    passed: count('pass'),
    failed: count('fail'),
    blocked: count('blocked'),
    not_run: count('not_run'),
    // The step to execute next (the first one without a result), or null when all are done.
    next_step_id: own.find((s) => s.result === 'not_run')?.id ?? null,
    last_executed_at: last?.executed_at || null,
    last_executed_by_name: last?.executed_by_name || null,
  };
}

const RUN_SELECT = `
  SELECT r.id, r.issue_id, r.plan_id, r.plan_name, r.issue_set_id, its.set_name, r.created_at, r.created_by,
         u.name AS created_by_name
  FROM test_runs r
  LEFT JOIN users u ON u.id = r.created_by
  LEFT JOIN issue_test_sets its ON its.id = r.issue_set_id
  LEFT JOIN test_set_scripts ss ON ss.set_id = its.set_id AND ss.plan_id = r.plan_id`;
const RUN_ORDER = 'ORDER BY r.issue_set_id IS NOT NULL, r.issue_set_id, COALESCE(ss.position, 100000), r.id';

async function stepsOf(db, runIds) {
  if (!runIds.length) return [];
  const [steps] = await db.query(
    `SELECT s.id, s.run_id, s.position, s.action, s.test_data, s.expected, s.result, s.actual, s.comment, s.executed_at,
            s.executed_by, u.name AS executed_by_name
     FROM test_run_steps s LEFT JOIN users u ON u.id = s.executed_by
     WHERE s.run_id IN (?) ORDER BY s.run_id, s.position`,
    [runIds]
  );
  return steps;
}

// All runs of a task (scripts on their own first, then the runs of each set), with steps and status.
async function getRuns(db, issueId) {
  const [runs] = await db.query(`${RUN_SELECT} WHERE r.issue_id = ? ${RUN_ORDER}`, [issueId]);
  if (!runs.length) return [];
  const steps = await stepsOf(db, runs.map((r) => r.id));
  const current = await planStepsById(db, runs.map((r) => r.plan_id));
  return runs.map((r) => summarize(r, steps.filter((s) => s.run_id === r.id), current));
}

// One run in full: steps with their defects and evidence files.
async function getRun(db, runId) {
  const [[run]] = await db.query(`${RUN_SELECT} WHERE r.id = ?`, [runId]);
  if (!run) return null;
  const steps = await stepsOf(db, [run.id]);
  const current = await planStepsById(db, [run.plan_id]);
  const ids = steps.map((s) => s.id);
  let defects = [];
  let evidence = [];
  if (ids.length) {
    [defects] = await db.query(
      `SELECT d.run_step_id, i.id, i.type, i.number, p.project_key, i.title, st.name AS status_name,
              COALESCE(st.category, 'todo') AS status_category
       FROM test_step_defects d
       JOIN issues i ON i.id = d.issue_id
       JOIN projects p ON p.id = i.project_id
       LEFT JOIN project_stages st ON st.project_id = i.project_id AND st.stage_key = i.status
       WHERE d.run_step_id IN (?) ORDER BY d.created_at, i.number`,
      [ids]
    );
    evidence = await require('./routes/attachments').listEvidence(db, ids);
  }
  for (const s of steps) {
    s.defects = defects
      .filter((d) => d.run_step_id === s.id)
      .map(({ run_step_id, project_key, type, number, ...d }) => ({ ...d, type, key: keyOf(project_key, type, number) }));
    s.evidence = evidence.filter((a) => a.run_step_id === s.id);
  }
  return summarize(run, steps, current);
}

// The script ids of a set, in order.
async function setScriptIds(db, setId) {
  if (!setId) return [];
  const [rows] = await db.query('SELECT plan_id FROM test_set_scripts WHERE set_id = ? ORDER BY position', [setId]);
  return rows.map((r) => r.plan_id);
}

// Whether a set on a task no longer matches the set (scripts were added to or removed from the set).
async function setOutdated(db, instance, runs) {
  if (!instance.set_id) return false;
  const want = await setScriptIds(db, instance.set_id);
  const have = runs.map((r) => r.plan_id);
  return want.length !== have.length || want.some((id) => !have.includes(id));
}

// The test sets on a task, each with a summary of its runs. `runs` = getRuns() of the task.
async function getTaskSets(db, issueId, runs) {
  const [sets] = await db.query(
    `SELECT its.id, its.set_id, its.set_name, its.created_at, u.name AS created_by_name
     FROM issue_test_sets its LEFT JOIN users u ON u.id = its.created_by WHERE its.issue_id = ? ORDER BY its.id`,
    [issueId]
  );
  const out = [];
  for (const s of sets) {
    const own = runs.filter((r) => r.issue_set_id === s.id);
    out.push({ ...s, ...setSummary(own), set_deleted: !s.set_id, outdated: await setOutdated(db, s, own) });
  }
  return out;
}

function setSummary(runs) {
  return {
    status: groupStatus(runs),
    script_count: runs.length,
    scripts_passed: runs.filter((r) => r.status === 'passed').length,
    total: runs.reduce((n, r) => n + r.total, 0),
    passed: runs.reduce((n, r) => n + r.passed, 0),
    failed: runs.reduce((n, r) => n + r.failed, 0),
    blocked: runs.reduce((n, r) => n + r.blocked, 0),
  };
}

// Returns an error message when the task's tests stop it from being moved to a Done stage, else null.
async function doneBlockedByTests(db, issueId) {
  const runs = await getRuns(db, issueId);
  const open = runs.filter((r) => r.status !== 'passed');
  if (!open.length) return null;
  const r = open[0];
  const why =
    r.status === 'failed'
      ? `step ${r.steps.find((s) => s.result === 'fail').position} failed`
      : r.status === 'blocked'
        ? `step ${r.steps.find((s) => s.result === 'blocked').position} is blocked`
        : `${r.passed} of ${r.total} steps passed`;
  const more = open.length > 1 ? ` (and ${open.length - 1} more test script${open.length > 2 ? 's' : ''})` : '';
  return `All tests must pass before this task can be done: "${r.plan_name}" — ${why}${more}.`;
}

// Checks [{ action, test_data?, expected }] sent by the browser.
function validateSteps(list) {
  if (!Array.isArray(list) || !list.length) return { error: 'A test script needs at least one step' };
  if (list.length > MAX_STEPS) return { error: `A test script can have at most ${MAX_STEPS} steps` };
  const steps = [];
  for (const [i, s] of list.entries()) {
    const action = String(s?.action || '').trim();
    const expected = String(s?.expected || '').trim();
    const testData = String(s?.test_data || '').trim();
    if (!action) return { error: `Step ${i + 1}: describe the action` };
    if (!expected) return { error: `Step ${i + 1}: describe the expected result` };
    if (action.length > 4000 || expected.length > 4000 || testData.length > 4000) {
      return { error: `Step ${i + 1}: text can be at most 4000 characters` };
    }
    steps.push({ action, test_data: testData || null, expected });
  }
  return { steps };
}

const idList = (ids) => [...new Set((Array.isArray(ids) ? ids : []).map(Number).filter(Boolean))];

// Loads the scripts to attach to a task (with their steps); all must belong to the project and have steps.
async function plansToAttach(db, projectId, ids) {
  const list = idList(ids);
  if (!list.length) return { plans: [] };
  const [plans] = await db.query('SELECT id, name FROM test_plans WHERE project_id = ? AND id IN (?)', [projectId, list]);
  if (plans.length !== list.length) return { error: 'Choose test scripts of this project' };
  const steps = await planStepsById(db, list);
  for (const p of plans) {
    p.steps = steps[p.id] || [];
    if (!p.steps.length) return { error: `Test script "${p.name}" has no steps` };
  }
  return { plans };
}

// Loads the sets to attach (with their scripts and steps); all must belong to the project and hold scripts.
async function setsToAttach(db, projectId, ids) {
  const list = idList(ids);
  if (!list.length) return { sets: [] };
  const [sets] = await db.query('SELECT id, name FROM test_sets WHERE project_id = ? AND id IN (?)', [projectId, list]);
  if (sets.length !== list.length) return { error: 'Choose test sets of this project' };
  for (const s of sets) {
    const [plans] = await db.query(
      'SELECT t.id, t.name FROM test_set_scripts ss JOIN test_plans t ON t.id = ss.plan_id WHERE ss.set_id = ? ORDER BY ss.position',
      [s.id]
    );
    if (!plans.length) return { error: `Test set "${s.name}" has no test scripts` };
    const steps = await planStepsById(db, plans.map((p) => p.id));
    for (const p of plans) p.steps = steps[p.id] || [];
    const empty = plans.find((p) => !p.steps.length);
    if (empty) return { error: `Test script "${empty.name}" in set "${s.name}" has no steps` };
    s.plans = plans;
  }
  return { sets };
}

// Copies a script's steps into a new test run on the task (call inside a transaction).
async function attachPlan(conn, issueId, plan, userId, issueSetId = null) {
  const [r] = await conn.query('INSERT INTO test_runs (issue_id, plan_id, plan_name, issue_set_id, created_by) VALUES (?, ?, ?, ?, ?)', [
    issueId, plan.id, plan.name, issueSetId, userId,
  ]);
  for (const s of plan.steps) {
    await conn.query('INSERT INTO test_run_steps (run_id, position, action, test_data, expected) VALUES (?, ?, ?, ?, ?)', [
      r.insertId, s.position, s.action, s.test_data, s.expected,
    ]);
  }
  return r.insertId;
}

// Adds a set to a task: one run per script of the set (call inside a transaction).
async function attachSet(conn, issueId, set, userId) {
  const [r] = await conn.query('INSERT INTO issue_test_sets (issue_id, set_id, set_name, created_by) VALUES (?, ?, ?, ?)', [
    issueId, set.id, set.name, userId,
  ]);
  for (const plan of set.plans) await attachPlan(conn, issueId, plan, userId, r.insertId);
  return r.insertId;
}

// Makes a set on a task match the set again: runs of scripts added to the set are created, runs of scripts no longer
// in the set are removed (with their results). Runs of scripts still in the set keep their results.
async function syncTaskSet(conn, instanceId, userId) {
  const [[inst]] = await conn.query(
    'SELECT its.id, its.issue_id, its.set_id, s.name FROM issue_test_sets its LEFT JOIN test_sets s ON s.id = its.set_id WHERE its.id = ?',
    [instanceId]
  );
  if (!inst?.set_id) return;
  const want = await setScriptIds(conn, inst.set_id);
  const [runs] = await conn.query('SELECT id, plan_id FROM test_runs WHERE issue_set_id = ?', [inst.id]);
  const extra = runs.filter((r) => !want.includes(r.plan_id)).map((r) => r.id);
  if (extra.length) {
    await removeEvidenceFiles(conn, 's.run_id IN (?)', [extra]);
    await conn.query('DELETE FROM test_runs WHERE id IN (?)', [extra]);
  }
  const missing = want.filter((id) => !runs.some((r) => r.plan_id === id));
  if (missing.length) {
    const [plans] = await conn.query('SELECT id, name FROM test_plans WHERE id IN (?)', [missing]);
    const steps = await planStepsById(conn, missing);
    for (const p of plans) {
      if (steps[p.id]?.length) await attachPlan(conn, inst.issue_id, { ...p, steps: steps[p.id] }, userId, inst.id);
    }
  }
  await conn.query('UPDATE issue_test_sets SET set_name = ? WHERE id = ?', [inst.name, inst.id]);
}

module.exports = {
  RESULTS,
  keyOf,
  runStatus,
  groupStatus,
  setSummary,
  getRuns,
  getRun,
  getTaskSets,
  setOutdated,
  setScriptIds,
  doneBlockedByTests,
  validateSteps,
  plansToAttach,
  setsToAttach,
  attachPlan,
  attachSet,
  syncTaskSet,
  sameSteps,
  planStepsById,
  replaceRunSteps,
  removeEvidenceFiles,
  now: () => sqlDateTime(),
};
