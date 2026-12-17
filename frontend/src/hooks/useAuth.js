import { useContext } from 'react';
import { AuthContext } from '../context/contexts';

// Thin wrapper so consumers import one thing instead of two
export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>');
  return ctx;
}
