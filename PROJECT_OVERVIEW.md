# SBP Tasking System — What We Have Built

> **As of:** 11 Nov 2026 · **Last saved checkpoint:** commit `e863e7f` · **Stack:** React (Vite) · Node.js / Express 5 · SQLite (MySQL optional)

---

## Contents

1. [At a glance](#1-at-a-glance)
2. [How work is organised](#2-how-work-is-organised)
3. [Roles and permissions](#3-roles-and-permissions)
4. [Projects, stages and versions](#4-projects-stages-and-versions)
5. [Day-to-day work](#5-day-to-day-work)
6. [Reports](#6-reports)
7. [Accounts and security](#7-accounts-and-security)
8. [Technology, database and setup](#8-technology-database-and-setup)
9. [API reference](#9-api-reference)
10. [History, checkpoints and next steps](#10-history-checkpoints-and-next-steps)

---

## 1. At a glance

SBP Tasking System is a Jira-style task tracker for SBP Consulting. **Clients** own **projects**; projects are planned in
**versions** (sprints); work is split into **epics, stories, tasks and bugs** that move through each project's own **stages**.

| Area | What works today |
|---|---|
| 👥 Clients & people | Clients (e.g. VCP, Ricola), employee directory, four roles, people can belong to several clients |
| 📁 Projects | Project key, optional lead, custom Board stages, versions (sprints) with dates and a goal |
| 🧩 Work items | Epics, stories, tasks, bugs with type-coded IDs (`VCPWEB-E1`, `-S2`, `-T3`, `-B4`), comments, priority, due dates |
| 📋 Views | Kanban Board with drag & drop, Backlog with filters, Epics with progress, My tasks |
| 📊 Reports | One-page project report and employee report, shown as plain tables |
| 🔐 Accounts | Login, *Remember me*, *Forgot password* by emailed code, logout across browser tabs |
| 🛡️ Access control | Every rule is checked on the server; screens hide what a role cannot do |

---

## 2. How work is organised

```
Client            e.g. VCP                     Managers · Team Leads · Team Members
 └─ Project       e.g. VCPWEB                  key, optional lead, own stages and versions
     └─ Version   e.g. Version 2 (10–23 Nov)   a time-boxed plan (sprint) with a goal
         └─ Epic  e.g. VCPWEB-E1               a large piece of work
             └─ Story / Task / Bug             VCPWEB-S2, VCPWEB-T3, VCPWEB-B4
```

> In the code a client is a **team** (`teams` table, `/api/teams`) and every work item is an **issue** (`issues` table).

### Task IDs show the type

| Type | Letter | Example |
|---|---|---|
| ⚡ Epic | **E** | `VCPWEB-E1` |
| 📗 Story | **S** | `VCPWEB-S2` |
| ☑️ Task | **T** | `VCPWEB-T3` |
| 🐞 Bug | **B** | `VCPWEB-B4` |

- One number sequence per project, so a number is never reused; the letter follows the current type (`T12` → `B12`).
- Search finds `VCPWEB-B4`, `B4`, or the old style `VCPWEB-4`.

### Rules that keep it consistent

- An employee can belong to several clients; **Super Admins** belong to none and see everything.
- A task's epic must be in the **same project and same version**; moving an epic moves all its tasks.
- Work can be assigned only to **active** people of the project's client.

---

## 3. Roles and permissions

| Action | Super Admin | Manager *(own clients)* | Team Lead | Team Member |
|---|:---:|:---:|:---:|:---:|
| See clients and projects | All | Their clients | Their clients | Only projects with their tasks |
| Create clients | ✅ | ✅ *(becomes its Manager)* | ❌ | ❌ |
| Rename / delete clients | ✅ | ❌ | ❌ | ❌ |
| Add or remove people in a client | ✅ | ✅ *(not other Managers)* | ❌ | ❌ |
| Create / edit / deactivate employees, reset passwords | ✅ | ❌ | ❌ | ❌ |
| Create or delete projects, change the project lead | ✅ | ✅ | ❌ | ❌ |
| Edit project name, description and stages | ✅ | ✅ | Projects they **lead** | ❌ |
| Create / edit / delete versions, move work between versions | ✅ | ✅ | ❌ | ❌ |
| Create epics; edit, assign, delete any task in a project | ✅ | ✅ | Projects they **lead** | ❌ |
| Manage an epic and its tasks | ✅ | ✅ | Epics **assigned** to them | ❌ |
| Create stories | ✅ | ✅ | ✅ | ❌ |
| Create tasks and bugs | ✅ | ✅ | ✅ | ✅ *(assign only to self)* |
| Edit a task (title, stage, type, priority, due date, epic) | ✅ | ✅ | + tasks assigned to / created by them | Tasks assigned to / created by them |
| Comment, change own password | ✅ | ✅ | ✅ | ✅ |
| Delete other people's comments | ✅ | ✅ | ❌ | ❌ |
| Reports | Everything | Their clients | Their projects; people of projects they lead | Projects they work in; own report |

- Removing someone from a client, demoting or deactivating them removes access **immediately** and clears project leads they no longer qualify for.
- At least one active Super Admin always remains.

---

## 4. Projects, stages and versions

### Creating a project

| Field | Rule |
|---|---|
| Client | Super Admins pick any; Managers pick one of theirs |
| Key | 2–10 capital letters/digits, starts with a letter, suggested from the name, **cannot change later** |
| Project lead | Optional; a Team Lead or Manager of the client |
| First version | Name, start date, end date, goal — defaults to *Version 1*, two weeks from today |
| Stages | Starts with To Do · In Progress · In Review · Done; editable before creating |

### Stages (Board columns)

Each project has **2 to 15** stages: rename, reorder, add or remove. Each stage **counts as** a category, which drives
every open/done count and epic progress:

| Counts as | Meaning | Example stage names |
|---|---|---|
| Not started | Waiting to be picked up | To Do, Backlog |
| In progress | Being worked on | In Progress, Doing |
| In review | Waiting for review or testing (still open) | In Review, QA |
| Done | Finished | Done, Released, Closed |

- At least one stage must count as **Done**, and at least one must be open.
- Removing a stage that holds tasks asks **where to move them** — no task is ever lost.

### Versions (sprints)

- Every epic, story, task and bug belongs to **one version**.
- Board, Backlog and Epics show **one version at a time** (picker at the top), opening on the **active** one; the choice is remembered per project.
- Status comes from the dates: **Upcoming**, **Active** or **Completed**.
- **Move unfinished** sends a version's open epics (with all their tasks) and open stand-alone tasks to another version; finished work stays.
- **Delete** moves the version's tasks to a version you choose; a project always keeps at least one version.
- Only Super Admins and the client's Managers manage versions; everyone can switch between them to view.

---

## 5. Day-to-day work

| Page | Address | What you do there |
|---|---|---|
| Clients / My client | `/clients`, `/clients/:id` | A client's projects, Managers, Team Leads, Members; add or remove people |
| Projects | `/projects` | Projects grouped by client with open/total counts; create a project |
| Board | `/projects/:id/board` | One column per stage for the selected version; drag cards; filter by person, type, epic |
| Backlog | `/projects/:id/backlog` | Table of the version's tasks; search by text or ID; filter by stage, type, priority, assignee, epic |
| Epics | `/projects/:id/epics` | The version's epics with progress; create epics |
| Project settings | `/projects/:id/settings` | Name, description, lead, client · **Versions** · **Stages** · delete project |
| Reports | `/reports`, `/projects/:id/reports` | Project and employee reports |
| My tasks | `/my-tasks` | Your open tasks across all projects, with project and version |
| Employees / People | `/employees` | Directory; Super Admins create and edit employees |

**Task panel** — opens from any card or row: title, description, comments, stage, assignee, type, version, epic,
priority, due date, reporter, created/updated. For an epic it lists the child tasks and lets you create or add tasks.
A 🔒 marks tasks you can only read (you can still comment).

---

## 6. Reports

| Report | Number tiles | Tables |
|---|---|---|
| **Project report** | Total tasks · Open · % done · Overdue · Due in 7 days · Unassigned | Status summary · By stage · By type · Type × stage · By person · By priority · By version · Epics |
| **Employee report** | Assigned · Open · In progress · % done · Overdue · Created | By project (per status, with totals) · By type · By priority · Open tasks · Recently done (last 10) |

**Who sees what**

| Role | Project report | Employee reports |
|---|---|---|
| Super Admin | All projects | Everyone, all projects |
| Manager | Their clients' projects | People in their clients |
| Team Lead | Projects they can open; full **By person** only for projects they lead | Themselves + people in projects they lead (counting only those projects) |
| Team Member | Projects they work in; **By person** shows only their own row | Only their own |

*Overdue* = open with a due date before today. The project report filters by version; **By version** shows when
*All versions* is selected.

---

## 7. Accounts and security

| Feature | How it works |
|---|---|
| Login | Email + password; passwords stored as **bcrypt** hashes; session is a **JWT** |
| First account | Only the very first user can self-register, and becomes Super Admin |
| Remember me | Ticked: 30-day login kept after the browser closes. Unticked: login ends when the browser closes |
| Forgot password | Checks the email has an account → emails a **6-digit code** (valid 15 min, 5 tries, one request per minute) → set a new password |
| Logout in two tabs | Logging out in one tab sends every other open tab back to the login page |
| Session ended | Any expired or invalid session returns you to the login page instead of an error |
| Change password | From the profile menu; current password required |
| Server-side checks | Every permission is enforced by the API (`server/src/middleware/auth.js`), not only hidden in the UI |

> **Email:** set `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` in `server/.env`
> (Gmail: `smtp.gmail.com`, port `587`, and an **App Password**). Without `SMTP_HOST`, reset codes are printed in the server console.

---

## 8. Technology, database and setup

| Layer | Technology |
|---|---|
| Frontend | React 18 + Vite, React Router, plain CSS |
| Backend | Node.js, Express 5, JWT (`jsonwebtoken`), `bcryptjs`, `nodemailer` |
| Database | **SQLite** via `better-sqlite3` (default, file `server/data/ticketing.db`) · **MySQL** via `mysql2` (optional) |

### Database

- `DB_CLIENT=sqlite` (default): no database server needed; the file is created automatically and is not committed to git.
- `DB_CLIENT=mysql`: uses `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME`.
- Tables are created and **upgraded automatically** on startup (stages, versions, *In review* category, …).
- Main tables: `users`, `teams`, `team_members`, `projects`, `project_stages`, `project_versions`, `issues`, `comments`, `password_resets`.

### Setup

```bash
# 1. Copy server/.env.example to server/.env and set JWT_SECRET (SQLite needs nothing else)
npm run install:all     # 2. install dependencies
npm run seed            # 3. optional demo data
npm run dev             # 4. start API + client
```

| Address | What |
|---|---|
| http://localhost:5173 | Web app |
| http://localhost:5000/api | API |

**Demo data:** 5 clients, 30 employees, 15 projects (3 versions each), 126 tasks. Every demo login uses password `password123`:

| Login | Role |
|---|---|
| `admin@example.com` | Super Admin |
| `rahul@example.com` | Manager of VCP and Ricola |
| `neha@example.com` | Manager of VCP |
| `alice@example.com` | Team Lead (VCP) |
| `bob@example.com` | Team Member (VCP) |

To start over with SQLite: stop the server, delete `server/data`, run `npm run seed`.

---

## 9. API reference

| Method | Path | Purpose |
|---|---|---|
| POST | `/api/auth/register`, `/api/auth/login` | Register first user / log in (`remember`) |
| GET | `/api/auth/me` | Current user |
| POST | `/api/auth/password` | Change own password |
| POST | `/api/auth/forgot-password`, `/api/auth/reset-password` | Email a reset code / set new password |
| GET / POST | `/api/teams` | Clients you can see / create |
| GET / PATCH / DELETE | `/api/teams/:id` | Client details / rename / delete |
| POST / DELETE | `/api/teams/:id/members[/:userId]` | Add / remove people |
| GET / POST / PATCH | `/api/employees` | Employee records |
| GET | `/api/users?team_id=` | Active people of a client (pickers) |
| GET / POST | `/api/projects` | List / create (with `stages`, `version`) |
| GET / PATCH / DELETE | `/api/projects/:id` | Project (includes `stages`, `versions`) |
| PUT | `/api/projects/:id/stages` | Replace stages (with moves for removed stages) |
| POST | `/api/projects/:id/versions` | Create a version |
| PATCH / DELETE | `/api/projects/:id/versions/:versionId` | Edit / delete (`?move_to=`) |
| POST | `/api/projects/:id/versions/:versionId/move-unfinished` | Move open work to another version |
| GET / POST | `/api/projects/:id/issues` | List (filters: `version`, `search`, `status`, `type`, `priority`, `assignee`, `epic`) / create |
| GET / PATCH / DELETE | `/api/issues/:id` | Task details (comments, children, stages, versions) / edit / delete |
| PATCH | `/api/issues/:id/move` | Board move `{ status, position }` |
| GET | `/api/issues/mine` | My open tasks |
| POST / DELETE | `/api/issues/:id/comments`, `/api/comments/:id` | Add / delete comment |
| GET | `/api/reports` | Projects and people you may report on |
| GET | `/api/reports/projects/:id?version=` | Project report |
| GET | `/api/reports/people/:id` (or `me`) | Employee report |

---

## 10. History, checkpoints and next steps

### What was built, newest first

| Commit | What it added |
|---|---|
| *(not committed yet)* | Reports shown as plain tables; *By version* rows no longer clickable |
| `e863e7f` | Versions (sprints) · Reports · SQLite as default database · type-coded task IDs · *In review* stage category · Team Leads edit settings of projects they lead |
| `f2f7c62` | Custom project stages · Forgot password & Remember me · logout across tabs · Managers create clients · Team Members create only tasks/bugs and see only projects with their tasks |
| `c8175dc` | First version: clients, projects, epics, tasks, Board, Backlog, roles (React + Node.js + MySQL) |

### Going back to a checkpoint

| You want to… | Run in the project folder |
|---|---|
| Throw away uncommitted changes | `git restore .` |
| Look at an old checkpoint | `git checkout e863e7f` (then `git checkout master` to return) |
| See what changed since the checkpoint | `git diff e863e7f` |

> Commits `f2f7c62` and older are on GitHub (`sbpgit/SBP_TaskingSystem`); `e863e7f` is saved on this computer only, not pushed yet.

### Known limits

- Not yet clicked through in a browser end to end for the newest features (versions, reports); API tests pass.
- The MySQL path has not been re-tested since the switch to SQLite.
- A task inside an epic cannot move to another version on its own: take it out of the epic first, or move the epic.
- No file attachments, notifications, or activity history yet.

### Ideas for next features

- Burndown chart per version; *created vs resolved* over time.
- Email or in-app notifications when a task is assigned, commented on, or due.
- Attachments on tasks; task history (who changed what, when).
- Sub-tasks, labels, and saved Backlog filters.
- Export reports to Excel / PDF.
