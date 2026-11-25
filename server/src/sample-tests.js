// Sample data for trying out versions and test scripts on the VCP projects (VCPWEB, VCPMOB, VCPDATA).
// Run with: npm run sample:tests   (from the server folder; the app may keep running)
//
// Adds, without deleting anything:
//   - Version 2 and Version 3 to VCP projects that do not have them yet
//   - sample epics, stories, tasks and bugs in those versions (titles end with "· sample")
//   - test scripts (some with a description image and document) and test sets
//   - scripts and sets on sample tasks, partly executed: passed, failed (with a linked defect and evidence), blocked
//   - tasks in every stage of the workflow: To Do, In Design, In Progress, In Testing and Done
// Running it again skips everything that already exists (matched by name / title).
require('dotenv').config();
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');
const { initDb } = require('./db');
const { insertVersion } = require('./versions');
const T = require('./tests');

const SAMPLE = ' · sample';
const UPLOAD_DIR = path.resolve(__dirname, '..', process.env.UPLOAD_DIR || 'data/uploads');

// ---------- dates ----------
const pad = (n) => String(n).padStart(2, '0');
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const addDays = (s, n) => {
  const d = new Date(`${s}T00:00:00`);
  d.setDate(d.getDate() + n);
  return ymd(d);
};
const today = ymd(new Date());
const stamp = (daysAgo, hour = 11) => `${addDays(today, -daysAgo)} ${pad(hour)}:${pad((daysAgo * 7) % 60)}:00`;

// ---------- a small PNG (a mock screen) for description images and evidence ----------
function crc32(buf) {
  let c = ~0;
  for (const b of buf) {
    c ^= b;
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return ~c >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}
// A 320x200 "screen": title bar, sidebar, content lines and a coloured status banner.
function mockScreen(accent) {
  const W = 320;
  const H = 200;
  const raw = Buffer.alloc((W * 3 + 1) * H);
  const px = (x, y) => {
    if (y < 22) return [43, 29, 110]; // title bar
    if (x < 60) return [241, 242, 244]; // sidebar
    if (y > 160 && y < 180 && x > 80 && x < 300) return accent; // status banner
    if ((y - 40) % 22 < 6 && y > 36 && y < 150 && x > 80 && x < 80 + ((y * 37) % 200)) return [200, 205, 214]; // text lines
    return [255, 255, 255];
  };
  for (let y = 0; y < H; y++) {
    raw[y * (W * 3 + 1)] = 0;
    for (let x = 0; x < W; x++) {
      const [r, g, b] = px(x, y);
      const o = y * (W * 3 + 1) + 1 + x * 3;
      raw[o] = r;
      raw[o + 1] = g;
      raw[o + 2] = b;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(W, 0);
  ihdr.writeUInt32BE(H, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
function storeFile(buf, ext) {
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
  const name = `${crypto.randomBytes(16).toString('hex')}.${ext}`;
  fs.writeFileSync(path.join(UPLOAD_DIR, name), buf);
  return name;
}
const GREEN = [31, 132, 90];
const RED = [201, 55, 44];

// ---------- the sample content ----------
// Steps: [action, test data, expected]. Action / data lines are separated by \n.
const PROJECTS = {
  VCPWEB: {
    lead: 'alice@example.com',
    versions: [
      { name: 'Version 2', goal: 'Account security and invoices', offset: 1 },
      { name: 'Version 3', goal: 'Order tracking', offset: 15 },
    ],
    tasks: [
      { key: 'cookies', v: 2, type: 'task', title: 'Cookie consent banner', status: 'todo', assignee: 'meera@example.com' },
      { key: 'estimate', v: 2, type: 'story', title: 'Show the delivery estimate on the product page', status: 'in_design', assignee: 'alice@example.com' },
      { key: 'filters', v: 2, type: 'story', title: 'Filter order history by date and status', status: 'in_progress', priority: 'high', assignee: 'bob@example.com' },
      { key: 'strength', v: 2, type: 'task', title: 'Password strength meter on sign-up', status: 'in_review', assignee: 'meera@example.com' },
      { key: 'footer', v: 2, type: 'bug', title: 'Broken Terms link in the footer', status: 'done', priority: 'low', assignee: 'bob@example.com' },
      { key: 'wishlist', v: 3, type: 'story', title: 'Save products to a wishlist', status: 'todo' },
      { key: 'checkout', v: 2, type: 'story', title: 'Design the new one-page checkout', status: 'in_design', priority: 'high', assignee: 'alice@example.com' },
      { key: 'captcha', v: 2, type: 'task', title: 'Add a captcha after 3 failed logins', status: 'in_review', assignee: 'bob@example.com' },
      { key: 'ci', v: 1, type: 'task', title: 'Set up the CI pipeline for the portal', status: 'done', assignee: 'meera@example.com' },
      { key: 'sms', v: 2, type: 'task', title: 'Integrate the SMS provider for OTP (waiting for vendor contract)', status: 'todo', priority: 'high', assignee: 'bob@example.com' },
      { key: 'ie11', v: 2, type: 'task', title: 'Support Internet Explorer 11', status: 'done', priority: 'low', assignee: 'meera@example.com' },
      { key: 'faq', v: 2, type: 'story', title: 'Searchable FAQ page', status: 'in_design', assignee: 'alice@example.com' },
      { key: 'login', v: 1, type: 'story', title: 'Customers log in with email and password', status: 'in_review', priority: 'high', assignee: 'bob@example.com' },
      { key: 'profile', v: 1, type: 'task', title: 'Profile page shows saved addresses', status: 'in_progress', assignee: 'meera@example.com' },
      { key: 'secEpic', v: 2, type: 'epic', title: 'Account security hardening', status: 'in_progress', priority: 'high', assignee: 'alice@example.com' },
      { key: 'reset', v: 2, type: 'story', epic: 'secEpic', title: 'Reset password by email link', status: 'in_progress', priority: 'high', assignee: 'bob@example.com' },
      { key: 'timeout', v: 2, type: 'task', epic: 'secEpic', title: 'Log out after 15 minutes without activity', status: 'todo', assignee: 'meera@example.com' },
      { key: 'lockout', v: 2, type: 'task', epic: 'secEpic', title: 'Lock the account after 5 wrong passwords', status: 'todo', assignee: 'bob@example.com' },
      { key: 'invoice', v: 2, type: 'story', title: 'Download invoices as PDF from order history', status: 'todo', assignee: 'meera@example.com' },
      { key: 'orderEpic', v: 3, type: 'epic', title: 'Order tracking', status: 'todo', assignee: 'alice@example.com' },
      { key: 'track', v: 3, type: 'story', epic: 'orderEpic', title: 'Track an order on a timeline', status: 'todo', assignee: 'bob@example.com' },
      { key: 'notify', v: 3, type: 'task', epic: 'orderEpic', title: 'Email when an order is shipped', status: 'todo' },
    ],
    scripts: [
      {
        name: 'Login with valid credentials',
        description: 'Checks that a registered customer can log in and lands on the dashboard.\nPrecondition: the customer account exists and is active.',
        image: GREEN,
        doc: 'Login acceptance criteria:\n- Email is not case sensitive\n- Wrong password shows a generic message\n- Dashboard opens after login\n',
        steps: [
          ['Open the customer portal\nClick on Log in', null, 'The login page opens with Email and Password fields.'],
          ['Enter the email and password\nClick on Log in', 'Email: bob@example.com\nPassword: password123', 'The dashboard opens and shows "Welcome, Bob".'],
          ['Click on the profile menu', null, 'The menu shows Profile, Orders and Log out.'],
          ['Click on Log out', null, 'The login page opens again.'],
        ],
      },
      {
        name: 'Reset password by email',
        description: 'The customer resets a forgotten password with the emailed code.',
        steps: [
          ['Open the login page\nClick on Forgot password?', null, 'The reset page asks for the email.'],
          ['Enter the email\nClick on Send code', 'Email: bob@example.com', 'A 6-digit code is emailed and the code field appears.'],
          ['Enter the code and a new password\nClick on Reset password', 'Code: (from the email)\nNew password: Portal#2026', 'The password is changed and the login page opens.'],
          ['Log in with the new password', 'Password: Portal#2026', 'The dashboard opens.'],
          ['Try to log in with the old password', 'Password: password123', 'Login is refused with "Wrong email or password".'],
        ],
      },
      {
        name: 'Update profile details',
        description: 'A customer changes the phone number and adds an address.',
        steps: [
          ['Open Profile', null, 'Name, email, phone and saved addresses are shown.'],
          ['Change the phone number\nClick on Save', 'Phone: +91 98450 12345', 'A "Profile saved" message is shown.'],
          ['Click on Add address\nFill in the form\nClick on Save', 'City: Bengaluru\nPIN: 560001', 'The new address appears in the list.'],
        ],
      },
      {
        name: 'Download invoice PDF',
        description: 'Invoices of delivered orders can be downloaded.',
        steps: [
          ['Open Orders\nOpen a delivered order', 'Order: VCP-100245', 'The order shows status Delivered and an Invoice button.'],
          ['Click on Invoice', null, 'A PDF named VCP-100245.pdf is downloaded.'],
          ['Open the PDF', null, 'Order number, items, tax and total match the order.'],
        ],
      },
      {
        name: 'Session timeout after inactivity',
        origin: 'task',
        description: 'Created from a task: the session ends after 15 minutes without activity.',
        steps: [
          ['Log in\nLeave the browser idle', 'Idle time: 16 minutes', 'A "Session expired" message is shown.'],
          ['Click on any menu item', null, 'The login page opens.'],
        ],
      },
    ],
    sets: [
      { name: 'Portal smoke test', description: 'Quick check after every deployment.', scripts: ['Login with valid credentials', 'Update profile details', 'Download invoice PDF'] },
      { name: 'Account security regression', description: 'Everything about logging in and passwords.', scripts: ['Login with valid credentials', 'Reset password by email', 'Session timeout after inactivity'] },
    ],
    attach: [
      // Portal smoke test fully passed on the login story (In Review).
      { task: 'login', set: 'Portal smoke test', results: { 'Login with valid credentials': 'pass', 'Update profile details': 'pass', 'Download invoice PDF': 'pass' } },
      // Security regression on the reset story: login passed, reset fails at step 3 (defect + evidence).
      {
        task: 'reset',
        set: 'Account security regression',
        results: { 'Login with valid credentials': 'pass', 'Reset password by email': ['pass', 'pass', 'fail'] },
        failure: { actual: 'The page shows "Something went wrong" and the password is not changed.', comment: 'Happens every time with a new password containing #.', bug: 'Password reset fails when the new password contains #' },
      },
      { task: 'invoice', script: 'Download invoice PDF' }, // not started
      { task: 'profile', script: 'Update profile details', results: { 'Update profile details': ['pass'] } },
      { task: 'captcha', script: 'Login with valid credentials', results: { 'Login with valid credentials': 'pass' } },
      { task: 'strength', script: 'Login with valid credentials' },
    ],
  },

  VCPMOB: {
    lead: 'arjun@example.com',
    versions: [
      { name: 'Version 2', goal: 'Notifications and offline mode', offset: 1 },
      { name: 'Version 3', goal: 'Biometric login', offset: 15 },
    ],
    tasks: [
      { key: 'sound', v: 2, type: 'task', title: 'Notification sound setting', status: 'todo', assignee: 'bob@example.com' },
      { key: 'lang', v: 2, type: 'story', title: 'Language switcher (English / Hindi)', status: 'in_design', assignee: 'arjun@example.com' },
      { key: 'trackno', v: 2, type: 'task', title: 'Order details show the tracking number', status: 'in_review', assignee: 'meera@example.com' },
      { key: 'button', v: 2, type: 'bug', title: 'Login button cut off on small phones', status: 'done', assignee: 'bob@example.com' },
      { key: 'reorder', v: 3, type: 'story', title: 'Reorder a previous order in one tap', status: 'todo' },
      { key: 'trackui', v: 2, type: 'story', title: 'Redesign the order tracking screen', status: 'in_design', assignee: 'arjun@example.com' },
      { key: 'icon', v: 1, type: 'task', title: 'Refresh the app icon and splash screen', status: 'done', assignee: 'meera@example.com' },
      { key: 'applepay', v: 2, type: 'story', title: 'Pay with Apple Pay (waiting for merchant ID)', status: 'todo', assignee: 'bob@example.com' },
      { key: 'tablet', v: 2, type: 'task', title: 'Tablet layout for the order list', status: 'done', priority: 'low' },
      { key: 'darkmode', v: 2, type: 'task', title: 'Dark mode for the app', status: 'in_progress', assignee: 'meera@example.com' },
      { key: 'otp', v: 1, type: 'story', title: 'Log in with a one-time password (OTP)', status: 'in_progress', priority: 'high', assignee: 'meera@example.com' },
      { key: 'pushEpic', v: 2, type: 'epic', title: 'Push notifications', status: 'todo', assignee: 'arjun@example.com' },
      { key: 'push', v: 2, type: 'story', epic: 'pushEpic', title: 'Tapping a notification opens the order', status: 'todo', assignee: 'bob@example.com' },
      { key: 'offline', v: 2, type: 'task', title: 'Show cached orders when offline', status: 'todo', assignee: 'meera@example.com' },
      { key: 'crash', v: 2, type: 'bug', title: 'App closes when the camera permission is denied', status: 'todo', priority: 'highest', assignee: 'bob@example.com' },
      { key: 'bio', v: 3, type: 'story', title: 'Unlock the app with fingerprint or face', status: 'todo', assignee: 'arjun@example.com' },
    ],
    scripts: [
      {
        name: 'App login with OTP',
        description: 'Android and iOS: log in with the 6-digit code sent by SMS.',
        image: GREEN,
        steps: [
          ['Open the app\nTap on Log in with phone', null, 'The phone number screen opens.'],
          ['Enter the phone number\nTap on Send OTP', 'Phone: +91 98450 12345', 'An SMS with a 6-digit code arrives within 30 seconds.'],
          ['Enter the OTP', 'OTP: (from the SMS)', 'The home screen opens.'],
        ],
      },
      {
        name: 'Push notification opens the order',
        steps: [
          ['Place an order from the web portal', 'Order: VCP-100311', 'The order is confirmed.'],
          ['Wait for the "Order shipped" notification\nTap on it', null, 'The app opens the order VCP-100311.'],
        ],
      },
      {
        name: 'Offline mode shows cached orders',
        steps: [
          ['Open Orders while online', null, 'The order list loads.'],
          ['Turn on airplane mode\nReopen the app\nOpen Orders', null, 'The last loaded orders are shown with an "Offline" label.'],
          ['Turn off airplane mode\nPull to refresh', null, 'The "Offline" label disappears and the list refreshes.'],
        ],
      },
    ],
    sets: [{ name: 'Mobile release checklist', description: 'Run on Android and iOS before each store release.', scripts: ['App login with OTP', 'Push notification opens the order', 'Offline mode shows cached orders'] }],
    attach: [
      {
        task: 'otp',
        set: 'Mobile release checklist',
        results: { 'App login with OTP': ['pass', 'blocked'] },
        failure: { actual: 'No SMS arrives on the test device.', comment: 'Blocked: the SMS gateway test account has no credit.' },
      },
      { task: 'offline', script: 'Offline mode shows cached orders' },
      {
        task: 'darkmode',
        script: 'Offline mode shows cached orders',
        results: { 'Offline mode shows cached orders': ['pass', 'fail'] },
        failure: { actual: 'The "Offline" label is white on white in dark mode.', comment: 'Label colour is hard-coded.', bug: 'Offline label not visible in dark mode' },
      },
    ],
  },

  VCPDATA: {
    lead: 'alice@example.com',
    versions: [
      { name: 'Version 2', goal: 'Data quality checks', offset: 1 },
      { name: 'Version 3', goal: 'Finance dataset access', offset: 15 },
    ],
    tasks: [
      { key: 'monthly', v: 2, type: 'task', title: 'Monthly revenue report', status: 'todo', assignee: 'meera@example.com' },
      { key: 'alert', v: 2, type: 'story', title: 'Alert the team when the nightly load fails', status: 'in_design', assignee: 'alice@example.com' },
      { key: 'crm', v: 2, type: 'task', title: 'Load the customer master from the CRM', status: 'in_progress', priority: 'high', assignee: 'bob@example.com' },
      { key: 'region', v: 2, type: 'story', title: 'Region filter on the sales dashboard', status: 'in_review', assignee: 'meera@example.com' },
      { key: 'dupes', v: 2, type: 'bug', title: 'Duplicate customer rows after the CRM load', status: 'done', assignee: 'bob@example.com' },
      { key: 'returns', v: 2, type: 'story', title: 'Data model for product returns', status: 'in_design', assignee: 'alice@example.com' },
      { key: 'backup', v: 1, type: 'task', title: 'Daily backup of the warehouse', status: 'done', assignee: 'meera@example.com' },
      { key: 'archive', v: 2, type: 'task', title: 'Archive sales data older than 5 years (legal review pending)', status: 'todo', assignee: 'bob@example.com' },
      { key: 'rawexcel', v: 2, type: 'task', title: 'Excel export of raw tables', status: 'done', priority: 'low' },
      { key: 'etl', v: 1, type: 'task', title: 'Nightly sales load into the warehouse', status: 'in_review', assignee: 'meera@example.com' },
      { key: 'dash', v: 2, type: 'story', title: 'Sales dashboard totals by region', status: 'in_progress', assignee: 'bob@example.com' },
      { key: 'dq', v: 2, type: 'task', title: 'Data quality rules for customer records', status: 'todo', assignee: 'meera@example.com' },
      { key: 'acl', v: 3, type: 'story', title: 'Only finance can see the finance dataset', status: 'todo', assignee: 'alice@example.com' },
    ],
    scripts: [
      {
        name: 'Nightly ETL load completes',
        description: 'The nightly job loads yesterday\'s sales without errors.',
        doc: 'Job: SALES_DAILY\nSchedule: 01:00 IST\nSource: ERP sales orders\nTarget: dw.fact_sales\n',
        steps: [
          ['Open the scheduler\nFind the job', 'Job: SALES_DAILY', 'The last run finished with status Success.'],
          ['Compare the row count with the source', 'Date: yesterday', 'Row counts are equal.'],
        ],
      },
      {
        name: 'Sales dashboard totals match the source',
        steps: [
          ['Open the Sales dashboard\nFilter on a region', 'Region: South', 'Totals per month are shown.'],
          ['Run the source report for the same filter', 'Report: ERP sales by region', 'The totals are the same as on the dashboard.'],
        ],
      },
      {
        name: 'Data quality rules flag bad rows',
        steps: [
          ['Load the test file with 3 bad rows', 'File: customers_bad.csv', 'The load finishes with 3 rejected rows.'],
          ['Open the rejected rows report', null, 'Each rejected row shows the broken rule.'],
        ],
      },
    ],
    sets: [{ name: 'Data release regression', description: 'Before every data platform release.', scripts: ['Nightly ETL load completes', 'Sales dashboard totals match the source', 'Data quality rules flag bad rows'] }],
    attach: [
      { task: 'etl', script: 'Nightly ETL load completes', results: { 'Nightly ETL load completes': 'pass' } },
      { task: 'dash', set: 'Data release regression' },
      { task: 'region', script: 'Sales dashboard totals match the source', results: { 'Sales dashboard totals match the source': 'pass' } },
    ],
  },
};

// ---------- helpers ----------
async function run() {
  const db = await initDb();
  const [users] = await db.query('SELECT id, email FROM users');
  const userId = (email) => users.find((u) => u.email === email)?.id || null;
  const neha = userId('neha@example.com');
  const counts = { versions: 0, tasks: 0, scripts: 0, sets: 0, attached: 0, files: 0 };

  for (const [projectKey, cfg] of Object.entries(PROJECTS)) {
    const [[project]] = await db.query('SELECT id, name FROM projects WHERE project_key = ?', [projectKey]);
    if (!project) {
      console.log(`- ${projectKey}: not found, skipped`);
      continue;
    }
    const lead = userId(cfg.lead) || neha;

    // Stages: the first stage of each category.
    const [stages] = await db.query('SELECT stage_key, category FROM project_stages WHERE project_id = ? ORDER BY position', [project.id]);
    const stageOf = (cat) => (stages.find((s) => s.category === cat) || stages[0]).stage_key;
    // A stage by its key (e.g. in_design, hold, canceled); else the first stage of that category; else the first stage.
    const stageKey = (key) => (stages.find((s) => s.stage_key === key) || stages.find((s) => s.category === key) || stages[0]).stage_key;

    // Versions: Version 1 is the existing current one; add the others if missing (2 weeks each, from tomorrow).
    const [existing] = await db.query('SELECT id, name, start_date, end_date FROM project_versions WHERE project_id = ? ORDER BY start_date', [project.id]);
    const versions = { 1: existing[0] };
    for (const [i, v] of cfg.versions.entries()) {
      let found = existing.find((e) => e.name === v.name);
      if (!found) {
        const start = addDays(today, v.offset);
        const row = { name: v.name, goal: v.goal, start_date: start, end_date: addDays(start, 13) };
        found = { id: await insertVersion(db, project.id, row), ...row };
        counts.versions += 1;
      }
      versions[i + 2] = found;
    }

    // Tasks.
    const taskIds = {};
    for (const t of cfg.tasks) {
      const title = t.title + SAMPLE;
      const [[had]] = await db.query('SELECT id FROM issues WHERE project_id = ? AND title = ?', [project.id, title]);
      if (had) {
        taskIds[t.key] = had.id;
        continue;
      }
      const version = versions[t.v];
      const status = stageKey(t.status);
      await db.query('UPDATE projects SET issue_counter = issue_counter + 1 WHERE id = ?', [project.id]);
      const [[{ issue_counter: number }]] = await db.query('SELECT issue_counter FROM projects WHERE id = ?', [project.id]);
      const [[{ pos }]] = await db.query('SELECT COALESCE(MAX(position), -1) + 1 AS pos FROM issues WHERE project_id = ? AND status = ?', [project.id, status]);
      const due = t.type === 'epic' ? version.end_date : addDays(version.start_date, Math.min(10, 3 + (number % 8)));
      const [r] = await db.query(
        `INSERT INTO issues (project_id, version_id, epic_id, number, title, description, type, status, priority, assignee_id, reporter_id, position, due_date)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          project.id, version.id, t.epic ? taskIds[t.epic] : null, number, title,
          'Sample data for trying out versions and test scripts.', t.type, status, t.priority || 'medium',
          t.assignee ? userId(t.assignee) : null, neha, pos, due > version.end_date ? version.end_date : due,
        ]
      );
      taskIds[t.key] = r.insertId;
      counts.tasks += 1;
    }

    // Test scripts (with description files) and sets.
    const scriptIds = {};
    for (const s of cfg.scripts) {
      const [[had]] = await db.query('SELECT id FROM test_plans WHERE project_id = ? AND name = ?', [project.id, s.name]);
      if (had) {
        scriptIds[s.name] = had.id;
        continue;
      }
      const [r] = await db.query('INSERT INTO test_plans (project_id, name, description, origin, created_by) VALUES (?, ?, ?, ?, ?)', [
        project.id, s.name, s.description || null, s.origin || 'library', lead,
      ]);
      scriptIds[s.name] = r.insertId;
      for (const [i, [action, data, expected]] of s.steps.entries()) {
        await db.query('INSERT INTO test_plan_steps (plan_id, position, action, test_data, expected) VALUES (?, ?, ?, ?, ?)', [r.insertId, i + 1, action, data, expected]);
      }
      const files = [];
      if (s.image) files.push({ name: `${s.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-screen.png`, buf: mockScreen(s.image), ext: 'png', mime: 'image/png' });
      if (s.doc) files.push({ name: 'notes.txt', buf: Buffer.from(s.doc), ext: 'txt', mime: 'text/plain' });
      for (const f of files) {
        await db.query('INSERT INTO test_plan_files (plan_id, user_id, original_name, stored_name, mime_type, size) VALUES (?, ?, ?, ?, ?, ?)', [
          r.insertId, lead, f.name, storeFile(f.buf, f.ext), f.mime, f.buf.length,
        ]);
        counts.files += 1;
      }
      counts.scripts += 1;
    }
    const setIds = {};
    for (const set of cfg.sets) {
      const [[had]] = await db.query('SELECT id FROM test_sets WHERE project_id = ? AND name = ?', [project.id, set.name]);
      if (had) {
        setIds[set.name] = had.id;
        continue;
      }
      const [r] = await db.query('INSERT INTO test_sets (project_id, name, description, created_by) VALUES (?, ?, ?, ?)', [project.id, set.name, set.description, lead]);
      setIds[set.name] = r.insertId;
      for (const [i, name] of set.scripts.entries()) {
        await db.query('INSERT INTO test_set_scripts (set_id, plan_id, position) VALUES (?, ?, ?)', [r.insertId, scriptIds[name], i + 1]);
      }
      counts.sets += 1;
    }

    // Scripts and sets on tasks, partly executed.
    for (const a of cfg.attach) {
      const issueId = taskIds[a.task];
      const [[issue]] = await db.query('SELECT assignee_id, version_id FROM issues WHERE id = ?', [issueId]);
      const tester = issue.assignee_id || lead;
      if (a.set) {
        const [[had]] = await db.query('SELECT id FROM issue_test_sets WHERE issue_id = ? AND set_id = ?', [issueId, setIds[a.set]]);
        if (had) continue;
        const { sets } = await T.setsToAttach(db, project.id, [setIds[a.set]]);
        await T.attachSet(db, issueId, sets[0], lead);
      } else {
        const [[had]] = await db.query('SELECT id FROM test_runs WHERE issue_id = ? AND plan_id = ? AND issue_set_id IS NULL', [issueId, scriptIds[a.script]]);
        if (had) continue;
        const { plans } = await T.plansToAttach(db, project.id, [scriptIds[a.script]]);
        await T.attachPlan(db, issueId, plans[0], lead);
      }
      counts.attached += 1;

      // Results: 'pass' = every step passed; [..] = results of the first steps in order.
      for (const [scriptName, result] of Object.entries(a.results || {})) {
        const [[runRow]] = await db.query('SELECT id FROM test_runs WHERE issue_id = ? AND plan_id = ? ORDER BY id DESC LIMIT 1', [issueId, scriptIds[scriptName]]);
        const [steps] = await db.query('SELECT id, position, expected FROM test_run_steps WHERE run_id = ? ORDER BY position', [runRow.id]);
        const list = result === 'pass' ? steps.map(() => 'pass') : result;
        for (const [i, res] of list.entries()) {
          const step = steps[i];
          const bad = res !== 'pass';
          await db.query('UPDATE test_run_steps SET result = ?, actual = ?, comment = ?, executed_by = ?, executed_at = ? WHERE id = ?', [
            res,
            bad ? a.failure?.actual || null : i === 0 ? 'As expected.' : null,
            bad ? a.failure?.comment || null : null,
            tester,
            stamp(list.length - i, 10 + i),
            step.id,
          ]);
          if (!bad) continue;
          // Evidence: a screenshot of the error.
          const shot = mockScreen(RED);
          await db.query('INSERT INTO attachments (issue_id, run_step_id, user_id, original_name, stored_name, mime_type, size) VALUES (?, ?, ?, ?, ?, ?, ?)', [
            issueId, step.id, tester, `step-${step.position}-error.png`, storeFile(shot, 'png'), 'image/png', shot.length,
          ]);
          counts.files += 1;
          // Defect: a bug in the same version, linked to the step.
          if (a.failure?.bug) {
            await db.query('UPDATE projects SET issue_counter = issue_counter + 1 WHERE id = ?', [project.id]);
            const [[{ issue_counter: number }]] = await db.query('SELECT issue_counter FROM projects WHERE id = ?', [project.id]);
            const [b] = await db.query(
              `INSERT INTO issues (project_id, version_id, number, title, description, type, status, priority, assignee_id, reporter_id, position)
               VALUES (?, ?, ?, ?, ?, 'bug', ?, 'high', ?, ?, 0)`,
              [project.id, issue.version_id, number, a.failure.bug + SAMPLE, `Found while testing "${scriptName}", step ${step.position}.\n\nExpected: ${step.expected}\nActual: ${a.failure.actual}`, stageOf('todo'), lead, tester]
            );
            await db.query('INSERT INTO test_step_defects (run_step_id, issue_id, created_by) VALUES (?, ?, ?)', [step.id, b.insertId, tester]);
            counts.tasks += 1;
          }
        }
      }
    }
    console.log(`- ${projectKey} (${project.name}): done`);
  }

  console.log(
    `Added ${counts.versions} versions, ${counts.tasks} tasks, ${counts.scripts} test scripts, ${counts.sets} test sets, ` +
      `${counts.attached} scripts/sets on tasks and ${counts.files} files. Sample tasks end with "${SAMPLE.trim()}".`
  );
  process.exit(0);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
