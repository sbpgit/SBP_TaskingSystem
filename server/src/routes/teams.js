const express = require('express');
const { getPool, fixProjectLeads, MEMBER_PROJECT_SQL } = require('../db');
const { isDone } = require('../stages');
const {
  requireSuperAdmin,
  isSuperAdmin,
  canViewTeam,
  canManageTeamMembers,
  canManageProject,
  canManageProjectIssues,
} = require('../middleware/auth');

const router = express.Router();

// A "team" is a client account (e.g. VCP, Ricola) with its Managers, Team Leads, Team Members and projects.
const memberOf = (alias) => `EXISTS (SELECT 1 FROM team_members tm WHERE tm.team_id = t.id AND tm.user_id = ${alias}.id)`;
const TEAM_SELECT = `
  SELECT t.id, t.name, t.description, t.created_at,
         (SELECT COUNT(*) FROM users m WHERE ${memberOf('m')} AND m.status = 'active') AS member_count,
         (SELECT COUNT(*) FROM projects p WHERE p.team_id = t.id) AS project_count,
         (SELECT GROUP_CONCAT(m.name ORDER BY m.name SEPARATOR ', ') FROM users m
            WHERE ${memberOf('m')} AND m.role = 'manager' AND m.status = 'active') AS manager_names,
         (SELECT GROUP_CONCAT(m.name ORDER BY m.name SEPARATOR ', ') FROM users m
            WHERE ${memberOf('m')} AND m.role = 'team_lead' AND m.status = 'active') AS team_lead_names
  FROM teams t`;

const NOT_FOUND = 'Client not found';
const NO_MEMBERS = 'Only a Super Admin or a Manager of this client can add or remove people';

async function fetchTeam(db, id) {
  const [rows] = await db.query(`${TEAM_SELECT} WHERE t.id = ?`, [id]);
  return rows[0] || null;
}

// Super Admins see every client; everyone else sees the clients they belong to.
router.get('/', async (req, res) => {
  const db = getPool();
  if (isSuperAdmin(req.user)) return res.json((await db.query(`${TEAM_SELECT} ORDER BY t.name`))[0]);
  if (!req.user.team_ids.length) return res.json([]);
  const [rows] = await db.query(`${TEAM_SELECT} WHERE t.id IN (?) ORDER BY t.name`, [req.user.team_ids]);
  res.json(rows);
});

router.get('/:id', async (req, res) => {
  const db = getPool();
  const team = await fetchTeam(db, req.params.id);
  if (!team) return res.status(404).json({ error: NOT_FOUND });
  if (!canViewTeam(req.user, team.id)) return res.status(403).json({ error: 'You can only view your own clients' });

  const [members] = await db.query(
    `SELECT u.id, u.employee_code, u.name, u.email, u.designation, u.role, u.status,
            (SELECT COUNT(*) FROM issues i WHERE i.assignee_id = u.id AND NOT ${isDone('i')}) AS open_issues,
            (SELECT GROUP_CONCAT(p.project_key ORDER BY p.project_key SEPARATOR ', ') FROM projects p
               WHERE p.lead_id = u.id AND p.team_id = ?) AS leads_projects,
            (SELECT GROUP_CONCAT(o.name ORDER BY o.name SEPARATOR ', ') FROM team_members otm JOIN teams o ON o.id = otm.team_id
               WHERE otm.user_id = u.id AND otm.team_id <> ?) AS other_teams
     FROM team_members tm JOIN users u ON u.id = tm.user_id
     WHERE tm.team_id = ?
     ORDER BY FIELD(u.status, 'active', 'inactive'), FIELD(u.role, 'manager', 'team_lead', 'member'), u.name`,
    [team.id, team.id, team.id]
  );
  const member = req.user.role === 'member'; // Team Members see only the projects where they have a task
  const [projects] = await db.query(
    `SELECT p.id, p.project_key AS \`key\`, p.name, p.description, p.team_id, p.lead_id, l.name AS lead_name,
            (SELECT COUNT(*) FROM issues i WHERE i.project_id = p.id AND i.type = 'epic') AS epic_count,
            (SELECT COUNT(*) FROM issues i WHERE i.project_id = p.id AND NOT ${isDone('i')}) AS open_count,
            (SELECT COUNT(*) FROM issues i WHERE i.project_id = p.id) AS issue_count
     FROM projects p LEFT JOIN users l ON l.id = p.lead_id
     WHERE p.team_id = ?${member ? ` AND ${MEMBER_PROJECT_SQL}` : ''} ORDER BY p.name`,
    member ? [team.id, req.user.id, req.user.id] : [team.id]
  );
  const canManageMembers = canManageTeamMembers(req.user, team.id);
  res.json({
    ...team,
    can_create_project: canManageProject(req.user, { team_id: team.id }),
    can_manage_members: canManageMembers,
    members: members.map((m) => ({
      ...m,
      // Managers remove Team Leads and Team Members; only Super Admins remove Managers.
      can_remove: isSuperAdmin(req.user) || (canManageMembers && m.role !== 'manager'),
    })),
    projects: projects.map((p) => ({
      ...p,
      can_manage: canManageProject(req.user, p),
      can_manage_issues: canManageProjectIssues(req.user, p),
    })),
  });
});

// Super Admins and Managers create clients. A Manager who creates a client becomes its Manager,
// so they can see it and add people straight away.
router.post('/', async (req, res) => {
  if (!isSuperAdmin(req.user) && req.user.role !== 'manager') {
    return res.status(403).json({ error: 'Only Super Admins and Managers can create clients' });
  }
  const { name, description } = req.body || {};
  if (!String(name || '').trim()) return res.status(400).json({ error: 'Client name is required' });
  const db = getPool();
  try {
    const [r] = await db.query('INSERT INTO teams (name, description) VALUES (?, ?)', [String(name).trim(), description || null]);
    if (!isSuperAdmin(req.user)) {
      await db.query('INSERT INTO team_members (team_id, user_id) VALUES (?, ?)', [r.insertId, req.user.id]);
    }
    res.status(201).json(await fetchTeam(db, r.insertId));
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: 'A client with that name already exists' });
    throw err;
  }
});

router.patch('/:id', requireSuperAdmin, async (req, res) => {
  const { name, description } = req.body || {};
  const db = getPool();
  const id = Number(req.params.id);
  if (!(await fetchTeam(db, id))) return res.status(404).json({ error: NOT_FOUND });

  const fields = [];
  const values = [];
  if (name !== undefined) {
    if (!String(name).trim()) return res.status(400).json({ error: 'Client name cannot be empty' });
    fields.push('name = ?');
    values.push(String(name).trim());
  }
  if (description !== undefined) {
    fields.push('description = ?');
    values.push(description || null);
  }
  if (fields.length) {
    try {
      await db.query(`UPDATE teams SET ${fields.join(', ')} WHERE id = ?`, [...values, id]);
    } catch (err) {
      if (err.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: 'A client with that name already exists' });
      throw err;
    }
  }
  res.json(await fetchTeam(db, id));
});

router.delete('/:id', requireSuperAdmin, async (req, res) => {
  const db = getPool();
  // Memberships are removed (ON DELETE CASCADE) and projects' team_id is cleared (ON DELETE SET NULL).
  // The projects are kept and become visible to Super Admins only, until they are moved to another client.
  const [r] = await db.query('DELETE FROM teams WHERE id = ?', [req.params.id]);
  if (!r.affectedRows) return res.status(404).json({ error: NOT_FOUND });
  await fixProjectLeads(db);
  res.status(204).end();
});

// People who can be added to the client (by a Super Admin or one of its Managers): every active employee
// who is not a Super Admin and not already in it. People can work for several clients, so adding someone
// keeps their other clients.
router.get('/:id/candidates', async (req, res) => {
  const db = getPool();
  const id = Number(req.params.id);
  if (!(await fetchTeam(db, id))) return res.status(404).json({ error: NOT_FOUND });
  if (!canManageTeamMembers(req.user, id)) return res.status(403).json({ error: NO_MEMBERS });

  const where = [
    "u.status = 'active'",
    "u.role <> 'super_admin'",
    'NOT EXISTS (SELECT 1 FROM team_members x WHERE x.user_id = u.id AND x.team_id = ?)',
  ];
  const values = [id];
  const [rows] = await db.query(
    `SELECT u.id, u.employee_code, u.name, u.email, u.designation, u.role,
            (SELECT GROUP_CONCAT(t.name ORDER BY t.name SEPARATOR ', ') FROM team_members x JOIN teams t ON t.id = x.team_id
               WHERE x.user_id = u.id) AS team_names
     FROM users u WHERE ${where.join(' AND ')}
     ORDER BY FIELD(u.role, 'manager', 'team_lead', 'member'), u.name`,
    values
  );
  res.json(rows);
});

// Add people to the client. They keep any other clients they already work for.
router.post('/:id/members', async (req, res) => {
  const ids = [...new Set((req.body?.user_ids || []).map(Number).filter(Boolean))];
  if (!ids.length) return res.status(400).json({ error: 'Select at least one employee' });
  const db = getPool();
  const id = Number(req.params.id);
  if (!(await fetchTeam(db, id))) return res.status(404).json({ error: NOT_FOUND });
  if (!canManageTeamMembers(req.user, id)) return res.status(403).json({ error: NO_MEMBERS });

  const [people] = await db.query('SELECT u.id, u.name, u.role, u.status FROM users u WHERE u.id IN (?)', [ids]);
  if (people.length !== ids.length) return res.status(400).json({ error: 'Employee not found' });
  for (const p of people) {
    if (p.role === 'super_admin') return res.status(400).json({ error: `${p.name} is a Super Admin and works across all clients` });
    if (p.status !== 'active') return res.status(400).json({ error: `${p.name} is inactive` });
  }

  await db.query('INSERT IGNORE INTO team_members (team_id, user_id) VALUES ?', [ids.map((u) => [id, u])]);
  await fixProjectLeads(db, ids);
  res.status(204).end();
});

router.delete('/:id/members/:userId', async (req, res) => {
  const db = getPool();
  const id = Number(req.params.id);
  const userId = Number(req.params.userId);
  if (!canManageTeamMembers(req.user, id)) return res.status(403).json({ error: NO_MEMBERS });
  const [[person]] = await db.query('SELECT role FROM users WHERE id = ?', [userId]);
  if (!person) return res.status(404).json({ error: 'Employee not found' });
  if (!isSuperAdmin(req.user) && person.role === 'manager') {
    return res.status(403).json({ error: 'Only a Super Admin can remove a Manager from a client' });
  }
  await db.query('DELETE FROM team_members WHERE team_id = ? AND user_id = ?', [id, userId]);
  await fixProjectLeads(db, [userId]);
  res.status(204).end();
});

module.exports = router;
