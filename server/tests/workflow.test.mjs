// Workflow tests: the five stages, the statuses inside them and the named transitions between statuses.
//   npm run test:workflow        (from the server folder; uses a temporary SQLite database, never data/ticketing.db)
//
// 1. API: the statuses and transition map; every status pair and every stage pair through both routes that change a
//    task's status (the task menu uses PATCH /issues/:id, the Board's drag-and-drop and card dropdown use
//    PATCH /issues/:id/move); task creation; permissions; the "tests must pass before Done" gate; Reopen; the locked
//    stage / workflow endpoints.
// 2. Migration: a database with renamed, missing and extra stages, tasks with an unknown stage or status is brought to
//    the standard stages at startup, every task gets a status of its stage, no task is lost and every change is logged.
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const Database = require('better-sqlite3');
const SERVER = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'sbp-workflow-'));
const PORT = 5000 + Math.floor(Math.random() * 900) + 100;
const B = `http://localhost:${PORT}/api`;
const env = { ...process.env, DB_CLIENT: 'sqlite', SQLITE_FILE: path.join(DIR, 'test.db'), UPLOAD_DIR: path.join(DIR, 'uploads'), SMTP_HOST: '', PORT: String(PORT) };

let fails = 0;
let passes = 0;
const expect = (label, got, want, quiet = false) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (ok) passes++;
  else fails++;
  if (!ok || !quiet) console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${ok ? '' : `  (got ${JSON.stringify(got)}, want ${JSON.stringify(want)})`}`);
};

let server = null;
let serverLog = '';
async function startServer() {
  serverLog = '';
  server = spawn(process.execPath, ['src/index.js'], { cwd: SERVER, env });
  server.stdout.on('data', (d) => (serverLog += d));
  server.stderr.on('data', (d) => (serverLog += d));
  for (let i = 0; i < 100; i++) {
    try {
      if ((await fetch(`${B}/health`)).ok) return;
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`The server did not start:\n${serverLog}`);
}
async function stopServer() {
  if (!server) return;
  const done = new Promise((r) => server.once('exit', r));
  server.kill();
  await done;
  server = null;
}

const call = async (t, method, p, body) => {
  const r = await fetch(B + p, { method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${t}` }, body: body && JSON.stringify(body) });
  return { status: r.status, data: r.status === 204 ? null : await r.json() };
};
const login = async (who) =>
  (await (await fetch(`${B}/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: `${who}@example.com`, password: 'password123' }) })).json());

const STAGES = [['todo', 'To Do', 'todo'], ['in_design', 'In Design', 'in_progress'], ['in_progress', 'In Progress', 'in_progress'], ['in_review', 'In Testing', 'in_review'], ['done', 'Done', 'done']];
const MAP = {
  todo: { in_design: 'Start Design', in_progress: 'Start Development' },
  in_design: { todo: 'Back to To Do', in_progress: 'Design Complete' },
  in_progress: { in_design: 'Back to Design', in_review: 'Ready for Testing' },
  in_review: { in_progress: 'Rework due to testing failures', done: 'Testing is Complete' },
  done: { in_progress: 'Reopen' },
};
const STATUSES = [
  ['backlog', 'Backlog', 'todo'], ['ready', 'Ready', 'todo'], ['selected_for_development', 'Selected for Development', 'in_design'],
  ['in_development', 'In Development', 'in_progress'], ['unit_testing', 'Unit Testing', 'in_progress'], ['research', 'Research', 'in_progress'],
  ['in_testing', 'In Testing', 'in_review'], ['done', 'Done', 'done'],
];
const SMAP = {
  backlog: { ready: 'Mark as Ready', selected_for_development: 'Start Design', in_development: 'Start Development' },
  ready: { backlog: 'Back to Backlog', selected_for_development: 'Start Design', in_development: 'Start Development' },
  selected_for_development: { backlog: 'Back to To Do', in_development: 'Design Complete' },
  in_development: { unit_testing: 'Start Unit Testing', research: 'Start Research', selected_for_development: 'Back to Design', in_testing: 'Ready for Testing' },
  unit_testing: { in_development: 'Back to Development', in_testing: 'Ready for Testing' },
  research: { in_development: 'Research Complete', selected_for_development: 'Back to Design' },
  in_testing: { in_development: 'Rework due to testing failures', done: 'Testing is Complete' },
  done: { in_development: 'Reopen' },
};
const SPATH = {
  backlog: [], ready: ['ready'], selected_for_development: ['selected_for_development'], in_development: ['in_development'],
  unit_testing: ['in_development', 'unit_testing'], research: ['in_development', 'research'], in_testing: ['in_development', 'in_testing'],
  done: ['in_development', 'in_testing', 'done'],
};
const stageOfStatus = Object.fromEntries(STATUSES.map(([k, , st]) => [k, st]));

async function apiTests() {
  console.log('\n— API —');
  const [admin, neha, bob, meera] = await Promise.all(['admin', 'neha', 'bob', 'meera'].map(login));
  const P0 = (await call(admin.token, 'GET', '/projects')).data.find((p) => p.key === 'VCPWEB');
  const P = (await call(neha.token, 'GET', `/projects/${P0.id}`)).data;
  expect('exactly the five stages, in order, with categories', P.stages.map((s) => [s.key, s.name, s.category]), STAGES);
  const SIDE = ['hold', 'cancelled'];
  const mainT = P.workflow.transitions.filter((t) => !SIDE.includes(t.from) && !SIDE.includes(t.to));
  const sideT = P.workflow.transitions.filter((t) => SIDE.includes(t.from) || SIDE.includes(t.to));
  expect('the statuses inside the stages', P.workflow.statuses.filter((x) => !SIDE.includes(x.key)).map((x) => [x.key, x.name, x.stage_key]), STATUSES);
  expect('Hold (any stage) and Cancelled (in Done)', P.workflow.statuses.filter((x) => SIDE.includes(x.key)).map((x) => [x.key, x.name, x.stage_key]), [['hold', 'Hold', null], ['cancelled', 'Cancelled', 'done']]);
  expect('exactly the named transitions', mainT.map((t) => `${t.from}>${t.to}:${t.name}`).sort(), Object.entries(SMAP).flatMap(([a, tos]) => Object.entries(tos).map(([b, n]) => `${a}>${b}:${n}`)).sort());
  expect(
    'Put on Hold and Cancel from every status except Done; Resume, Cancel from Hold; Reopen from Cancelled',
    sideT.map((t) => `${t.from}>${t.to}:${t.name}`).sort(),
    [
      ...STATUSES.filter(([k]) => k !== 'done').flatMap(([k]) => [`${k}>hold:Put on Hold`, `${k}>cancelled:Cancel`]),
      'hold>@previous:Resume', 'hold>cancelled:Cancel', 'cancelled>@previous:Reopen',
    ].sort()
  );
  // Between stages, the usual statuses allow exactly the stage moves of the stage map.
  const stagePairs = new Set(mainT.map((t) => `${stageOfStatus[t.from]}>${stageOfStatus[t.to]}`).filter((x) => x.split('>')[0] !== x.split('>')[1]));
  expect('moves between stages are exactly the stage map', [...stagePairs].sort(), Object.entries(MAP).flatMap(([a, tos]) => Object.keys(tos).map((b) => `${a}>${b}`)).sort());

  let r = await call(neha.token, 'POST', `/projects/${P.id}/issues`, { title: 'New task' });
  expect('a new task starts in To Do, status Backlog', [r.status, r.data.status, r.data.substatus, r.data.substatus_name], [201, 'todo', 'backlog', 'Backlog']);
  r = await call(neha.token, 'POST', `/projects/${P.id}/issues`, { title: 'Ready task', substatus: 'ready' });
  expect('… or Ready', [r.status, r.data.substatus], [201, 'ready']);
  r = await call(neha.token, 'POST', `/projects/${P.id}/issues`, { title: 'Unit testing task', substatus: 'unit_testing' });
  expect('a new task cannot start in another status', [r.status, r.data.code], [400, 'NO_TRANSITION']);
  r = await call(neha.token, 'POST', `/projects/${P.id}/issues`, { title: 'Straight to Done', status: 'done' });
  expect('creating a task in another stage is refused', [r.status, r.data.code], [400, 'NO_TRANSITION']);

  const PATH = { todo: [], in_design: ['in_design'], in_progress: ['in_progress'], in_review: ['in_progress', 'in_review'], done: ['in_progress', 'in_review', 'done'] };
  const fresh = async (stage) => {
    const t = (await call(neha.token, 'POST', `/projects/${P.id}/issues`, { title: `From ${stage}`, assignee_id: bob.user.id })).data;
    for (const s of PATH[stage]) await call(neha.token, 'PATCH', `/issues/${t.id}`, { status: s });
    return t;
  };
  for (const route of ['task menu: PATCH /issues/:id', 'Board: PATCH /issues/:id/move']) {
    const move = (id, status) => call(bob.token, 'PATCH', route.startsWith('task') ? `/issues/${id}` : `/issues/${id}/move`, { status });
    const before = fails;
    for (const [from] of STAGES) {
      for (const [to] of STAGES) {
        if (from === to) continue;
        const t = await fresh(from);
        const res = await move(t.id, to);
        const allowed = !!MAP[from][to];
        expect(`${route}: ${from} -> ${to} ${allowed ? 'allowed' : 'refused'}`, allowed ? [res.status, res.data.status] : [res.status, res.data.code], allowed ? [200, to] : [400, 'NO_TRANSITION'], true);
      }
    }
    if (fails === before) console.log(`PASS  ${route}: all 20 stage pairs follow the transition map`);
  }
  const freshStatus = async (status) => {
    const t = (await call(neha.token, 'POST', `/projects/${P.id}/issues`, { title: `From ${status}`, assignee_id: bob.user.id })).data;
    for (const x of SPATH[status]) await call(neha.token, 'PATCH', `/issues/${t.id}`, { substatus: x });
    return t;
  };
  for (const route of ['task menu: PATCH /issues/:id { substatus }', 'card dropdown: PATCH /issues/:id/move { substatus }']) {
    const move = (id, substatus) => call(bob.token, 'PATCH', route.startsWith('task') ? `/issues/${id}` : `/issues/${id}/move`, { substatus });
    const before = fails;
    let n = 0;
    for (const [from] of STATUSES) {
      for (const [to] of STATUSES) {
        if (from === to) continue;
        const t = await freshStatus(from);
        const res = await move(t.id, to);
        const allowed = !!SMAP[from][to];
        expect(
          `${route}: ${from} -> ${to} ${allowed ? 'allowed' : 'refused'}`,
          allowed ? [res.status, res.data.status, res.data.substatus] : [res.status, res.data.code],
          allowed ? [200, stageOfStatus[to], to] : [400, 'NO_TRANSITION'],
          true
        );
        n++;
      }
    }
    if (fails === before) console.log(`PASS  ${route}: all ${n} status pairs follow the transition map`);
  }
  const ut = await freshStatus('unit_testing');
  r = await call(bob.token, 'PATCH', `/issues/${ut.id}/move`, { status: 'in_review' });
  expect('dropping Unit Testing on In Testing takes "Ready for Testing"', [r.status, r.data.substatus], [200, 'in_testing']);
  const rs = await freshStatus('research');
  r = await call(bob.token, 'PATCH', `/issues/${rs.id}/move`, { status: 'in_design' });
  expect('dropping Research on In Design takes "Back to Design"', [r.status, r.data.substatus], [200, 'selected_for_development']);
  expect('an unknown status is refused', (await call(bob.token, 'PATCH', `/issues/${rs.id}`, { substatus: 'qa' })).status, 400);
  // ---- Hold and Cancelled ----
  const h = await freshStatus('unit_testing');
  r = await call(bob.token, 'PATCH', `/issues/${h.id}`, { substatus: 'hold' });
  expect('Put on Hold: stays in its stage, remembers the status', [r.status, r.data.status, r.data.substatus, r.data.substatus_before, r.data.substatus_name], [200, 'in_progress', 'hold', 'unit_testing', 'Hold']);
  r = await call(bob.token, 'PATCH', `/issues/${h.id}`, { substatus: 'in_testing' });
  expect('a held task can only Resume or Cancel', [r.status, r.data.code], [400, 'NO_TRANSITION']);
  r = await call(bob.token, 'PATCH', `/issues/${h.id}/move`, { status: 'in_review' });
  expect('a held task cannot be dragged to another stage', [r.status, r.data.code], [400, 'NO_TRANSITION']);
  r = await call(bob.token, 'PATCH', `/issues/${h.id}`, { substatus: 'unit_testing' });
  expect('Resume: back to the status it had', [r.status, r.data.status, r.data.substatus, r.data.substatus_before], [200, 'in_progress', 'unit_testing', null]);
  await call(bob.token, 'PATCH', `/issues/${h.id}`, { substatus: 'hold' });
  r = await call(bob.token, 'PATCH', `/issues/${h.id}/move`, { substatus: 'cancelled' });
  expect('Cancel a held task (card dropdown): closed in Done, still remembers Unit Testing', [r.status, r.data.status, r.data.substatus, r.data.substatus_before, r.data.status_category], [200, 'done', 'cancelled', 'unit_testing', 'done']);
  r = await call(bob.token, 'PATCH', `/issues/${h.id}/move`, { status: 'in_progress' });
  expect('Reopen by dropping the cancelled card on its old stage', [r.status, r.data.status, r.data.substatus], [200, 'in_progress', 'unit_testing']);
  const dropDone = await freshStatus('in_development');
  r = await call(bob.token, 'PATCH', `/issues/${dropDone.id}/move`, { status: 'done' });
  expect('dropping a card on Done never cancels it', [r.status, r.data.code], [400, 'NO_TRANSITION']);
  const d = await freshStatus('done');
  expect('a Done task cannot be put on Hold', (await call(bob.token, 'PATCH', `/issues/${d.id}`, { substatus: 'hold' })).data.code, 'NO_TRANSITION');
  expect('a Done task cannot be cancelled', (await call(bob.token, 'PATCH', `/issues/${d.id}`, { substatus: 'cancelled' })).data.code, 'NO_TRANSITION');
  r = await call(neha.token, 'POST', `/projects/${P.id}/issues`, { title: 'Held at birth', substatus: 'hold' });
  expect('a new task cannot start on Hold', r.status, 400);
  for (const st of ['backlog', 'ready', 'selected_for_development', 'research', 'in_testing']) {
    const t = await freshStatus(st);
    const a = await call(bob.token, 'PATCH', `/issues/${t.id}`, { substatus: 'hold' });
    const b = await call(bob.token, 'PATCH', `/issues/${t.id}`, { substatus: st });
    expect(`${st}: Hold and Resume`, [a.status, a.data.substatus, b.status, b.data.substatus], [200, 'hold', 200, st], true);
  }
  console.log('PASS  Hold and Resume work from every working status');
  const t0 = await fresh('todo');
  r = await call(bob.token, 'PATCH', `/issues/${t0.id}`, { status: 'done' });
  expect('a refusal names the next steps', /From Backlog the next steps are: Mark as Ready → Ready, Start Design → Selected for Development, Start Development → In Development/.test(r.data.error), true);
  expect('an unknown stage is refused', (await call(bob.token, 'PATCH', `/issues/${t0.id}`, { status: 'qa' })).status, 400);
  expect('reordering inside a column is allowed', (await call(bob.token, 'PATCH', `/issues/${t0.id}/move`, { status: 'todo', position: 0 })).status, 200);

  const other = (await call(neha.token, 'POST', `/projects/${P.id}/issues`, { title: 'Assigned to Meera', assignee_id: meera.user.id })).data;
  expect('a member cannot move a task that is not theirs (menu)', (await call(bob.token, 'PATCH', `/issues/${other.id}`, { status: 'in_design' })).status, 403);
  expect('a member cannot move a task that is not theirs (Board)', (await call(bob.token, 'PATCH', `/issues/${other.id}/move`, { status: 'in_design' })).status, 403);
  expect('its assignee can', (await call(meera.token, 'PATCH', `/issues/${other.id}`, { status: 'in_design' })).status, 200);

  const plan = (await call(neha.token, 'POST', `/projects/${P.id}/test-plans`, { name: 'Gate script', steps: [{ action: 'Check', expected: 'OK' }] })).data;
  const g = await fresh('in_review');
  const run = (await call(neha.token, 'POST', `/issues/${g.id}/test-runs`, { plan_id: plan.id })).data.test_runs[0];
  r = await call(bob.token, 'PATCH', `/issues/${g.id}`, { status: 'done' });
  expect('Testing is Complete is refused while tests have not passed (menu)', [r.status, r.data.code], [400, 'TESTS_NOT_PASSED']);
  r = await call(bob.token, 'PATCH', `/issues/${g.id}/move`, { status: 'done' });
  expect('… and on the Board', [r.status, r.data.code], [400, 'TESTS_NOT_PASSED']);
  const g2 = await fresh('in_review');
  await call(neha.token, 'POST', `/issues/${g2.id}/test-runs`, { plan_id: plan.id });
  r = await call(bob.token, 'PATCH', `/issues/${g2.id}`, { substatus: 'cancelled' });
  expect('Cancel does not need passing tests', [r.status, r.data.substatus], [200, 'cancelled']);
  r = await call(bob.token, 'PATCH', `/issues/${g2.id}`, { substatus: 'in_testing' });
  expect('Reopen a cancelled task: back to In Testing', [r.status, r.data.status, r.data.substatus], [200, 'in_review', 'in_testing']);
  await call(bob.token, 'PATCH', `/test-runs/${run.id}/steps/${run.steps[0].id}`, { result: 'pass' });
  r = await call(bob.token, 'PATCH', `/issues/${g.id}`, { status: 'done' });
  expect('allowed once the tests pass', [r.status, r.data.status], [200, 'done']);
  r = await call(bob.token, 'PATCH', `/issues/${g.id}`, { status: 'in_progress' });
  expect('Reopen moves a Done task to In Progress (In Development)', [r.status, r.data.status, r.data.substatus], [200, 'in_progress', 'in_development']);

  expect('stages cannot be edited', (await call(admin.token, 'PUT', `/projects/${P.id}/stages`, { stages: [] })).status, 400);
  expect('the workflow cannot be edited', (await call(admin.token, 'PUT', `/projects/${P.id}/transitions`, { transitions: [] })).status, 400);
  r = await call(neha.token, 'POST', '/projects', { name: 'Custom stages', key: 'WFCUST', team_id: P.team_id, stages: [{ name: 'Open', category: 'todo' }, { name: 'Closed', category: 'done' }] });
  expect('a new project cannot have its own stages', r.status, 400);
  r = await call(neha.token, 'POST', '/projects', { name: 'Standard', key: 'WFSTD', team_id: P.team_id });
  expect('a new project gets the five stages and the workflow', [r.status, r.data.stages.map((s) => s.name), r.data.workflow.statuses.length, r.data.workflow.transitions.length], [201, STAGES.map((s) => s[1]), 10, 36]);
  expect('the task detail carries the same workflow', (await call(bob.token, 'GET', `/issues/${t0.id}`)).data.workflow.transitions.length, 36);
}

async function migrationTests() {
  console.log('\n— Migration —');
  const db = new Database(env.SQLITE_FILE);
  const pid = (key) => db.prepare('SELECT id FROM projects WHERE project_key = ?').get(key).id;
  const p = pid('VCPWEB');
  const q = pid('VCPMOB');
  const ids = (n, status) => db.prepare('SELECT id FROM issues WHERE project_id = ? AND status = ? ORDER BY id LIMIT ?').all(p, status, n).map((r) => r.id);
  const total = db.prepare('SELECT COUNT(*) n FROM issues').get().n;
  db.prepare("UPDATE project_stages SET name = 'Design', category = 'todo' WHERE project_id = ? AND stage_key = 'in_design'").run(p);
  const inTesting = ids(10, 'in_review');
  db.prepare("DELETE FROM project_stages WHERE project_id = ? AND stage_key = 'in_review'").run(p);
  db.prepare("INSERT INTO project_stages (project_id, stage_key, name, category, position) VALUES (?, 'qa', 'QA Review', 'in_review', 7), (?, 'hold', 'Hold', 'todo', 8)").run(p, p);
  const toQa = ids(2, 'in_progress');
  const toHold = ids(1, 'todo');
  const bogus = ids(1, 'done');
  for (const id of toQa) db.prepare("UPDATE issues SET status = 'qa' WHERE id = ?").run(id);
  for (const id of toHold) db.prepare("UPDATE issues SET status = 'hold' WHERE id = ?").run(id);
  for (const id of bogus) db.prepare("UPDATE issues SET status = 'xyz' WHERE id = ?").run(id);
  db.prepare('UPDATE project_stages SET position = 10 - position WHERE project_id = ?').run(q);
  // Statuses: one that belongs to another stage, one that does not exist, and none at all (tasks from before statuses).
  const wrongStatus = db.prepare("SELECT id FROM issues WHERE project_id = ? AND status = 'todo' ORDER BY id LIMIT 1").get(q).id;
  db.prepare("UPDATE issues SET substatus = 'research' WHERE id = ?").run(wrongStatus);
  const unknownStatus = db.prepare("SELECT id FROM issues WHERE project_id = ? AND status = 'in_progress' ORDER BY id LIMIT 1").get(q).id;
  db.prepare("UPDATE issues SET substatus = 'blocked' WHERE id = ?").run(unknownStatus);
  const keptStatus = db.prepare("SELECT id FROM issues WHERE project_id = ? AND status = 'in_progress' ORDER BY id LIMIT 1 OFFSET 1").get(q)?.id;
  if (keptStatus) db.prepare("UPDATE issues SET substatus = 'unit_testing' WHERE id = ?").run(keptStatus);
  const heldTask = db.prepare("SELECT id FROM issues WHERE project_id = ? AND status = 'in_review' ORDER BY id LIMIT 1").get(q)?.id;
  if (heldTask) db.prepare("UPDATE issues SET substatus = 'hold' WHERE id = ?").run(heldTask);
  const badCancel = db.prepare("SELECT id FROM issues WHERE project_id = ? AND status = 'todo' ORDER BY id LIMIT 1 OFFSET 1").get(q)?.id;
  if (badCancel) db.prepare("UPDATE issues SET substatus = 'cancelled' WHERE id = ?").run(badCancel);
  db.prepare('UPDATE issues SET substatus = NULL WHERE project_id = ?').run(p);
  db.close();

  await startServer();
  const after = new Database(env.SQLITE_FILE, { readonly: true });
  const stages = (id) => after.prepare('SELECT stage_key k, name, category c FROM project_stages WHERE project_id = ? ORDER BY position').all(id).map((s) => [s.k, s.name, s.c]);
  const status = (id) => after.prepare('SELECT status FROM issues WHERE id = ?').get(id).status;
  const sub = (id) => after.prepare('SELECT substatus FROM issues WHERE id = ?').get(id).substatus;
  expect('renamed / missing / extra stages become exactly the five (keys kept)', stages(p), STAGES);
  expect('stages out of order are put back in order', stages(q), STAGES);
  expect('no task is lost', after.prepare('SELECT COUNT(*) n FROM issues').get().n, total);
  expect('tasks of a removed In Testing are in In Testing again', inTesting.map(status), inTesting.map(() => 'in_review'));
  expect('tasks of an extra review-type stage go to In Testing', toQa.map(status), toQa.map(() => 'in_review'));
  expect('tasks of an extra to-do-type stage go to To Do', toHold.map(status), ['todo']);
  expect('a task with an unknown status goes to To Do', bogus.map(status), ['todo']);
  expect('every task is in a valid stage', after.prepare('SELECT COUNT(*) n FROM issues i WHERE NOT EXISTS (SELECT 1 FROM project_stages s WHERE s.project_id = i.project_id AND s.stage_key = i.status)').get().n, 0);
  const valid = [...STATUSES.map(([k, , st]) => `${st}>${k}`), ...STAGES.map(([k]) => `${k}>hold`), 'done>cancelled'];
  expect('every task has a status of its own stage', after.prepare(`SELECT COUNT(*) n FROM issues WHERE substatus IS NULL OR (status || '>' || substatus) NOT IN (${valid.map(() => '?').join(', ')})`).get(...valid).n, 0);
  expect('a status of another stage is replaced by the stage\'s first status', sub(wrongStatus), 'backlog');
  expect('an unknown status is replaced by the stage\'s first status', sub(unknownStatus), 'in_development');
  if (keptStatus) expect('a valid status is kept', sub(keptStatus), 'unit_testing');
  if (heldTask) expect('Hold is kept in any stage', sub(heldTask), 'hold');
  if (badCancel) expect('Cancelled outside Done is replaced', sub(badCancel), 'backlog');
  expect('tasks moved out of a removed stage get that stage\'s first status', toQa.map(sub), toQa.map(() => 'in_testing'));
  after.close();
  for (const text of [
    'VCPWEB: stage "Design" (in_design) becomes "In Design"',
    'VCPWEB: stage "In Testing" added (in_review)',
    'VCPWEB: 2 tasks in stage "QA Review" moved to In Testing',
    'VCPWEB: 1 task in stage "Hold" moved to To Do',
    'VCPWEB: 1 task without a valid stage moved to To Do',
    'in To Do given the status Backlog',
    'VCPMOB: 2 tasks in To Do given the status Backlog',
  ]) {
    expect(`logged: ${text}`, serverLog.includes(text), true);
  }
  await stopServer();
  await startServer();
  expect('a second start changes nothing', serverLog.includes('[workflow]'), false);
  await stopServer();
}

try {
  const seed = spawnSync(process.execPath, ['src/seed.js'], { cwd: SERVER, env, encoding: 'utf8' });
  if (seed.status !== 0) throw new Error(`Seeding failed:\n${seed.stdout}${seed.stderr}`);
  await startServer();
  await apiTests();
  await stopServer();
  await migrationTests();
} catch (err) {
  fails++;
  console.error(err);
} finally {
  await stopServer();
  fs.rmSync(DIR, { recursive: true, force: true });
}
console.log(`\n${fails ? `${fails} failed, ${passes} passed` : `All ${passes} checks passed`}`);
process.exit(fails ? 1 : 0);
