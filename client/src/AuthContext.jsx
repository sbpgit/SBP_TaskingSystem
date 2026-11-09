import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { api, clearToken, getToken, isLogoutSignal, setToken } from './api.js';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!getToken()) {
      setLoading(false);
      return;
    }
    api('/auth/me')
      .then(setUser)
      .catch(() => clearToken({ broadcast: false }))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    const onLogout = () => setUser(null);
    // Other tabs: logging out there logs out here; logging in there with "Remember me" (maybe as someone else)
    // switches this tab too.
    const onStorage = (e) => {
      if (isLogoutSignal(e.key)) {
        clearToken({ broadcast: false });
        return setUser(null);
      }
      if (e.key !== 'token' && e.key !== null) return;
      if (!getToken()) return setUser(null);
      api('/auth/me').then(setUser).catch(() => setUser(null));
    };
    window.addEventListener('auth:logout', onLogout);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener('auth:logout', onLogout);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  const handleAuth = useCallback(({ token, user }, remember) => {
    setToken(token, remember);
    setUser(user);
  }, []);

  const login = useCallback(
    async (email, password, remember = false) =>
      handleAuth(await api('/auth/login', { method: 'POST', body: { email, password, remember } }), remember),
    [handleAuth]
  );

  const register = useCallback(
    async (name, email, password) =>
      handleAuth(await api('/auth/register', { method: 'POST', body: { name, email, password } }), true),
    [handleAuth]
  );

  const logout = useCallback(() => {
    clearToken();
    setUser(null);
  }, []);

  // Reloads the signed-in user (e.g. after they create a client and become its Manager).
  const refreshUser = useCallback(async () => setUser(await api('/auth/me')), []);

  return (
    <AuthContext.Provider
      value={{ user, isSuperAdmin: user?.role === 'super_admin', loading, login, register, logout, refreshUser }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => useContext(AuthContext);
