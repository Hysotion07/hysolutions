import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { apiRequest, clearTokens, getAccessToken, getRefreshToken, setTokens } from '../lib/api';
import { hasPermission } from '../lib/format';
import type { User } from '../types';

interface RegisterInput {
  full_name: string;
  email: string;
  password: string;
  phone?: string;
  company_name?: string;
  marketing_consent?: boolean;
}

interface AuthContextValue {
  user: User | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<User>;
  register: (input: RegisterInput) => Promise<User>;
  logout: () => Promise<void>;
  refreshUser: () => Promise<void>;
  updateLocalUser: (next: User) => void;
  can: (permission: string) => boolean;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState<boolean>(true);

  const refreshUser = useCallback(async () => {
    if (!getAccessToken() && !getRefreshToken()) {
      setUser(null);
      setLoading(false);
      return;
    }
    try {
      const me = await apiRequest<User>('/api/v1/auth/me');
      setUser(me);
    } catch {
      clearTokens();
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshUser();
  }, [refreshUser]);

  const login = async (email: string, password: string): Promise<User> => {
    const res = await apiRequest<{ access_token: string; refresh_token: string; user: User }>('/api/v1/auth/login', {
      method: 'POST',
      auth: false,
      body: JSON.stringify({ email, password }),
    });
    setTokens(res.access_token, res.refresh_token);
    setUser(res.user);
    return res.user;
  };

  const register = async (input: RegisterInput): Promise<User> => {
    const res = await apiRequest<{ access_token: string; refresh_token: string; user: User }>('/api/v1/auth/register', {
      method: 'POST',
      auth: false,
      body: JSON.stringify(input),
    });
    setTokens(res.access_token, res.refresh_token);
    setUser(res.user);
    return res.user;
  };

  const logout = async () => {
    try {
      const rt = getRefreshToken();
      await apiRequest('/api/v1/auth/logout', {
        method: 'POST',
        body: JSON.stringify({ refresh_token: rt }),
      });
    } catch {
      // Clear local session regardless
    } finally {
      clearTokens();
      setUser(null);
    }
  };

  const updateLocalUser = useCallback((next: User) => {
    setUser(next);
  }, []);

  const can = useCallback((permission: string) => {
    if (!user) return false;
    return hasPermission(user.permissions, permission);
  }, [user]);

  return (
    <AuthContext.Provider value={{ user, loading, login, register, logout, refreshUser, updateLocalUser, can }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
