// Seeds a demo company: 5 clients, 30 employees, 3 projects per client, epics with stories/tasks/bugs, comments.
// Run: npm run seed
// Safe to re-run: employees and clients are upserted by email/name (existing passwords are kept), and the demo
// projects below are deleted and recreated. Projects and accounts you created yourself are not touched.
require('dotenv').config();
const bcrypt = require('bcryptjs');
const { initDb, fixProjectLeads, setUserTeams } = require('./db');
const { DEFAULT_STAGES, insertStages } = require('./stages');
const { sqlDateTime } = require('./sqlite');
const { insertVersion } = require('./versions');

const PASSWORD = 'password123';

// Data created by earlier versions of this seed, removed so the new structure is clean.
const LEGACY_PROJECTS = ['WEB', 'MOB', 'OPS'];
const LEGACY_TEAMS = ['Core Team', 'Mobile Team', 'QA Team', 'DevOps Team'];

// Clients (stored in the teams table).
const TEAMS = [
  ['VCP', 'Digital platform team for VCP: customer portal, mobile app and data platform.'],
  ['Ricola', 'E-commerce, ERP integration and marketing sites for Ricola.'],
  ['Novara Retail', 'Point-of-sale, loyalty and inventory analytics for Novara Retail stores.'],
  ['Kestrel Logistics', 'Transport, fleet tracking and warehouse systems for Kestrel Logistics.'],
  ['Orbis Health', 'Patient-facing portals and compliance reporting for Orbis Health clinics.'],
];

// key, name, role, client(s) (null = Super Admin; an array for a Manager of several clients), designation, department, joined (days ago), status
const EMPLOYEES = [
  ['admin', 'Admin User', 'super_admin', null, 'IT Administrator', 'Administration', 1500, 'active'],
  ['priya', 'Priya Sharma', 'super_admin', null, 'Head of Delivery', 'Management', 1300, 'active'],
  // VCP: 2 Managers, 2 Team Leads, 2 Members
  // Managers can look after several clients: Rahul manages both VCP and Ricola.
  ['rahul', 'Rahul Verma', 'manager', ['VCP', 'Ricola'], 'Delivery Manager', 'Delivery', 1100, 'active'],
  ['neha', 'Neha Kapoor', 'manager', 'VCP', 'Project Manager', 'Delivery', 760, 'active'],
  ['alice', 'Alice Fernandes', 'team_lead', 'VCP', 'Senior Developer', 'Engineering', 1000, 'active'],
  ['arjun', 'Arjun Reddy', 'team_lead', 'VCP', 'Mobile Lead', 'Engineering', 820, 'active'],
  ['bob', 'Bob Mathew', 'member', 'VCP', 'QA Engineer', 'Quality', 600, 'active'],
  ['meera', 'Meera Nair', 'member', 'VCP', 'Backend Developer', 'Engineering', 480, 'active'],
  // Ricola: 1 Manager, 2 Team Leads, 3 Members
  ['sofia', 'Sofia Martinez', 'manager', 'Ricola', 'Account Manager', 'Delivery', 900, 'active'],
  ['daniel', 'Daniel Kim', 'team_lead', 'Ricola', 'Frontend Lead', 'Engineering', 980, 'active'],
  ['kiran', 'Kiran Rao', 'team_lead', 'Ricola', 'Integration Lead', 'Engineering', 700, 'active'],
  ['chen', 'Chen Wei', 'member', 'Ricola', 'Full Stack Developer', 'Engineering', 420, 'active'],
  ['fatima', 'Fatima Khan', 'member', 'Ricola', 'SAP Consultant', 'Engineering', 390, 'active'],
  ['lucas', 'Lucas Brown', 'member', 'Ricola', 'UI/UX Designer', 'Design', 350, 'active'],
  // Novara Retail: 2 Managers, 1 Team Lead, 3 Members (one inactive)
  ['suresh', 'Suresh Menon', 'manager', 'Novara Retail', 'Delivery Manager', 'Delivery', 1200, 'active'],
  ['anita', 'Anita Desai', 'manager', 'Novara Retail', 'Product Manager', 'Product', 640, 'active'],
  ['ravi', 'Ravi Shankar', 'team_lead', 'Novara Retail', 'Tech Lead', 'Engineering', 880, 'active'],
  ['ananya', 'Ananya Iyer', 'member', 'Novara Retail', 'Android Developer', 'Engineering', 210, 'active'],
  ['omar', 'Omar Haddad', 'member', 'Novara Retail', 'Data Engineer', 'Engineering', 450, 'active'],
  ['emma', 'Emma Wilson', 'member', 'Novara Retail', 'QA Engineer', 'Quality', 700, 'inactive'],
  // Kestrel Logistics: 1 Manager, 2 Team Leads, 2 Members
  ['deepak', 'Deepak Joshi', 'manager', 'Kestrel Logistics', 'Engagement Manager', 'Delivery', 1050, 'active'],
  ['sneha', 'Sneha Patil', 'team_lead', 'Kestrel Logistics', 'Backend Lead', 'Engineering', 720, 'active'],
  ['farhan', 'Farhan Ali', 'team_lead', 'Kestrel Logistics', 'IoT Lead', 'Engineering', 610, 'active'],
  ['vikram', 'Vikram Singh', 'member', 'Kestrel Logistics', 'Junior Developer', 'Engineering', 30, 'active'],
  ['pooja', 'Pooja Gupta', 'member', 'Kestrel Logistics', 'Frontend Developer', 'Engineering', 330, 'active'],
  // Orbis Health: 1 Manager, 1 Team Lead, 3 Members
  ['karthik', 'Karthik Subramanian', 'manager', 'Orbis Health', 'Delivery Manager', 'Delivery', 1150, 'active'],
  ['divya', 'Divya Krishnan', 'team_lead', 'Orbis Health', 'Senior Developer', 'Engineering', 800, 'active'],
  ['rohan', 'Rohan Mehta', 'member', 'Orbis Health', 'Backend Developer', 'Engineering', 260, 'active'],
  ['nisha', 'Nisha Bhat', 'member', 'Orbis Health', 'QA Analyst', 'Quality', 300, 'active'],
  ['aditya', 'Aditya Kulkarni', 'member', 'Orbis Health', 'Frontend Developer', 'Engineering', 150, 'active'],
];

// Each project: client, key, name, description, lead, epics.
// Epic: [title, assignee, status, description, children]. Child: [type, title].
// Child statuses, priorities and assignees are derived so the boards look realistic.
const PROJECTS = [
  // ---------- VCP ----------
  { team: 'VCP', key: 'VCPWEB', name: 'VCP Customer Portal', lead: 'alice',
    description: 'Self-service portal where VCP customers manage accounts, invoices and orders.',
    epics: [
      ['Self-service account management', 'alice', 'in_progress', 'Let customers manage their own profile, invoices and contacts without calling support.', [
        ['story', 'Customers can update profile and contact details'],
        ['story', 'Download invoices as PDF'],
        ['bug', 'Password reset email not sent for uppercase email addresses'],
        ['task', 'Audit log for profile changes'],
      ]],
      ['Portal performance & accessibility', 'alice', 'todo', 'Bring page loads under 2 seconds and meet WCAG 2.1 AA.', [
        ['task', 'Lazy-load dashboard widgets'],
        ['bug', 'Screen reader skips the navigation menu'],
        ['story', 'Dark mode for the portal'],
      ]],
    ] },
  { team: 'VCP', key: 'VCPMOB', name: 'VCP Mobile App', lead: 'arjun',
    description: 'iOS and Android app for VCP field customers.',
    epics: [
      ['Offline mode', 'arjun', 'in_progress', 'The app keeps working without network and syncs when back online.', [
        ['story', 'Cache the last 30 days of orders offline'],
        ['task', 'Sync queue for offline edits'],
        ['bug', 'App crashes when the network drops during sync'],
      ]],
      ['Push notifications', 'arjun', 'todo', 'Notify customers about order and account events.', [
        ['story', 'Notify users when an order ships'],
        ['task', 'Integrate Firebase Cloud Messaging'],
        ['task', 'Notification preferences screen'],
      ]],
    ] },
  { team: 'VCP', key: 'VCPDATA', name: 'VCP Data Platform', lead: 'alice',
    description: 'Data warehouse and executive reporting for VCP.',
    epics: [
      ['Nightly ETL pipeline', 'alice', 'done', 'Load ERP and portal data into the warehouse every night.', [
        ['task', 'Extract orders from the legacy ERP'],
        ['task', 'Load into the warehouse with dbt models'],
        ['bug', 'Duplicate rows when the job retries'],
      ]],
      // Assigned to Arjun (Team Lead) although Alice leads the project: Arjun manages this epic and its issues.
      ['Executive dashboards', 'arjun', 'in_progress', 'Self-service dashboards for the VCP leadership team.', [
        ['story', 'Revenue by region dashboard'],
        ['story', 'Customer churn trend dashboard'],
        ['task', 'Row-level security for dashboards'],
        ['bug', 'Dashboard dates shown in UTC instead of CET'],
      ]],
    ] },
  // ---------- Ricola ----------
  { team: 'Ricola', key: 'RICSHOP', name: 'Ricola Webshop', lead: 'daniel',
    description: 'Consumer webshop for Ricola products in Switzerland and the EU.',
    epics: [
      ['Checkout redesign', 'daniel', 'in_progress', 'Reduce checkout drop-off with a faster one-page checkout.', [
        ['story', 'One-page checkout'],
        ['story', 'Pay with TWINT and PayPal'],
        ['bug', 'Shipping cost not updated after changing country'],
        ['task', 'A/B test setup for checkout'],
      ]],
      ['Product catalogue', 'kiran', 'todo', 'Better product discovery across flavours and pack sizes.', [
        ['story', 'Filter products by flavour and pack size'],
        ['task', 'Import product images from the DAM'],
        ['bug', 'Search returns no results for words with umlauts'],
      ]],
    ] },
  { team: 'Ricola', key: 'RICERP', name: 'Ricola ERP Integration', lead: 'kiran',
    description: 'Integration between the webshop and Ricola SAP.',
    epics: [
      ['Order sync with SAP', 'kiran', 'in_progress', 'Every webshop order becomes a SAP sales order within 5 minutes.', [
        ['task', 'Map webshop orders to SAP sales orders'],
        ['task', 'Retry and dead-letter queue for failed syncs'],
        ['bug', 'Order totals off by rounding in CHF'],
      ]],
      ['Live stock levels', 'kiran', 'todo', 'Show accurate stock from SAP on the webshop.', [
        ['story', 'Show live stock on product pages'],
        ['task', 'Hourly stock import job'],
        ['bug', 'Negative stock shown for bundles'],
      ]],
    ] },
  { team: 'Ricola', key: 'RICMKT', name: 'Ricola Campaign Sites', lead: 'daniel',
    description: 'Seasonal marketing campaign websites.',
    epics: [
      ['Winter campaign', 'daniel', 'done', 'Landing page and newsletter sign-up for the winter campaign.', [
        ['story', 'Campaign landing page'],
        ['task', 'Newsletter sign-up integration'],
        ['bug', 'Hero video does not autoplay on iOS'],
      ]],
      ['Multi-language content', 'daniel', 'in_progress', 'All campaign content in German, French, Italian and English.', [
        ['story', 'German, French and Italian translations'],
        ['task', 'Language switcher in the header'],
        ['bug', 'Wrong hreflang tags on translated pages'],
      ]],
    ] },
  // ---------- Novara Retail ----------
  { team: 'Novara Retail', key: 'NOVPOS', name: 'POS Modernisation', lead: 'ravi',
    description: 'Replace the legacy point-of-sale software in all Novara stores.',
    epics: [
      ['New POS terminal app', 'ravi', 'in_progress', 'Android-based POS app for store terminals.', [
        ['story', 'Scan barcodes with the built-in camera'],
        ['story', 'Split payments across card and cash'],
        ['bug', 'Receipt printer prints blank lines'],
        ['task', 'Kiosk mode for terminals'],
      ]],
      ['Store rollout', 'ravi', 'todo', 'Roll out the new POS to all 40 stores.', [
        ['task', 'Pilot in 3 stores'],
        ['task', 'Staff training material'],
        ['task', 'Rollback plan'],
      ]],
    ] },
  { team: 'Novara Retail', key: 'NOVLOY', name: 'Loyalty App', lead: 'ravi',
    description: 'Customer loyalty programme app.',
    epics: [
      ['Points & rewards', 'ravi', 'in_progress', 'Customers earn and redeem points in stores and online.', [
        ['story', 'Earn points on every purchase'],
        ['story', 'Redeem rewards at checkout'],
        ['bug', 'Points balance not refreshed after redemption'],
      ]],
      ['Member onboarding', 'ravi', 'todo', 'Fast sign-up for new loyalty members.', [
        ['story', 'Sign up with a phone number'],
        ['task', 'Welcome email journey'],
        ['bug', 'OTP expires too quickly'],
      ]],
    ] },
  { team: 'Novara Retail', key: 'NOVINV', name: 'Inventory Analytics', lead: 'suresh',
    description: 'Forecasting and stock alerts for store managers.',
    epics: [
      ['Demand forecasting', 'ravi', 'in_progress', 'Forecast weekly demand per store and category.', [
        ['task', 'Train the forecasting model on 2 years of sales'],
        ['story', 'Forecast view per store'],
        ['bug', 'Forecast ignores public holidays'],
      ]],
      ['Stock alerts', 'suresh', 'todo', 'Alert store managers before items run out.', [
        ['story', 'Low-stock alerts by email'],
        ['task', 'Alert thresholds per category'],
        ['task', 'Alert history report'],
      ]],
    ] },
  // ---------- Kestrel Logistics ----------
  { team: 'Kestrel Logistics', key: 'KESTMS', name: 'Transport Management', lead: 'sneha',
    description: 'Route planning and carrier billing for Kestrel.',
    epics: [
      ['Route planning', 'sneha', 'in_progress', 'Plan efficient multi-stop routes for the fleet.', [
        ['story', 'Plan multi-stop routes on a map'],
        ['task', 'Integrate the Google Directions API'],
        ['bug', 'Route ignores truck height restrictions'],
        ['task', 'Export route sheets as PDF'],
      ]],
      ['Carrier billing', 'farhan', 'todo', 'Automate monthly invoicing of partner carriers.', [
        ['story', 'Generate carrier invoices monthly'],
        ['task', 'Fuel surcharge rules'],
        ['bug', 'VAT missing on cross-border invoices'],
      ]],
    ] },
  { team: 'Kestrel Logistics', key: 'KESTRK', name: 'Fleet Tracking', lead: 'farhan',
    description: 'Live GPS tracking and the driver app.',
    epics: [
      ['Live GPS tracking', 'farhan', 'in_progress', 'See every vehicle on a live map.', [
        ['story', 'Live vehicle positions on a map'],
        ['task', 'Ingest GPS pings via MQTT'],
        ['bug', 'Vehicles jump to 0,0 when the signal is lost'],
      ]],
      ['Driver app', 'farhan', 'todo', 'Mobile app for drivers on the road.', [
        ['story', 'Proof of delivery with photo and signature'],
        ['story', 'Driver shift check-in'],
        ['task', 'Offline support for rural areas'],
      ]],
    ] },
  { team: 'Kestrel Logistics', key: 'KESWMS', name: 'Warehouse Portal', lead: 'sneha',
    description: 'Inbound receiving and pick & pack for Kestrel warehouses.',
    epics: [
      ['Inbound receiving', 'sneha', 'done', 'Receive shipments against advance shipping notices.', [
        ['story', 'Receive shipments against ASN'],
        ['task', 'Label printing for pallets'],
        ['bug', 'ASN import fails on empty lines'],
      ]],
      ['Pick & pack', 'sneha', 'in_progress', 'Faster order picking and packing.', [
        ['story', 'Wave picking lists'],
        ['task', 'Packing station UI'],
        ['bug', 'Pick list sorted incorrectly by aisle'],
      ]],
    ] },
  // ---------- Orbis Health ----------
  { team: 'Orbis Health', key: 'ORBPAT', name: 'Patient Portal', lead: 'divya',
    description: 'Online portal for Orbis Health patients.',
    epics: [
      ['Medical records access', 'divya', 'in_progress', 'Patients can securely see their own records.', [
        ['story', 'Patients can view lab results'],
        ['story', 'Download records as PDF'],
        ['bug', 'Lab results show the wrong units'],
        ['task', 'Consent logging for record access'],
      ]],
      ['Secure messaging', 'divya', 'todo', 'Patients message their care team.', [
        ['story', 'Message your doctor'],
        ['task', 'Encrypt message attachments'],
        ['task', 'Message retention policy'],
      ]],
    ] },
  { team: 'Orbis Health', key: 'ORBAPT', name: 'Appointment Scheduler', lead: 'divya',
    description: 'Online booking and reminders for clinic appointments.',
    epics: [
      ['Online booking', 'divya', 'in_progress', 'Book, reschedule and cancel appointments online.', [
        ['story', 'Book appointments by specialty'],
        ['story', 'Reschedule or cancel online'],
        ['bug', 'Double booking when two users pick the same slot'],
      ]],
      ['Reminders', 'divya', 'todo', 'Reduce no-shows with automatic reminders.', [
        ['task', 'SMS reminders 24 hours before'],
        ['task', 'Email reminders with calendar invite'],
        ['bug', 'Reminder sent for cancelled appointments'],
      ]],
    ] },
  { team: 'Orbis Health', key: 'ORBCMP', name: 'Compliance Reporting', lead: 'karthik',
    description: 'Audit and data-retention reporting for regulators.',
    epics: [
      ['Audit reports', 'divya', 'in_progress', 'Monthly reports of who accessed patient data.', [
        ['story', 'Monthly access audit report'],
        ['task', 'Automate report generation'],
        ['bug', 'Report times off by one hour after DST change'],
      ]],
      ['Data retention', 'karthik', 'todo', 'Delete records that are past their retention period.', [
        ['task', 'Purge records past the retention period'],
        ['story', 'Retention settings per record type'],
        ['task', 'Retention policy documentation'],
      ]],
    ] },
];

const CHILD_STATUS = {
  done: ['done', 'done', 'done', 'done'],
  in_progress: ['done', 'in_progress', 'in_review', 'todo'],
  todo: ['todo', 'todo', 'in_progress', 'todo'],
};
const COMMENTS = {
  in_progress: 'Started on this, will share an update by end of day.',
  in_review: 'Pull request is ready for review.',
  done: 'Verified on staging and closed.',
};
const priorityFor = (type, i) =>
  type === 'bug' ? (i % 2 ? 'high' : 'highest') : type === 'story' ? (i % 2 ? 'medium' : 'high') : i % 2 ? 'low' : 'medium';

// Local date-time `days` days ago, as stored in created_at / updated_at.
const daysAgo = (days) => sqlDateTime(new Date(Date.now() - days * 86400000));

// Keeps a due date inside its version's dates.
const clampDue = (due, [start, end] = []) => (!due || !start ? due : due < start ? start : due > end ? end : due);

const dateOffset = (days) => {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
};

async function run() {
  const db = await initDb();
  const hash = await bcrypt.hash(PASSWORD, 10);

  // Remove the old demo structure.
  await db.query('DELETE FROM projects WHERE project_key IN (?)', [LEGACY_PROJECTS]);
  await db.query('DELETE FROM teams WHERE name IN (?)', [LEGACY_TEAMS]);

  // Teams
  const teamIds = {};
  for (const [name, description] of TEAMS) {
    const [[t]] = await db.query('SELECT id FROM teams WHERE name = ?', [name]);
    if (t) {
      await db.query('UPDATE teams SET description = ? WHERE id = ?', [description, t.id]);
      teamIds[name] = t.id;
    } else {
      const [r] = await db.query('INSERT INTO teams (name, description) VALUES (?, ?)', [name, description]);
      teamIds[name] = r.insertId;
    }
  }

  // Employees (upsert by email; keeps the password of existing accounts)
  const ids = {};
  for (const [i, [key, name, role, team, designation, department, joined, status]] of EMPLOYEES.entries()) {
    const email = `${key}@example.com`;
    const code = `SBP${String(1001 + i)}`;
    // Free the code if an unrelated account holds it.
    await db.query('UPDATE users SET employee_code = NULL WHERE employee_code = ? AND email <> ?', [code, email]);
    const details = [name, role, code, `+91 98450 ${String(20001 + i)}`, designation, department, status, dateOffset(-joined)];
    const [[existing]] = await db.query('SELECT id FROM users WHERE email = ?', [email]);
    if (existing) {
      await db.query(
        `UPDATE users SET name = ?, role = ?, employee_code = ?, phone = ?, designation = ?, department = ?, status = ?, joined_on = ?
         WHERE id = ?`,
        [...details, existing.id]
      );
    } else {
      await db.query(
        `INSERT INTO users (name, role, employee_code, phone, designation, department, status, joined_on, email, password_hash)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [...details, email, hash]
      );
    }
    const [[u]] = await db.query('SELECT id FROM users WHERE email = ?', [email]);
    ids[key] = u.id;
    await setUserTeams(db, u.id, [].concat(team || []).map((t) => teamIds[t]));
  }
  const emp = Object.fromEntries(EMPLOYEES.map((e) => [e[0], { role: e[2], teams: [].concat(e[3] || []), status: e[7] }]));

  // Projects (recreated on every run)
  await db.query('DELETE FROM projects WHERE project_key IN (?)', [PROJECTS.map((p) => p.key)]);
  let issueTotal = 0;
  let commentTotal = 0;
  const rotation = {}; // per-team assignee rotation
  for (const [pIdx, p] of PROJECTS.entries()) {
    const teamId = teamIds[p.team];
    const [res] = await db.query(
      'INSERT INTO projects (project_key, name, description, team_id, lead_id, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      [p.key, p.name, p.description, teamId, ids[p.lead], daysAgo(90 - pIdx)]
    );
    const projectId = res.insertId;
    await insertStages(db, projectId, DEFAULT_STAGES);
    // Three two-week versions: finished epics in Version 1, current work in Version 2, not started in Version 3.
    const versionFor = {};
    const versionDates = {}; // version id -> [start, end]: due dates stay inside the version
    for (const [n, status, from] of [[1, 'done', -21], [2, 'in_progress', -7], [3, 'todo', 7]]) {
      versionFor[status] = await insertVersion(db, projectId, {
        name: `Version ${n}`, start_date: dateOffset(from), end_date: dateOffset(from + 13),
        goal: n === 2 ? `Current sprint of ${p.name}.` : null,
      });
      versionDates[versionFor[status]] = [dateOffset(from), dateOffset(from + 13)];
    }
    const manager = Object.keys(emp).find((k) => emp[k].teams.includes(p.team) && emp[k].role === 'manager');
    // People who pick up child tasks: active Team Leads and Members of the client.
    const workers = Object.keys(emp).filter(
      (k) => emp[k].teams.includes(p.team) && emp[k].status === 'active' && ['team_lead', 'member'].includes(emp[k].role)
    );
    rotation[p.team] ??= 0;
    let number = 0;
    const positions = {};
    const insertIssue = async (f) => {
      number += 1;
      positions[f.status] = (positions[f.status] ?? -1) + 1;
      const [r] = await db.query(
        `INSERT INTO issues (project_id, version_id, epic_id, number, title, description, type, status, priority, assignee_id, reporter_id,
                             position, due_date, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [projectId, f.versionId, f.epicId || null, number, f.title, f.description || null, f.type, f.status, f.priority,
          f.assignee ? ids[f.assignee] : null, ids[f.reporter], positions[f.status], clampDue(f.due, versionDates[f.versionId]), daysAgo(f.created), daysAgo(f.updated)]
      );
      issueTotal += 1;
      return r.insertId;
    };
    const comment = async (issueId, author, daysBack, body) => {
      await db.query('INSERT INTO comments (issue_id, user_id, body, created_at) VALUES (?, ?, ?, ?)', [
        issueId, ids[author], body, daysAgo(daysBack),
      ]);
      commentTotal += 1;
    };

    for (const [eIdx, [title, assignee, status, description, children]] of p.epics.entries()) {
      const epicId = await insertIssue({
        type: 'epic', versionId: versionFor[status], title, description, status, priority: eIdx === 0 ? 'high' : 'medium', assignee,
        reporter: manager, due: status === 'done' ? null : dateOffset(status === 'todo' ? 50 + eIdx * 10 : 25 + pIdx),
        created: 60 - eIdx * 10, updated: 3 + eIdx,
      });
      await comment(epicId, manager, 58 - eIdx * 10, `Kick-off done with the ${p.team} stakeholders. Scope for this epic is agreed.`);
      if (ids[assignee] !== ids[manager]) await comment(epicId, assignee, 56 - eIdx * 10, 'Child issues are created and assigned. Will track progress here.');

      for (const [cIdx, [type, childTitle]] of children.entries()) {
        const childStatus = CHILD_STATUS[status][cIdx % 4];
        const n = rotation[p.team]++;
        const childAssignee = n % 7 === 6 ? null : workers[n % workers.length]; // a few are left unassigned
        const childId = await insertIssue({
          epicId, versionId: versionFor[status], type, title: childTitle, status: childStatus, priority: priorityFor(type, cIdx), assignee: childAssignee,
          reporter: assignee,
          description: type === 'bug' ? `Found during testing on the ${p.team} staging environment.` : null,
          due: childStatus === 'done' ? null : cIdx % 2 === 0 ? dateOffset(cIdx === 2 ? -2 : 7 + cIdx * 4) : null,
          created: 40 - cIdx * 3, updated: 1 + cIdx,
        });
        if (childAssignee && COMMENTS[childStatus]) await comment(childId, childAssignee, 2 + cIdx, COMMENTS[childStatus]);
      }
    }
    await db.query('UPDATE projects SET issue_counter = ? WHERE id = ?', [number, projectId]);
  }

  await fixProjectLeads(db);
  console.log(`Seeded ${TEAMS.length} clients, ${EMPLOYEES.length} employees, ${PROJECTS.length} projects, ${issueTotal} tasks, ${commentTotal} comments.`);
  console.log(`All demo employees use the password "${PASSWORD}" (e.g. admin@example.com, rahul@example.com, alice@example.com, bob@example.com).`);
  await db.end();
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
