import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { apiRequest } from '../lib/api';
import type { SiteBundle } from '../types';
import { publicFallback } from '../data/publicFallback';

interface SiteContextValue {
  bundle: SiteBundle | null;
  loading: boolean;
  error: string;
  stale: boolean;
  reloadSite: () => Promise<void>;
}

const SiteContext = createContext<SiteContextValue | null>(null);

export function SiteProvider({ children }: { children: React.ReactNode }) {
  const [bundle, setBundle] = useState<SiteBundle | null>(publicFallback);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string>('');
  const [stale, setStale] = useState(false);
  const inFlight = React.useRef<Promise<void> | null>(null);

  const reloadSite = useCallback(() => {
    if (inFlight.current) return inFlight.current;
    setLoading(true);
    setError('');
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 20000);
    const request = (async () => {
      try {
        const data = await apiRequest<SiteBundle>('/api/v1/public/site-bundle', {
          auth: false, signal: controller.signal,
        });
        if (!data || !data.site_content || !Array.isArray(data.services) || !Array.isArray(data.packages)) {
          throw new Error('Invalid public website content.');
        }
        setBundle(data);
        setStale(false);
      } catch (err: any) {
        setError(err?.name === 'AbortError' ? 'The live catalogue is taking longer than expected.' : (err?.message || 'Unable to load website content.'));
        setStale(true);
      } finally {
        window.clearTimeout(timeout);
        setLoading(false);
        inFlight.current = null;
      }
    })();
    inFlight.current = request;
    return request;
  }, []);

  useEffect(() => {
    void reloadSite();
  }, [reloadSite]);

  return (
    <SiteContext.Provider value={{ bundle, loading, error, stale, reloadSite }}>
      {children}
    </SiteContext.Provider>
  );
}

export function useSite(): SiteContextValue {
  const ctx = useContext(SiteContext);
  if (!ctx) throw new Error('useSite must be used inside SiteProvider');
  return ctx;
}
