import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { useSite } from '../../context/SiteContext';

interface SeoHeadProps {
  title?: string;
  description?: string;
  image?: string;
  type?: 'website' | 'article';
  noIndex?: boolean;
  structuredData?: Record<string, unknown>;
}

function setMeta(attr: 'name' | 'property', key: string, content: string) {
  let el = document.querySelector(`meta[${attr}="${key}"]`);
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute(attr, key);
    document.head.appendChild(el);
  }
  el.setAttribute('content', content);
}

export function SeoHead({ title, description, image, type = 'website', noIndex = false, structuredData }: SeoHeadProps) {
  const { pathname } = useLocation();
  const { bundle } = useSite();

  useEffect(() => {
    const seo = bundle?.site_content?.seo_settings || {};
    const siteBase = (seo.canonical_base_url || import.meta.env.VITE_SITE_URL || 'https://hysolutions.co.in').replace(/\/$/, '');
    const defaultTitle = seo.site_title || 'HY Solution — Digital Solutions & Technology Partner';
    const template = seo.title_template || '%s | HY Solution';
    const resolvedTitle = title ? template.replace('%s', title) : defaultTitle;
    const resolvedDesc =
      description ||
      seo.meta_description ||
      'HY Solution builds modern web platforms, mobile apps, cloud backends, and enterprise digital solutions.';
    const canonical = `${siteBase}${pathname}`;
    const privatePath = /^\/(admin|portal|login|register|forgot-password|reset-password|verify-email|unsubscribe)(?:\/|$)/i.test(pathname);

    document.title = resolvedTitle;
    setMeta('name', 'description', resolvedDesc);
    setMeta('name', 'robots', privatePath || noIndex || seo.robots_allow_indexing === false ? 'noindex,nofollow' : 'index,follow');
    setMeta('property', 'og:type', type);
    setMeta('property', 'og:title', resolvedTitle);
    setMeta('property', 'og:description', resolvedDesc);
    setMeta('property', 'og:url', canonical);
    if (image || seo.og_image_url) {
      setMeta('property', 'og:image', image || seo.og_image_url);
    }

    let link = document.querySelector('link[rel="canonical"]');
    if (!link) {
      link = document.createElement('link');
      link.setAttribute('rel', 'canonical');
      document.head.appendChild(link);
    }
    link.setAttribute('href', canonical);

    const scriptId = 'hy-jsonld';
    const oldScript = document.getElementById(scriptId);
    if (oldScript) oldScript.remove();
    const orgSchema = structuredData || {
      '@context': 'https://schema.org',
      '@type': 'Organization',
      name: seo.structured_data_org_name || 'HY Solution',
      url: siteBase,
      description: resolvedDesc,
    };
    const script = document.createElement('script');
    script.id = scriptId;
    script.type = 'application/ld+json';
    script.text = JSON.stringify(orgSchema);
    document.head.appendChild(script);
  }, [bundle, title, description, image, type, noIndex, structuredData, pathname]);

  return null;
}
