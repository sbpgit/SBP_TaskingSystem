// Test scripts (a project's reusable test steps), test sets (collections of scripts) and test runs (a script attached
// to a task, on its own or through a set, executed step by step). The API keeps the first name "test-plans" for scripts.
//
// Who can do what:
//   See scripts, sets and runs             - anyone who can open the project
//   Create / edit / delete scripts & sets  - Super Admin, the client's Managers, the project's lead (canManageProjectIssues)
//   Add / remove a script or set on a task - whoever manages the task (Manager, project lead, Team Lead of its epic)
//   Execute steps, notes, defects, evidence,
//   restart a run, get updated steps       - whoever can edit the task (also its assignee and the person who created it)
const express = require('express');
const { getPool, seesProject } = require('../db');
const { canViewTeam, canManageProjectIssues, canManageIssue, canEditIssue } = require('../middleware/auth');
const T = require('../tests');
const { fetchIssue, withPerm } = require('./issues');
const { receiveFiles, saveFiles, sendStored, fileRow, removeFile, removeTableFiles } = require('./attachments');

const router = express.Router();
const NO_SCRIPTS = "Only a Super Admin, this client's Manager or the project lead can change test scripts and sets";
const NO_EDIT = 'Only the assignee, the creator, the Team Lead of this project/epic or a Manager can run these tests';
const NO_ATTACH = 'Only a Manager, or the Team Lead of this project or epic, can add or remove test scripts and sets';
const DUP_SCRIPT = 'This project already has a test script with that name';
const DUP_SET = 'This project already has a test set with that name';

// Runs fn(conn) in a transaction.
async function inTransaction(db, fn) {
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const out = await fn(conn);
    await conn.commit();
    return out;
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

async function loadProject(db, id) {
  const [[p]] = await db.query('SELECT id, team_id, lead_id, name, project_key FROM projects WHERE id = ?', [id]);
  return p || null;
}

// Checks the user may see the project; sends the error and returns null otherwise.
async function viewableProject(req, res, projectId) {
  const db = getPool();
  const project = await loadProject(db, projectId);
  if (!project) {
    res.status(404).json({ error: 'Project not found' });
    return null;
  }
  if (!canViewTeam(req.user, project.team_id) || !(await seesProject(db, req.user, project.id))) {
    res.status(403).json({ error: 'You cannot see this project' });
    return null;
  }
  return project;
}

// Tasks (with progress) that use a script or a set. `where` filters test_runs r / issue_test_sets.
const TASK_COLS = `i.id AS issue_id, i.type, i.number, p.project_key, i.title, st.name AS status_name,
  COALESCE(st.category, 'todo') AS status_category, a.name AS assignee_name, v.name AS version_name`;
const TASK_JOINS = `JOIN issues i ON i.id = x.issue_id
  JOIN projects p ON p.id = i.project_id
  LEFT JOIN project_stages st ON st.project_id = i.project_id AND st.stage_key = i.status
  LEFT JOIN users a ON a.id = i.assignee_id
  LEFT JOIN project_versions v ON v.id = i.version_id`;
const withKey = ({ project_key, number, ...r }) => ({ ...r, key: T.keyOf(project_key, r.type, number) });

// ---------- Test scripts ----------

async function scriptWithSteps(db, id) {
  const [[plan]] = await db.query(
    `SELECT t.id, t.project_id, t.name, t.description, t.origin, t.created_at, t.updated_at, u.name AS created_by_name,
            (SELECT COUNT(*) FROM test_runs r WHERE r.plan_id = t.id) AS run_count
     FROM test_plans t LEFT JOIN users u ON u.id = t.created_by WHERE t.id = ?`,
    [id]
  );
  if (!plan) return null;
  const [steps] = await db.query('SELECT id, position, action, test_data, expected FROM test_plan_steps WHERE plan_id = ? ORDER BY position', [id]);
  return { ...plan, steps, files: await scriptFiles(db, id) };
}

// Images, screenshots and documents attached to a script's description.
async function scriptFiles(db, planId) {
  const [rows] = await db.query(
    `SELECT f.id, f.original_name AS name, f.mime_type, f.size, f.created_at, f.user_id, u.name AS user_name
     FROM test_plan_files f LEFT JOIN users u ON u.id = f.user_id WHERE f.plan_id = ? ORDER BY f.id`,
    [planId]
  );
  return rows;
}

async function insertSteps(conn, planId, steps) {
  for (const [i, s] of steps.entries()) {
    await conn.query('INSERT INTO test_plan_steps (plan_id, position, action, test_data, expected) VALUES (?, ?, ?, ?, ?)', [
      planId, i + 1, s.action, s.test_data, s.expected,
    ]);
  }
}

router.get('/projects/:projectId/test-plans', async (req, res) => {
  const project = await viewableProject(req, res, req.params.projectId);
  if (!project) return;
  const [plans] = await getPool().query(
    `SELECT t.id, t.name, t.description, t.origin, t.created_at, t.updated_at, u.name AS created_by_name,
            (SELECT COUNT(*) FROM test_plan_steps s WHERE s.plan_id = t.id) AS step_count,
            (SELECT COUNT(*) FROM test_plan_files f WHERE f.plan_id = t.id) AS file_count,
            (SELECT COUNT(DISTINCT r.issue_id) FROM test_runs r WHERE r.plan_id = t.id) AS run_count,
            (SELECT COUNT(*) FROM test_set_scripts ss WHERE ss.plan_id = t.id) AS set_count
     FROM test_plans t LEFT JOIN users u ON u.id = t.created_by WHERE t.project_id = ? ORDER BY t.name`,
    [project.id]
  );
  res.json({ plans, can_manage: canManageProjectIssues(req.user, project) });
});

router.get('/test-plans/:id', async (req, res) => {
  const db = getPool();
  const plan = await scriptWithSteps(db, req.params.id);
  if (!plan) return res.status(404).json({ error: 'Test script not found' });
  const project = await viewableProject(req, res, plan.project_id);
  if (!project) return;
  const [sets] = await db.query(
    'SELECT s.id, s.name FROM test_set_scripts ss JOIN test_sets s ON s.id = ss.set_id WHERE ss.plan_id = ? ORDER BY s.name',
    [plan.id]
  );
  res.json({ ...plan, sets, used_by: await tasksUsingScript(db, plan.id), can_manage: canManageProjectIssues(req.user, project) });
});

// The tasks this script is attached to, with each run's progress.
async function tasksUsingScript(db, planId) {
  const [rows] = await db.query(
    `SELECT x.id AS run_id, ${TASK_COLS}, its.set_name FROM test_runs x ${TASK_JOINS}
     LEFT JOIN issue_test_sets its ON its.id = x.issue_set_id
     WHERE x.plan_id = ? ORDER BY i.number`,
    [planId]
  );
  if (!rows.length) return [];
  const [steps] = await db.query(
    'SELECT run_id, result, action, test_data, expected FROM test_run_steps WHERE run_id IN (?) ORDER BY run_id, position',
    [rows.map((r) => r.run_id)]
  );
  const current = (await T.planStepsById(db, [planId]))[planId] || [];
  return rows.map((r) => {
    const own = steps.filter((s) => s.run_id === r.run_id);
    return {
      ...withKey(r),
      run_status: T.runStatus(own),
      outdated: !T.sameSteps(own, current), // testing started on older steps; the task can get the new ones
      passed: own.filter((s) => s.result === 'pass').length,
      total: own.length,
    };
  });
}

function scriptInput(req, res, fallback = {}) {
  const name = String(req.body?.name ?? fallback.name ?? '').trim();
  if (!name) return res.status(400).json({ error: 'Test script name is required' }) && null;
  if (name.length > 120) return res.status(400).json({ error: 'Test script name can be at most 120 characters' }) && null;
  const checked = T.validateSteps(req.body?.steps);
  if (checked.error) return res.status(400).json({ error: checked.error }) && null;
  const description = String(req.body?.description ?? fallback.description ?? '').trim() || null;
  return { name, description, steps: checked.steps };
}

router.post('/projects/:projectId/test-plans', async (req, res) => {
  const project = await viewableProject(req, res, req.params.projectId);
  if (!project) return;
  if (!canManageProjectIssues(req.user, project)) return res.status(403).json({ error: NO_SCRIPTS });
  const input = scriptInput(req, res);
  if (!input) return;
  const db = getPool();
  let id;
  try {
    id = await inTransaction(db, async (conn) => {
      const origin = ['library', 'task', 'set'].includes(req.body?.origin) ? req.body.origin : 'library';
      const [r] = await conn.query('INSERT INTO test_plans (project_id, name, description, origin, created_by) VALUES (?, ?, ?, ?, ?)', [
        project.id, input.name, input.description, origin, req.user.id,
      ]);
      await insertSteps(conn, r.insertId, input.steps);
      return r.insertId;
    });
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: DUP_SCRIPT });
    throw err;
  }
  res.status(201).json(await scriptWithSteps(db, id));
});

// Replaces name, description and steps, then updates the tasks that use the script:
//   - a task whose run has not started (no step has a result) gets the new steps automatically;
//   - a task whose run has results keeps its steps and shows "updated steps available" (POST /test-runs/:id/refresh).
// The reply adds { refreshed, outdated }: how many runs were updated, and how many can get the new steps.
router.put('/test-plans/:id', async (req, res) => {
  const db = getPool();
  const plan = await scriptWithSteps(db, req.params.id);
  if (!plan) return res.status(404).json({ error: 'Test script not found' });
  const project = await viewableProject(req, res, plan.project_id);
  if (!project) return;
  if (!canManageProjectIssues(req.user, project)) return res.status(403).json({ error: NO_SCRIPTS });
  const input = scriptInput(req, res, plan);
  if (!input) return;

  let refreshed = 0;
  let outdated = 0;
  try {
    await inTransaction(db, async (conn) => {
      await conn.query('UPDATE test_plans SET name = ?, description = ?, updated_at = ? WHERE id = ?', [input.name, input.description, T.now(), plan.id]);
      await conn.query('DELETE FROM test_plan_steps WHERE plan_id = ?', [plan.id]);
      await insertSteps(conn, plan.id, input.steps);
      const newSteps = input.steps.map((s, i) => ({ ...s, position: i + 1 }));
      await conn.query('UPDATE test_runs SET plan_name = ? WHERE plan_id = ?', [input.name, plan.id]);
      const [runs] = await conn.query('SELECT id FROM test_runs WHERE plan_id = ?', [plan.id]);
      for (const run of runs) {
        const [steps] = await conn.query('SELECT action, test_data, expected, result FROM test_run_steps WHERE run_id = ? ORDER BY position', [run.id]);
        if (T.sameSteps(steps, newSteps)) continue;
        if (steps.every((s) => s.result === 'not_run')) {
          await T.replaceRunSteps(conn, run.id, newSteps);
          refreshed += 1;
        } else outdated += 1;
      }
    });
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: DUP_SCRIPT });
    throw err;
  }
  res.json({ ...(await scriptWithSteps(db, plan.id)), refreshed, outdated });
});

// Deleting a script keeps the runs on tasks (they hold their own copy of the steps); it leaves the sets it was in.
router.delete('/test-plans/:id', async (req, res) => {
  const db = getPool();
  const plan = await scriptWithSteps(db, req.params.id);
  if (!plan) return res.status(404).json({ error: 'Test script not found' });
  const project = await viewableProject(req, res, plan.project_id);
  if (!project) return;
  if (!canManageProjectIssues(req.user, project)) return res.status(403).json({ error: NO_SCRIPTS });
  await removeTableFiles(db, 'test_plan_files', 'plan_id = ?', [plan.id]);
  await db.query('DELETE FROM test_plans WHERE id = ?', [plan.id]);
  res.status(204).end();
});

// Description files: upload (multipart "files"), download / show, delete. Changing them needs the same rights as the script.
router.post('/test-plans/:id/files', async (req, res) => {
  const db = getPool();
  const plan = await scriptWithSteps(db, req.params.id);
  if (!plan) return res.status(404).json({ error: 'Test script not found' });
  const project = await viewableProject(req, res, plan.project_id);
  if (!project) return;
  if (!canManageProjectIssues(req.user, project)) return res.status(403).json({ error: NO_SCRIPTS });
  const files = await receiveFiles(req, res);
  if (!files) return;
  for (const f of files) {
    const row = fileRow(f);
    await db.query('INSERT INTO test_plan_files (plan_id, user_id, original_name, stored_name, mime_type, size) VALUES (?, ?, ?, ?, ?, ?)', [
      plan.id, req.user.id, row.original_name, row.stored_name, row.mime_type, row.size,
    ]);
  }
  res.status(201).json(await scriptFiles(db, plan.id));
});

async function planFile(req, res) {
  const db = getPool();
  const [[f]] = await db.query(
    'SELECT f.id, f.plan_id, f.original_name, f.stored_name, f.mime_type, t.project_id FROM test_plan_files f JOIN test_plans t ON t.id = f.plan_id WHERE f.id = ?',
    [req.params.id]
  );
  if (!f) return res.status(404).json({ error: 'File not found' }) && null;
  const project = await viewableProject(req, res, f.project_id);
  return project ? { f, project } : null;
}

router.get('/test-plan-files/:id/file', async (req, res) => {
  const found = await planFile(req, res);
  if (found) sendStored(req, res, found.f);
});

router.delete('/test-plan-files/:id', async (req, res) => {
  const found = await planFile(req, res);
  if (!found) return;
  if (!canManageProjectIssues(req.user, found.project)) return res.status(403).json({ error: NO_SCRIPTS });
  await getPool().query('DELETE FROM test_plan_files WHERE id = ?', [found.f.id]);
  await removeFile(found.f.stored_name);
  res.json(await scriptFiles(getPool(), found.f.plan_id));
});

// ---------- Test sets ----------

async function setWithScripts(db, id) {
  const [[set]] = await db.query(
    `SELECT s.id, s.project_id, s.name, s.description, s.created_at, s.updated_at, u.name AS created_by_name
     FROM test_sets s LEFT JOIN users u ON u.id = s.created_by WHERE s.id = ?`,
    [id]
  );
  if (!set) return null;
  const [scripts] = await db.query(
    `SELECT t.id, t.name, t.description, (SELECT COUNT(*) FROM test_plan_steps x WHERE x.plan_id = t.id) AS step_count
     FROM test_set_scripts ss JOIN test_plans t ON t.id = ss.plan_id WHERE ss.set_id = ? ORDER BY ss.position`,
    [id]
  );
  return { ...set, scripts };
}

// The tasks this set is on, with the progress of its scripts there.
async function tasksUsingSet(db, setId) {
  const [rows] = await db.query(
    `SELECT x.id AS task_set_id, ${TASK_COLS} FROM issue_test_sets x ${TASK_JOINS} WHERE x.set_id = ? ORDER BY i.number`,
    [setId]
  );
  const out = [];
  for (const r of rows) {
    const runs = (await T.getRuns(db, r.issue_id)).filter((x) => x.issue_set_id === r.task_set_id);
    out.push({ ...withKey(r), ...T.setSummary(runs), outdated: await T.setOutdated(db, { set_id: setId }, runs) });
  }
  return out;
}

router.get('/projects/:projectId/test-sets', async (req, res) => {
  const project = await viewableProject(req, res, req.params.projectId);
  if (!project) return;
  const [sets] = await getPool().query(
    `SELECT s.id, s.name, s.description, s.created_at, s.updated_at, u.name AS created_by_name,
            (SELECT COUNT(*) FROM test_set_scripts ss WHERE ss.set_id = s.id) AS script_count,
            (SELECT COUNT(*) FROM test_set_scripts ss JOIN test_plan_steps x ON x.plan_id = ss.plan_id WHERE ss.set_id = s.id) AS step_count,
            (SELECT COUNT(*) FROM issue_test_sets its WHERE its.set_id = s.id) AS task_count
     FROM test_sets s LEFT JOIN users u ON u.id = s.created_by WHERE s.project_id = ? ORDER BY s.name`,
    [project.id]
  );
  res.json({ sets, can_manage: canManageProjectIssues(req.user, project) });
});

router.get('/test-sets/:id', async (req, res) => {
  const db = getPool();
  const set = await setWithScripts(db, req.params.id);
  if (!set) return res.status(404).json({ error: 'Test set not found' });
  const project = await viewableProject(req, res, set.project_id);
  if (!project) return;
  res.json({ ...set, used_by: await tasksUsingSet(db, set.id), can_manage: canManageProjectIssues(req.user, project) });
});

async function setInput(req, res, projectId, fallback = {}) {
  const name = String(req.body?.name ?? fallback.name ?? '').trim();
  if (!name) return res.status(400).json({ error: 'Test set name is required' }) && null;
  if (name.length > 120) return res.status(400).json({ error: 'Test set name can be at most 120 characters' }) && null;
  const ids = (Array.isArray(req.body?.script_ids) ? req.body.script_ids : []).map(Number).filter(Boolean);
  if (!ids.length) return res.status(400).json({ error: 'Choose at least one test script for the set' }) && null;
  if (new Set(ids).size !== ids.length) return res.status(400).json({ error: 'A test script can be in a set only once' }) && null;
  const [found] = await getPool().query('SELECT id FROM test_plans WHERE project_id = ? AND id IN (?)', [projectId, ids]);
  if (found.length !== ids.length) return res.status(400).json({ error: 'Choose test scripts of this project' }) && null;
  const description = String(req.body?.description ?? fallback.description ?? '').trim() || null;
  return { name, description, ids };
}

async function setScripts(conn, setId, ids) {
  await conn.query('DELETE FROM test_set_scripts WHERE set_id = ?', [setId]);
  for (const [i, id] of ids.entries()) {
    await conn.query('INSERT INTO test_set_scripts (set_id, plan_id, position) VALUES (?, ?, ?)', [setId, id, i + 1]);
  }
}

router.post('/projects/:projectId/test-sets', async (req, res) => {
  const project = await viewableProject(req, res, req.params.projectId);
  if (!project) return;
  if (!canManageProjectIssues(req.user, project)) return res.status(403).json({ error: NO_SCRIPTS });
  const input = await setInput(req, res, project.id);
  if (!input) return;
  const db = getPool();
  let id;
  try {
    id = await inTransaction(db, async (conn) => {
      const [r] = await conn.query('INSERT INTO test_sets (project_id, name, description, created_by) VALUES (?, ?, ?, ?)', [
        project.id, input.name, input.description, req.user.id,
      ]);
      await setScripts(conn, r.insertId, input.ids);
      return r.insertId;
    });
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: DUP_SET });
    throw err;
  }
  res.status(201).json(await setWithScripts(db, id));
});

// Saves the set, then updates the tasks that have it: a task where none of the set's scripts has started gets the new
// list of scripts automatically; a task where testing started shows "Get updated scripts".
router.put('/test-sets/:id', async (req, res) => {
  const db = getPool();
  const set = await setWithScripts(db, req.params.id);
  if (!set) return res.status(404).json({ error: 'Test set not found' });
  const project = await viewableProject(req, res, set.project_id);
  if (!project) return;
  if (!canManageProjectIssues(req.user, project)) return res.status(403).json({ error: NO_SCRIPTS });
  const input = await setInput(req, res, project.id, set);
  if (!input) return;
  let refreshed = 0;
  let outdated = 0;
  try {
    await inTransaction(db, async (conn) => {
      await conn.query('UPDATE test_sets SET name = ?, description = ?, updated_at = ? WHERE id = ?', [input.name, input.description, T.now(), set.id]);
      await setScripts(conn, set.id, input.ids);
      await conn.query('UPDATE issue_test_sets SET set_name = ? WHERE set_id = ?', [input.name, set.id]);
      const [instances] = await conn.query('SELECT id, set_id FROM issue_test_sets WHERE set_id = ?', [set.id]);
      for (const inst of instances) {
        const [runs] = await conn.query('SELECT id, plan_id FROM test_runs WHERE issue_set_id = ?', [inst.id]);
        if (!(await T.setOutdated(conn, inst, runs))) continue;
        const [[{ started }]] = await conn.query(
          "SELECT COUNT(*) AS started FROM test_run_steps s JOIN test_runs r ON r.id = s.run_id WHERE r.issue_set_id = ? AND s.result <> 'not_run'",
          [inst.id]
        );
        if (started) outdated += 1;
        else {
          await T.syncTaskSet(conn, inst.id, req.user.id);
          refreshed += 1;
        }
      }
    });
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: DUP_SET });
    throw err;
  }
  res.json({ ...(await setWithScripts(db, set.id)), refreshed, outdated });
});

// Deleting a set keeps its runs on the tasks.
router.delete('/test-sets/:id', async (req, res) => {
  const db = getPool();
  const set = await setWithScripts(db, req.params.id);
  if (!set) return res.status(404).json({ error: 'Test set not found' });
  const project = await viewableProject(req, res, set.project_id);
  if (!project) return;
  if (!canManageProjectIssues(req.user, project)) return res.status(403).json({ error: NO_SCRIPTS });
  await db.query('DELETE FROM test_sets WHERE id = ?', [set.id]);
  res.status(204).end();
});

// ---------- Scripts and sets on a task ----------

// The Tests section of a task: its runs, its sets and the task itself.
async function taskTests(db, user, issueId) {
  const test_runs = await T.getRuns(db, issueId);
  const test_sets = await T.getTaskSets(db, issueId, test_runs);
  return { test_runs, test_sets, issue: withPerm(user)(await fetchIssue(db, issueId)) };
}

async function viewableIssue(req, res, id) {
  const issue = await fetchIssue(getPool(), id);
  if (!issue) {
    res.status(404).json({ error: 'Task not found' });
    return null;
  }
  if (!canViewTeam(req.user, issue.project_team_id)) {
    res.status(403).json({ error: 'This task belongs to another client' });
    return null;
  }
  return issue;
}

router.get('/issues/:id/tests', async (req, res) => {
  const issue = await viewableIssue(req, res, req.params.id);
  if (!issue) return;
  res.json(await taskTests(getPool(), req.user, issue.id));
});

// Add scripts on their own: copies each script's current steps into a new run on the task.
// Body: { plan_id } or { plan_ids: [...] }. A script already on the task (on its own) is not added twice.
router.post('/issues/:id/test-runs', async (req, res) => {
  const db = getPool();
  const issue = await viewableIssue(req, res, req.params.id);
  if (!issue) return;
  if (!canManageIssue(req.user, issue)) return res.status(403).json({ error: NO_ATTACH });
  const ids = Array.isArray(req.body?.plan_ids) ? req.body.plan_ids : [req.body?.plan_id];
  const found = await T.plansToAttach(db, issue.project_id, ids);
  if (found.error || !found.plans.length) return res.status(400).json({ error: found.error || 'Choose a test script of this project' });
  const [onTask] = await db.query('SELECT plan_id FROM test_runs WHERE issue_id = ? AND issue_set_id IS NULL', [issue.id]);
  const dup = found.plans.find((p) => onTask.some((r) => r.plan_id === p.id));
  if (dup) return res.status(409).json({ error: `"${dup.name}" is already on this task` });
  await inTransaction(db, async (conn) => {
    for (const plan of found.plans) await T.attachPlan(conn, issue.id, plan, req.user.id);
  });
  res.status(201).json(await taskTests(db, req.user, issue.id));
});

// Add a set: one run per script of the set.
router.post('/issues/:id/test-sets', async (req, res) => {
  const db = getPool();
  const issue = await viewableIssue(req, res, req.params.id);
  if (!issue) return;
  if (!canManageIssue(req.user, issue)) return res.status(403).json({ error: NO_ATTACH });
  const found = await T.setsToAttach(db, issue.project_id, [req.body?.set_id]);
  if (found.error || !found.sets.length) return res.status(400).json({ error: found.error || 'Choose a test set of this project' });
  const set = found.sets[0];
  const [[dup]] = await db.query('SELECT id FROM issue_test_sets WHERE issue_id = ? AND set_id = ?', [issue.id, set.id]);
  if (dup) return res.status(409).json({ error: `"${set.name}" is already on this task` });
  await inTransaction(db, (conn) => T.attachSet(conn, issue.id, set, req.user.id));
  res.status(201).json(await taskTests(db, req.user, issue.id));
});

async function loadTaskSet(db, id) {
  const [[inst]] = await db.query('SELECT id, issue_id, set_id, set_name FROM issue_test_sets WHERE id = ?', [id]);
  if (!inst) return null;
  return { inst, issue: await fetchIssue(db, inst.issue_id) };
}

// A set on a task: its runs (summaries) for the set's detail page.
async function taskSetDetail(db, user, instId) {
  const { inst, issue } = await loadTaskSet(db, instId);
  const runs = (await T.getRuns(db, inst.issue_id)).filter((r) => r.issue_set_id === inst.id);
  const [[meta]] = await db.query(
    `SELECT its.created_at, u.name AS created_by_name, s.description FROM issue_test_sets its
     LEFT JOIN users u ON u.id = its.created_by LEFT JOIN test_sets s ON s.id = its.set_id WHERE its.id = ?`,
    [inst.id]
  );
  return {
    ...inst,
    ...meta,
    ...T.setSummary(runs),
    set_deleted: !inst.set_id,
    outdated: await T.setOutdated(db, inst, runs),
    runs: runs.map(({ steps, ...r }) => r),
    issue: withPerm(user)(issue),
  };
}

router.get('/task-test-sets/:id', async (req, res) => {
  const db = getPool();
  const found = await loadTaskSet(db, req.params.id);
  if (!found) return res.status(404).json({ error: 'This test set is not on the task any more' });
  if (!canViewTeam(req.user, found.issue.project_team_id)) return res.status(403).json({ error: 'This task belongs to another client' });
  res.json(await taskSetDetail(db, req.user, found.inst.id));
});

// Get the set's current list of scripts: new scripts are added; runs of scripts no longer in the set are removed.
router.post('/task-test-sets/:id/refresh', async (req, res) => {
  const db = getPool();
  const found = await loadTaskSet(db, req.params.id);
  if (!found) return res.status(404).json({ error: 'This test set is not on the task any more' });
  if (!canEditIssue(req.user, found.issue)) return res.status(403).json({ error: NO_EDIT });
  if (!found.inst.set_id) return res.status(400).json({ error: 'The test set was deleted, so there is nothing newer' });
  await inTransaction(db, (conn) => T.syncTaskSet(conn, found.inst.id, req.user.id));
  res.json(await taskSetDetail(db, req.user, found.inst.id));
});

router.delete('/task-test-sets/:id', async (req, res) => {
  const db = getPool();
  const found = await loadTaskSet(db, req.params.id);
  if (!found) return res.status(404).json({ error: 'This test set is not on the task any more' });
  if (!canManageIssue(req.user, found.issue)) return res.status(403).json({ error: NO_ATTACH });
  await inTransaction(db, async (conn) => {
    await T.removeEvidenceFiles(conn, 's.run_id IN (SELECT id FROM test_runs WHERE issue_set_id = ?)', [found.inst.id]);
    await conn.query('DELETE FROM test_runs WHERE issue_set_id = ?', [found.inst.id]);
    await conn.query('DELETE FROM issue_test_sets WHERE id = ?', [found.inst.id]);
  });
  res.json(await taskTests(db, req.user, found.issue.id));
});

// ---------- One test run (a script on a task) ----------

async function loadRun(db, runId) {
  const [[run]] = await db.query('SELECT id, issue_id, plan_id, plan_name, issue_set_id FROM test_runs WHERE id = ?', [runId]);
  if (!run) return null;
  return { run, issue: await fetchIssue(db, run.issue_id) };
}

// Loads the run and checks the user may see it (and, with `need`, edit/manage it). Sends the error and returns null.
async function runFor(req, res, need) {
  const found = await loadRun(getPool(), req.params.id);
  if (!found) return res.status(404).json({ error: 'Test run not found' }) && null;
  if (!canViewTeam(req.user, found.issue.project_team_id)) return res.status(403).json({ error: 'This task belongs to another client' }) && null;
  if (need === 'edit' && !canEditIssue(req.user, found.issue)) return res.status(403).json({ error: NO_EDIT }) && null;
  if (need === 'manage' && !canManageIssue(req.user, found.issue)) return res.status(403).json({ error: NO_ATTACH }) && null;
  return found;
}

async function runDetail(db, user, runId) {
  const run = await T.getRun(db, runId);
  let script = null;
  if (run.plan_id) {
    const [[p]] = await db.query('SELECT description, updated_at FROM test_plans WHERE id = ?', [run.plan_id]);
    script = { ...p, files: await scriptFiles(db, run.plan_id) };
  }
  return { ...run, script, issue: withPerm(user)(await fetchIssue(db, run.issue_id)) };
}

async function stepOf(db, runId, stepId) {
  const [[step]] = await db.query('SELECT id, position, result FROM test_run_steps WHERE id = ? AND run_id = ?', [stepId, runId]);
  return step || null;
}

router.get('/test-runs/:id', async (req, res) => {
  const found = await runFor(req, res);
  if (!found) return;
  res.json(await runDetail(getPool(), req.user, found.run.id));
});

// Remove a script that was added on its own (a script that came with a set is removed with the set).
router.delete('/test-runs/:id', async (req, res) => {
  const db = getPool();
  const found = await runFor(req, res, 'manage');
  if (!found) return;
  if (found.run.issue_set_id) {
    return res.status(400).json({ error: 'This test script came with a test set. Remove the set from the task instead.' });
  }
  await inTransaction(db, async (conn) => {
    await T.removeEvidenceFiles(conn, 's.run_id = ?', [found.run.id]);
    await conn.query('DELETE FROM test_runs WHERE id = ?', [found.run.id]);
  });
  res.json(await taskTests(db, req.user, found.issue.id));
});

// Record a step's result, actual result and/or comment.
// Steps run in order: a step can be marked only when every earlier step has a result.
// Setting a step back to not_run is allowed only for the last executed step (an undo).
router.patch('/test-runs/:id/steps/:stepId', async (req, res) => {
  const db = getPool();
  const found = await runFor(req, res, 'edit');
  if (!found) return;
  const result = req.body?.result;
  if (result !== undefined && !T.RESULTS.includes(result)) return res.status(400).json({ error: 'Invalid result' });
  const [steps] = await db.query('SELECT id, position, result FROM test_run_steps WHERE run_id = ? ORDER BY position', [found.run.id]);
  const step = steps.find((s) => s.id === Number(req.params.stepId));
  if (!step) return res.status(404).json({ error: 'Step not found' });
  if (result !== undefined) {
    const earlier = steps.filter((s) => s.position < step.position);
    const later = steps.filter((s) => s.position > step.position);
    if (result !== 'not_run' && earlier.some((s) => s.result === 'not_run')) {
      return res.status(400).json({ error: `Run the steps in order: finish step ${earlier.find((s) => s.result === 'not_run').position} first` });
    }
    if (result === 'not_run' && later.some((s) => s.result !== 'not_run')) {
      return res.status(400).json({ error: 'Only the last executed step can be cleared' });
    }
  }
  const text = (k) => (req.body?.[k] === undefined ? undefined : String(req.body[k] || '').trim().slice(0, 4000) || null);
  const fields = [];
  const values = [];
  if (result !== undefined) {
    fields.push('result = ?', 'executed_by = ?', 'executed_at = ?');
    values.push(result, result === 'not_run' ? null : req.user.id, result === 'not_run' ? null : T.now());
  }
  for (const k of ['actual', 'comment']) {
    if (text(k) !== undefined) {
      fields.push(`${k} = ?`);
      values.push(text(k));
    }
  }
  if (fields.length) await db.query(`UPDATE test_run_steps SET ${fields.join(', ')} WHERE id = ?`, [...values, step.id]);
  res.json(await runDetail(db, req.user, found.run.id));
});

// Evidence: files (screenshots, logs, documents) on a step. Deleted with DELETE /attachments/:id.
router.post('/test-runs/:id/steps/:stepId/evidence', async (req, res) => {
  const db = getPool();
  const found = await runFor(req, res, 'edit');
  if (!found) return;
  const step = await stepOf(db, found.run.id, req.params.stepId);
  if (!step) return res.status(404).json({ error: 'Step not found' });
  const files = await receiveFiles(req, res);
  if (!files) return;
  await saveFiles(db, found.issue.id, req.user.id, files, step.id);
  res.status(201).json(await runDetail(db, req.user, found.run.id));
});

// Defects: link a bug (or any task of the project except an epic) to a step.
router.post('/test-runs/:id/steps/:stepId/defects', async (req, res) => {
  const db = getPool();
  const found = await runFor(req, res, 'edit');
  if (!found) return;
  const step = await stepOf(db, found.run.id, req.params.stepId);
  if (!step) return res.status(404).json({ error: 'Step not found' });
  const bug = await fetchIssue(db, req.body?.issue_id);
  if (!bug || bug.project_id !== found.issue.project_id) return res.status(400).json({ error: 'Choose a task of this project' });
  if (bug.type === 'epic') return res.status(400).json({ error: 'An epic cannot be a defect' });
  if (bug.id === found.issue.id) return res.status(400).json({ error: 'A task cannot be a defect of its own test' });
  await db.query('INSERT IGNORE INTO test_step_defects (run_step_id, issue_id, created_by) VALUES (?, ?, ?)', [step.id, bug.id, req.user.id]);
  res.status(201).json(await runDetail(db, req.user, found.run.id));
});

router.delete('/test-runs/:id/steps/:stepId/defects/:issueId', async (req, res) => {
  const db = getPool();
  const found = await runFor(req, res, 'edit');
  if (!found) return;
  const step = await stepOf(db, found.run.id, req.params.stepId);
  if (!step) return res.status(404).json({ error: 'Step not found' });
  await db.query('DELETE FROM test_step_defects WHERE run_step_id = ? AND issue_id = ?', [step.id, req.params.issueId]);
  res.json(await runDetail(db, req.user, found.run.id));
});

// Start the run again (e.g. after a fix): clears every result, actual result, comment and evidence file.
// Linked defects are unlinked (the bugs themselves stay).
router.post('/test-runs/:id/restart', async (req, res) => {
  const db = getPool();
  const found = await runFor(req, res, 'edit');
  if (!found) return;
  await inTransaction(db, async (conn) => {
    await T.removeEvidenceFiles(conn, 's.run_id = ?', [found.run.id]);
    await conn.query('DELETE FROM attachments WHERE run_step_id IN (SELECT id FROM test_run_steps WHERE run_id = ?)', [found.run.id]);
    await conn.query('DELETE FROM test_step_defects WHERE run_step_id IN (SELECT id FROM test_run_steps WHERE run_id = ?)', [found.run.id]);
    await conn.query(
      "UPDATE test_run_steps SET result = 'not_run', actual = NULL, comment = NULL, executed_by = NULL, executed_at = NULL WHERE run_id = ?",
      [found.run.id]
    );
  });
  res.json(await runDetail(db, req.user, found.run.id));
});

// A run that already has results: replace its steps with the script's current steps. Everything recorded is cleared.
router.post('/test-runs/:id/refresh', async (req, res) => {
  const db = getPool();
  const found = await runFor(req, res, 'edit');
  if (!found) return;
  if (!found.run.plan_id) return res.status(400).json({ error: 'The test script was deleted, so there are no newer steps' });
  const current = (await T.planStepsById(db, [found.run.plan_id]))[found.run.plan_id];
  if (!current.length) return res.status(400).json({ error: 'The test script has no steps' });
  await inTransaction(db, (conn) => T.replaceRunSteps(conn, found.run.id, current));
  res.json(await runDetail(db, req.user, found.run.id));
});

module.exports = router;
