// Project stages: every project has its own ordered list of stages (the Board's columns).
// A task's `status` column holds the key of one of its project's stages (e.g. 'todo', 'qa_testing').
// Each stage also has a category, so counts and progress work whatever the stages are called:
//   todo = not started, in_progress = being worked on, in_review = waiting for review/testing, done = finished (closed).

const CATEGORIES = ['todo', 'in_progress', 'in_review', 'done'];
const MIN_STAGES = 2;
const MAX_STAGES = 15;
const MAX_NAME = 40;

const DEFAULT_STAGES = [
  { key: 'todo', name: 'To Do', category: 'todo' },
  { key: 'in_progress', name: 'In Progress', category: 'in_progress' },
  { key: 'in_review', name: 'In Review', category: 'in_review' },
  { key: 'done', name: 'Done', category: 'done' },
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

// The stage new tasks start in: the first one.
async function firstStage(db, projectId) {
  const [[row]] = await db.query(
    'SELECT stage_key FROM project_stages WHERE project_id = ? ORDER BY position, id LIMIT 1',
    [projectId]
  );
  return row?.stage_key || null;
}

const slug = (name) =>
  String(name)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 30) || 'stage';

// Checks a list of stages sent by the browser: [{ key?, name, category }] in board order.
// Returns { error } or { stages } with trimmed names.
function validateStages(list) {
  if (!Array.isArray(list)) return { error: 'Stages are required' };
  if (list.length < MIN_STAGES) return { error: `A project needs at least ${MIN_STAGES} stages` };
  if (list.length > MAX_STAGES) return { error: `A project can have at most ${MAX_STAGES} stages` };
  const seen = new Set();
  const stages = [];
  for (const s of list) {
    const name = String(s?.name || '').trim();
    if (!name) return { error: 'Every stage needs a name' };
    if (name.length > MAX_NAME) return { error: `Stage names can be at most ${MAX_NAME} characters` };
    if (seen.has(name.toLowerCase())) return { error: `There are two stages called "${name}"` };
    seen.add(name.toLowerCase());
    const category = s?.category || 'in_progress';
    if (!CATEGORIES.includes(category)) return { error: `Invalid category for stage "${name}"` };
    stages.push({ key: s?.key ? String(s.key) : null, name, category });
  }
  if (!stages.some((s) => s.category === 'done')) return { error: 'At least one stage must count as Done' };
  if (stages.every((s) => s.category === 'done')) return { error: 'At least one stage must be open (not Done)' };
  return { stages };
}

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

async function insertStages(db, projectId, stages) {
  const rows = assignKeys(stages).map((s, i) => [projectId, s.key, s.name, s.category, i]);
  await db.query('INSERT INTO project_stages (project_id, stage_key, name, category, position) VALUES ?', [rows]);
}

module.exports = {
  CATEGORIES,
  DEFAULT_STAGES,
  inCategory,
  isDone,
  isActive,
  getStages,
  stageExists,
  firstStage,
  validateStages,
  assignKeys,
  insertStages,
};
