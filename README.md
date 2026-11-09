# SBP Tasking System

Task tracking for SBP Consulting Pvt Ltd.

> Naming: the UI says **client** and **task**. In the code and database a client is a `team` (`teams` table,
> `/api/teams`) and a task/bug/story/epic is an `issue` (`issues` table, `/api/issues`).

**Branding:** app name and company name live in `client/src/branding.js`. Put the company logo at
`client/public/sbp-logo.png` (also used as the browser-tab icon); until then a plain "SBP" badge is shown.

React (Vite) frontend · Node.js/Express API · MySQL database.

## Structure of the work
```
Client (e.g. VCP, Ricola)                 Managers · Team Leads · Team Members
 └─ Project (e.g. VCPWEB)                  optional Project lead (a Team Lead or Manager of the client)
     └─ Epic (e.g. "Offline mode")          assignee can be a Team Lead who then manages the epic
         └─ Story / Task / Bug
```
Any employee can work for one or several clients and sees the projects of all of them.
**Super Admins** are not in a client and work across all of them. Membership is stored in `team_members`.

## Features
- Login (JWT, bcrypt-hashed passwords); only the first account can self-register (it becomes a Super Admin)
- Click your name/avatar (top right) to see your clients, **change your password** or log out
- Clients, each with its own projects and people; everyone sees only the clients they belong to
- Projects with keys (tasks numbered `KEY-1`, `KEY-2`, …), Kanban board with drag-and-drop, backlog with filters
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
| Create projects, change project settings / lead, delete projects | ✅ | ✅ | ❌ | ❌ |
| Set a project's stages (at creation and later in Project settings) | ✅ | ✅ | ❌ | ❌ |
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
- **Employees / People** (`/employees`): Super Admins see and manage everyone; others see the people in their clients.
- **Board / Backlog / Epics / Project settings** per project.
- **Custom stages per project:** each project has its own Board columns (2 to 15), set when the project is created and
  changed later in Project settings: rename, reorder, add, remove (tasks in a removed stage are moved to a stage you pick).
  Each stage "counts as" Not started, In progress or Done, which drives open/done counts and epic progress.
  New projects start with To Do, In Progress, In Review, Done.

## Prerequisites
- Node.js 18+
- MySQL 8 (or 5.7+) running locally

## Setup
1. Edit `server/.env` and set your MySQL credentials (`DB_USER`, `DB_PASSWORD`).
   The database (`DB_NAME`) and tables are created and upgraded automatically on startup.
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
  src/db.js              MySQL pool + auto schema creation
  src/schema.sql         Tables: users, teams (clients), team_members, projects, issues (tasks), comments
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
| PUT | /api/projects/:id/stages | Replace stages `{ stages: [{ key?, name, category }], moves: { removedKey: index } }` |
| GET/POST | /api/projects/:id/issues | List (filters: search, status, type, priority, assignee) / create |
| GET/PATCH/DELETE | /api/issues/:id | Issue details (GET includes comments) |
| PATCH | /api/issues/:id/move | Board move `{ status, position }` |
| GET | /api/issues/mine | Open tasks assigned to me |
| POST | /api/issues/:id/comments | Add comment |
| DELETE | /api/comments/:id | Delete own comment |
"# SBP_TaskingSystem" 
