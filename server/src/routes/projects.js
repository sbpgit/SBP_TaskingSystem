const express = require('express');
const { getPool, fixProjectLeads, isTeamMember, MEMBER_PROJECT_SQL, seesProject } = require('../db');
const { DEFAULT_STAGES, isDone, getStages, validateStages, assignKeys, insertStages } = require('../stages');
const { getVersions, currentVersion, validateVersion, defaultVersion, insertVersion } = require('../versions');
const {
  isSuperAdmin,
  canViewTeam,
  canManageProject,
  canManageProjectIssues,
  canEditProjectSettings,
  canCreateIssue,
} = require('../middleware/auth');

const router = express.Router();

// can_manage: all project settings (lead, delete) + everything inside it (Super Admin, team Manager).
// can_edit_settings: name, description and stages (also the Team Lead leading the project).
// can_manage_issues: create/assign/delete any task or epic (also the Team Lead leading the project).
// can_create_issues: create tasks, bugs and stories (everyone in the client).
const withPerm = (user) => (p) =>
  p && {
    ...p,
    can_manage: canManageProject(user, p),
    can_manage_issues: canManageProjectIssues(user, p),
    can_edit_settings: canEditProjectSettings(user, p),
    can_manage_versions: canManageProject(user, p), // create/edit/delete versions, move work between them
    can_create_issues: canCreateIssue(user, p, 'task'),
  };

const NO_ACCESS = 'This project belongs to another client';
const NO_TASKS = 'You have no tasks in this project';
const NO_MANAGE = "Only a Super Admin or this client's Manager can do this";
const NO_SETTINGS = "Only a Super Admin, this client's Manager or the project's lead can change project settings";

// The project lead must be an active Team Lead or Manager of the project's client.
async function checkLead(db, leadId, teamId) {
  if (!leadId) return null;
  const [rows] = await db.query('SELECT role, status FROM users WHERE id = ?', [leadId]);
  if (!rows.length) return 'Project lead not found';
  if (rows[0].status !== 'active') return 'Project lead must be an active employee';
  if (!['manager', 'team_lead'].includes(rows[0].role)) return 'Project lead must be a Team Lead or Manager';
  if (!(await isTeamMember(db, leadId, teamId))) return "Project lead must belong to the project's client";
  return null;
}

async function teamExists(db, teamId) {
  const [rows] = await db.query('SELECT id FROM teams WHERE id = ?', [teamId]);
  return rows.length > 0;
}

const PROJECT_SELECT = `
  SELECT p.id, p.project_key AS \`key\`, p.name, p.description, p.team_id, t.name AS team_name,
         p.lead_id, u.name AS lead_name, p.created_at,
         (SELECT COUNT(*) FROM issues i WHERE i.project_id = p.id AND i.type = 'epic') AS epic_count,
         (SELECT COUNT(*) FROM issues i WHERE i.project_id = p.id) AS issue_count,
         (SELECT COUNT(*) FROM issues i WHERE i.project_id = p.id AND NOT ${isDone('i')}) AS open_count
  FROM projects p
  LEFT JOIN teams t ON t.id = p.team_id
  LEFT JOIN users u ON u.id = p.lead_id`;

async function fetchProject(db, id) {
  const [rows] = await db.query(`${PROJECT_SELECT} WHERE p.id = ?`, [id]);
  if (!rows[0]) return null;
  const versions = await getVersions(db, id);
  return {
    ...rows[0],
    stages: await getStages(db, id, { withCounts: true }),
    versions,
    current_version_id: currentVersion(versions)?.id ?? null, // the version pages open on
  };
}

// Super Admins see all projects (optionally ?team_id=); everyone else sees the projects of their clients.
// Team Members see only the projects where they have a task.
router.get('/', async (req, res) => {
  const db = getPool();
  let rows;
  if (isSuperAdmin(req.user)) {
    const { team_id } = req.query;
    [rows] = team_id
      ? await db.query(`${PROJECT_SELECT} WHERE p.team_id = ? ORDER BY p.name`, [team_id])
      : await db.query(`${PROJECT_SELECT} ORDER BY t.name IS NULL, t.name, p.name`);
  } else {
    if (!req.user.team_ids.length) return res.json([]);
    const member = req.user.role === 'member';
    [rows] = await db.query(
      `${PROJECT_SELECT} WHERE p.team_id IN (?)${member ? ` AND ${MEMBER_PROJECT_SQL}` : ''} ORDER BY t.name, p.name`,
      member ? [req.user.team_ids, req.user.id, req.user.id] : [req.user.team_ids]
    );
  }
  res.json(rows.map(withPerm(req.user)));
});

router.get('/:id', async (req, res) => {
  const db = getPool();
  const project = await fetchProject(db, req.params.id);
  if (!project) return res.status(404).json({ error: 'Project not found' });
  if (!canViewTeam(req.user, project.team_id)) return res.status(403).json({ error: NO_ACCESS });
  if (!(await seesProject(db, req.user, project.id))) return res.status(403).json({ error: NO_TASKS });
  res.json(withPerm(req.user)(project));
});

// Super Admins create projects in any client; Managers in the clients they manage.
router.post('/', async (req, res) => {
  const { name, key, description, lead_id, stages, version } = req.body || {};
  const onlyTeam = !isSuperAdmin(req.user) && req.user.team_ids.length === 1 ? req.user.team_ids[0] : 0;
  const teamId = Number(req.body?.team_id || onlyTeam) || null;
  if (!teamId) return res.status(400).json({ error: 'Select the client this project belongs to' });
  if (!canManageProject(req.user, { team_id: teamId })) return res.status(403).json({ error: NO_MANAGE });

  const projectKey = String(key || '').trim().toUpperCase();
  if (!name?.trim()) return res.status(400).json({ error: 'Project name is required' });
  if (!/^[A-Z][A-Z0-9]{1,9}$/.test(projectKey)) {
    return res.status(400).json({ error: 'Key must be 2-10 letters/digits and start with a letter' });
  }
  const db = getPool();
  if (!(await teamExists(db, teamId))) return res.status(400).json({ error: 'Client not found' });
  const leadError = await checkLead(db, lead_id, teamId);
  if (leadError) return res.status(400).json({ error: leadError });
  const [exists] = await db.query('SELECT id FROM projects WHERE project_key = ?', [projectKey]);
  if (exists.length) return res.status(409).json({ error: `Project key ${projectKey} is already in use` });
  // Stages are optional when creating; without them the project gets To Do, In Progress, In Review, Done.
  const checked = stages === undefined ? { stages: DEFAULT_STAGES } : validateStages(stages);
  if (checked.error) return res.status(400).json({ error: checked.error });
  // The first version (sprint). Optional; defaults to "Version 1" for two weeks from today.
  const firstVersion = version ? validateVersion({ ...defaultVersion(), ...version }) : { version: defaultVersion() };
  if (firstVersion.error) return res.status(400).json({ error: firstVersion.error });

  const conn = await db.getConnection();
  let result;
  try {
    await conn.beginTransaction();
    [result] = await conn.query(
      'INSERT INTO projects (project_key, name, description, team_id, lead_id) VALUES (?, ?, ?, ?, ?)',
      [projectKey, name.trim(), description || null, teamId, lead_id || null]
    );
    await insertStages(conn, result.insertId, checked.stages.map((s) => ({ ...s, key: stages === undefined ? s.key : null })));
    await insertVersion(conn, result.insertId, firstVersion.version);
    await conn.commit();
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
  res.status(201).json(withPerm(req.user)(await fetchProject(db, result.insertId)));
});

router.patch('/:id', async (req, res) => {
  const { name, description, lead_id, team_id } = req.body || {};
  const db = getPool();
  const project = await fetchProject(db, req.params.id);
  if (!project) return res.status(404).json({ error: 'Project not found' });
  if (!canEditProjectSettings(req.user, project)) return res.status(403).json({ error: NO_SETTINGS });
  const fullRights = canManageProject(req.user, project);

  const fields = [];
  const values = [];
  let teamId = project.team_id;
  if (team_id !== undefined && Number(team_id || 0) !== Number(project.team_id || 0)) {
    // Moving a project to another client is a Super Admin decision.
    if (!isSuperAdmin(req.user)) return res.status(403).json({ error: 'Only a Super Admin can move a project to another client' });
    teamId = team_id ? Number(team_id) : null;
    if (teamId && !(await teamExists(db, teamId))) return res.status(400).json({ error: 'Client not found' });
    fields.push('team_id = ?');
    values.push(teamId);
  }
  if (name !== undefined) {
    if (!String(name).trim()) return res.status(400).json({ error: 'Project name cannot be empty' });
    fields.push('name = ?');
    values.push(String(name).trim());
  }
  if (description !== undefined) {
    fields.push('description = ?');
    values.push(description || null);
  }
  if (lead_id !== undefined && Number(lead_id || 0) !== Number(project.lead_id || 0)) {
    // A Team Lead cannot hand the project to someone else (or take themselves off it).
    if (!fullRights) return res.status(403).json({ error: "Only a Super Admin or this client's Manager can change the project lead" });
    const leadError = await checkLead(db, lead_id, teamId);
    if (leadError) return res.status(400).json({ error: leadError });
    fields.push('lead_id = ?');
    values.push(lead_id || null);
  }
  if (fields.length) {
    await db.query(`UPDATE projects SET ${fields.join(', ')} WHERE id = ?`, [...values, project.id]);
    await fixProjectLeads(db); // e.g. the old lead is not in the new client
  }
  res.json(withPerm(req.user)(await fetchProject(db, project.id)));
});

// Replace the project's stages (Super Admins, the client's Managers and the project's Team Lead).
// Body: { stages: [{ key?, name, category }] in board order (no key = a new stage),
//         moves: { <key of a removed stage>: <index in stages> } for every removed stage that still has tasks }.
router.put('/:id/stages', async (req, res) => {
  const db = getPool();
  const project = await fetchProject(db, req.params.id);
  if (!project) return res.status(404).json({ error: 'Project not found' });
  if (!canEditProjectSettings(req.user, project)) {
    return res.status(403).json({ error: "Only a Super Admin, this client's Manager or the project's lead can change stages" });
  }

  const checked = validateStages(req.body?.stages);
  if (checked.error) return res.status(400).json({ error: checked.error });
  const current = project.stages;
  const currentKeys = current.map((s) => s.key);
  for (const s of checked.stages) {
    if (s.key && !currentKeys.includes(s.key)) return res.status(400).json({ error: `Stage "${s.name}" was not found. Reload the page and try again.` });
  }
  if (new Set(checked.stages.filter((s) => s.key).map((s) => s.key)).size !== checked.stages.filter((s) => s.key).length) {
    return res.status(400).json({ error: 'The same stage appears twice' });
  }
  const next = assignKeys(checked.stages, currentKeys);
  const kept = new Set(next.map((s) => s.key));
  const removed = current.filter((s) => !kept.has(s.key));
  const moves = req.body?.moves || {};
  for (const s of removed) {
    if (!s.task_count) continue;
    const target = next.at(Number(moves[s.key]));
    if (moves[s.key] === undefined || moves[s.key] === null || !target) {
      return res.status(400).json({ error: `Choose where to move the ${s.task_count} task${s.task_count === 1 ? '' : 's'} in "${s.name}"` });
    }
  }

  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    await conn.query('SELECT id FROM projects WHERE id = ? FOR UPDATE', [project.id]);
    for (const [i, s] of next.entries()) {
      if (currentKeys.includes(s.key)) {
        await conn.query('UPDATE project_stages SET name = ?, category = ?, position = ? WHERE project_id = ? AND stage_key = ?', [s.name, s.category, i, project.id, s.key]);
      } else {
        await conn.query('INSERT INTO project_stages (project_id, stage_key, name, category, position) VALUES (?, ?, ?, ?, ?)', [project.id, s.key, s.name, s.category, i]);
      }
    }
    for (const s of removed) {
      if (s.task_count) {
        const target = next.at(Number(moves[s.key])).key;
        // Moved tasks go to the bottom of the target column, keeping their order.
        const [[{ maxPos }]] = await conn.query('SELECT COALESCE(MAX(position), -1) AS maxPos FROM issues WHERE project_id = ? AND status = ?', [project.id, target]);
        const [moving] = await conn.query('SELECT id FROM issues WHERE project_id = ? AND status = ? ORDER BY position, id', [project.id, s.key]);
        for (const [i, { id }] of moving.entries()) {
          await conn.query('UPDATE issues SET status = ?, position = ? WHERE id = ?', [target, maxPos + 1 + i, id]);
        }
      }
      await conn.query('DELETE FROM project_stages WHERE project_id = ? AND stage_key = ?', [project.id, s.key]);
    }
    await conn.commit();
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
  res.json(withPerm(req.user)(await fetchProject(db, project.id)));
});

// ---- Versions (Super Admins and the client's Managers) ----
const NO_VERSIONS = "Only a Super Admin or this client's Manager can manage versions";
const DUP_VERSION = 'This project already has a version with that name';

// Loads the project and checks the user may manage its versions; sends the error response otherwise.
async function versionProject(req, res) {
  const project = await fetchProject(getPool(), req.params.id);
  if (!project) {
    res.status(404).json({ error: 'Project not found' });
    return null;
  }
  if (!canManageProject(req.user, project)) {
    res.status(403).json({ error: NO_VERSIONS });
    return null;
  }
  return project;
}

router.post('/:id/versions', async (req, res) => {
  const project = await versionProject(req, res);
  if (!project) return;
  const checked = validateVersion(req.body || {});
  if (checked.error) return res.status(400).json({ error: checked.error });
  const db = getPool();
  let id;
  try {
    id = await insertVersion(db, project.id, checked.version);
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: DUP_VERSION });
    throw err;
  }
  res.status(201).json({ id, project: withPerm(req.user)(await fetchProject(db, project.id)) });
});

router.patch('/:id/versions/:versionId', async (req, res) => {
  const project = await versionProject(req, res);
  if (!project) return;
  const current = project.versions.find((v) => v.id === Number(req.params.versionId));
  if (!current) return res.status(404).json({ error: 'Version not found' });
  const checked = validateVersion(req.body || {}, current);
  if (checked.error) return res.status(400).json({ error: checked.error });
  const db = getPool();
  const v = checked.version;
  try {
    await db.query('UPDATE project_versions SET name = ?, goal = ?, start_date = ?, end_date = ? WHERE id = ?', [
      v.name, v.goal, v.start_date, v.end_date, current.id,
    ]);
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: DUP_VERSION });
    throw err;
  }
  res.json(withPerm(req.user)(await fetchProject(db, project.id)));
});

// Deleting a version that has tasks needs ?move_to=<another version id>; its tasks go there.
router.delete('/:id/versions/:versionId', async (req, res) => {
  const project = await versionProject(req, res);
  if (!project) return;
  const version = project.versions.find((v) => v.id === Number(req.params.versionId));
  if (!version) return res.status(404).json({ error: 'Version not found' });
  if (project.versions.length <= 1) return res.status(400).json({ error: 'A project needs at least one version' });
  const target = Number(req.query.move_to);
  if (version.task_count && (!target || target === version.id || !project.versions.some((v) => v.id === target))) {
    const n = version.task_count;
    return res.status(400).json({ error: `Choose the version to move the ${n} task${n === 1 ? '' : 's'} in "${version.name}" to` });
  }
  const db = getPool();
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    if (version.task_count) await conn.query('UPDATE issues SET version_id = ? WHERE version_id = ?', [target, version.id]);
    await conn.query('DELETE FROM project_versions WHERE id = ?', [version.id]);
    await conn.commit();
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
  res.json(withPerm(req.user)(await fetchProject(db, project.id)));
});

// Move the unfinished work of a version to another one (e.g. at the end of a sprint):
// open epics (with all their child tasks) and open tasks that are not in an epic.
// Open tasks inside a finished epic stay with that epic.
router.post('/:id/versions/:versionId/move-unfinished', async (req, res) => {
  const project = await versionProject(req, res);
  if (!project) return;
  const from = project.versions.find((v) => v.id === Number(req.params.versionId));
  const to = project.versions.find((v) => v.id === Number(req.body?.to_version_id));
  if (!from) return res.status(404).json({ error: 'Version not found' });
  if (!to || to.id === from.id) return res.status(400).json({ error: 'Choose another version to move the unfinished tasks to' });
  const db = getPool();
  // Optional `issue_ids`: move only these (each must be an unfinished epic, or an unfinished task not in an epic,
  // of this version). Without it, everything unfinished moves.
  const picked = Array.isArray(req.body?.issue_ids) ? [...new Set(req.body.issue_ids.map(Number).filter(Boolean))] : null;
  if (picked && !picked.length) return res.status(400).json({ error: 'Select at least one task to move' });
  const [movable] = await db.query(
    `SELECT i.id, i.type FROM issues i
     WHERE i.version_id = ? AND NOT ${isDone('i')} AND (i.type = 'epic' OR i.epic_id IS NULL)`,
    [from.id]
  );
  const movableIds = new Set(movable.map((i) => i.id));
  if (picked?.some((id) => !movableIds.has(id))) {
    return res.status(400).json({ error: 'Some selected tasks cannot be moved: they are finished, inside an epic, or not in this version' });
  }
  const chosen = picked ? movable.filter((i) => picked.includes(i.id)) : movable;
  const epicIds = chosen.filter((i) => i.type === 'epic').map((i) => i.id);
  const looseIds = chosen.filter((i) => i.type !== 'epic').map((i) => i.id);

  const conn = await db.getConnection();
  let moved = 0;
  try {
    await conn.beginTransaction();
    if (epicIds.length) {
      // An epic takes all its tasks with it.
      const [r] = await conn.query('UPDATE issues SET version_id = ? WHERE id IN (?) OR epic_id IN (?)', [to.id, epicIds, epicIds]);
      moved += r.affectedRows;
    }
    if (looseIds.length) {
      const [r] = await conn.query('UPDATE issues SET version_id = ? WHERE id IN (?)', [to.id, looseIds]);
      moved += r.affectedRows;
    }
    await conn.commit();
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
  res.json({ moved, project: withPerm(req.user)(await fetchProject(db, project.id)) });
});

router.delete('/:id', async (req, res) => {
  const db = getPool();
  const project = await fetchProject(db, req.params.id);
  if (!project) return res.status(404).json({ error: 'Project not found' });
  if (!canManageProject(req.user, project)) return res.status(403).json({ error: NO_MANAGE });
  await require('./attachments').removeFilesWhere(db, 'issue_id IN (SELECT id FROM issues WHERE project_id = ?)', [project.id]);
  await require('./attachments').removeTableFiles(db, 'test_plan_files', 'plan_id IN (SELECT id FROM test_plans WHERE project_id = ?)', [project.id]);
  await db.query('DELETE FROM projects WHERE id = ?', [project.id]);
  res.status(204).end();
});

module.exports = router;
