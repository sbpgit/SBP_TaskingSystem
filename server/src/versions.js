// Project versions: time-boxed releases/sprints. Each version has its own epics, stories, tasks and bugs,
// and the Board, Backlog and Epics pages show one version at a time. Super Admins and the client's Managers
// create, edit and delete versions and move work between them.
const { isDone } = require('./stages');

const pad = (n) => String(n).padStart(2, '0');
const localDate = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const addDays = (dateStr, days) => {
  const d = new Date(`${dateStr}T00:00:00`);
  d.setDate(d.getDate() + days);
  return localDate(d);
};

// upcoming: starts later; active: today is inside its dates; completed: its end date has passed.
const statusOf = (v, today = localDate()) => (v.start_date > today ? 'upcoming' : v.end_date < today ? 'completed' : 'active');

// The version a page opens on: the active one (earliest start if several overlap), else the next upcoming one,
// else the most recent.
function currentVersion(versions, today = localDate()) {
  return (
    versions.find((v) => statusOf(v, today) === 'active') ||
    versions.find((v) => statusOf(v, today) === 'upcoming') ||
    versions[versions.length - 1] ||
    null
  );
}

async function getVersions(db, projectId) {
  const [rows] = await db.query(
    `SELECT v.id, v.name, v.goal, v.start_date, v.end_date,
            (SELECT COUNT(*) FROM issues i WHERE i.version_id = v.id) AS task_count,
            (SELECT COUNT(*) FROM issues i WHERE i.version_id = v.id AND ${isDone('i')}) AS done_count
     FROM project_versions v WHERE v.project_id = ? ORDER BY v.start_date, v.id`,
    [projectId]
  );
  const today = localDate();
  return rows.map((v) => ({ ...v, status: statusOf(v, today) }));
}

async function findVersion(db, projectId, versionId) {
  if (!versionId) return null;
  const [rows] = await db.query('SELECT id, name, start_date, end_date FROM project_versions WHERE id = ? AND project_id = ?', [
    versionId,
    projectId,
  ]);
  return rows[0] || null;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const validDate = (s) => DATE_RE.test(s) && !Number.isNaN(new Date(`${s}T00:00:00`).getTime()) && localDate(new Date(`${s}T00:00:00`)) === s;

// Checks { name, start_date, end_date, goal }. With `partial`, missing fields keep their current value (`current`).
function validateVersion(body, current = {}) {
  const v = {
    name: body.name !== undefined ? String(body.name || '').trim() : current.name,
    start_date: body.start_date !== undefined ? String(body.start_date || '') : current.start_date,
    end_date: body.end_date !== undefined ? String(body.end_date || '') : current.end_date,
    goal: body.goal !== undefined ? String(body.goal || '').trim() || null : current.goal ?? null,
  };
  if (!v.name) return { error: 'Version name is required' };
  if (v.name.length > 60) return { error: 'Version name can be at most 60 characters' };
  if (!v.start_date || !validDate(v.start_date)) return { error: 'Choose a valid start date' };
  if (!v.end_date || !validDate(v.end_date)) return { error: 'Choose a valid end date' };
  if (v.end_date < v.start_date) return { error: 'The end date must be on or after the start date' };
  if (v.goal && v.goal.length > 1000) return { error: 'Goal can be at most 1000 characters' };
  return { version: v };
}

// First version of a new project: two weeks starting today unless given.
const defaultVersion = () => {
  const start = localDate();
  return { name: 'Version 1', start_date: start, end_date: addDays(start, 13), goal: null };
};

async function insertVersion(db, projectId, v) {
  const [r] = await db.query('INSERT INTO project_versions (project_id, name, goal, start_date, end_date) VALUES (?, ?, ?, ?, ?)', [
    projectId,
    v.name,
    v.goal || null,
    v.start_date,
    v.end_date,
  ]);
  return r.insertId;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const niceDate = (s) => `${Number(s.slice(8, 10))} ${MONTHS[Number(s.slice(5, 7)) - 1]} ${s.slice(0, 4)}`;

// A task's due date must fall inside its version's dates. Returns an error message or null.
function dueDateError(version, due) {
  if (!due || !version) return null;
  if (due < version.start_date || due > version.end_date) {
    return `Due date must be within ${version.name}: ${niceDate(version.start_date)} to ${niceDate(version.end_date)}`;
  }
  return null;
}

// The due date a task gets when it moves into an epic of another version: the epic's own due date, or, when the
// epic has none (or one outside its version), the end date of the epic's version.
async function epicDueDate(db, epicId) {
  const [[e]] = await db.query(
    'SELECT i.due_date, v.start_date, v.end_date FROM issues i LEFT JOIN project_versions v ON v.id = i.version_id WHERE i.id = ?',
    [epicId]
  );
  if (!e) return null;
  const inside = e.due_date && (!e.start_date || (e.due_date >= e.start_date && e.due_date <= e.end_date));
  return inside ? e.due_date : e.end_date || null;
}

module.exports = {
  epicDueDate,
  dueDateError,
  localDate,
  addDays,
  statusOf,
  currentVersion,
  getVersions,
  findVersion,
  validateVersion,
  defaultVersion,
  insertVersion,
};
