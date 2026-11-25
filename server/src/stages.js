// Stages, statuses and workflow (like Jira). Every project uses the same five stages (the Board columns), in this
// order. Inside each stage a task has a status (e.g. In Progress: In Development, Unit Testing or Research), and a
// task moves only through the named transitions between statuses. This file is the one definition the server uses;
// the browser gets each project's workflow (statuses and transitions) from the API, so the Board, the card dropdowns
// and the task menu all follow it. A task's status is stored in issues.substatus (its stage in issues.status).
//
// A task's `status` column holds the key of one of its project's stages. Keys never change once created (renaming or
// migrating a stage keeps its key); the standard keys are todo, in_design, in_progress, in_review (In Testing, which
// was called In Review before) and done. Each stage has a category, used by counts and progress:
//   todo = not started, in_progress = being worked on, in_review = being tested/reviewed, done = finished.

const CATEGORIES = ['todo', 'in_progress', 'in_review', 'done'];

// The five stages (board order). `key` is the key a new project gets.
const STANDARD_STAGES = [
  { key: 'todo', name: 'To Do', category: 'todo' },
  { key: 'in_design', name: 'In Design', category: 'in_progress' },
  { key: 'in_progress', name: 'In Progress', category: 'in_progress' },
  { key: 'in_review', name: 'In Testing', category: 'in_review' },
  { key: 'done', name: 'Done', category: 'done' },
];
const DEFAULT_STAGES = STANDARD_STAGES; // used when a project is created
const STAGE_NAMES = STANDARD_STAGES.map((s) => s.name);

// The statuses inside each stage (by stage name). The first status of a stage is where a task lands by default.
const STATUSES = [
  { key: 'backlog', name: 'Backlog', stage: 'To Do' },
  { key: 'ready', name: 'Ready', stage: 'To Do' },
  { key: 'selected_for_development', name: 'Selected for Development', stage: 'In Design' },
  { key: 'in_development', name: 'In Development', stage: 'In Progress' },
  { key: 'unit_testing', name: 'Unit Testing', stage: 'In Progress' },
  { key: 'research', name: 'Research', stage: 'In Progress' },
  { key: 'in_testing', name: 'In Testing', stage: 'In Testing' },
  { key: 'done', name: 'Done', stage: 'Done' },
  // From (almost) any status: Hold keeps the task in its stage, Cancelled closes it in Done. The status it had before
  // is kept (issues.substatus_before), and Resume / Reopen take it back there.
  { key: 'hold', name: 'Hold', stage: '*' },
  { key: 'cancelled', name: 'Cancelled', stage: 'Done' },
];
const HOLD = 'hold';
const CANCELLED = 'cancelled';
const SIDE = [HOLD, CANCELLED];
const PREVIOUS = '@previous'; // Resume / Reopen: back to the status the task had before Hold / Cancelled
const STATUS = Object.fromEntries(STATUSES.map((x) => [x.key, x]));
const defaultStatusOf = (stageName) => STATUSES.find((x) => x.stage === stageName)?.key;
// Whether a status can be a task's status in that stage (Hold: any stage).
const fitsStage = (statusKey, stageName) => !!STATUS[statusKey] && (STATUS[statusKey].stage === stageName || STATUS[statusKey].stage === '*');
const NEW_TASK_STATUSES = ['backlog', 'ready']; // a new task starts in To Do

// The only moves allowed, in menu order. Moves between stages follow the stage rules: To Do -> In Design or In
// Progress, In Design -> To Do or In Progress, In Progress -> In Design or In Testing, In Testing -> In Progress or Done,
// Done -> In Progress (Reopen).
const TRANSITIONS = [
  { from: 'backlog', to: 'ready', name: 'Mark as Ready' },
  { from: 'backlog', to: 'selected_for_development', name: 'Start Design' },
  { from: 'backlog', to: 'in_development', name: 'Start Development' },
  { from: 'ready', to: 'backlog', name: 'Back to Backlog' },
  { from: 'ready', to: 'selected_for_development', name: 'Start Design' },
  { from: 'ready', to: 'in_development', name: 'Start Development' },
  { from: 'selected_for_development', to: 'backlog', name: 'Back to To Do' },
  { from: 'selected_for_development', to: 'in_development', name: 'Design Complete' },
  { from: 'in_development', to: 'unit_testing', name: 'Start Unit Testing' },
  { from: 'in_development', to: 'research', name: 'Start Research' },
  { from: 'in_development', to: 'selected_for_development', name: 'Back to Design' },
  { from: 'in_development', to: 'in_testing', name: 'Ready for Testing' },
  { from: 'unit_testing', to: 'in_development', name: 'Back to Development' },
  { from: 'unit_testing', to: 'in_testing', name: 'Ready for Testing' },
  { from: 'research', to: 'in_development', name: 'Research Complete' },
  { from: 'research', to: 'selected_for_development', name: 'Back to Design' },
  { from: 'in_testing', to: 'in_development', name: 'Rework due to testing failures' },
  { from: 'in_testing', to: 'done', name: 'Testing is Complete' },
  { from: 'done', to: 'in_development', name: 'Reopen' },
  // Hold and Cancel from every working status (not from Done: finished work is reopened instead).
  ...STATUSES.filter((x) => !SIDE.includes(x.key) && x.key !== 'done').flatMap((x) => [
    { from: x.key, to: HOLD, name: 'Put on Hold' },
    { from: x.key, to: CANCELLED, name: 'Cancel' },
  ]),
  { from: HOLD, to: PREVIOUS, name: 'Resume' },
  { from: HOLD, to: CANCELLED, name: 'Cancel' },
  { from: CANCELLED, to: PREVIOUS, name: 'Reopen' },
];

// SQL: whether the task row `alias` sits in a stage of the given category of its project.
const inCategory = (alias, category) =>
  `EXISTS (SELECT 1 FROM project_stages ps WHERE ps.project_id = ${alias}.project_id AND ps.stage_key = ${alias}.status AND ps.category = '${category}')`;
const isDone = (alias) => inCategory(alias, 'done');
// Being worked on: In progress or In review.
const isActive = (alias) =>
  `EXISTS (SELECT 1 FROM project_stages ps WHERE ps.project_id = ${alias}.project_id AND ps.stage_key = ${alias}.status AND ps.category IN ('in_progress', 'in_review'))`;

async function getStages(db, projectId, { withCounts = false } = {}) {
  const [rows] = await db.query(
    `SELECT s.stage_key AS \`key\`, s.name, s.category, s.position
            ${withCounts ? ', (SELECT COUNT(*) FROM issues i WHERE i.project_id = s.project_id AND i.status = s.stage_key) AS task_count' : ''}
     FROM project_stages s WHERE s.project_id = ? ORDER BY s.position, s.id`,
    [projectId]
  );
  return rows;
}

async function stageExists(db, projectId, key) {
  const [rows] = await db.query('SELECT 1 FROM project_stages WHERE project_id = ? AND stage_key = ?', [projectId, key]);
  return rows.length > 0;
}

// The stage new tasks start in: To Do (the first stage).
async function firstStage(db, projectId) {
  const [[row]] = await db.query('SELECT stage_key FROM project_stages WHERE project_id = ? ORDER BY position, id LIMIT 1', [projectId]);
  return row?.stage_key || null;
}

const slug = (name) =>
  String(name)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 30) || 'stage';

// Gives every stage without a key a new key that is unique within the project.
function assignKeys(stages, takenKeys = []) {
  const taken = new Set([...takenKeys, ...stages.filter((s) => s.key).map((s) => s.key)]);
  return stages.map((s) => {
    if (s.key) return s;
    let key = slug(s.name);
    for (let n = 2; taken.has(key); n++) key = `${slug(s.name).slice(0, 26)}_${n}`;
    taken.add(key);
    return { ...s, key };
  });
}

// The workflow of a project for the browser: its statuses (with the project's stage keys) and the transitions.
function workflowFor(stages) {
  const byName = Object.fromEntries(stages.map((st) => [st.name, st]));
  return {
    statuses: STATUSES.filter((x) => byName[x.stage] || x.stage === '*').map((x) => ({
      key: x.key,
      name: x.name,
      stage_key: x.stage === '*' ? null : byName[x.stage].key, // null: Hold stays in the task's stage
      category: SIDE.includes(x.key) ? x.key : byName[x.stage].category, // colours: hold / cancelled
    })),
    previous: PREVIOUS,
    transitions: TRANSITIONS.map((t) => ({ from: t.from, to: t.to, name: t.name })),
  };
}

// A task's status: its own when it belongs to its stage, else the first status of its stage.
function currentStatus(stages, issue) {
  const stage = stages.find((st) => st.key === issue.status);
  if (!stage) return null;
  return fitsStage(issue.substatus, stage.name) ? issue.substatus : defaultStatusOf(stage.name);
}

// Where Resume / Reopen go: the status the task had before Hold / Cancelled (when it is still a working status), else
// the first status of the task's stage (Hold) or Backlog (Cancelled).
function previousStatus(stages, issue) {
  const before = issue.substatus_before;
  if (before && STATUS[before] && !SIDE.includes(before) && stages.some((st) => st.name === STATUS[before].stage)) return before;
  const stage = stages.find((st) => st.key === issue.status);
  return issue.substatus === HOLD && stage ? defaultStatusOf(stage.name) : STATUSES[0].key;
}

// Works out a move. body: { substatus } (the menu) and/or { status } (a stage: the Board). Returns
// { stage, substatus, changed } or { error, code }. Moving to a stage picks the transition into that stage.
async function resolveMove(db, issue, body) {
  const stages = await getStages(db, issue.project_id);
  const from = currentStatus(stages, issue);
  const stageName = (key) => stages.find((st) => st.key === key)?.name;
  // Hold stays in the task's stage; any other status belongs to one stage.
  const stageOfStatus = (key) => (key === HOLD ? issue.status : stages.find((st) => st.name === STATUS[key]?.stage)?.key);
  const moves = TRANSITIONS.filter((t) => t.from === from).map((t) => (t.to === PREVIOUS ? { ...t, to: previousStatus(stages, issue) } : t));
  const list = () => moves.map((t) => `${t.name} → ${STATUS[t.to].name}`).join(', ');
  const refuse = (what) => ({ error: `A task cannot move from ${STATUS[from]?.name || stageName(issue.status)} to ${what}.${moves.length ? ` From ${STATUS[from]?.name} the next steps are: ${list()}.` : ''}`, code: 'NO_TRANSITION' });
  let to;
  if (body.substatus !== undefined && body.substatus !== null && body.substatus !== '') {
    if (!STATUS[body.substatus] || !stageOfStatus(body.substatus)) return { error: 'That status does not exist', code: 'BAD_STATUS' };
    if (body.status !== undefined && body.substatus !== HOLD && body.status !== stageOfStatus(body.substatus)) return { error: 'The status does not belong to that stage', code: 'BAD_STATUS' };
    to = body.substatus;
  } else {
    if (!stageName(body.status)) return { error: 'That stage does not exist in this project', code: 'BAD_STAGE' };
    if (body.status === issue.status) return { stage: issue.status, substatus: from, changed: false };
    // A drop on a column never puts a task on Hold or cancels it: those are chosen in the menu.
    to = moves.find((t) => !SIDE.includes(t.to) && stageOfStatus(t.to) === body.status)?.to;
    if (!to) return refuse(stageName(body.status));
  }
  if (to === from) return { stage: issue.status, substatus: from, changed: false };
  if (!moves.some((t) => t.to === to)) return refuse(STATUS[to].name);
  // Entering Hold / Cancelled remembers the status to go back to; leaving them clears it.
  const before = SIDE.includes(to) ? (SIDE.includes(from) ? issue.substatus_before || null : from) : null;
  return { stage: stageOfStatus(to), substatus: to, before, changed: true, cancelled: to === CANCELLED };
}

// A new project: the five stages.
async function insertStages(db, projectId) {
  const rows = STANDARD_STAGES.map((s, i) => [projectId, s.key, s.name, s.category, i]);
  await db.query('INSERT INTO project_stages (project_id, stage_key, name, category, position) VALUES ?', [rows]);
}

// Brings a project to exactly the five stages and gives every task a status of its stage. Safe to run at every startup: it does
// nothing for a project that is already standard. Never deletes a task: tasks in a stage that goes away (or whose
// status is not a stage at all) move to the closest of the five, at the bottom of that column. `log(text)` reports
// every change.
async function normalizeProjectWorkflow(db, projectId, log = () => {}) {
  const [found] = await db.query('SELECT stage_key AS `key`, name, category FROM project_stages WHERE project_id = ? ORDER BY position, id', [projectId]);
  const byName = (n) => found.find((s) => s.name.trim().toLowerCase() === n.toLowerCase());
  const used = new Set();
  // 1. The five stages: the stage with that name, else the stage with the standard key; missing ones are created.
  const five = [];
  for (const std of STANDARD_STAGES) {
    let s = byName(std.name);
    if (!s || used.has(s.key)) s = found.find((x) => x.key === std.key && !used.has(x.key) && !STAGE_NAMES.some((n) => n !== std.name && byName(n)?.key === x.key));
    if (s) {
      used.add(s.key);
      if (s.name !== std.name || s.category !== std.category) log(`stage "${s.name}" (${s.key}) becomes "${std.name}" (${std.category})`);
      five.push({ ...std, key: s.key, exists: true });
    } else {
      // Recreated with its standard key when that key is free, so tasks still holding that key land in it again.
      five.push({ ...std, key: found.some((x) => x.key === std.key) ? null : std.key, exists: false });
    }
  }
  const keyed = assignKeys(five, found.map((s) => s.key));
  for (const [i, s] of keyed.entries()) {
    if (s.exists) {
      await db.query('UPDATE project_stages SET name = ?, category = ?, position = ? WHERE project_id = ? AND stage_key = ?', [s.name, s.category, i, projectId, s.key]);
    } else {
      await db.query('INSERT INTO project_stages (project_id, stage_key, name, category, position) VALUES (?, ?, ?, ?, ?)', [projectId, s.key, s.name, s.category, i]);
      log(`stage "${s.name}" added (${s.key})`);
    }
  }
  // 2. Other stages go away; their tasks move by category: done -> Done, todo -> To Do, in_review -> In Testing,
  //    in_progress -> In Progress.
  const target = (category) => keyed[{ done: 4, todo: 0, in_review: 3 }[category] ?? 2].key;
  const moveTasks = async (where, params, to, why) => {
    const [[{ maxPos }]] = await db.query('SELECT COALESCE(MAX(position), -1) AS maxPos FROM issues WHERE project_id = ? AND status = ?', [projectId, to]);
    const [moving] = await db.query(`SELECT id FROM issues WHERE project_id = ? AND ${where} ORDER BY position, id`, [projectId, ...params]);
    for (const [i, { id }] of moving.entries()) await db.query('UPDATE issues SET status = ?, position = ? WHERE id = ?', [to, maxPos + 1 + i, id]);
    if (moving.length) log(`${moving.length} task${moving.length === 1 ? '' : 's'} ${why} moved to ${keyed.find((s) => s.key === to).name}`);
  };
  for (const s of found.filter((x) => !keyed.some((k) => k.key === x.key))) {
    await moveTasks('status = ?', [s.key], target(s.category), `in stage "${s.name}"`);
    await db.query('DELETE FROM project_stages WHERE project_id = ? AND stage_key = ?', [projectId, s.key]);
    log(`stage "${s.name}" (${s.key}) removed`);
  }
  // 3. Tasks whose status is not one of the five stages (e.g. a stage removed long ago) start over in To Do.
  await moveTasks(`status NOT IN (${keyed.map(() => '?').join(', ')})`, keyed.map((s) => s.key), keyed[0].key, 'without a valid stage');
  // 4. Every task has a status of its stage (tasks from before statuses, or after moving stage above, get the first one).
  for (const st of keyed) {
    const allowed = STATUSES.filter((x) => fitsStage(x.key, st.name)).map((x) => x.key);
    const [r] = await db.query(
      `UPDATE issues SET substatus = ? WHERE project_id = ? AND status = ? AND (substatus IS NULL OR substatus NOT IN (${allowed.map(() => '?').join(', ')}))`,
      [allowed[0], projectId, st.key, ...allowed]
    );
    if (r.affectedRows) log(`${r.affectedRows} task${r.affectedRows === 1 ? '' : 's'} in ${st.name} given the status ${STATUS[allowed[0]].name}`);
  }
}

module.exports = {
  CATEGORIES,
  STANDARD_STAGES,
  DEFAULT_STAGES,
  inCategory,
  isDone,
  isActive,
  getStages,
  stageExists,
  firstStage,
  assignKeys,
  insertStages,
  STATUSES,
  STATUS,
  HOLD,
  CANCELLED,
  TRANSITIONS,
  NEW_TASK_STATUSES,
  workflowFor,
  currentStatus,
  resolveMove,
  normalizeProjectWorkflow,
};
