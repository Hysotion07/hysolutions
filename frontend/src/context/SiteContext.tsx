import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { apiRequest } from '../lib/api';
import type { SiteBundle } from '../types';
import { publicFallback } from '../data/publicFallback';

const MARKETING_CACHE_KEY = 'hy_public_marketing_cache_v1';
const MARKETING_CACHE_VERSION = 1;
const MARKETING_CACHE_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

const ALLOWED_SITE_FIELDS: Record<string, string[]> = {
  business_settings: ['company_name', 'tagline', 'positioning', 'address', 'email', 'phone', 'support_hours', 'social_links'],
  seo_settings: ['site_title', 'title_template', 'meta_description', 'canonical_base_url', 'og_image_url', 'structured_data_org_name', 'robots_allow_indexing'],
  home_content: ['hero', 'why_choose_us', 'process_steps', 'faqs', 'cta_band'],
  about_content: ['headline', 'mission', 'story', 'vision', 'values', 'leadership'],
  footer_content: ['quick_links', 'copyright_text', 'summary'],
};

function sanitizeMarketingBundle(raw: SiteBundle): SiteBundle | null {
  if (!raw || typeof raw !== 'object' || !raw.site_content || !Array.isArray(raw.services)) return null;
  const rawContent = raw.site_content as Record<string, any>;
  const site_content: Record<string, any> = {};
  for (const [key, fields] of Object.entries(ALLOWED_SITE_FIELDS)) {
    const src = rawContent[key];
    if (!src || typeof src !== 'object' || Array.isArray(src)) continue;
    const picked: Record<string, any> = {};
    for (const field of fields) {
      if (Object.prototype.hasOwnProperty.call(src, field)) picked[field] = src[field];
    }
    site_content[key] = picked;
  }
  if (!site_content.home_content?.hero) return null;
  // Never persist prices, packages, payment details, or revocable case studies/drafts in localStorage.
  const services = raw.services
    .filter((x) => x?.is_active === true && typeof x.id === 'string' && /^[a-z0-9-]+$/i.test(x.slug || '') && typeof x.title === 'string' && x.title.length > 0)
    .slice(0, 50)
    .map((x) => ({
      id: x.id,
      slug: x.slug,
      title: x.title,
      category: typeof x.category === 'string' ? x.category : '',
      short_description: typeof x.short_description === 'string' ? x.short_description : '',
      icon: typeof x.icon === 'string' && x.icon ? x.icon : 'apps',
      currency: typeof x.currency === 'string' && x.currency ? x.currency : 'INR',
      is_active: true,
      is_featured: Boolean(x.is_featured),
      order: Number.isFinite(x.order) ? x.order : 0,
      full_description: '',
      features: [],
      deliverables: [],
      tech_stack: [],
      timeline_estimate: '',
      cover_image_url: '',
    }));
  return { site_content, services, packages: [], portfolio: [], testimonials: [], blogs: [] };
}

function readCachedMarketingBundle(): SiteBundle {
  try {
    const raw = window.localStorage.getItem(MARKETING_CACHE_KEY);
    if (!raw) return publicFallback;
    const parsed = JSON.parse(raw);
    if (!parsed || parsed.version !== MARKETING_CACHE_VERSION || typeof parsed.savedAt !== 'number') {
      return publicFallback;
    }
    if (Date.now() - parsed.savedAt > MARKETING_CACHE_MAX_AGE_MS || parsed.savedAt > Date.now() + 60_000) {
      window.localStorage.removeItem(MARKETING_CACHE_KEY);
      return publicFallback;
    }
    return sanitizeMarketingBundle(parsed.bundle) || publicFallback;
  } catch {
    return publicFallback;
  }
}

function writeCachedMarketingBundle(live: SiteBundle): void {
  try {
    const sanitized = sanitizeMarketingBundle(live);
    if (!sanitized) return;
    window.localStorage.setItem(
      MARKETING_CACHE_KEY,
      JSON.stringify({ version: MARKETING_CACHE_VERSION, savedAt: Date.now(), bundle: sanitized }),
    );
  } catch {
    // Ignore storage quota or private-browsing errors.
  }
}

interface SiteContextValue {
  bundle: SiteBundle | null;
  loading: boolean;
  error: string;
  stale: boolean;
  reloadSite: () => Promise<void>;
}

const SiteContext = createContext<SiteContextValue | null>(null);

export function SiteProvider({ children }: { children: React.ReactNode }) {
  const [bundle, setBundle] = useState<SiteBundle | null>(() => readCachedMarketingBundle());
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
        writeCachedMarketingBundle(data);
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
