const express = require('express');
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const { sendMail, emailConfigured } = require('../mailer');
const { getPool, defaultEmployeeCode } = require('../db');
const { sqlDateTime } = require('../sqlite');

// 'YYYY-MM-DD HH:MM:SS' (local time, as stored) -> milliseconds.
const parseDateTime = (s) => new Date(String(s).replace(' ', 'T')).getTime();
const { requireAuth, loadUser } = require('../middleware/auth');

const router = express.Router();

// "Remember me" keeps the login for 30 days; otherwise it lasts JWT_EXPIRES_IN (and the browser forgets it on close).
const REMEMBER_FOR = '30d';
function signToken(user, remember = false) {
  return jwt.sign({ id: user.id }, process.env.JWT_SECRET, {
    expiresIn: remember ? REMEMBER_FOR : process.env.JWT_EXPIRES_IN || '7d',
  });
}

const RESET_MINUTES = 15;
const RESET_MAX_ATTEMPTS = 5;
const RESET_RESEND_SECONDS = 60;
const NO_ACCOUNT = 'No account found with this email';
const BAD_CODE = 'The code is incorrect or has expired. Request a new code.';
const normEmail = (e) => String(e || '').trim().toLowerCase();

async function userCount() {
  const [[{ total }]] = await getPool().query('SELECT COUNT(*) AS total FROM users');
  return total;
}

// Tells the login page whether the initial Super Admin account still needs to be created.
router.get('/setup-status', async (req, res) => {
  res.json({ needsSetup: (await userCount()) === 0 });
});

// Self sign-up is only available for the very first account, which becomes a Super Admin.
// After that, Super Admins create employee accounts from the Employees page.
router.post('/register', async (req, res) => {
  const { name, email, password } = req.body || {};
  if (!name?.trim() || !email?.trim() || !password) {
    return res.status(400).json({ error: 'Name, email and password are required' });
  }
  if (password.length < 6) return res.status(400).json({ error: 'Password must be at least 6 characters' });
  if ((await userCount()) > 0) {
    return res.status(403).json({ error: 'Sign-up is closed. Ask a Super Admin to create your employee account.' });
  }

  const db = getPool();
  const hash = await bcrypt.hash(password, 10);
  const [result] = await db.query(
    "INSERT INTO users (name, email, password_hash, role, designation) VALUES (?, ?, ?, 'super_admin', 'Administrator')",
    [name.trim(), email.trim().toLowerCase(), hash]
  );
  await db.query('UPDATE users SET employee_code = ? WHERE id = ?', [defaultEmployeeCode(result.insertId), result.insertId]);
  const user = await loadUser(result.insertId);
  res.status(201).json({ token: signToken(user), user });
});

router.post('/login', async (req, res) => {
  const { email, password, remember } = req.body || {};
  if (!email || !password) return res.status(400).json({ error: 'Email and password are required' });

  const [rows] = await getPool().query('SELECT id, password_hash, status FROM users WHERE email = ?', [email.trim().toLowerCase()]);
  const row = rows[0];
  if (!row || !(await bcrypt.compare(password, row.password_hash))) {
    return res.status(401).json({ error: 'Invalid email or password' });
  }
  if (row.status !== 'active') {
    return res.status(403).json({ error: 'Your account has been deactivated. Contact your Super Admin.' });
  }
  const user = await loadUser(row.id);
  res.json({ token: signToken(user, Boolean(remember)), user });
});

// Forgot password, step 1: check the email has an account, then email it a 6-digit code.
router.post('/forgot-password', async (req, res) => {
  const email = normEmail(req.body?.email);
  if (!email) return res.status(400).json({ error: 'Email is required' });
  const db = getPool();
  const [[row]] = await db.query('SELECT id, name, email, status FROM users WHERE email = ?', [email]);
  if (!row) return res.status(404).json({ error: NO_ACCOUNT });
  if (row.status !== 'active') {
    return res.status(403).json({ error: 'This account has been deactivated. Contact your Super Admin.' });
  }

  const [[recent]] = await db.query('SELECT created_at FROM password_resets WHERE user_id = ?', [row.id]);
  const age = recent ? Math.floor((Date.now() - parseDateTime(recent.created_at)) / 1000) : Infinity;
  if (age < RESET_RESEND_SECONDS) {
    return res.status(429).json({ error: `A code was just sent. Wait ${RESET_RESEND_SECONDS - age} seconds before asking again.` });
  }

  const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
  await db.query(
    `REPLACE INTO password_resets (user_id, code_hash, expires_at, attempts, created_at)
     VALUES (?, ?, ?, 0, ?)`,
    [row.id, await bcrypt.hash(code, 10), sqlDateTime(new Date(Date.now() + RESET_MINUTES * 60000)), sqlDateTime()]
  );
  try {
    await sendMail({
      to: row.email,
      subject: 'SBP Tasking System - password reset code',
      text:
        `Hi ${row.name},\n\nYour password reset code is ${code}\n\n` +
        `It is valid for ${RESET_MINUTES} minutes. If you did not ask to reset your password, ignore this email.`,
    });
  } catch (err) {
    console.error('Could not send the reset email:', err.message);
    await db.query('DELETE FROM password_resets WHERE user_id = ?', [row.id]);
    return res.status(502).json({ error: 'Could not send the email right now. Try again later or contact your Super Admin.' });
  }
  res.json({ email: row.email, minutes: RESET_MINUTES, email_configured: emailConfigured() });
});

// Forgot password, step 2: the code from the email plus the new password.
router.post('/reset-password', async (req, res) => {
  const email = normEmail(req.body?.email);
  const code = String(req.body?.code || '').trim();
  const next = String(req.body?.new_password || '');
  if (!email || !code || !next) return res.status(400).json({ error: 'Email, code and new password are required' });
  if (next.length < 6) return res.status(400).json({ error: 'New password must be at least 6 characters' });

  const db = getPool();
  const [[row]] = await db.query(
    `SELECT u.id, r.code_hash, r.attempts, r.expires_at
     FROM users u LEFT JOIN password_resets r ON r.user_id = u.id WHERE u.email = ?`,
    [email]
  );
  if (!row) return res.status(404).json({ error: NO_ACCOUNT });
  if (!row.code_hash || parseDateTime(row.expires_at) <= Date.now() || row.attempts >= RESET_MAX_ATTEMPTS) {
    return res.status(400).json({ error: BAD_CODE });
  }
  if (!(await bcrypt.compare(code, row.code_hash))) {
    await db.query('UPDATE password_resets SET attempts = attempts + 1 WHERE user_id = ?', [row.id]);
    const left = RESET_MAX_ATTEMPTS - row.attempts - 1;
    return res.status(400).json({
      error: left > 0 ? `The code is incorrect. ${left} attempt${left === 1 ? '' : 's'} left.` : BAD_CODE,
    });
  }
  await db.query('UPDATE users SET password_hash = ? WHERE id = ?', [await bcrypt.hash(next, 10), row.id]);
  await db.query('DELETE FROM password_resets WHERE user_id = ?', [row.id]);
  res.status(204).end();
});

router.get('/me', requireAuth, (req, res) => res.json(req.user));

// Every employee can change their own password (from the profile menu). The current password is required.
router.post('/password', requireAuth, async (req, res) => {
  const current = String(req.body?.current_password || '');
  const next = String(req.body?.new_password || '');
  if (!current || !next) return res.status(400).json({ error: 'Current and new password are required' });
  if (next.length < 6) return res.status(400).json({ error: 'New password must be at least 6 characters' });
  if (next === current) return res.status(400).json({ error: 'New password must be different from the current one' });
  const db = getPool();
  const [[row]] = await db.query('SELECT password_hash FROM users WHERE id = ?', [req.user.id]);
  if (!row || !(await bcrypt.compare(current, row.password_hash))) {
    return res.status(400).json({ error: 'Current password is incorrect' });
  }
  await db.query('UPDATE users SET password_hash = ? WHERE id = ?', [await bcrypt.hash(next, 10), req.user.id]);
  res.status(204).end();
});

module.exports = router;
