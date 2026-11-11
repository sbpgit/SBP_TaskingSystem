-- SQLite version of schema.sql (used when DB_CLIENT=sqlite, the default for local development).
-- Text columns that MySQL compares case-insensitively use COLLATE NOCASE so logins, sorting and
-- uniqueness behave the same. ENUMs become TEXT with a CHECK.

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL COLLATE NOCASE,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('super_admin','manager','team_lead','member')),
  employee_code TEXT NULL UNIQUE COLLATE NOCASE,
  phone TEXT NULL,
  designation TEXT NULL COLLATE NOCASE,
  department TEXT NULL COLLATE NOCASE,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','inactive')),
  joined_on TEXT NULL,
  created_at TEXT DEFAULT (datetime('now','localtime'))
);

-- A team is a client account (e.g. VCP, Ricola). The client owns projects; people join it via team_members.
CREATE TABLE IF NOT EXISTS teams (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE COLLATE NOCASE,
  description TEXT,
  created_at TEXT DEFAULT (datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS projects (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_key TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name TEXT NOT NULL COLLATE NOCASE,
  description TEXT,
  team_id INTEGER NULL REFERENCES teams(id) ON DELETE SET NULL,
  lead_id INTEGER NULL REFERENCES users(id) ON DELETE SET NULL,
  issue_counter INTEGER NOT NULL DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now','localtime'))
);

-- Each project's own stages (Board columns), in order.
-- category: todo = not started, in_progress = being worked on, in_review = in review/testing, done = finished.
CREATE TABLE IF NOT EXISTS project_stages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  stage_key TEXT NOT NULL,
  name TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'in_progress' CHECK (category IN ('todo','in_progress','in_review','done')),
  position INTEGER NOT NULL DEFAULT 0,
  UNIQUE (project_id, stage_key)
);

-- Versions: time-boxed releases/sprints of a project. Every task (issues.version_id, added by migrateCommon) belongs to one.
CREATE TABLE IF NOT EXISTS project_versions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  name TEXT NOT NULL COLLATE NOCASE,
  goal TEXT,
  start_date TEXT NOT NULL,
  end_date TEXT NOT NULL,
  created_at TEXT DEFAULT (datetime('now','localtime')),
  UNIQUE (project_id, name)
);

CREATE TABLE IF NOT EXISTS issues (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  epic_id INTEGER NULL REFERENCES issues(id) ON DELETE SET NULL,
  number INTEGER NOT NULL,
  title TEXT NOT NULL,
  description TEXT,
  type TEXT NOT NULL DEFAULT 'task' CHECK (type IN ('task','bug','story','epic')),
  status TEXT NOT NULL DEFAULT 'todo', -- key of one of the project's stages (project_stages.stage_key)
  priority TEXT NOT NULL DEFAULT 'medium' CHECK (priority IN ('lowest','low','medium','high','highest')),
  assignee_id INTEGER NULL REFERENCES users(id) ON DELETE SET NULL,
  reporter_id INTEGER NULL REFERENCES users(id) ON DELETE SET NULL,
  position INTEGER NOT NULL DEFAULT 0,
  due_date TEXT NULL,
  created_at TEXT DEFAULT (datetime('now','localtime')),
  updated_at TEXT DEFAULT (datetime('now','localtime')),
  UNIQUE (project_id, number)
);
CREATE INDEX IF NOT EXISTS idx_project_status ON issues (project_id, status, position);
CREATE INDEX IF NOT EXISTS idx_issues_epic ON issues (epic_id);
CREATE INDEX IF NOT EXISTS idx_issues_assignee ON issues (assignee_id);

-- Same as MySQL's "ON UPDATE CURRENT_TIMESTAMP": bump updated_at when a value actually changes.
CREATE TRIGGER IF NOT EXISTS issues_updated_at AFTER UPDATE ON issues FOR EACH ROW
WHEN NEW.updated_at IS OLD.updated_at AND (
  NEW.project_id IS NOT OLD.project_id OR NEW.epic_id IS NOT OLD.epic_id OR NEW.number IS NOT OLD.number OR
  NEW.title IS NOT OLD.title OR NEW.description IS NOT OLD.description OR NEW.type IS NOT OLD.type OR
  NEW.status IS NOT OLD.status OR NEW.priority IS NOT OLD.priority OR NEW.assignee_id IS NOT OLD.assignee_id OR
  NEW.reporter_id IS NOT OLD.reporter_id OR NEW.position IS NOT OLD.position OR NEW.due_date IS NOT OLD.due_date)
BEGIN
  UPDATE issues SET updated_at = datetime('now','localtime') WHERE id = NEW.id;
END;

CREATE TABLE IF NOT EXISTS comments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  issue_id INTEGER NOT NULL REFERENCES issues(id) ON DELETE CASCADE,
  user_id INTEGER NULL REFERENCES users(id) ON DELETE SET NULL,
  body TEXT NOT NULL,
  created_at TEXT DEFAULT (datetime('now','localtime'))
);
CREATE INDEX IF NOT EXISTS idx_comments_issue ON comments (issue_id);

-- Client membership. An employee can work for several clients.
-- Super Admins work across all clients and are never members.
CREATE TABLE IF NOT EXISTS team_members (
  team_id INTEGER NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT DEFAULT (datetime('now','localtime')),
  PRIMARY KEY (team_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_team_members_user ON team_members (user_id);

-- "Forgot password": one pending reset code per employee (stored hashed, valid for a few minutes).
CREATE TABLE IF NOT EXISTS password_resets (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  code_hash TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
