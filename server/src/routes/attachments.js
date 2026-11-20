// Task attachments: screenshots, documents and other files, like comments on a task.
//   See / download - anyone who can see the task (same client)
//   Upload         - anyone who can see the task
//   Delete         - the person who uploaded it, or a Super Admin / the client's Manager
// Files are stored on disk under server/data/uploads (or UPLOAD_DIR) with a random name; the database keeps the
// original name, type and size. Only common document, image and archive types are accepted.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const express = require('express');
const multer = require('multer');
const { getPool } = require('../db');
const { canViewTeam, canManageProject, projectOf } = require('../middleware/auth');
const { fetchIssue } = require('./issues');

const router = express.Router();

const UPLOAD_DIR = path.resolve(__dirname, '..', '..', process.env.UPLOAD_DIR || 'data/uploads');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });
const MAX_MB = Number(process.env.MAX_UPLOAD_MB || 10);
const MAX_FILES = 10;

// Extension -> type sent back on download. Anything else (e.g. .exe, .html, .svg, .js) is refused.
const TYPES = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', bmp: 'image/bmp',
  pdf: 'application/pdf', txt: 'text/plain', log: 'text/plain', md: 'text/plain', csv: 'text/csv',
  json: 'application/json', xml: 'application/xml',
  doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ppt: 'application/vnd.ms-powerpoint', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  odt: 'application/vnd.oasis.opendocument.text', ods: 'application/vnd.oasis.opendocument.spreadsheet',
  zip: 'application/zip', '7z': 'application/x-7z-compressed', rar: 'application/vnd.rar',
  mp4: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm',
};
const extOf = (name) => path.extname(String(name)).slice(1).toLowerCase();

// Browsers send file names in UTF-8, but the multipart parser reads them as Latin-1.
const fixName = (name) => {
  const n = String(name || 'file');
  if (/[^\u0000-ÿ]/.test(n)) return n;
  const utf8 = Buffer.from(n, 'latin1').toString('utf8');
  return utf8.includes('�') ? n : utf8;
};
const cleanName = (name) => fixName(name).replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').slice(0, 200) || 'file';

const upload = multer({
  storage: multer.diskStorage({
    destination: UPLOAD_DIR,
    filename: (req, file, cb) => cb(null, `${crypto.randomBytes(16).toString('hex')}.${extOf(file.originalname)}`),
  }),
  limits: { fileSize: MAX_MB * 1024 * 1024, files: MAX_FILES },
  fileFilter: (req, file, cb) => {
    if (TYPES[extOf(file.originalname)]) return cb(null, true);
    const err = new Error(`"${cleanName(file.originalname)}" is not an allowed file type`);
    err.code = 'BAD_TYPE';
    cb(err);
  },
}).array('files', MAX_FILES);

const ATTACHMENT_SELECT = `
  SELECT a.id, a.issue_id, a.run_step_id, a.original_name AS name, a.mime_type, a.size, a.created_at, a.user_id, u.name AS user_name
  FROM attachments a LEFT JOIN users u ON u.id = a.user_id`;

// The task's own attachments. Evidence files of test steps (run_step_id set) are listed with their step instead.
async function listFor(db, issueId) {
  const [rows] = await db.query(`${ATTACHMENT_SELECT} WHERE a.issue_id = ? AND a.run_step_id IS NULL ORDER BY a.id DESC`, [issueId]);
  return rows;
}

// Evidence files of the given test run steps.
async function listEvidence(db, stepIds) {
  if (!stepIds.length) return [];
  const [rows] = await db.query(`${ATTACHMENT_SELECT} WHERE a.run_step_id IN (?) ORDER BY a.id`, [stepIds]);
  return rows;
}

// Reads the uploaded "files" of a multipart request. Sends the error and returns null when the upload is refused.
async function receiveFiles(req, res) {
  const refuse = (error) => {
    res.status(400).json({ error });
    return null;
  };
  try {
    await new Promise((resolve, reject) => upload(req, res, (err) => (err ? reject(err) : resolve())));
  } catch (err) {
    for (const f of req.files || []) await removeFile(f.filename);
    if (err.code === 'LIMIT_FILE_SIZE') return refuse(`Files can be at most ${MAX_MB} MB each`);
    if (err.code === 'LIMIT_FILE_COUNT' || err.code === 'LIMIT_UNEXPECTED_FILE') return refuse(`Attach at most ${MAX_FILES} files at a time`);
    if (err.code === 'BAD_TYPE') return refuse(`${err.message}. Allowed: images, PDF, Office documents, text, CSV, ZIP and videos.`);
    throw err;
  }
  if (!req.files?.length) return refuse('Choose at least one file');
  return req.files;
}

// Stores the rows of uploaded files: on the task, or as evidence of a test step (runStepId).
async function saveFiles(db, issueId, userId, files, runStepId = null) {
  for (const f of files) {
    await db.query(
      'INSERT INTO attachments (issue_id, run_step_id, user_id, original_name, stored_name, mime_type, size) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [issueId, runStepId, userId, cleanName(f.originalname), f.filename, TYPES[extOf(f.originalname)], f.size]
    );
  }
}

const removeFile = (stored) => fs.promises.unlink(path.join(UPLOAD_DIR, path.basename(stored))).catch(() => {});

// Deletes the files on disk of the given attachment rows (called before tasks or projects are deleted).
async function removeFilesWhere(db, sql, params) {
  const [rows] = await db.query(`SELECT stored_name FROM attachments WHERE ${sql}`, params);
  await Promise.all(rows.map((r) => removeFile(r.stored_name)));
}

async function viewableIssue(req, res, id) {
  const issue = await fetchIssue(getPool(), id);
  if (!issue) {
    res.status(404).json({ error: 'Task not found' });
    return null;
  }
  if (!canViewTeam(req.user, issue.project_team_id)) {
    res.status(403).json({ error: 'This task belongs to another client' });
    return null;
  }
  return issue;
}

router.get('/issues/:id/attachments', async (req, res) => {
  const issue = await viewableIssue(req, res, req.params.id);
  if (!issue) return;
  res.json(await listFor(getPool(), issue.id));
});

// multipart/form-data with one or more "files" fields.
router.post('/issues/:id/attachments', async (req, res) => {
  const issue = await viewableIssue(req, res, req.params.id);
  if (!issue) return;
  const files = await receiveFiles(req, res);
  if (!files) return;
  const db = getPool();
  await saveFiles(db, issue.id, req.user.id, files);
  res.status(201).json(await listFor(db, issue.id));
});

// Download (or show, for images) a file. The browser fetches it with the login token.
router.get('/attachments/:id/file', async (req, res) => {
  const db = getPool();
  const [[a]] = await db.query('SELECT id, issue_id, original_name, stored_name, mime_type FROM attachments WHERE id = ?', [req.params.id]);
  if (!a) return res.status(404).json({ error: 'Attachment not found' });
  const issue = await viewableIssue(req, res, a.issue_id);
  if (!issue) return;
  sendStored(req, res, a);
});

// Sends a stored file (row: original_name, stored_name, mime_type). Images are shown inline unless ?download.
function sendStored(req, res, a) {
  const file = path.join(UPLOAD_DIR, path.basename(a.stored_name));
  if (!fs.existsSync(file)) return res.status(404).json({ error: 'The file is missing on the server' });
  const inline = a.mime_type.startsWith('image/') && req.query.download === undefined;
  res.setHeader('Content-Type', a.mime_type);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader(
    'Content-Disposition',
    `${inline ? 'inline' : 'attachment'}; filename="${a.original_name.replace(/[^\x20-\x7e]/g, '_').replace(/"/g, '')}"; filename*=UTF-8''${encodeURIComponent(a.original_name)}`
  );
  return res.sendFile(file);
}

// File details of an upload, for any table that stores files (attachments, test_plan_files).
const fileRow = (f) => ({ original_name: cleanName(f.originalname), stored_name: f.filename, mime_type: TYPES[extOf(f.originalname)], size: f.size });

// Deletes the files on disk of rows of another file table (e.g. test_plan_files).
async function removeTableFiles(db, table, sql, params) {
  const [rows] = await db.query(`SELECT stored_name FROM ${table} WHERE ${sql}`, params);
  await Promise.all(rows.map((r) => removeFile(r.stored_name)));
}

router.delete('/attachments/:id', async (req, res) => {
  const db = getPool();
  const [[a]] = await db.query('SELECT id, issue_id, run_step_id, user_id, stored_name FROM attachments WHERE id = ?', [req.params.id]);
  if (!a) return res.status(404).json({ error: 'Attachment not found' });
  const issue = await viewableIssue(req, res, a.issue_id);
  if (!issue) return;
  if (a.user_id !== req.user.id && !canManageProject(req.user, projectOf(issue))) {
    return res.status(403).json({ error: 'You can delete only files you attached' });
  }
  await db.query('DELETE FROM attachments WHERE id = ?', [a.id]);
  await removeFile(a.stored_name);
  res.json(a.run_step_id ? await listEvidence(db, [a.run_step_id]) : await listFor(db, issue.id));
});

module.exports = router;
module.exports.removeFilesWhere = removeFilesWhere;
module.exports.MAX_MB = MAX_MB;
module.exports.receiveFiles = receiveFiles;
module.exports.saveFiles = saveFiles;
module.exports.listEvidence = listEvidence;
module.exports.sendStored = sendStored;
module.exports.fileRow = fileRow;
module.exports.removeFile = removeFile;
module.exports.removeTableFiles = removeTableFiles;
