// SQLite driver with the same interface the routes use from mysql2/promise:
//   pool.query(sql, params) -> [rows] for SELECT, [{ insertId, affectedRows }] otherwise
//   pool.getConnection() -> conn with query / beginTransaction / commit / rollback / release
// Placeholders follow mysql2: `IN (?)` with an array expands to a list, `VALUES ?` with an array of rows to tuples.
// The few MySQL-only bits the app's SQL uses are translated here (see translate()).
const fs = require('fs');
const path = require('path');
const Database = require('better-sqlite3');

// Local time as 'YYYY-MM-DD HH:MM:SS' (what MySQL's NOW() returns).
const pad = (n) => String(n).padStart(2, '0');
const sqlDateTime = (d = new Date()) =>
  `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;

const translated = new Map();
function translate(sql) {
  let out = translated.get(sql);
  if (out !== undefined) return out;
  out = sql
    // GROUP_CONCAT(x ORDER BY y SEPARATOR ', ')  ->  GROUP_CONCAT(x, ', ' ORDER BY y)
    .replace(/GROUP_CONCAT\(([^()]+?)\s+ORDER BY\s+([^()]+?)(?:\s+SEPARATOR\s+('[^']*'))?\)/gi, (_, expr, order, sep) => `GROUP_CONCAT(${expr}, ${sep || "','"} ORDER BY ${order})`)
    .replace(/\bINSERT\s+IGNORE\b/gi, 'INSERT OR IGNORE')
    .replace(/\s+FOR\s+UPDATE\b/gi, ''); // the whole database is locked during a transaction anyway
  translated.set(sql, out);
  return out;
}

const toValue = (v) => {
  if (v === undefined || v === null) return null;
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (v instanceof Date) return sqlDateTime(v);
  return v;
};

// Expands array parameters the way mysql2 does. Skips `?` inside quoted strings.
function expand(sql, params = []) {
  if (!params.length) return { sql, values: [] };
  const values = [];
  let i = 0;
  let quote = null;
  let text = '';
  for (const ch of sql) {
    if (quote) {
      if (ch === quote) quote = null;
      text += ch;
    } else if (ch === "'" || ch === '"' || ch === '`') {
      quote = ch;
      text += ch;
    } else if (ch === '?') {
      const v = params[i++];
      if (Array.isArray(v) && Array.isArray(v[0])) {
        text += v.map((row) => `(${row.map(() => '?').join(', ')})`).join(', ');
        for (const row of v) values.push(...row.map(toValue));
      } else if (Array.isArray(v)) {
        text += v.length ? v.map(() => '?').join(', ') : 'NULL';
        values.push(...v.map(toValue));
      } else {
        text += '?';
        values.push(toValue(v));
      }
    } else {
      text += ch;
    }
  }
  return { sql: text, values };
}

const MYSQL_CODES = {
  SQLITE_CONSTRAINT_UNIQUE: 'ER_DUP_ENTRY',
  SQLITE_CONSTRAINT_PRIMARYKEY: 'ER_DUP_ENTRY',
  SQLITE_CONSTRAINT_FOREIGNKEY: 'ER_NO_REFERENCED_ROW_2',
};

function open(file) {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new Database(file);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.pragma('busy_timeout = 5000');
  // MySQL functions used in the app's SQL.
  db.function('FIELD', { varargs: true, deterministic: true }, (value, ...list) => (value === null ? 0 : list.indexOf(value) + 1));
  db.function('NOW', () => sqlDateTime());

  const statements = new Map();
  const run = (sql, params) => {
    const q = expand(translate(sql), params);
    try {
      let stmt = statements.get(q.sql);
      if (!stmt) statements.set(q.sql, (stmt = db.prepare(q.sql)));
      if (stmt.reader) return [stmt.all(...q.values), []];
      const r = stmt.run(...q.values);
      return [{ insertId: Number(r.lastInsertRowid), affectedRows: r.changes }];
    } catch (err) {
      if (MYSQL_CODES[err.code]) {
        err.sqliteCode = err.code;
        err.code = MYSQL_CODES[err.code];
      }
      throw err;
    }
  };

  // SQLite has one writer, so a connection with an open transaction gets the database to itself:
  // other queries wait until it is released (otherwise they would run inside that transaction).
  let tail = Promise.resolve();
  const acquire = () => {
    let release;
    const mine = new Promise((r) => (release = r));
    const before = tail;
    tail = before.then(() => mine);
    return before.then(() => release);
  };

  const pool = {
    dialect: 'sqlite',
    async query(sql, params) {
      const release = await acquire();
      try {
        return run(sql, params);
      } finally {
        release();
      }
    },
    async getConnection() {
      const release = await acquire();
      let released = false;
      return {
        query: async (sql, params) => run(sql, params),
        beginTransaction: async () => void db.exec('BEGIN IMMEDIATE'),
        commit: async () => void db.exec('COMMIT'),
        rollback: async () => {
          if (db.inTransaction) db.exec('ROLLBACK');
        },
        release() {
          if (released) return;
          released = true;
          if (db.inTransaction) db.exec('ROLLBACK');
          release();
        },
      };
    },
    exec: (sql) => db.exec(sql),
    async end() {
      db.close();
    },
  };
  return pool;
}

module.exports = { open, sqlDateTime };
