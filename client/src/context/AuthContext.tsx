import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { api } from '../lib/api';
import { ShopSettings, User } from '../types';

interface AuthContextValue {
  user: User | null;
  shopSettings: ShopSettings | null;
  loading: boolean;
  login: (username: string, password: string) => Promise<User>;
  logout: () => Promise<void>;
  refreshSession: () => Promise<void>;
  setShopSettings: React.Dispatch<React.SetStateAction<ShopSettings | null>>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [shopSettings, setShopSettings] = useState<ShopSettings | null>(null);
  const [loading, setLoading] = useState(true);

  const refreshSession = useCallback(async () => {
    const token = localStorage.getItem('al_qasr_token');
    if (!token) {
      setUser(null);
      setLoading(false);
      return;
    }
    try {
      const res = await api.get('/auth/me');
      setUser(res.data.user);
      setShopSettings(res.data.shopSettings);
    } catch {
      localStorage.removeItem('al_qasr_token');
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshSession();
  }, [refreshSession]);

  const login = async (username: string, password: string): Promise<User> => {
    const res = await api.post('/auth/login', { username, password });
    localStorage.setItem('al_qasr_token', res.data.token);
    setUser(res.data.user);
    setShopSettings(res.data.shopSettings);
    return res.data.user;
  };

  const logout = async () => {
    try {
      await api.post('/auth/logout');
    } catch {
      // Ignore logout network failures
    } finally {
      localStorage.removeItem('al_qasr_token');
      setUser(null);
    }
  };

  return (
    <AuthContext.Provider
      value={{ user, shopSettings, loading, login, logout, refreshSession, setShopSettings }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
