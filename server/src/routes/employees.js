const express = require('express');
const bcrypt = require('bcryptjs');
const { getPool, defaultEmployeeCode, fixProjectLeads, setUserTeams } = require('../db');
const { isDone } = require('../stages');
const { requireSuperAdmin, isSuperAdmin } = require('../middleware/auth');

const router = express.Router();

const ROLES = ['super_admin', 'manager', 'team_lead', 'member'];
const STATUSES = ['active', 'inactive'];

// team_ids / team_name list the employee's clients (Managers can have several).
const EMPLOYEE_SELECT = `
  SELECT u.id, u.employee_code, u.name, u.email, u.phone, u.designation, u.department,
         u.role, u.status, u.joined_on, u.created_at,
         (SELECT GROUP_CONCAT(t.id ORDER BY t.name) FROM team_members tm JOIN teams t ON t.id = tm.team_id
            WHERE tm.user_id = u.id) AS team_ids,
         (SELECT GROUP_CONCAT(t.name ORDER BY t.name SEPARATOR ', ') FROM team_members tm JOIN teams t ON t.id = tm.team_id
            WHERE tm.user_id = u.id) AS team_name,
         (SELECT COUNT(*) FROM issues i WHERE i.assignee_id = u.id AND NOT ${isDone('i')}) AS open_issues,
         (SELECT GROUP_CONCAT(lp.project_key ORDER BY lp.project_key SEPARATOR ', ') FROM projects lp WHERE lp.lead_id = u.id) AS leads_projects
  FROM users u`;

const shape = (row) => row && { ...row, team_ids: row.team_ids ? String(row.team_ids).split(',').map(Number) : [] };

async function fetchEmployee(db, id) {
  const [rows] = await db.query(`${EMPLOYEE_SELECT} WHERE u.id = ?`, [id]);
  return shape(rows[0]) || null;
}

// Validates and normalises employee fields. Returns { errors, fields, teamIds }.
// teamIds is undefined when the request does not change the employee's clients.
function parseEmployee(body, { partial }) {
  const errors = [];
  const fields = {};
  const has = (k) => body[k] !== undefined;
  const text = (k, label, max) => {
    if (!has(k)) return;
    const v = String(body[k] ?? '').trim();
    if (v.length > max) errors.push(`${label} must be at most ${max} characters`);
    fields[k] = v || null;
  };

  if (!partial || has('name')) {
    const v = String(body.name || '').trim();
    if (!v) errors.push('Name is required');
    else if (v.length > 100) errors.push('Name must be at most 100 characters');
    fields.name = v;
  }
  if (!partial || has('email')) {
    const v = String(body.email || '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) errors.push('A valid email is required');
    fields.email = v;
  }
  text('employee_code', 'Employee ID', 20);
  if (fields.employee_code) fields.employee_code = fields.employee_code.toUpperCase();
  text('phone', 'Phone', 30);
  text('designation', 'Designation', 100);
  text('department', 'Department', 100);
  let teamIds;
  if (has('team_ids')) teamIds = [...new Set((Array.isArray(body.team_ids) ? body.team_ids : []).map(Number).filter(Boolean))];
  else if (has('team_id')) teamIds = body.team_id ? [Number(body.team_id)] : [];
  if (has('role')) {
    if (!ROLES.includes(body.role)) errors.push('Invalid role');
    fields.role = body.role;
  }
  if (has('status')) {
    if (!STATUSES.includes(body.status)) errors.push('Invalid status');
    fields.status = body.status;
  }
  if (has('joined_on')) {
    const v = body.joined_on || null;
    if (v && !/^\d{4}-\d{2}-\d{2}$/.test(v)) errors.push('Invalid joining date');
    fields.joined_on = v;
  }
  return { errors, fields, teamIds };
}

// Super Admins have no client; everyone else can work for one or several clients.
async function checkTeams(db, role, teamIds) {
  if (role === 'super_admin') return null;
  if (teamIds.length) {
    const [rows] = await db.query('SELECT id FROM teams WHERE id IN (?)', [teamIds]);
    if (rows.length !== teamIds.length) return 'Client not found';
  }
  return null;
}

function duplicateMessage(err) {
  if (err.code !== 'ER_DUP_ENTRY') return null;
  if (/employee_code/.test(err.message)) return 'That Employee ID is already in use';
  if (/email/.test(err.message)) return 'An employee with that email already exists';
  return 'Duplicate value';
}

router.get('/', async (req, res) => {
  const { search, role, status } = req.query;
  const where = [];
  const values = [];
  // Everyone except Super Admins only sees the people in their own clients.
  if (!isSuperAdmin(req.user)) {
    if (!req.user.team_ids.length) return res.json([]);
    where.push('EXISTS (SELECT 1 FROM team_members v WHERE v.user_id = u.id AND v.team_id IN (?))');
    values.push(req.user.team_ids);
  }
  if (search) {
    where.push('(u.name LIKE ? OR u.email LIKE ? OR u.employee_code LIKE ? OR u.designation LIKE ? OR u.department LIKE ?)');
    values.push(...Array(5).fill(`%${search}%`));
  }
  const teamId = req.query.team_id;
  if (teamId === 'none') where.push('NOT EXISTS (SELECT 1 FROM team_members f WHERE f.user_id = u.id)');
  else if (teamId) {
    where.push('EXISTS (SELECT 1 FROM team_members f WHERE f.user_id = u.id AND f.team_id = ?)');
    values.push(teamId);
  }
  if (role) { where.push('u.role = ?'); values.push(role); }
  if (status) { where.push('u.status = ?'); values.push(status); }

  const [rows] = await getPool().query(
    `${EMPLOYEE_SELECT} ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
     ORDER BY FIELD(u.status, 'active', 'inactive'), u.name`,
    values
  );
  res.json(rows.map(shape));
});

router.get('/:id', async (req, res) => {
  const emp = await fetchEmployee(getPool(), req.params.id);
  if (!emp) return res.status(404).json({ error: 'Employee not found' });
  const visible =
    isSuperAdmin(req.user) || emp.id === req.user.id || emp.team_ids.some((t) => req.user.team_ids.includes(t));
  if (!visible) return res.status(403).json({ error: 'You can only view employees in your own clients' });
  res.json(emp);
});

router.post('/', requireSuperAdmin, async (req, res) => {
  const body = req.body || {};
  const { errors, fields, teamIds: requested } = parseEmployee(body, { partial: false });
  if (!body.password || String(body.password).length < 6) errors.push('Initial password must be at least 6 characters');
  if (errors.length) return res.status(400).json({ error: errors.join(', ') });

  const db = getPool();
  fields.role = fields.role || 'member';
  const teamIds = fields.role === 'super_admin' ? [] : requested || [];
  const teamError = await checkTeams(db, fields.role, teamIds);
  if (teamError) return res.status(400).json({ error: teamError });

  fields.status = fields.status || 'active';
  fields.password_hash = await bcrypt.hash(String(body.password), 10);

  const cols = Object.keys(fields);
  let id;
  try {
    const [result] = await db.query(
      `INSERT INTO users (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`,
      cols.map((c) => fields[c])
    );
    id = result.insertId;
    if (!fields.employee_code) {
      await db.query('UPDATE users SET employee_code = ? WHERE id = ?', [defaultEmployeeCode(id), id]).catch(() => {});
    }
  } catch (err) {
    const msg = duplicateMessage(err);
    if (msg) return res.status(409).json({ error: msg });
    throw err;
  }
  await setUserTeams(db, id, teamIds);
  res.status(201).json(await fetchEmployee(db, id));
});

router.patch('/:id', requireSuperAdmin, async (req, res) => {
  const { errors, fields, teamIds: requested } = parseEmployee(req.body || {}, { partial: true });
  if (errors.length) return res.status(400).json({ error: errors.join(', ') });

  const db = getPool();
  const id = Number(req.params.id);
  const current = await fetchEmployee(db, id);
  if (!current) return res.status(404).json({ error: 'Employee not found' });

  if (id === req.user.id && fields.status === 'inactive') {
    return res.status(400).json({ error: 'You cannot deactivate your own account' });
  }
  const losesSuperAdmin =
    current.role === 'super_admin' && current.status === 'active' &&
    ((fields.role && fields.role !== 'super_admin') || fields.status === 'inactive');
  if (losesSuperAdmin) {
    const [[{ n }]] = await db.query("SELECT COUNT(*) AS n FROM users WHERE role = 'super_admin' AND status = 'active'");
    if (n <= 1) return res.status(400).json({ error: 'There must be at least one active Super Admin' });
  }

  const role = fields.role ?? current.role;
  let teamIds = requested ?? current.team_ids;
  if (role === 'super_admin') teamIds = []; // Super Admins work across all clients
  const teamError = await checkTeams(db, role, teamIds);
  if (teamError) return res.status(400).json({ error: teamError });

  const cols = Object.keys(fields);
  if (cols.length) {
    try {
      await db.query(`UPDATE users SET ${cols.map((c) => `${c} = ?`).join(', ')} WHERE id = ?`, [...cols.map((c) => fields[c]), id]);
    } catch (err) {
      const msg = duplicateMessage(err);
      if (msg) return res.status(409).json({ error: msg });
      throw err;
    }
  }
  if (requested !== undefined || role === 'super_admin') await setUserTeams(db, id, teamIds);

  // A project lead must stay an active Team Lead/Manager of that project's client.
  await fixProjectLeads(db, [id]);
  res.json(await fetchEmployee(db, id));
});

// Super Admins can set a new password for any employee (e.g. when someone forgot theirs).
router.post('/:id/password', requireSuperAdmin, async (req, res) => {
  const password = String(req.body?.password || '');
  if (password.length < 6) return res.status(400).json({ error: 'Password must be at least 6 characters' });
  const hash = await bcrypt.hash(password, 10);
  const [r] = await getPool().query('UPDATE users SET password_hash = ? WHERE id = ?', [hash, req.params.id]);
  if (!r.affectedRows) return res.status(404).json({ error: 'Employee not found' });
  res.status(204).end();
});

module.exports = router;
