// Every project has its own stages (Board columns). New projects start with these; Super Admins and the
// client's Managers can rename, reorder, add or remove them. The category drives counts and progress.
export const DEFAULT_STAGES = [
  { name: 'To Do', category: 'todo' },
  { name: 'In Progress', category: 'in_progress' },
  { name: 'In Review', category: 'in_review' },
  { name: 'Done', category: 'done' },
];
export const STAGE_CATEGORIES = [
  { value: 'todo', label: 'Not started' },
  { value: 'in_progress', label: 'In progress' },
  { value: 'in_review', label: 'In review' },
  { value: 'done', label: 'Done' },
];

export const TYPES = [
  { value: 'task', label: 'Task', icon: '✔', color: '#4bade8' },
  { value: 'bug', label: 'Bug', icon: '●', color: '#e5493a' },
  { value: 'story', label: 'Story', icon: '■', color: '#63ba3c' },
  { value: 'epic', label: 'Epic', icon: '⚡', color: '#904ee2' },
];

export const PRIORITIES = [
  { value: 'highest', label: 'Highest', icon: '⇈', color: '#cd1317' },
  { value: 'high', label: 'High', icon: '↑', color: '#e9494a' },
  { value: 'medium', label: 'Medium', icon: '=', color: '#e97f33' },
  { value: 'low', label: 'Low', icon: '↓', color: '#2d8738' },
  { value: 'lowest', label: 'Lowest', icon: '⇊', color: '#57a55a' },
];

export const ROLES = [
  { value: 'super_admin', label: 'Super Admin', hint: 'Full access to every client, project, task and employee' },
  { value: 'manager', label: 'Manager', hint: "Manages everything in their clients' projects and adds people to those clients" },
  { value: 'team_lead', label: 'Team Lead', hint: 'Views the whole client; manages the projects and epics assigned to them' },
  { value: 'member', label: 'Team Member', hint: 'Sees only the projects where they have a task; creates tasks and bugs and edits the ones assigned to them' },
];
// Roles that belong to a client (everyone except Super Admins).
export const TEAM_ROLES = ROLES.filter((r) => r.value !== 'super_admin');
export const roleLabel = (v) => ROLES.find((r) => r.value === v)?.label || v;

export const typeOf = (v) => TYPES.find((t) => t.value === v) || TYPES[0];
export const priorityOf = (v) => PRIORITIES.find((p) => p.value === v) || PRIORITIES[2];
