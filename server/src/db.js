const fs = require('fs');
const path = require('path');
const mysql = require('mysql2/promise');
const { DEFAULT_STAGES, insertStages } = require('./stages');

let pool;

function connectionConfig() {
  return {
    host: process.env.DB_HOST || 'localhost',
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
  };
}

// Creates the database (if missing), the connection pool, and all tables.
async function initDb() {
  const dbName = process.env.DB_NAME || 'ticketing_system';
  if (!/^[A-Za-z0-9_]+$/.test(dbName)) throw new Error('DB_NAME may only contain letters, digits and underscores');

  const conn = await mysql.createConnection(connectionConfig());
  await conn.query(`CREATE DATABASE IF NOT EXISTS \`${dbName}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
  await conn.end();

  pool = mysql.createPool({
    ...connectionConfig(),
    database: dbName,
    waitForConnections: true,
    connectionLimit: 10,
    multipleStatements: true,
    dateStrings: true,
  });

  const schema = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');
  await pool.query(schema);
  await migrate(dbName);
  return pool;
}

// Upgrades databases created by earlier versions of the app.
// Each step is idempotent, so it is safe to run on every startup.
const ROLE_ENUM = "ENUM('super_admin','manager','team_lead','member') NOT NULL DEFAULT 'member'";
// Used only while converting the old 'admin' role.
const TRANSITION_ROLE_ENUM = "ENUM('admin','super_admin','manager','team_lead','member') NOT NULL DEFAULT 'member'";
const USER_COLUMNS = [
  ['role', ROLE_ENUM],
  ['employee_code', 'VARCHAR(20) NULL UNIQUE'],
  ['phone', 'VARCHAR(30) NULL'],
  ['designation', 'VARCHAR(100) NULL'],
  ['department', 'VARCHAR(100) NULL'],
  ['status', "ENUM('active','inactive') NOT NULL DEFAULT 'active'"],
  ['joined_on', 'DATE NULL'],
];

async function migrate(dbName) {
  const [existing] = await pool.query(
    "SELECT COLUMN_NAME, COLUMN_TYPE FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'users'",
    [dbName]
  );
  const types = Object.fromEntries(existing.map((c) => [c.COLUMN_NAME, c.COLUMN_TYPE]));

  for (const [name, def] of USER_COLUMNS) {
    if (!types[name]) await pool.query(`ALTER TABLE users ADD COLUMN ${name} ${def}`);
  }
  // Older versions had a global 'admin' (Manager) role. Those accounts had access to everything,
  // so they become Super Admins; team Managers are then assigned per team.
  if (types.role && !types.role.includes('super_admin')) {
    await pool.query(`ALTER TABLE users MODIFY COLUMN role ${TRANSITION_ROLE_ENUM}`);
    await pool.query("UPDATE users SET role = 'super_admin' WHERE role = 'admin'");
    await pool.query(`ALTER TABLE users MODIFY COLUMN role ${ROLE_ENUM}`);
  }

  // Earlier versions stored one team per user in users.team_id. Membership now lives in team_members
  // (so a Manager can belong to several clients): copy the old values over, then drop the column.
  if (types.team_id) {
    await pool.query(
      "INSERT IGNORE INTO team_members (team_id, user_id) SELECT team_id, id FROM users WHERE team_id IS NOT NULL AND role <> 'super_admin'"
    );
    const [fk] = await pool.query(
      `SELECT CONSTRAINT_NAME FROM information_schema.KEY_COLUMN_USAGE
       WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'users' AND COLUMN_NAME = 'team_id' AND REFERENCED_TABLE_NAME IS NOT NULL`,
      [dbName]
    );
    for (const { CONSTRAINT_NAME } of fk) await pool.query(`ALTER TABLE users DROP FOREIGN KEY \`${CONSTRAINT_NAME}\``);
    await pool.query('ALTER TABLE users DROP COLUMN team_id');
  }

  // Epic linking: a story/task/bug may belong to an epic (another issue of type 'epic' in the same project).
  const [epicCol] = await pool.query(
    "SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'issues' AND COLUMN_NAME = 'epic_id'",
    [dbName]
  );
  if (!epicCol.length) {
    await pool.query('ALTER TABLE issues ADD COLUMN epic_id INT NULL AFTER project_id');
    await pool.query('ALTER TABLE issues ADD CONSTRAINT fk_issues_epic FOREIGN KEY (epic_id) REFERENCES issues(id) ON DELETE SET NULL');
  }

  // Projects belong to a team (client). Older projects get no team: only Super Admins see them until one is set.
  const [projTeam] = await pool.query(
    "SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'projects' AND COLUMN_NAME = 'team_id'",
    [dbName]
  );
  if (!projTeam.length) {
    await pool.query('ALTER TABLE projects ADD COLUMN team_id INT NULL AFTER description');
    await pool.query('ALTER TABLE projects ADD CONSTRAINT fk_projects_team FOREIGN KEY (team_id) REFERENCES teams(id) ON DELETE SET NULL');
  }

  // Teams no longer have a single lead (Managers and Team Leads are roles of the team's members).
  const [teamLeadFk] = await pool.query(
    `SELECT CONSTRAINT_NAME FROM information_schema.KEY_COLUMN_USAGE
     WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'teams' AND COLUMN_NAME = 'lead_id' AND REFERENCED_TABLE_NAME IS NOT NULL`,
    [dbName]
  );
  for (const { CONSTRAINT_NAME } of teamLeadFk) {
    await pool.query(`ALTER TABLE teams DROP FOREIGN KEY \`${CONSTRAINT_NAME}\``);
  }
  const [teamLeadCol] = await pool.query(
    "SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'teams' AND COLUMN_NAME = 'lead_id'",
    [dbName]
  );
  if (teamLeadCol.length) await pool.query('ALTER TABLE teams DROP COLUMN lead_id');

  // Projects have their own stages. Task status was a fixed list (ENUM); it now holds a stage key.
  const [[statusCol]] = await pool.query(
    "SELECT DATA_TYPE FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'issues' AND COLUMN_NAME = 'status'",
    [dbName]
  );
  if (statusCol?.DATA_TYPE === 'enum') {
    await pool.query("ALTER TABLE issues MODIFY COLUMN status VARCHAR(40) NOT NULL DEFAULT 'todo'");
  }
  // Projects without stages (all projects before this change) get the original four.
  const [noStages] = await pool.query(
    'SELECT p.id FROM projects p WHERE NOT EXISTS (SELECT 1 FROM project_stages s WHERE s.project_id = p.id)'
  );
  for (const { id } of noStages) await insertStages(pool, id, DEFAULT_STAGES);


  // Give existing accounts an employee code.
  const [noCode] = await pool.query('SELECT id FROM users WHERE employee_code IS NULL');
  for (const { id } of noCode) {
    try {
      await pool.query('UPDATE users SET employee_code = ? WHERE id = ?', [defaultEmployeeCode(id), id]);
    } catch (err) {
      if (err.code !== 'ER_DUP_ENTRY') throw err; // code already taken manually; leave blank
    }
  }

  // There must always be at least one active Super Admin; promote the oldest active user if none exists.
  const [[{ admins }]] = await pool.query("SELECT COUNT(*) AS admins FROM users WHERE role = 'super_admin' AND status = 'active'");
  if (!admins) {
    await pool.query("UPDATE users SET role = 'super_admin' WHERE status = 'active' ORDER BY id LIMIT 1");
  }
  // Super Admins work across all clients, so they are never members of one.
  await pool.query("DELETE tm FROM team_members tm JOIN users u ON u.id = tm.user_id WHERE u.role = 'super_admin'");
  await fixProjectLeads(pool);
}

const defaultEmployeeCode = (id) => `EMP${String(id).padStart(4, '0')}`;

// A project lead must be an active Team Lead or Manager who belongs to the project's client.
// Called after people change role, status or clients; clears leads that are no longer valid.
async function fixProjectLeads(db, userIds) {
  const only = userIds?.length ? 'AND u.id IN (?)' : '';
  await db.query(
    `UPDATE projects p JOIN users u ON u.id = p.lead_id
     SET p.lead_id = NULL
     WHERE (u.status <> 'active' OR u.role NOT IN ('manager', 'team_lead') OR p.team_id IS NULL
            OR NOT EXISTS (SELECT 1 FROM team_members tm WHERE tm.team_id = p.team_id AND tm.user_id = u.id)) ${only}`,
    userIds?.length ? [userIds] : []
  );
}

// Is the user a member of the client?
async function isTeamMember(db, userId, teamId) {
  if (!userId || !teamId) return false;
  const [rows] = await db.query('SELECT 1 FROM team_members WHERE team_id = ? AND user_id = ?', [teamId, userId]);
  return rows.length > 0;
}

// Team Members see only the projects where they have a task assigned to them (or one they created).
// Use inside a query on `projects p`, passing the user's id twice.
const MEMBER_PROJECT_SQL = 'p.id IN (SELECT i.project_id FROM issues i WHERE i.assignee_id = ? OR i.reporter_id = ?)';

// Whether the user may open this project (on top of the client check): always, except a Team Member without a task in it.
async function seesProject(db, user, projectId) {
  if (user.role !== 'member') return true;
  const [rows] = await db.query(
    'SELECT 1 FROM issues WHERE project_id = ? AND (assignee_id = ? OR reporter_id = ?) LIMIT 1',
    [projectId, user.id, user.id]
  );
  return rows.length > 0;
}

// Replaces a user's client memberships (anyone except Super Admins can belong to several clients).
async function setUserTeams(db, userId, teamIds) {
  await db.query('DELETE FROM team_members WHERE user_id = ?', [userId]);
  if (teamIds.length) await db.query('INSERT INTO team_members (team_id, user_id) VALUES ?', [teamIds.map((t) => [t, userId])]);
}

function getPool() {
  if (!pool) throw new Error('Database not initialised');
  return pool;
}

module.exports = { initDb, getPool, defaultEmployeeCode, fixProjectLeads, isTeamMember, setUserTeams, MEMBER_PROJECT_SQL, seesProject };
