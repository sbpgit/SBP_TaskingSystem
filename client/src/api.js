const BASE = '/api';

// The login token lives in localStorage with "Remember me" (kept after the browser closes) and in
// sessionStorage without it (gone when the browser closes).
const LOGOUT_SIGNAL = 'auth:logout-at'; // written on logout so every open tab logs out too

export const getToken = () => localStorage.getItem('token') || sessionStorage.getItem('token');

export function setToken(token, remember) {
  localStorage.removeItem('token');
  sessionStorage.removeItem('token');
  (remember ? localStorage : sessionStorage).setItem('token', token);
}

export function clearToken({ broadcast = true } = {}) {
  localStorage.removeItem('token');
  sessionStorage.removeItem('token');
  if (broadcast) localStorage.setItem(LOGOUT_SIGNAL, String(Date.now()));
}

export const isLogoutSignal = (key) => key === LOGOUT_SIGNAL;

const authHeader = () => {
  const token = getToken();
  return token ? { Authorization: `Bearer ${token}` } : {};
};

// Session gone (logged out in another tab, or token expired): go back to the login page instead of showing an error.
function checkSession(res, path) {
  if (res.status === 401 && !path.startsWith('/auth/login') && !path.startsWith('/auth/register')) {
    clearToken({ broadcast: false });
    window.dispatchEvent(new Event('auth:logout'));
    throw new Error('Your session has ended. Please log in again.');
  }
}

async function jsonResult(res) {
  const data = res.status === 204 ? null : await res.json().catch(() => null);
  if (!res.ok) throw new Error(data?.error || `Request failed (${res.status})`);
  return data;
}

export async function api(path, { method = 'GET', body } = {}) {
  const res = await fetch(BASE + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...authHeader() },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  checkSession(res, path);
  return jsonResult(res);
}

// Uploads files (multipart/form-data, field "files"); returns the JSON reply.
export async function apiUpload(path, files) {
  const form = new FormData();
  for (const f of files) form.append('files', f, f.name);
  const res = await fetch(BASE + path, { method: 'POST', headers: authHeader(), body: form });
  checkSession(res, path);
  return jsonResult(res);
}

// Fetches a file (with the login token) as a Blob, e.g. an attachment to show or download.
export async function apiBlob(path) {
  const res = await fetch(BASE + path, { headers: authHeader() });
  checkSession(res, path);
  if (!res.ok) await jsonResult(res);
  return res.blob();
}
