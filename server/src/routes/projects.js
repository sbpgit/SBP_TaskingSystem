const express = require('express');
const { getPool, fixProjectLeads, isTeamMember, MEMBER_PROJECT_SQL, seesProject } = require('../db');
const { DEFAULT_STAGES, isDone, getStages, validateStages, assignKeys, insertStages } = require('../stages');
const { isSuperAdmin, canViewTeam, canManageProject, canManageProjectIssues, canCreateIssue } = require('../middleware/auth');

const router = express.Router();

// can_manage: project settings + everything inside it (Super Admin, team Manager).
// can_manage_issues: create/assign/delete any task or epic (also the Team Lead leading the project).
// can_create_issues: create tasks, bugs and stories (everyone in the client).
const withPerm = (user) => (p) =>
  p && {
    ...p,
    can_manage: canManageProject(user, p),
    can_manage_issues: canManageProjectIssues(user, p),
    can_create_issues: canCreateIssue(user, p, 'task'),
  };

const NO_ACCESS = 'This project belongs to another client';
const NO_TASKS = 'You have no tasks in this project';
const NO_MANAGE = "Only a Super Admin or this client's Manager can do this";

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
  return { ...rows[0], stages: await getStages(db, id, { withCounts: true }) };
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
  const { name, key, description, lead_id, stages } = req.body || {};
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

  const conn = await db.getConnection();
  let result;
  try {
    await conn.beginTransaction();
    [result] = await conn.query(
      'INSERT INTO projects (project_key, name, description, team_id, lead_id) VALUES (?, ?, ?, ?, ?)',
      [projectKey, name.trim(), description || null, teamId, lead_id || null]
    );
    await insertStages(conn, result.insertId, checked.stages.map((s) => ({ ...s, key: stages === undefined ? s.key : null })));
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
  if (!canManageProject(req.user, project)) return res.status(403).json({ error: NO_MANAGE });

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
  if (lead_id !== undefined) {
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

// Replace the project's stages (Super Admins and the client's Managers).
// Body: { stages: [{ key?, name, category }] in board order (no key = a new stage),
//         moves: { <key of a removed stage>: <index in stages> } for every removed stage that still has tasks }.
router.put('/:id/stages', async (req, res) => {
  const db = getPool();
  const project = await fetchProject(db, req.params.id);
  if (!project) return res.status(404).json({ error: 'Project not found' });
  if (!canManageProject(req.user, project)) return res.status(403).json({ error: "Only a Super Admin or this client's Manager can change stages" });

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

router.delete('/:id', async (req, res) => {
  const db = getPool();
  const project = await fetchProject(db, req.params.id);
  if (!project) return res.status(404).json({ error: 'Project not found' });
  if (!canManageProject(req.user, project)) return res.status(403).json({ error: NO_MANAGE });
  await db.query('DELETE FROM projects WHERE id = ?', [project.id]);
  res.status(204).end();
});

module.exports = router;
