const express = require('express');
const { getPool, isTeamMember, seesProject } = require('../db');
const { isDone, isActive, getStages, firstStage, STATUS, NEW_TASK_STATUSES, workflowFor, resolveMove } = require('../stages');
const { getVersions, currentVersion, findVersion, dueDateError, epicDueDate } = require('../versions');
const { getRuns, getTaskSets, doneBlockedByTests, plansToAttach, attachPlan, setsToAttach, attachSet } = require('../tests');
const {
  isSuperAdmin,
  canViewTeam,
  canManageProject,
  canManageProjectIssues,
  canManageIssue,
  canCreateIssue,
  typeAllowedFor,
  canEditIssue,
  projectOf,
} = require('../middleware/auth');

const router = express.Router();

// can_edit: change content/status. can_manage: assign, delete, manage epic children.
// can_change_structure: turn tasks into epics or back. can_moderate: delete any comment.
// can_create_child: (epics) create a task, bug or story inside this epic.
const withPerm = (user) => (issue) =>
  issue && {
    ...issue,
    substatus_name: STATUS[issue.substatus]?.name || issue.status_name, // the status inside the stage
    can_edit: canEditIssue(user, issue),
    can_manage: canManageIssue(user, issue),
    can_change_structure: canManageProjectIssues(user, projectOf(issue)),
    can_moderate: canManageProject(user, projectOf(issue)),
    can_create_child: issue.type === 'epic' && canCreateIssue(user, projectOf(issue), 'task'),
    can_move_version: canManageProject(user, projectOf(issue)), // Super Admin / client Manager
  };
const NO_ACCESS = 'This task belongs to another client';
const NO_EDIT = 'Only the assignee, the creator, the Team Lead of this project/epic or a Manager can edit this task';
const NO_MANAGE = 'Only a Manager, or the Team Lead of this project or epic, can do this';
const BAD_STAGE = 'That stage does not exist in this project';

const TYPES = ['task', 'bug', 'story', 'epic'];
const PRIORITIES = ['lowest', 'low', 'medium', 'high', 'highest'];

// Task IDs show the type: <PROJECT>-<letter><number>, e.g. VCPWEB-E1 (epic), VCPWEB-S2 (story), VCPWEB-T3 (task),
// VCPWEB-B4 (bug). One number sequence per project keeps the number unique; the letter follows the current type.
const typeLetter = (alias) => `CASE ${alias}.type WHEN 'epic' THEN 'E' WHEN 'story' THEN 'S' WHEN 'bug' THEN 'B' ELSE 'T' END`;
const issueKey = (alias) => `CONCAT(p.project_key, '-', ${typeLetter(alias)}, ${alias}.number)`;

const ISSUE_SELECT = `
  SELECT i.id, i.project_id, p.name AS project_name, p.team_id AS project_team_id, p.lead_id AS project_lead_id,
         i.number, ${issueKey('i')} AS \`key\`,
         i.title, i.description, i.type, i.status, i.substatus, i.substatus_before, st.name AS status_name, st.category AS status_category,
         st.position AS status_position, i.priority, i.position, i.due_date,
         i.assignee_id, a.name AS assignee_name,
         i.reporter_id, r.name AS reporter_name,
         i.created_at, i.updated_at, i.version_id, v.name AS version_name,
         (SELECT COUNT(*) FROM comments c WHERE c.issue_id = i.id) AS comment_count,
         (SELECT COUNT(*) FROM attachments att WHERE att.issue_id = i.id AND att.run_step_id IS NULL) AS attachment_count,
         (SELECT COUNT(*) FROM test_run_steps ts JOIN test_runs tr ON tr.id = ts.run_id WHERE tr.issue_id = i.id) AS test_steps,
         (SELECT COUNT(*) FROM test_run_steps ts JOIN test_runs tr ON tr.id = ts.run_id
            WHERE tr.issue_id = i.id AND ts.result = 'pass') AS test_passed,
         (SELECT COUNT(*) FROM test_run_steps ts JOIN test_runs tr ON tr.id = ts.run_id
            WHERE tr.issue_id = i.id AND ts.result IN ('fail', 'blocked')) AS test_problems,
         i.epic_id, ${issueKey('e')} AS epic_key, e.title AS epic_title, e.assignee_id AS epic_assignee_id,
         (SELECT COUNT(*) FROM issues ch WHERE ch.epic_id = i.id) AS child_count,
         (SELECT COUNT(*) FROM issues ch WHERE ch.epic_id = i.id AND ${isDone('ch')}) AS child_done,
         (SELECT COUNT(*) FROM issues ch WHERE ch.epic_id = i.id AND ${isActive('ch')}) AS child_active
  FROM issues i
  JOIN projects p ON p.id = i.project_id
  LEFT JOIN project_stages st ON st.project_id = i.project_id AND st.stage_key = i.status
  LEFT JOIN issues e ON e.id = i.epic_id
  LEFT JOIN project_versions v ON v.id = i.version_id
  LEFT JOIN users a ON a.id = i.assignee_id
  LEFT JOIN users r ON r.id = i.reporter_id`;

async function fetchIssue(db, id) {
  const [rows] = await db.query(`${ISSUE_SELECT} WHERE i.id = ?`, [id]);
  return rows[0] || null;
}

async function fetchProject(db, id) {
  const [rows] = await db.query('SELECT id, team_id, lead_id FROM projects WHERE id = ?', [id]);
  return rows[0] || null;
}

function validate(body, { partial }) {
  const errors = [];
  if (!partial || body.title !== undefined) {
    if (!String(body.title || '').trim()) errors.push('Title is required');
  }
  if (body.type !== undefined && !TYPES.includes(body.type)) errors.push('Invalid type');
  if (body.priority !== undefined && !PRIORITIES.includes(body.priority)) errors.push('Invalid priority');
  if (body.due_date && !/^\d{4}-\d{2}-\d{2}$/.test(body.due_date)) errors.push('Invalid due date');
  return errors;
}

// Returns an error message if `epicId` cannot be used as the epic of an issue in `projectId`.
// With `versionId`, the epic must also be in that version (an epic and its tasks always share a version).
async function checkEpic(db, epicId, projectId, selfId, versionId) {
  if (!epicId) return null;
  if (selfId && Number(epicId) === Number(selfId)) return 'A task cannot be its own epic';
  const [rows] = await db.query(
    'SELECT i.type, i.project_id, i.version_id, v.name AS version_name FROM issues i LEFT JOIN project_versions v ON v.id = i.version_id WHERE i.id = ?',
    [epicId]
  );
  if (!rows.length) return 'Epic not found';
  if (rows[0].type !== 'epic') return 'The selected task is not an epic';
  if (Number(rows[0].project_id) !== Number(projectId)) return 'The epic must be in the same project';
  if (versionId && Number(rows[0].version_id) !== Number(versionId)) {
    return `That epic is in version "${rows[0].version_name}". Choose an epic of this task's version, or move the task first.`;
  }
  return null;
}

// A task with test runs can enter a Done stage only when all their steps have passed.
async function testsBlockMove(db, issue, status) {
  if (!status || status === issue.status) return null;
  const [[stage]] = await db.query('SELECT category FROM project_stages WHERE project_id = ? AND stage_key = ?', [
    issue.project_id,
    status,
  ]);
  if (stage?.category !== 'done') return null;
  return doneBlockedByTests(db, issue.id);
}

async function epicVersion(db, epicId) {
  const [[row]] = await db.query('SELECT version_id FROM issues WHERE id = ?', [epicId]);
  return row?.version_id ?? null;
}

// Work can only be assigned to active members of the project's client.
async function checkAssignee(db, assigneeId, teamId) {
  if (!assigneeId) return null;
  const [rows] = await db.query('SELECT status FROM users WHERE id = ?', [assigneeId]);
  if (!rows.length) return 'Assignee not found';
  if (rows[0].status !== 'active') return 'Assignee must be an active employee';
  if (!(await isTeamMember(db, assigneeId, teamId))) return "Assignee must belong to the project's client";
  return null;
}

// List issues of a project, with optional filters.
router.get('/projects/:projectId/issues', async (req, res) => {
  const db = getPool();
  const project = await fetchProject(db, req.params.projectId);
  if (!project) return res.status(404).json({ error: 'Project not found' });
  if (!canViewTeam(req.user, project.team_id)) return res.status(403).json({ error: 'This project belongs to another client' });
  if (!(await seesProject(db, req.user, project.id))) return res.status(403).json({ error: 'You have no tasks in this project' });

  const { search, status, type, priority, assignee, epic, version } = req.query;
  const where = ['i.project_id = ?'];
  const values = [project.id];
  if (version) { where.push('i.version_id = ?'); values.push(version); }

  if (search) {
    // Also finds a task by ID: VCPWEB-T12 or T12, or by the old style VCPWEB-12.
    const q = String(search).trim().toUpperCase();
    where.push(
      `(i.title LIKE ? OR i.description LIKE ? OR ${issueKey('i')} = ? OR CONCAT(${typeLetter('i')}, i.number) = ?
        OR CONCAT(p.project_key, '-', i.number) = ?)`
    );
    values.push(`%${search}%`, `%${search}%`, q, q, q);
  }
  if (status) { where.push('i.status = ?'); values.push(status); }
  if (type) { where.push('i.type = ?'); values.push(type); }
  if (priority) { where.push('i.priority = ?'); values.push(priority); }
  if (assignee === 'unassigned') where.push('i.assignee_id IS NULL');
  else if (assignee === 'me') { where.push('i.assignee_id = ?'); values.push(req.user.id); }
  else if (assignee) { where.push('i.assignee_id = ?'); values.push(assignee); }
  if (epic === 'none') where.push("i.epic_id IS NULL AND i.type <> 'epic'");
  else if (epic) { where.push('i.epic_id = ?'); values.push(epic); }

  const [rows] = await db.query(
    `${ISSUE_SELECT} WHERE ${where.join(' AND ')} ORDER BY i.position ASC, i.id DESC`,
    values
  );
  res.json(rows.map(withPerm(req.user)));
});

// Open tasks assigned to the current user (in projects of their own clients).
router.get('/issues/mine', async (req, res) => {
  if (!isSuperAdmin(req.user) && !req.user.team_ids.length) return res.json([]);
  const teamFilter = isSuperAdmin(req.user) ? '' : 'AND p.team_id IN (?)';
  const [rows] = await getPool().query(
    `${ISSUE_SELECT} WHERE i.assignee_id = ? AND NOT ${isDone('i')} ${teamFilter}
     ORDER BY FIELD(i.priority,'highest','high','medium','low','lowest'), i.updated_at DESC`,
    isSuperAdmin(req.user) ? [req.user.id] : [req.user.id, req.user.team_ids]
  );
  res.json(rows.map(withPerm(req.user)));
});

// Managers and the project's Team Lead create anything, including epics. Everyone else in the client creates
// tasks, bugs and stories (inside any epic of the project); they can assign them only to themselves, unless
// they lead the chosen epic.
router.post('/projects/:projectId/issues', async (req, res) => {
  const body = req.body || {};
  const errors = validate(body, { partial: false });
  if (errors.length) return res.status(400).json({ error: errors.join(', ') });

  const db = getPool();
  const project = await fetchProject(db, req.params.projectId);
  if (!project) return res.status(404).json({ error: 'Project not found' });
  if (!canViewTeam(req.user, project.team_id)) return res.status(403).json({ error: 'This project belongs to another client' });
  if (!(await seesProject(db, req.user, project.id))) return res.status(403).json({ error: 'You have no tasks in this project' });

  const epicId = body.type === 'epic' ? null : body.epic_id || null;
  const epicError = await checkEpic(db, epicId, project.id);
  if (epicError) return res.status(400).json({ error: epicError });

  const newType = body.type || 'task';
  if (!canCreateIssue(req.user, project, newType)) {
    const error =
      newType !== 'epic' && req.user.role === 'member'
        ? 'Team Members can create only tasks and bugs'
        : 'Only a Manager or the project lead can create epics';
    return res.status(403).json({ error });
  }
  let assigns = canManageProjectIssues(req.user, project);
  if (!assigns && epicId) assigns = canManageIssue(req.user, await fetchIssue(db, epicId));
  if (!assigns && body.assignee_id && Number(body.assignee_id) !== req.user.id) {
    return res.status(403).json({ error: 'You can assign a new task only to yourself. A Manager or Team Lead can reassign it.' });
  }

  const assigneeError = await checkAssignee(db, body.assignee_id, project.team_id);
  if (assigneeError) return res.status(400).json({ error: assigneeError });
  const status = await firstStage(db, project.id); // new tasks always start in To Do (status Backlog, or Ready)
  if (!status) return res.status(400).json({ error: BAD_STAGE });
  if (body.status !== undefined && body.status !== null && body.status !== '' && body.status !== status) {
    return res.status(400).json({ error: 'New tasks start in To Do. Create the task, then move it with the workflow.', code: 'NO_TRANSITION' });
  }
  const substatus = body.substatus ? String(body.substatus) : NEW_TASK_STATUSES[0];
  if (!NEW_TASK_STATUSES.includes(substatus)) {
    return res.status(400).json({ error: 'A new task starts as Backlog or Ready', code: 'NO_TRANSITION' });
  }

  // Version: a task in an epic goes into the epic's version; otherwise the chosen one, else the current one.
  let versionId;
  if (epicId) versionId = await epicVersion(db, epicId);
  else if (body.version_id) {
    if (!(await findVersion(db, project.id, body.version_id))) return res.status(400).json({ error: 'That version does not exist in this project' });
    versionId = Number(body.version_id);
  } else versionId = currentVersion(await getVersions(db, project.id))?.id ?? null;
  const dueError = dueDateError(await findVersion(db, project.id, versionId), body.due_date);
  if (dueError) return res.status(400).json({ error: dueError });

  // Test scripts and sets to attach right away (Managers, the project lead, the Team Lead of the chosen epic).
  const toAttach = await plansToAttach(db, project.id, body.test_plan_ids);
  if (toAttach.error) return res.status(400).json({ error: toAttach.error });
  const setsToAdd = await setsToAttach(db, project.id, body.test_set_ids);
  if (setsToAdd.error) return res.status(400).json({ error: setsToAdd.error });
  if ((toAttach.plans.length || setsToAdd.sets.length) && !assigns) {
    return res.status(403).json({ error: 'Only a Manager, or the Team Lead of this project or epic, can add test scripts and sets' });
  }

  const conn = await db.getConnection();
  let result;
  try {
    await conn.beginTransaction();
    await conn.query('SELECT id FROM projects WHERE id = ? FOR UPDATE', [project.id]);
    await conn.query('UPDATE projects SET issue_counter = issue_counter + 1 WHERE id = ?', [project.id]);
    const [[{ issue_counter: number }]] = await conn.query('SELECT issue_counter FROM projects WHERE id = ?', [project.id]);
    const [[{ maxPos }]] = await conn.query(
      'SELECT COALESCE(MAX(position), -1) AS maxPos FROM issues WHERE project_id = ? AND status = ?',
      [project.id, status]
    );
    [result] = await conn.query(
      `INSERT INTO issues (project_id, version_id, epic_id, number, title, description, type, status, substatus, priority, assignee_id, reporter_id, position, due_date)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        project.id, versionId, epicId, number, body.title.trim(), body.description || null,
        body.type || 'task', status, substatus, body.priority || 'medium',
        body.assignee_id || null, req.user.id, maxPos + 1, body.due_date || null,
      ]
    );
    for (const plan of toAttach.plans) await attachPlan(conn, result.insertId, plan, req.user.id);
    for (const set of setsToAdd.sets) await attachSet(conn, result.insertId, set, req.user.id);
    await conn.commit();
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
  // Read back after release: with SQLite, other queries wait until the connection is released.
  res.status(201).json(withPerm(req.user)(await fetchIssue(db, result.insertId)));
});

router.get('/issues/:id', async (req, res) => {
  const db = getPool();
  const issue = await fetchIssue(db, req.params.id);
  if (!issue) return res.status(404).json({ error: 'Task not found' });
  if (!canViewTeam(req.user, issue.project_team_id)) return res.status(403).json({ error: NO_ACCESS });
  const [comments] = await db.query(
    `SELECT c.id, c.body, c.created_at, c.user_id, u.name AS user_name
     FROM comments c LEFT JOIN users u ON u.id = c.user_id
     WHERE c.issue_id = ? ORDER BY c.created_at ASC, c.id ASC`,
    [req.params.id]
  );
  let children = [];
  if (issue.type === 'epic') {
    const [rows] = await db.query(
      `${ISSUE_SELECT} WHERE i.epic_id = ?
       ORDER BY FIELD(st.category, 'in_review', 'in_progress', 'todo', 'done'), st.position, i.number`,
      [issue.id]
    );
    children = rows.map(withPerm(req.user));
  }
  const stages = await getStages(db, issue.project_id);
  const workflow = workflowFor(stages);
  const versions = await getVersions(db, issue.project_id);
  const test_runs = await getRuns(db, issue.id);
  const test_sets = await getTaskSets(db, issue.id, test_runs);
  res.json({ ...withPerm(req.user)(issue), comments, children, stages, workflow, versions, test_runs, test_sets });
});

router.patch('/issues/:id', async (req, res) => {
  const body = req.body || {};
  const errors = validate(body, { partial: true });
  if (errors.length) return res.status(400).json({ error: errors.join(', ') });

  const db = getPool();
  const existing = await fetchIssue(db, req.params.id);
  if (!existing) return res.status(404).json({ error: 'Task not found' });
  if (!canViewTeam(req.user, existing.project_team_id)) return res.status(403).json({ error: NO_ACCESS });
  if (!canEditIssue(req.user, existing)) return res.status(403).json({ error: NO_EDIT });
  const manages = canManageIssue(req.user, existing);

  // Assigning work is reserved for Managers and the Team Lead of the project or epic.
  const newAssignee = body.assignee_id === undefined ? undefined : body.assignee_id || null;
  if (newAssignee !== undefined && newAssignee !== existing.assignee_id) {
    if (!manages) return res.status(403).json({ error: 'Only a Manager or the Team Lead of this project/epic can change the assignee' });
    const assigneeError = await checkAssignee(db, newAssignee, existing.project_team_id);
    if (assigneeError) return res.status(400).json({ error: assigneeError });
  }

  // Turning an issue into an epic (or back) changes the project structure.
  const newType = body.type ?? existing.type;
  if (newType !== existing.type && (newType === 'epic' || existing.type === 'epic') &&
      !canManageProjectIssues(req.user, projectOf(existing))) {
    return res.status(403).json({ error: 'Only a Manager or the project lead can turn tasks into epics or back' });
  }
  if (newType !== existing.type && !manages && !typeAllowedFor(req.user, newType)) {
    return res.status(403).json({ error: 'Team Members can use only the Task and Bug types' });
  }

  // Moving work to another version is reserved for Super Admins and the client's Managers.
  // A task in an epic moves with its epic; moving an epic moves all its tasks.
  // Putting a task into an epic of another version moves the task to that version too.
  let newVersion = existing.version_id;
  const canMoveVersion = canManageProject(req.user, projectOf(existing));
  const otherVersion = (v) => v != null && Number(v) !== Number(existing.version_id);

  // Epics cannot be nested: an epic never has an epic of its own.
  if (newType === 'epic' && (existing.epic_id || body.epic_id)) body.epic_id = null;
  const joinsEpic = newType !== 'epic' && body.epic_id && Number(body.epic_id) !== Number(existing.epic_id);

  if (joinsEpic) {
    const epicError = await checkEpic(db, body.epic_id, existing.project_id, existing.id);
    if (epicError) return res.status(400).json({ error: epicError });
    const target = await epicVersion(db, body.epic_id);
    if (body.version_id !== undefined && target != null && Number(body.version_id) !== Number(target)) {
      return res.status(400).json({ error: 'A task always goes into the version of its epic' });
    }
    if (otherVersion(target)) {
      if (!canMoveVersion) {
        return res.status(403).json({ error: "Only a Super Admin or this client's Manager can move a task to an epic in another version" });
      }
      newVersion = Number(target);
      // The task takes the end date of its new epic (or of that version), unless a due date is given too.
      if (body.due_date === undefined) body.due_date = await epicDueDate(db, body.epic_id);
    }
  } else if (body.version_id !== undefined && otherVersion(body.version_id)) {
    if (!canMoveVersion) {
      return res.status(403).json({ error: "Only a Super Admin or this client's Manager can move tasks to another version" });
    }
    if (!(await findVersion(db, existing.project_id, body.version_id))) {
      return res.status(400).json({ error: 'That version does not exist in this project' });
    }
    const staysInEpic = newType !== 'epic' && (body.epic_id === undefined ? existing.epic_id : body.epic_id);
    if (staysInEpic) {
      return res.status(400).json({ error: `This task is part of epic ${existing.epic_key}. Move the epic, or take the task out of the epic first.` });
    }
    newVersion = Number(body.version_id);
  }

  // A stage / status change goes through the workflow: { substatus } (a status) or { status } (a stage).
  let move = null;
  if (body.status !== undefined || body.substatus !== undefined) {
    move = await resolveMove(db, existing, body);
    if (move.error) return res.status(400).json({ error: move.error, code: move.code });
  }
  delete body.status;
  delete body.substatus;
  // A new due date must fall inside the task's version (its new one, when it moves).
  if (body.due_date && body.due_date !== existing.due_date) {
    const dueError = dueDateError(await findVersion(db, existing.project_id, newVersion), body.due_date);
    if (dueError) return res.status(400).json({ error: dueError });
  }
  if (move?.changed && !move.cancelled) {
    // Cancelling closes the task without delivering it, so its tests need not pass.
    const blocked = await testsBlockMove(db, existing, move.stage);
    if (blocked) return res.status(400).json({ error: blocked, code: 'TESTS_NOT_PASSED' });
  }

  const allowed = ['title', 'description', 'type', 'priority', 'assignee_id', 'due_date', 'epic_id'];
  const fields = [];
  const values = [];
  for (const f of allowed) {
    if (body[f] === undefined) continue;
    let v = body[f];
    if (f === 'title') v = String(v).trim();
    if (['assignee_id', 'due_date', 'description', 'epic_id'].includes(f) && !v) v = null;
    fields.push(`${f} = ?`);
    values.push(v);
  }
  if (newVersion !== existing.version_id) {
    fields.push('version_id = ?');
    values.push(newVersion);
  }
  if (move?.changed) {
    fields.push('status = ?', 'substatus = ?', 'substatus_before = ?');
    values.push(move.stage, move.substatus, move.before);
  }
  if (fields.length) {
    await db.query(`UPDATE issues SET ${fields.join(', ')} WHERE id = ?`, [...values, req.params.id]);
  }
  // An epic's tasks always follow it to its version.
  if (newType === 'epic' && newVersion !== existing.version_id) {
    await db.query('UPDATE issues SET version_id = ? WHERE epic_id = ?', [newVersion, existing.id]);
  }
  // An epic changed into another type no longer groups issues.
  if (existing.type === 'epic' && newType !== 'epic') {
    await db.query('UPDATE issues SET epic_id = NULL WHERE epic_id = ?', [existing.id]);
  }
  const issue = await fetchIssue(db, req.params.id);
  if (!issue) return res.status(404).json({ error: 'Task not found' });
  res.json(withPerm(req.user)(issue));
});

// Move an issue on the board: change status and/or position within a column.
router.patch('/issues/:id/move', async (req, res) => {
  const { position } = req.body || {};
  const db = getPool();
  const issue = await fetchIssue(db, req.params.id);
  if (!issue) return res.status(404).json({ error: 'Task not found' });
  if (!canEditIssue(req.user, issue)) return res.status(403).json({ error: NO_EDIT });
  // { status } = the column (stage) it is dropped on; { substatus } = a status chosen in the card dropdown.
  const move = await resolveMove(db, issue, { status: req.body?.status === undefined ? undefined : String(req.body.status || ''), substatus: req.body?.substatus });
  if (move.error) return res.status(400).json({ error: move.error, code: move.code });
  const status = move.stage;
  if (move.changed && !move.cancelled) {
    const blocked = await testsBlockMove(db, issue, status);
    if (blocked) return res.status(400).json({ error: blocked, code: 'TESTS_NOT_PASSED' });
  }

  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    await conn.query('SELECT id FROM issues WHERE id = ? FOR UPDATE', [issue.id]);
    // The Board shows one version, so positions count within that version's column.
    const [column] = await conn.query(
      'SELECT id FROM issues WHERE project_id = ? AND version_id = ? AND status = ? AND id <> ? ORDER BY position ASC, id DESC',
      [issue.project_id, issue.version_id, status, issue.id]
    );
    const ids = column.map((r) => r.id);
    const idx = Math.max(0, Math.min(Number.isInteger(position) ? position : ids.length, ids.length));
    ids.splice(idx, 0, issue.id);

    if (move.changed) await conn.query('UPDATE issues SET status = ?, substatus = ?, substatus_before = ? WHERE id = ?', [status, move.substatus, move.before, issue.id]);
    for (let i = 0; i < ids.length; i++) {
      await conn.query('UPDATE issues SET position = ? WHERE id = ?', [i, ids[i]]);
    }
    await conn.commit();
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
  res.json(withPerm(req.user)(await fetchIssue(db, issue.id)));
});

router.delete('/issues/:id', async (req, res) => {
  const db = getPool();
  const issue = await fetchIssue(db, req.params.id);
  if (!issue) return res.status(404).json({ error: 'Task not found' });
  if (!canManageIssue(req.user, issue)) return res.status(403).json({ error: NO_MANAGE });
  await require('./attachments').removeFilesWhere(db, 'issue_id = ?', [issue.id]); // files on disk
  await db.query('DELETE FROM issues WHERE id = ?', [req.params.id]);
  res.status(204).end();
});

// Anyone who can see the task (same client) can comment.
router.post('/issues/:id/comments', async (req, res) => {
  const text = String(req.body?.body || '').trim();
  if (!text) return res.status(400).json({ error: 'Comment cannot be empty' });
  const db = getPool();
  const issue = await fetchIssue(db, req.params.id);
  if (!issue) return res.status(404).json({ error: 'Task not found' });
  if (!canViewTeam(req.user, issue.project_team_id)) return res.status(403).json({ error: NO_ACCESS });
  const [result] = await db.query(
    'INSERT INTO comments (issue_id, user_id, body) VALUES (?, ?, ?)',
    [req.params.id, req.user.id, text]
  );
  const [rows] = await db.query(
    `SELECT c.id, c.body, c.created_at, c.user_id, u.name AS user_name
     FROM comments c LEFT JOIN users u ON u.id = c.user_id WHERE c.id = ?`,
    [result.insertId]
  );
  res.status(201).json(rows[0]);
});

// Authors delete their own comments; Super Admins and the client's Managers can delete any.
router.delete('/comments/:id', async (req, res) => {
  const db = getPool();
  const [rows] = await db.query(
    `SELECT c.user_id, p.team_id, p.lead_id FROM comments c
     JOIN issues i ON i.id = c.issue_id JOIN projects p ON p.id = i.project_id WHERE c.id = ?`,
    [req.params.id]
  );
  if (!rows.length) return res.status(404).json({ error: 'Comment not found' });
  const c = rows[0];
  if (c.user_id !== req.user.id && !canManageProject(req.user, c)) {
    return res.status(403).json({ error: 'You can only delete your own comments' });
  }
  await db.query('DELETE FROM comments WHERE id = ?', [req.params.id]);
  res.status(204).end();
});

module.exports = router;
module.exports.fetchIssue = fetchIssue; // used by the test plan routes
module.exports.withPerm = withPerm;
