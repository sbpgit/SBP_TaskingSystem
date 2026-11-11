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
| Change a project's name, description and stages (Project settings) | ✅ | ✅ | ✅ in projects they **lead** | ❌ |
| Set stages when creating a project | ✅ | ✅ | ❌ | ❌ |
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
  added in Project settings → Versions, where a Manager can also move a version's unfinished work to another version
  (open epics with their tasks, and open tasks not in an epic) or delete a version (its tasks move to a version you pick).
  A task in an epic always stays in the epic's version; moving an epic moves its tasks.
- **Custom stages per project:** each project has its own Board columns (2 to 15), set when the project is created and
  changed later in Project settings: rename, reorder, add, remove (tasks in a removed stage are moved to a stage you pick).
  Each stage "counts as" Not started, In progress, In review or Done, which drives open/done counts and epic progress
  (In progress and In review both count as being worked on).
  New projects start with To Do, In Progress, In Review, Done.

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
| PUT | /api/projects/:id/stages | Replace stages `{ stages: [{ key?, name, category }], moves: { removedKey: index } }` |
| GET/POST | /api/projects/:id/issues | List (filters: version, search, status, type, priority, assignee, epic) / create (`version_id`) |
| GET/PATCH/DELETE | /api/issues/:id | Issue details (GET includes comments) |
| PATCH | /api/issues/:id/move | Board move `{ status, position }` |
| GET | /api/issues/mine | Open tasks assigned to me |
| GET | /api/reports | Projects and people you may see reports for |
| GET | /api/reports/projects/:id?version= | Project report |
| GET | /api/reports/people/:id (or `me`) | Employee report |
| POST | /api/issues/:id/comments | Add comment |
| DELETE | /api/comments/:id | Delete own comment |
"# SBP_TaskingSystem" 
