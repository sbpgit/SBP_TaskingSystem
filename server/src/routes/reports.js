// Reports: a one-page overview of a project or of an employee (counts by type, stage, priority, person, epic, version).
//
// Who sees what:
//   Project report  - anyone who can open the project. The per-person breakdown is for Super Admins, the client's
//                     Managers and the project's lead; everyone else sees only their own row.
//   Employee report - Super Admins: anyone, all projects. Managers: people in their clients, their clients' projects.
//                     Team Leads: themselves, plus people in the clients of projects they lead (only those projects).
//                     Team Members: only themselves.
const express = require('express');
const { getPool, MEMBER_PROJECT_SQL, seesProject } = require('../db');
const { getStages } = require('../stages');
const { getVersions, localDate } = require('../versions');
const { isSuperAdmin, canViewTeam, canManageProjectIssues } = require('../middleware/auth');

const router = express.Router();

const TYPE_LETTER = { epic: 'E', story: 'S', task: 'T', bug: 'B' };
const TYPES = ['epic', 'story', 'task', 'bug'];
const PRIORITIES = ['highest', 'high', 'medium', 'low', 'lowest'];
const CATEGORIES = ['todo', 'in_progress', 'in_review', 'done'];

// Every task row the reports need, with its stage category.
const TASK_SELECT = `
  SELECT i.id, i.project_id, p.project_key, p.name AS project_name, i.number, i.title, i.type, i.status, i.priority,
         i.assignee_id, i.reporter_id, i.epic_id, i.version_id, i.due_date, i.updated_at,
         st.name AS status_name, COALESCE(st.category, 'todo') AS category, v.name AS version_name
  FROM issues i
  JOIN projects p ON p.id = i.project_id
  LEFT JOIN project_stages st ON st.project_id = i.project_id AND st.stage_key = i.status
  LEFT JOIN project_versions v ON v.id = i.version_id`;

const keyOf = (t) => `${t.project_key}-${TYPE_LETTER[t.type] || 'T'}${t.number}`;
const emptyCounts = () => ({ total: 0, todo: 0, in_progress: 0, in_review: 0, done: 0, overdue: 0 });
function add(counts, t, today) {
  counts.total += 1;
  counts[t.category] = (counts[t.category] || 0) + 1;
  if (t.category !== 'done' && t.due_date && t.due_date < today) counts.overdue += 1;
  return counts;
}

// ---- Which projects and people the user may report on ----

// Projects the user can open (same rule as the Projects page).
async function visibleProjects(db, user) {
  const base = `SELECT p.id, p.project_key AS \`key\`, p.name, p.team_id, p.lead_id, t.name AS team_name, u.name AS lead_name
                FROM projects p LEFT JOIN teams t ON t.id = p.team_id LEFT JOIN users u ON u.id = p.lead_id`;
  if (isSuperAdmin(user)) return (await db.query(`${base} ORDER BY t.name, p.name`))[0];
  if (!user.team_ids.length) return [];
  const member = user.role === 'member';
  const [rows] = await db.query(
    `${base} WHERE p.team_id IN (?)${member ? ` AND ${MEMBER_PROJECT_SQL}` : ''} ORDER BY t.name, p.name`,
    member ? [user.team_ids, user.id, user.id] : [user.team_ids]
  );
  return rows;
}

// For an employee report: the project ids whose data the viewer may see about `target` (null = all projects),
// or false when the viewer may not see this employee at all.
async function employeeScope(db, viewer, target) {
  if (isSuperAdmin(viewer)) return null;
  const targetTeams = target.team_ids;
  if (viewer.id === target.id) return (await visibleProjects(db, viewer)).map((p) => p.id);
  if (viewer.role === 'manager') {
    if (!targetTeams.some((t) => viewer.team_ids.includes(t))) return false;
    const [rows] = await db.query('SELECT id FROM projects WHERE team_id IN (?)', [viewer.team_ids]);
    return rows.map((r) => r.id);
  }
  if (viewer.role === 'team_lead') {
    const [led] = await db.query('SELECT id, team_id FROM projects WHERE lead_id = ? AND team_id IN (?)', [
      viewer.id,
      viewer.team_ids.length ? viewer.team_ids : [0],
    ]);
    if (!led.some((p) => targetTeams.includes(p.team_id))) return false;
    return led.filter((p) => targetTeams.includes(p.team_id)).map((p) => p.id);
  }
  return false; // Team Members see only themselves
}

async function loadPerson(db, id) {
  const [[u]] = await db.query(
    `SELECT u.id, u.name, u.email, u.role, u.status, u.designation, u.department,
            (SELECT GROUP_CONCAT(tm.team_id) FROM team_members tm WHERE tm.user_id = u.id) AS team_ids,
            (SELECT GROUP_CONCAT(t.name ORDER BY t.name SEPARATOR ', ') FROM team_members tm JOIN teams t ON t.id = tm.team_id
              WHERE tm.user_id = u.id) AS team_names
     FROM users u WHERE u.id = ?`,
    [id]
  );
  if (!u) return null;
  return { ...u, team_ids: u.team_ids ? String(u.team_ids).split(',').map(Number) : [] };
}

// ---- Index: what can I report on? ----
router.get('/', async (req, res) => {
  const db = getPool();
  const user = req.user;
  const projects = await visibleProjects(db, user);
  let ids = [];
  if (projects.length) {
    const [counts] = await db.query(
      `SELECT i.project_id, COUNT(*) AS total,
              SUM(CASE WHEN st.category = 'done' THEN 1 ELSE 0 END) AS done
       FROM issues i LEFT JOIN project_stages st ON st.project_id = i.project_id AND st.stage_key = i.status
       WHERE i.project_id IN (?) GROUP BY i.project_id`,
      [projects.map((p) => p.id)]
    );
    const byId = Object.fromEntries(counts.map((c) => [c.project_id, c]));
    for (const p of projects) {
      p.total = Number(byId[p.id]?.total || 0);
      p.done = Number(byId[p.id]?.done || 0);
    }
  }

  // People: Super Admins everyone; Managers their clients' people; Team Leads people in the clients of projects
  // they lead; Team Members themselves.
  if (isSuperAdmin(user)) {
    [ids] = await db.query('SELECT id FROM users');
  } else if (user.role === 'manager' && user.team_ids.length) {
    [ids] = await db.query('SELECT DISTINCT user_id AS id FROM team_members WHERE team_id IN (?)', [user.team_ids]);
  } else if (user.role === 'team_lead') {
    [ids] = await db.query(
      `SELECT DISTINCT tm.user_id AS id FROM team_members tm
       JOIN projects p ON p.team_id = tm.team_id WHERE p.lead_id = ?`,
      [user.id]
    );
  }
  const idList = [...new Set([user.id, ...ids.map((r) => r.id)])];
  const [people] = await db.query(
    `SELECT u.id, u.name, u.role, u.status, u.designation,
            (SELECT GROUP_CONCAT(t.name ORDER BY t.name SEPARATOR ', ') FROM team_members tm JOIN teams t ON t.id = tm.team_id
              WHERE tm.user_id = u.id) AS team_names
     FROM users u WHERE u.id IN (?) ORDER BY FIELD(u.status, 'active', 'inactive'), u.name`,
    [idList]
  );
  res.json({ projects, people });
});

// ---- Project report ----
router.get('/projects/:id', async (req, res) => {
  const db = getPool();
  const [[project]] = await db.query(
    `SELECT p.id, p.project_key AS \`key\`, p.name, p.team_id, p.lead_id, t.name AS team_name, u.name AS lead_name
     FROM projects p LEFT JOIN teams t ON t.id = p.team_id LEFT JOIN users u ON u.id = p.lead_id WHERE p.id = ?`,
    [req.params.id]
  );
  if (!project) return res.status(404).json({ error: 'Project not found' });
  if (!canViewTeam(req.user, project.team_id)) return res.status(403).json({ error: 'This project belongs to another client' });
  if (!(await seesProject(db, req.user, project.id))) return res.status(403).json({ error: 'You have no tasks in this project' });

  const versions = await getVersions(db, project.id);
  const versionId = Number(req.query.version) || null;
  if (versionId && !versions.some((v) => v.id === versionId)) return res.status(400).json({ error: 'Version not found' });
  const stages = await getStages(db, project.id);
  const [tasks] = await db.query(
    `${TASK_SELECT} WHERE i.project_id = ?${versionId ? ' AND i.version_id = ?' : ''}`,
    versionId ? [project.id, versionId] : [project.id]
  );
  const today = localDate();
  const seeAll = canManageProjectIssues(req.user, project); // Super Admin, client Manager, project lead

  const totals = { ...emptyCounts(), unassigned: 0, due_soon: 0 };
  const byType = Object.fromEntries(TYPES.map((t) => [t, { ...emptyCounts(), stages: {} }]));
  const byStage = Object.fromEntries(stages.map((s) => [s.key, 0]));
  const byPriority = Object.fromEntries(PRIORITIES.map((p) => [p, { total: 0, open: 0 }]));
  const people = new Map();
  const epics = new Map();
  const soon = localDate(new Date(Date.now() + 7 * 86400000));

  for (const t of tasks) {
    add(totals, t, today);
    if (!t.assignee_id && t.category !== 'done') totals.unassigned += 1;
    if (t.category !== 'done' && t.due_date && t.due_date >= today && t.due_date <= soon) totals.due_soon += 1;
    add(byType[t.type], t, today);
    byType[t.type].stages[t.status] = (byType[t.type].stages[t.status] || 0) + 1;
    if (t.status in byStage) byStage[t.status] += 1;
    byPriority[t.priority].total += 1;
    if (t.category !== 'done') byPriority[t.priority].open += 1;
    if (t.type !== 'epic') {
      const key = t.assignee_id || 0;
      if (!people.has(key)) people.set(key, { user_id: t.assignee_id, ...emptyCounts() });
      add(people.get(key), t, today);
    }
    if (t.type === 'epic') {
      epics.set(t.id, {
        id: t.id, key: keyOf(t), title: t.title, status_name: t.status_name, category: t.category,
        assignee_id: t.assignee_id, version_name: t.version_name, due_date: t.due_date, total: 0, done: 0, active: 0,
      });
    }
  }
  for (const t of tasks) {
    const e = t.epic_id && epics.get(t.epic_id);
    if (!e) continue;
    e.total += 1;
    if (t.category === 'done') e.done += 1;
    else if (t.category === 'in_progress' || t.category === 'in_review') e.active += 1;
  }

  // Names for people and epic assignees.
  const userIds = [...new Set([...people.keys(), ...[...epics.values()].map((e) => e.assignee_id)].filter(Boolean))];
  const names = {};
  if (userIds.length) {
    const [rows] = await db.query('SELECT id, name, role FROM users WHERE id IN (?)', [userIds]);
    for (const r of rows) names[r.id] = r;
  }
  let peopleRows = [...people.values()]
    .map((p) => ({ ...p, name: p.user_id ? names[p.user_id]?.name : null, role: p.user_id ? names[p.user_id]?.role : null }))
    .sort((a, b) => (!a.user_id) - (!b.user_id) || b.total - a.total || String(a.name).localeCompare(String(b.name)));
  if (!seeAll) peopleRows = peopleRows.filter((p) => p.user_id === req.user.id);

  res.json({
    project,
    versions: versions.map(({ id, name, status, start_date, end_date }) => ({ id, name, status, start_date, end_date })),
    version_id: versionId,
    stages,
    totals,
    by_type: byType,
    by_stage: stages.map((s) => ({ ...s, count: byStage[s.key] })),
    by_priority: PRIORITIES.map((p) => ({ priority: p, ...byPriority[p] })),
    people: peopleRows,
    sees_everyone: seeAll,
    epics: [...epics.values()]
      .map((e) => ({ ...e, assignee_name: names[e.assignee_id]?.name || null }))
      .sort((a, b) => CATEGORIES.indexOf(a.category) - CATEGORIES.indexOf(b.category) || a.key.localeCompare(b.key, undefined, { numeric: true })),
    by_version: versionId
      ? []
      : versions.map((v) => {
          const c = emptyCounts();
          for (const t of tasks) if (t.version_id === v.id) add(c, t, today);
          return { id: v.id, name: v.name, status: v.status, start_date: v.start_date, end_date: v.end_date, ...c };
        }),
  });
});

// ---- Employee report ----
router.get('/people/:id', async (req, res) => {
  const db = getPool();
  const id = req.params.id === 'me' ? req.user.id : Number(req.params.id);
  const person = await loadPerson(db, id);
  if (!person) return res.status(404).json({ error: 'Employee not found' });
  const scope = await employeeScope(db, req.user, person);
  if (scope === false) {
    return res.status(403).json({
      error:
        req.user.role === 'member'
          ? 'You can see only your own report'
          : req.user.role === 'team_lead'
            ? 'You can see reports of people in the projects you lead'
            : 'This employee is not in your clients',
    });
  }
  if (Array.isArray(scope) && !scope.length) {
    return res.json({ person, scope: 'none', totals: { ...emptyCounts(), reported: 0 }, projects: [], by_type: {}, by_priority: [], open_tasks: [], recently_done: [] });
  }

  const where = scope ? ' AND i.project_id IN (?)' : '';
  const [tasks] = await db.query(`${TASK_SELECT} WHERE i.assignee_id = ?${where}`, scope ? [person.id, scope] : [person.id]);
  const [[{ reported }]] = await db.query(
    `SELECT COUNT(*) AS reported FROM issues i WHERE i.reporter_id = ?${where}`,
    scope ? [person.id, scope] : [person.id]
  );
  const today = localDate();
  const totals = { ...emptyCounts(), reported: Number(reported) };
  const projects = new Map();
  const byType = Object.fromEntries(TYPES.map((t) => [t, { ...emptyCounts() }]));
  const byPriority = Object.fromEntries(PRIORITIES.map((p) => [p, { total: 0, open: 0 }]));
  for (const t of tasks) {
    add(totals, t, today);
    add(byType[t.type], t, today);
    byPriority[t.priority].total += 1;
    if (t.category !== 'done') byPriority[t.priority].open += 1;
    if (!projects.has(t.project_id)) {
      projects.set(t.project_id, { id: t.project_id, key: t.project_key, name: t.project_name, ...emptyCounts() });
    }
    add(projects.get(t.project_id), t, today);
  }
  const shape = (t) => ({
    id: t.id, key: keyOf(t), title: t.title, type: t.type, priority: t.priority, status_name: t.status_name,
    category: t.category, due_date: t.due_date, project_id: t.project_id, project_key: t.project_key,
    version_name: t.version_name, updated_at: t.updated_at,
  });
  const open = tasks
    .filter((t) => t.category !== 'done')
    .sort((a, b) => (a.due_date || '9999').localeCompare(b.due_date || '9999') || PRIORITIES.indexOf(a.priority) - PRIORITIES.indexOf(b.priority))
    .map(shape);
  const done = tasks
    .filter((t) => t.category === 'done')
    .sort((a, b) => String(b.updated_at).localeCompare(String(a.updated_at)))
    .slice(0, 10)
    .map(shape);

  res.json({
    person: { ...person, team_ids: undefined },
    // 'all' = every project; 'led' = a Team Lead viewing someone else: only the projects they lead; 'own' = own clients.
    scope: scope === null ? 'all' : req.user.id === person.id ? 'own' : req.user.role === 'team_lead' ? 'led' : 'clients',
    totals,
    projects: [...projects.values()].sort((a, b) => b.total - a.total),
    by_type: byType,
    by_priority: PRIORITIES.map((p) => ({ priority: p, ...byPriority[p] })),
    open_tasks: open,
    recently_done: done,
  });
});

module.exports = router;
