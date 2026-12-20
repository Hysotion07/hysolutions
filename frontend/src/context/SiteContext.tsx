import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { apiRequest } from '../lib/api';
import type { SiteBundle } from '../types';

interface SiteContextValue {
  bundle: SiteBundle | null;
  loading: boolean;
  error: string;
  reloadSite: () => Promise<void>;
}

const SiteContext = createContext<SiteContextValue | null>(null);

export function SiteProvider({ children }: { children: React.ReactNode }) {
  const [bundle, setBundle] = useState<SiteBundle | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string>('');

  const reloadSite = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await apiRequest<SiteBundle>('/api/v1/public/site-bundle', { auth: false });
      setBundle(data);
    } catch (err: any) {
      setError(err?.message || 'Unable to load website content.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void reloadSite();
  }, [reloadSite]);

  return (
    <SiteContext.Provider value={{ bundle, loading, error, reloadSite }}>
      {children}
    </SiteContext.Provider>
  );
}

export function useSite(): SiteContextValue {
  const ctx = useContext(SiteContext);
  if (!ctx) throw new Error('useSite must be used inside SiteProvider');
  return ctx;
}
