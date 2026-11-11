const jwt = require('jsonwebtoken');
const { getPool } = require('../db');

// Verifies the JWT and loads the user (including the current role and clients) from the database,
// so role and client changes take effect immediately without needing a new token.
async function requireAuth(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) return res.status(401).json({ error: 'Not authenticated' });

  let payload;
  try {
    payload = jwt.verify(token, process.env.JWT_SECRET);
  } catch {
    return res.status(401).json({ error: 'Invalid or expired token' });
  }
  const user = await loadUser(payload.id);
  if (!user) return res.status(401).json({ error: 'User no longer exists' });
  if (user.status !== 'active') return res.status(401).json({ error: 'Your account has been deactivated' });
  req.user = user;
  next();
}

// The signed-in user with their clients: team_ids = [1, 4], teams = [{ id, name }].
async function loadUser(id) {
  const db = getPool();
  const [rows] = await db.query(
    'SELECT id, name, email, role, status, employee_code, designation FROM users WHERE id = ?',
    [id]
  );
  if (!rows.length) return null;
  const [teams] = await db.query(
    'SELECT t.id, t.name FROM team_members tm JOIN teams t ON t.id = tm.team_id WHERE tm.user_id = ? ORDER BY t.name',
    [id]
  );
  return { ...rows[0], teams, team_ids: teams.map((t) => t.id) };
}

/*
 * Permission model ("team" in the code = client in the UI, "issue" = task)
 *  - Super Admin: everything (all clients, projects, tasks, employees).
 *  - Everyone else only sees the clients they belong to and those clients' projects.
 *  - Anyone except Super Admins can belong to several clients and sees all of them.
 *  - Manager: full control of every project in their clients, creates projects,
 *    adds any employee to their clients and removes Team Leads and Team Members.
 *  - Team Lead: views everything in the client; manages the projects they lead and the epics assigned to them
 *    (including those epics' child tasks).
 *  - Team Member: views everything in the client; creates tasks and bugs (not stories or epics) in the client's projects
 *    and edits the ones assigned to them or created by them.
 */
const isSuperAdmin = (user) => user?.role === 'super_admin';

const inTeam = (user, teamId) => teamId != null && (user.team_ids || []).includes(Number(teamId));

const canViewTeam = (user, teamId) => isSuperAdmin(user) || inTeam(user, teamId);

function requireSuperAdmin(req, res, next) {
  if (!isSuperAdmin(req.user)) return res.status(403).json({ error: 'Only Super Admins can do this' });
  next();
}

// Add or remove the client's Team Leads and Team Members.
const canManageTeamMembers = (user, teamId) => isSuperAdmin(user) || (user.role === 'manager' && inTeam(user, teamId));

// Project settings (rename, lead, delete) and everything inside the project. `project` = { team_id, lead_id }.
const canManageProject = (user, project) =>
  isSuperAdmin(user) || (user.role === 'manager' && inTeam(user, project.team_id));

// Create, assign and delete any task (including epics) in the project.
const canManageProjectIssues = (user, project) =>
  canManageProject(user, project) ||
  (user.role === 'team_lead' && inTeam(user, project.team_id) && project.lead_id != null && project.lead_id === user.id);

// Edit a project's name, description and stages: Super Admins, the client's Managers and the Team Lead leading it.
// Changing the lead, moving the project to another client and deleting it stay with canManageProject.
const canEditProjectSettings = (user, project) => canManageProjectIssues(user, project);

// Issues must be loaded with project_team_id, project_lead_id and epic_assignee_id (see ISSUE_SELECT).
const projectOf = (issue) => ({ team_id: issue.project_team_id, lead_id: issue.project_lead_id });

// A Team Lead assigned to an epic manages that epic and its child tasks.
const leadsEpic = (user, issue) =>
  user.role === 'team_lead' &&
  inTeam(user, issue.project_team_id) &&
  ((issue.type === 'epic' && issue.assignee_id === user.id) ||
    (issue.epic_assignee_id != null && issue.epic_assignee_id === user.id));

// Full control of one task: edit every field, assign, delete (and, for an epic, add/create child tasks).
const canManageIssue = (user, issue) => canManageProjectIssues(user, projectOf(issue)) || leadsEpic(user, issue);

// Task types a Team Member may create (or switch a task to). Stories and epics are planned by Managers and Team Leads.
const MEMBER_TYPES = ['task', 'bug'];
const typeAllowedFor = (user, type) => (user.role === 'member' ? MEMBER_TYPES.includes(type) : type !== 'epic');

// Create a task in a project. Epics need project-level rights. Anyone else in the project's client can create
// tasks and bugs (Team Leads also stories), inside any epic of that project.
const canCreateIssue = (user, project, type) =>
  canManageProjectIssues(user, project) || (typeAllowedFor(user, type) && inTeam(user, project.team_id));

// Edit a task's content and status: anyone who manages it, plus the assignee and the person who created it.
const canEditIssue = (user, issue) =>
  canManageIssue(user, issue) ||
  (inTeam(user, issue.project_team_id) &&
    ((issue.assignee_id != null && issue.assignee_id === user.id) || (issue.reporter_id != null && issue.reporter_id === user.id)));

module.exports = {
  requireAuth,
  loadUser,
  requireSuperAdmin,
  isSuperAdmin,
  inTeam,
  canViewTeam,
  canManageTeamMembers,
  canManageProject,
  canManageProjectIssues,
  canEditProjectSettings,
  canManageIssue,
  canCreateIssue,
  typeAllowedFor,
  canEditIssue,
  projectOf,
};
