const fs = require('fs');
const path = require('path');
const { insertStages, normalizeProjectWorkflow } = require('./stages');
const { localDate, addDays } = require('./versions');

let pool;

// DB_CLIENT=sqlite (default): a local file, no database server needed. DB_CLIENT=mysql: a MySQL server.
const dbClient = () => (process.env.DB_CLIENT || 'sqlite').toLowerCase();

function connectionConfig() {
  return {
    host: process.env.DB_HOST || 'localhost',
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
  };
}

// Opens the database and creates/upgrades all tables.
async function initDb() {
  const client = dbClient();
  if (client === 'sqlite') {
    const file = path.resolve(__dirname, '..', process.env.SQLITE_FILE || 'data/ticketing.db');
    pool = require('./sqlite').open(file);
    pool.exec(fs.readFileSync(path.join(__dirname, 'schema.sqlite.sql'), 'utf8'));
    await migrateCommon();
    return pool;
  }
  if (client !== 'mysql') throw new Error(`DB_CLIENT must be "sqlite" or "mysql" (got "${client}")`);
  return initMysql();
}

// Creates the MySQL database (if missing), the connection pool, and all tables.
async function initMysql() {
  const mysql = require('mysql2/promise');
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
  pool.dialect = 'mysql';
  await migrate(dbName);
  await migrateCommon();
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

// Upgrades MySQL databases created by earlier versions (SQLite databases always start from the current schema).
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
}

async function hasColumn(table, column) {
  if (pool.dialect === 'sqlite') {
    const [cols] = await pool.query(`PRAGMA table_info(${table})`);
    return cols.some((c) => c.name === column);
  }
  const [rows] = await pool.query(
    'SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?',
    [table, column]
  );
  return rows.length > 0;
}

// Stage category "in_review" (added after "todo", "in_progress", "done"). Returns true when the database was upgraded.
async function addInReviewCategory() {
  if (pool.dialect === 'sqlite') {
    const [[t]] = await pool.query("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'project_stages'");
    if (!t || t.sql.includes('in_review')) return false;
    // SQLite cannot change a CHECK constraint: rebuild the table (nothing references it by foreign key).
    pool.exec(`
      BEGIN;
      CREATE TABLE project_stages_new (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        stage_key TEXT NOT NULL,
        name TEXT NOT NULL,
        category TEXT NOT NULL DEFAULT 'in_progress' CHECK (category IN ('todo','in_progress','in_review','done')),
        position INTEGER NOT NULL DEFAULT 0,
        UNIQUE (project_id, stage_key)
      );
      INSERT INTO project_stages_new (id, project_id, stage_key, name, category, position)
        SELECT id, project_id, stage_key, name, category, position FROM project_stages;
      DROP TABLE project_stages;
      ALTER TABLE project_stages_new RENAME TO project_stages;
      COMMIT;`);
    return true;
  }
  const [[col]] = await pool.query(
    "SELECT COLUMN_TYPE FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'project_stages' AND COLUMN_NAME = 'category'"
  );
  if (!col || col.COLUMN_TYPE.includes('in_review')) return false;
  await pool.query("ALTER TABLE project_stages MODIFY COLUMN category ENUM('todo','in_progress','in_review','done') NOT NULL DEFAULT 'in_progress'");
  return true;
}

// Data fixes for both databases, safe to run on every startup.
async function migrateCommon() {
  // The default "In Review" stage counted as "In progress" before "In review" existed; switch it once, on upgrade.
  if (await addInReviewCategory()) {
    await pool.query("UPDATE project_stages SET category = 'in_review' WHERE stage_key = 'in_review' AND name = 'In Review' AND category = 'in_progress'");
  }

  // Versions: every task belongs to a version of its project.
  if (!(await hasColumn('issues', 'version_id'))) {
    if (pool.dialect === 'sqlite') {
      await pool.query('ALTER TABLE issues ADD COLUMN version_id INTEGER NULL REFERENCES project_versions(id) ON DELETE SET NULL');
    } else {
      await pool.query('ALTER TABLE issues ADD COLUMN version_id INT NULL AFTER epic_id');
      await pool.query(
        'ALTER TABLE issues ADD CONSTRAINT fk_issues_version FOREIGN KEY (version_id) REFERENCES project_versions(id) ON DELETE SET NULL'
      );
    }
  }
  if (pool.dialect === 'sqlite') await pool.query('CREATE INDEX IF NOT EXISTS idx_issues_version ON issues (version_id)');

  // Test scripts: runs that came from a test set, a comment on each executed step, and evidence files on a step.
  const addColumn = async (table, column, sqliteType, mysqlType, ref) => {
    if (await hasColumn(table, column)) return;
    if (pool.dialect === 'sqlite') {
      await pool.query(`ALTER TABLE ${table} ADD COLUMN ${column} ${sqliteType}${ref ? ` REFERENCES ${ref}` : ''}`);
    } else {
      await pool.query(`ALTER TABLE ${table} ADD COLUMN ${column} ${mysqlType}`);
      if (ref) await pool.query(`ALTER TABLE ${table} ADD CONSTRAINT fk_${table}_${column} FOREIGN KEY (${column}) REFERENCES ${ref}`);
    }
  };
  await addColumn('test_runs', 'issue_set_id', 'INTEGER NULL', 'INT NULL', 'issue_test_sets(id) ON DELETE CASCADE');
  await addColumn('test_run_steps', 'comment', 'TEXT', 'TEXT NULL');
  await addColumn('attachments', 'run_step_id', 'INTEGER NULL', 'INT NULL', 'test_run_steps(id) ON DELETE CASCADE');
  // A task's status inside its stage (e.g. Unit Testing in In Progress); see stages.js.
  await addColumn('issues', 'substatus', 'TEXT NULL', 'VARCHAR(40) NULL');
  // The status before Hold / Cancelled, for Resume / Reopen.
  await addColumn('issues', 'substatus_before', 'TEXT NULL', 'VARCHAR(40) NULL');
  // Where a test script was first created: 'library' (Test Scripts menu), 'task' (from a task) or 'set' (inside a test set).
  await addColumn('test_plans', 'origin', "TEXT NOT NULL DEFAULT 'library'", "VARCHAR(10) NOT NULL DEFAULT 'library'");
  if (pool.dialect === 'sqlite') {
    await pool.query('CREATE INDEX IF NOT EXISTS idx_test_runs_set ON test_runs (issue_set_id)');
    await pool.query('CREATE INDEX IF NOT EXISTS idx_attachments_step ON attachments (run_step_id)');
  }
  // Projects from before versions get "Version 1" (from the project's start until two weeks from now) holding all their tasks.
  const [noVersion] = await pool.query(
    'SELECT p.id, p.created_at FROM projects p WHERE NOT EXISTS (SELECT 1 FROM project_versions v WHERE v.project_id = p.id)'
  );
  const today = localDate();
  for (const p of noVersion) {
    const start = String(p.created_at || today).slice(0, 10);
    await pool.query('INSERT INTO project_versions (project_id, name, start_date, end_date) VALUES (?, ?, ?, ?)', [
      p.id, 'Version 1', start < today ? start : today, addDays(today, 13),
    ]);
  }
  await pool.query(
    `UPDATE issues SET version_id = (SELECT MIN(v.id) FROM project_versions v WHERE v.project_id = issues.project_id)
     WHERE version_id IS NULL`
  );
  // Projects without stages (all projects before this change) get the original four.
  const [noStages] = await pool.query(
    'SELECT p.id FROM projects p WHERE NOT EXISTS (SELECT 1 FROM project_stages s WHERE s.project_id = p.id)'
  );
  for (const { id } of noStages) await insertStages(pool, id);
  await standardWorkflow();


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
    const [[oldest]] = await pool.query("SELECT id FROM users WHERE status = 'active' ORDER BY id LIMIT 1");
    if (oldest) await pool.query("UPDATE users SET role = 'super_admin' WHERE id = ?", [oldest.id]);
  }
  // Super Admins work across all clients, so they are never members of one.
  await pool.query("DELETE FROM team_members WHERE user_id IN (SELECT id FROM users WHERE role = 'super_admin')");
  await fixProjectLeads(pool);
}

// Every project uses exactly the five standard stages and the standard transitions (see stages.js). Checked at every
// startup; projects that are already standard are not changed. Any change (stage renamed, stage added, tasks moved out
// of a stage that goes away, transitions replaced) is printed, so nothing is changed silently.
async function standardWorkflow() {
  const [projects] = await pool.query('SELECT id, project_key FROM projects ORDER BY id');
  for (const p of projects) {
    await normalizeProjectWorkflow(pool, p.id, (text) => console.log(`[workflow] ${p.project_key}: ${text}`));
  }
}

const defaultEmployeeCode = (id) => `EMP${String(id).padStart(4, '0')}`;

// A project lead must be an active Team Lead or Manager who belongs to the project's client.
// Called after people change role, status or clients; clears leads that are no longer valid.
async function fixProjectLeads(db, userIds) {
  const only = userIds?.length ? 'AND lead_id IN (?)' : '';
  await db.query(
    `UPDATE projects SET lead_id = NULL
     WHERE lead_id IS NOT NULL ${only}
       AND (team_id IS NULL OR NOT EXISTS (
         SELECT 1 FROM users u JOIN team_members tm ON tm.user_id = u.id
         WHERE u.id = projects.lead_id AND u.status = 'active' AND u.role IN ('manager', 'team_lead') AND tm.team_id = projects.team_id))`,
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
