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

export async function api(path, { method = 'GET', body } = {}) {
  const token = getToken();
  const res = await fetch(BASE + path, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

  // Session gone (logged out in another tab, or token expired): go back to the login page instead of showing an error.
  if (res.status === 401 && !path.startsWith('/auth/login') && !path.startsWith('/auth/register')) {
    clearToken({ broadcast: false });
    window.dispatchEvent(new Event('auth:logout'));
    throw new Error('Your session has ended. Please log in again.');
  }

  const data = res.status === 204 ? null : await res.json().catch(() => null);
  if (!res.ok) throw new Error(data?.error || `Request failed (${res.status})`);
  return data;
}
