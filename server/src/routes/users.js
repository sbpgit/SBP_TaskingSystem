const express = require('express');
const { getPool } = require('../db');
const { isSuperAdmin, inTeam } = require('../middleware/auth');

const router = express.Router();

// Lightweight list of active people, used for assignee / lead pickers.
// ?team_id= limits it to one client. Non-Super Admins only ever get people from their own clients.
// Full employee records live under /api/employees.
router.get('/', async (req, res) => {
  const teamId = req.query.team_id ? Number(req.query.team_id) : null;
  let where = "u.status = 'active'";
  const values = [];
  if (teamId) {
    if (!isSuperAdmin(req.user) && !inTeam(req.user, teamId)) return res.json([]);
    where += ' AND EXISTS (SELECT 1 FROM team_members tm WHERE tm.user_id = u.id AND tm.team_id = ?)';
    values.push(teamId);
  } else if (!isSuperAdmin(req.user)) {
    if (!req.user.team_ids.length) return res.json([]);
    where += ' AND EXISTS (SELECT 1 FROM team_members tm WHERE tm.user_id = u.id AND tm.team_id IN (?))';
    values.push(req.user.team_ids);
  }
  const [rows] = await getPool().query(
    `SELECT u.id, u.name, u.email, u.role FROM users u WHERE ${where}
     ORDER BY FIELD(u.role, 'manager', 'team_lead', 'member', 'super_admin'), u.name`,
    values
  );
  res.json(rows);
});

module.exports = router;
