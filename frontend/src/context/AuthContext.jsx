import { useState, useEffect, useCallback } from 'react';
import api from '../services/api';
import { AuthContext } from './contexts';

export function AuthProvider({ children }) {
  const [user, setUser]       = useState(null);
  const [loading, setLoading] = useState(() => Boolean(localStorage.getItem('token')));

  // ── Persist helpers ────────────────────────────────────────────────────────
  const saveToken = (token) => localStorage.setItem('token', token);
  const clearToken = ()     => localStorage.removeItem('token');

  // ── On mount: rehydrate from stored token + listen for forced logouts ──────
  useEffect(() => {
    const token = localStorage.getItem('token');
    const controller = new AbortController();
    if (token) {
      api.get('/auth/me', { signal: controller.signal })
        .then(({ data }) => setUser(data.user))
        .catch((err) => { if (err.response?.status === 401) clearToken(); })
        .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    }

    // Fired by the Axios interceptor when any protected request gets a 401
    const handleForceLogout = () => { clearToken(); setUser(null); };
    window.addEventListener('auth:logout', handleForceLogout);
    return () => {
      controller.abort();
      window.removeEventListener('auth:logout', handleForceLogout);
    };
  }, []);

  // ── Auth actions ───────────────────────────────────────────────────────────
  const register = useCallback(async (name, email, password) => {
    const { data } = await api.post('/auth/register', { name, email, password });
    saveToken(data.token);
    setUser(data.user);
    return data;
  }, []);

  const login = useCallback(async (email, password) => {
    const { data } = await api.post('/auth/login', { email, password });
    saveToken(data.token);
    setUser(data.user);
    return data;
  }, []);

  // logout is exported so the Axios interceptor can call it too
  const logout = useCallback(() => {
    clearToken();
    setUser(null);
  }, []);

  const updateUser = useCallback((updated) => setUser(updated), []);

  return (
    <AuthContext.Provider value={{ user, loading, login, register, logout, updateUser }}>
      {children}
    </AuthContext.Provider>
  );
}
