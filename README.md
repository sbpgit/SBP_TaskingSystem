# SBP Tasking System

Task tracking for SBP Consulting Pvt Ltd.

> Naming: the UI says **client** and **task**. In the code and database a client is a `team` (`teams` table,
> `/api/teams`) and a task/bug/story/epic is an `issue` (`issues` table, `/api/issues`).

**Branding:** app name and company name live in `client/src/branding.js`. Put the company logo at
`client/public/sbp-logo.png` (also used as the browser-tab icon); until then a plain "SBP" badge is shown.

React (Vite) frontend · Node.js/Express API · SQLite database for local development (MySQL optional).

## Structure of the work
```
Client (e.g. VCP, Ricola)                 Managers · Team Leads · Team Members
 └─ Project (e.g. VCPWEB)                  optional Project lead (a Team Lead or Manager of the client)
     └─ Version (e.g. "Sprint 3", 10–23 Nov)  a time-boxed plan, like a sprint
         └─ Epic (e.g. "Offline mode")      assignee can be a Team Lead who then manages the epic
             └─ Story / Task / Bug
```
Any employee can work for one or several clients and sees the projects of all of them.
**Super Admins** are not in a client and work across all of them. Membership is stored in `team_members`.

## Features
- Login (JWT, bcrypt-hashed passwords); only the first account can self-register (it becomes a Super Admin)
- Click your name/avatar (top right) to see your clients, **change your password** or log out
- Clients, each with its own projects and people; everyone sees only the clients they belong to
- Projects with keys; every task gets an ID showing its type: `KEY-E1` epic, `KEY-S2` story, `KEY-T3` task, `KEY-B4` bug
  (one number sequence per project; the letter follows the type, so changing a task's type changes its letter). Kanban board with drag-and-drop, backlog with filters
- Epics with child stories, tasks and bugs and a progress bar; Epics page per project
- Task detail view with inline editing and comments; "My tasks" across your clients' projects
- Employee directory and client pages

## Roles & permissions
| Action | Super Admin | Manager (their clients) | Team Lead | Team Member |
|---|---|---|---|---|
| See clients, projects, epics, tasks | All clients | Their clients | Their clients | Their clients, but only projects where they have a task (assigned to or created by them) |
| Create clients (a Manager becomes Manager of the new client) | ✅ | ✅ | ❌ | ❌ |
| Edit / delete clients | ✅ | ❌ | ❌ | ❌ |
| Add any employee to a client | ✅ | ✅ | ❌ | ❌ |
| Remove Team Leads and Team Members from a client | ✅ | ✅ | ❌ | ❌ |
| Remove Managers from a client | ✅ | ❌ | ❌ | ❌ |
| Create / edit employees, set roles, reset anyone's password, deactivate | ✅ | ❌ | ❌ | ❌ |
| Create projects, change the project lead, delete projects | ✅ | ✅ | ❌ | ❌ |
| Change a project's name and description (Project settings) | ✅ | ✅ | ✅ in projects they **lead** | ❌ |
| Move a task between stages (workflow transitions) | ✅ | ✅ | ✅ tasks they manage, are assigned or created | ✅ tasks assigned to them or created by them |
| Create / edit / delete versions, move tasks or epics to another version | ✅ | ✅ | ❌ | ❌ |
| Move a project to another client | ✅ | ❌ | ❌ | ❌ |
| Create epics; edit / assign / delete any task in a project | ✅ | ✅ | ✅ in projects they **lead** | ❌ |
| Manage an epic and its child tasks (edit, assign, add/create children, delete) | ✅ | ✅ | ✅ epics **assigned to them** | ❌ |
| Create tasks and bugs (in any project/epic of their client) | ✅ | ✅ | ✅ | ✅ assign only to themselves |
| Create stories | ✅ | ✅ | ✅ | ❌ |
| Edit a task (title, description, status, type, priority, due date, epic, board move) | ✅ | ✅ | ✅ above + tasks assigned to / created by them | ✅ tasks **assigned to** or **created by** them |
| Change own password | ✅ | ✅ | ✅ | ✅ |
| Comment | ✅ | ✅ | ✅ | ✅ |
| Delete other people's comments | ✅ | ✅ | ❌ | ❌ |

- Work can only be assigned to active people in the project's client; a project lead must be a Team Lead or Manager of that client.
- A Manager's "Add people" list shows every active employee (except Super Admins). Adding someone keeps their other clients.
- Removing someone from a client (or demoting/deactivating them) immediately removes their access and clears project leads they no longer qualify for.
- Projects without a client are visible only to Super Admins until a client is set in Project settings.
- Deactivated employees cannot log in; their tasks and comments are kept. At least one active Super Admin must remain.
- Rules are enforced by the API (`server/src/middleware/auth.js`); the UI hides/disables controls to match.

## Pages
- **Clients** (`/clients`, Super Admins, Managers and anyone in several clients) and **My client** (`/clients/:id`): projects, Managers, Team Leads and Team Members of the client.
- **Projects** (`/projects`): projects grouped by client. After login everyone lands on **Clients** (`/` redirects there).
- **My tasks** (`/my-tasks`): open tasks assigned to you.
- **Attachments** on every task: screenshots, PDFs, Office documents, text/CSV, ZIP and videos, up to 10 MB each
  (`MAX_UPLOAD_MB`). Attach with the button, by dragging files onto the task, or by pasting a screenshot (Ctrl+V).
  Images show as thumbnails with a preview. Anyone who can see the task can attach and download; the uploader, a Super
  Admin or the client's Manager can delete. Files are stored in `server/data/uploads` (`UPLOAD_DIR`, not in git) and
  removed when their task or project is deleted. Executables, HTML and SVG are refused.
- **Test scripts and test sets** (project menu → Test Scripts, with **Test Scripts** and **Test Sets** tabs).
  A test script has a description with **images, screenshots and documents** (upload, drag in or paste) and ordered
  steps built with **Create Step** (Action, Test Data as `Key: value` lines, Expected Result). A test set is a named,
  ordered collection of scripts. Only test scripts and test sets are attached to a task. Scripts can be created:
  - **on their own** in Test Scripts (saved for reuse),
  - **inside a test set** (Create new test script, added to the set),
  - **from a task** (Board → open the task → Test Scripts → **Create Test Script**, added to the task).
  **Add Test Script** on a task lists **Created Test Scripts** (made in the Test Scripts menu) and **Existing Test Scripts**
  (made from a task or a set); tick one or more to link them (no copies, no duplicates). **Add Test Set** adds all
  scripts of a set. In the task pop-up each script **opens in place** (click it, like a dropdown; sets open to show
  their scripts; Expand all / Collapse all), showing the description with its files, then the steps as Jira-style cards, run **in order** (Pass / Fail / Blocked) with an Actual Result, Comment, **Defects**
  and **Evidence** on each step. A task can move to a Done stage only when every step has passed. Restart clears results,
  notes and evidence and unlinks defects (the bugs stay). Scripts and sets: Super Admin, client Manager, project lead.
  Add/remove on a task: whoever manages the task. Run steps: whoever can edit the task. When a script's steps or a set's
  scripts change, tasks that have not started testing are updated automatically; tasks with results show **Get updated
  steps** / **Get updated scripts**.
- **Reports** (`/reports`): one-page overviews like Jira reports.
  - *Project report* (`/projects/:id/reports`, also in the project sidebar): totals, open/done/overdue/due soon/unassigned,
    progress by stage category, counts by stage, by type, a type × stage table, by priority, by person, every epic with
    its progress, and every version; filter by version.
  - *Employee report* (`/reports/people/:id`, "My report" for yourself): assigned/open/in review/done/overdue,
    per-project breakdown by stage, by type and priority, open tasks (earliest due first) and recently done.
  - Access: Super Admins see everything; Managers see their clients' projects and people; Team Leads see the projects
    they can open, the full per-person breakdown of projects they lead and reports of people in those projects (limited
    to the projects they lead); Team Members see the projects they work in (only their own row per person) and their own report.
- **Employees / People** (`/employees`): Super Admins see and manage everyone; others see the people in their clients.
- **Board / Backlog / Epics / Project settings** per project.
- **Versions (sprints):** a project's work is planned in versions, each with a name, start and end date and an optional goal.
  Every epic, story, task and bug belongs to one version; the Board, Backlog and Epics show one version at a time
  (version picker at the top, opening on the active one). The first version is set when the project is created; more are
  added on the project's **Versions** page (project menu): one card per version with its dates, status and progress.
  Clicking a card opens the version with all its tasks (search; All / Not completed / Completed). There a Manager uses
  **Move to other version**: a side panel lists the unfinished tasks with checkboxes (open epics move with their tasks)
  and the version to move them to. The version page also edits the version, or deletes it (its tasks move to a version you pick).
  A task in an epic always stays in the epic's version; moving an epic moves its tasks.
- **Stages, statuses and workflow (like Jira):** every project has the same five stages (the Board columns), and inside
  each stage a task has a status. A task moves only through the named transitions between statuses. None of this can be
  changed (Project settings and the new-project wizard show it read-only).

  | Stage | Counts as | Statuses |
  |---|---|---|
  | To Do | not started (todo) | **Backlog** (new tasks start here), **Ready** |
  | In Design | being worked on (in_progress) | **Selected for Development** |
  | In Progress | being worked on (in_progress) | **In Development**, **Unit Testing**, **Research** |
  | In Testing | being tested (in_review) | In Testing |
  | Done | finished (done) | Done |

  | From | Transitions |
  |---|---|
  | Backlog | Mark as Ready → Ready · Start Design → Selected for Development · Start Development → In Development |
  | Ready | Back to Backlog → Backlog · Start Design · Start Development |
  | Selected for Development | Back to To Do → Backlog · Design Complete → In Development |
  | In Development | Start Unit Testing → Unit Testing · Start Research → Research · Back to Design → Selected for Development · Ready for Testing → In Testing |
  | Unit Testing | Back to Development → In Development · Ready for Testing → In Testing |
  | Research | Research Complete → In Development · Back to Design → Selected for Development |
  | In Testing | Rework due to testing failures → In Development · Testing is Complete → Done |
  | Done | Reopen → In Development |
  | any status except Done | **Put on Hold → Hold** (the task stays in its stage) · **Cancel → Cancelled** (closed in Done) |
  | Hold | **Resume** → the status it had · Cancel → Cancelled |
  | Cancelled | **Reopen** → the status (and stage) it had |

  Between stages this allows exactly: To Do → In Design / In Progress, In Design → To Do / In Progress, In Progress →
  In Design / In Testing, In Testing → In Progress / Done, Done → In Progress. A task with test scripts can enter Done
  only when every step has passed; cancelling does not need passing tests (Cancelled counts as closed, like Done).
  Hold and Cancel are chosen in the menu only: a drop on a column never holds or cancels a task. The status before Hold /
  Cancelled is kept in `issues.substatus_before`. The definition lives in `server/src/stages.js`; the API sends it with each project
  and task (`workflow`), and the Board, card dropdowns and task menu all use it.
  - **Task panel:** the status button opens a menu of the transitions from the current status, shown as "Start Unit
    Testing → Unit Testing", plus **View workflow** (stages, statuses and moves) and **Explain workflow** (what each
    stage means, where the task is, when to use each next step and the rules). Errors from the server are shown under it.
  - **Board:** five columns; each card shows its status as a dropdown with the same menu. Drag-and-drop accepts only the
    stages a transition of the card's status leads to (they show the transition; the others are greyed out with the
    reason) and takes that transition. A refused move is reported and the Board reloads. New tasks are created in To Do.
    Task lists (Backlog, My tasks…) show the status.
  - **Server:** every route that changes a task's stage or status (task update `{ substatus }` or `{ status }`, Board move,
    task creation) checks the workflow; permissions to move a task are unchanged (assignee, creator, Team Lead of the
    project/epic, Managers). The status is stored in `issues.substatus` (added automatically at startup).
  - **Startup check:** when the server starts it brings every project to exactly these stages and gives every task a
    status of its stage. Projects that are already standard are not touched. Otherwise a stage with a standard name (or
    key) is kept with its key and renamed/re-categorised, missing stages are added, and tasks in any other stage move to
    the closest stage by category (done → Done, todo → To Do, in review → In Testing, in progress → In Progress; unknown
    stage → To Do), at the bottom of the column. A task without a valid status for its stage gets the stage's first
    status. Every change is printed as `[workflow] KEY: …`; no task, comment or test result is deleted.
  - Tests: `cd server && npm run test:workflow` (uses a temporary database).

## Prerequisites
- Node.js 18+
- No database server needed: by default the data is kept in a local SQLite file, `server/data/ticketing.db`
  (created automatically, not committed to git).

## Database
`DB_CLIENT` in `server/.env` picks the database:
- `DB_CLIENT=sqlite` (default): local file at `SQLITE_FILE` (default `data/ticketing.db`, relative to `server/`).
  To start over, stop the server, delete the `server/data` folder and run `npm run seed` again.
- `DB_CLIENT=mysql`: a MySQL 8 (or 5.7+) server using `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME`.
  The database is created and upgraded automatically on startup.

Both use the same SQL. `server/src/sqlite.js` gives SQLite the same interface as `mysql2` and translates the few
MySQL-only bits (`GROUP_CONCAT … SEPARATOR`, `FIELD()`, `INSERT IGNORE`, `FOR UPDATE`).
SQLite has one writer at a time, so a transaction holds the database until its connection is released.

## Setup
1. Copy `server/.env.example` to `server/.env` and set `JWT_SECRET` (SQLite needs nothing else).
2. Install dependencies:
   ```
   npm run install:all
   ```
3. (Optional) Seed demo data — 5 clients, 30 employees, 15 projects with epics. Every demo login uses password `password123`:
   `admin@example.com` (Super Admin), `rahul@example.com` (Manager of VCP and Ricola), `alice@example.com` (VCP Team Lead), `bob@example.com` (VCP Team Member)
   ```
   npm run seed
   ```
4. Start both API and client:
   ```
   npm run dev
   ```
   - Client: http://localhost:5173
   - API: http://localhost:5000/api

## Structure
```
server/
  src/index.js           Express app entry
  src/db.js              Opens SQLite or MySQL (DB_CLIENT) + auto schema creation and upgrades
  src/sqlite.js          SQLite driver with the mysql2 interface
  src/schema.sqlite.sql  Tables for SQLite
  src/schema.sql         Tables for MySQL: users, teams (clients), team_members, projects, project_stages, issues (tasks), comments, password_resets
  src/routes/            auth, users, employees, teams, projects, issues (+ comments)
  src/middleware/auth.js JWT auth + permission rules
client/
  src/pages/             Login, Register, Projects, Teams, TeamDetail, Employees, EmployeeDetail, Board, Backlog, Epics, MyIssues, ProjectSettings
  src/components/        Layout, modals, table, shared UI bits
```

## API overview
| Method | Path | Description |
|---|---|---|
| POST | /api/auth/register, /api/auth/login | Auth |
| GET | /api/auth/me | Current user |
| GET | /api/users?team_id= | Active people of a client (pickers) |
| GET/POST | /api/teams | Clients visible to you / create (Super Admin) |
| GET | /api/teams/:id/candidates | People you may add to the client |
| POST / DELETE | /api/teams/:id/members[/:userId] | Add / remove people (Super Admin, client Manager) |
| POST | /api/auth/password | Change your own password `{ current_password, new_password }` |
| POST | /api/auth/forgot-password | `{ email }` → 404 if no account; otherwise emails a 6-digit code (valid 15 min, one request per minute) |
| POST | /api/auth/reset-password | `{ email, code, new_password }` (5 wrong codes and the code stops working) |

**Login options:** "Remember me" keeps you logged in for 30 days, even after closing the browser. Without it, the login ends when the browser closes.
**Reset emails:** set `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS` and `SMTP_FROM` in `server/.env` (see `.env.example`). Until `SMTP_HOST` is set, reset codes are printed in the server console.
| GET/PATCH/DELETE | /api/teams/:id | Client with people and projects |
| GET/POST/PATCH | /api/employees | Employee records (writes: Super Admin) |
| GET/POST | /api/projects | List / create projects |
| GET/PATCH/DELETE | /api/projects/:id | Project details (GET includes `stages` with task counts) |
| POST | /api/projects/:id/versions | Create a version `{ name, start_date, end_date, goal? }` (Super Admin, client Manager) |
| PATCH / DELETE | /api/projects/:id/versions/:versionId | Edit / delete (`?move_to=<versionId>` when it has tasks) |
| POST | /api/projects/:id/versions/:versionId/move-unfinished | `{ to_version_id }` moves unfinished work |
| PUT | /api/projects/:id/stages · /transitions | Always refused (400): stages, statuses and transitions are fixed. GET /api/projects/:id includes `stages` and `workflow` |
| GET/POST | /api/projects/:id/issues | List (filters: version, search, status, type, priority, assignee, epic) / create (`version_id`) |
| GET/PATCH/DELETE | /api/issues/:id | Issue details (GET includes comments and the `workflow`); PATCH `{ substatus }` (a status) or `{ status }` (a stage) must be an allowed transition (400 `NO_TRANSITION`, or `TESTS_NOT_PASSED` before Done) |
| PATCH | /api/issues/:id/move | Board move `{ status, position, substatus? }` (drag-and-drop and the card dropdown); same workflow checks as PATCH /api/issues/:id |
| GET | /api/issues/mine | Open tasks assigned to me |
| GET/POST | /api/projects/:id/test-plans | Test scripts of a project / create `{ name, description, steps: [{ action, test_data, expected }] }` |
| GET/PUT/DELETE | /api/test-plans/:id | Script with steps, sets and tasks / replace / delete (runs on tasks are kept) |
| GET/POST | /api/projects/:id/test-sets | Test sets / create `{ name, description, script_ids }` |
| GET/PUT/DELETE | /api/test-sets/:id | Set with scripts and tasks / replace / delete (runs on tasks are kept) |
| GET | /api/issues/:id/tests | A task's scripts (test_runs) and sets (test_sets) |
| POST | /api/issues/:id/test-runs · /api/issues/:id/test-sets | Add scripts `{ plan_ids }` (or `{ plan_id }`) / a set `{ set_id }` to a task |
| POST | /api/test-plans/:id/files | Add description files to a script (multipart `files`); GET /api/test-plan-files/:id/file shows one, DELETE removes it |
| GET/DELETE | /api/task-test-sets/:id | A set on a task (its runs) / remove it with its runs; `POST …/refresh` gets the set's current scripts |
| GET/DELETE | /api/test-runs/:id | A script on a task with steps, defects and evidence / remove it (not one from a set) |
| PATCH | /api/test-runs/:id/steps/:stepId | `{ result, actual, comment }` — results in order only |
| POST | /api/test-runs/:id/steps/:stepId/evidence | Upload evidence files (multipart `files`); delete with DELETE /api/attachments/:id |
| POST/DELETE | /api/test-runs/:id/steps/:stepId/defects[/:issueId] | Link `{ issue_id }` / unlink a defect |
| POST | /api/test-runs/:id/restart · /refresh | Clear everything / take the script's current steps |
| GET/POST | /api/issues/:id/attachments | List / upload (multipart, field `files`, up to 10 at once) |
| GET | /api/attachments/:id/file | Download (`?download` forces a download for images) |
| DELETE | /api/attachments/:id | Delete (uploader, Super Admin, client Manager) |
| GET | /api/reports | Projects and people you may see reports for |
| GET | /api/reports/projects/:id?version= | Project report |
| GET | /api/reports/people/:id (or `me`) | Employee report |
| POST | /api/issues/:id/comments | Add comment |
| DELETE | /api/comments/:id | Delete own comment |
"# SBP_TaskingSystem" 
