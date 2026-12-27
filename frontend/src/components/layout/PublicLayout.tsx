import React, { Suspense, useEffect, useState } from 'react';
import { Link, NavLink, Outlet } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { useSite } from '../../context/SiteContext';
import { useTheme } from '../../context/ThemeContext';
import { Icon } from '../ui/Icon';
import { LoadingState } from '../ui/States';
import { ProfileMenu } from './ProfileMenu';

const NAV_ITEMS = [
  { to: '/', label: 'Home', end: true },
  { to: '/about', label: 'About' },
  { to: '/services', label: 'Services' },
  { to: '/portfolio', label: 'Portfolio' },
  { to: '/pricing', label: 'Pricing' },
  { to: '/blog', label: 'Blog' },
  { to: '/contact', label: 'Contact' },
];

const DEFAULT_QUICK_LINKS = [
  { label: 'About Us', href: '/about' },
  { label: 'Services', href: '/services' },
  { label: 'Portfolio', href: '/portfolio' },
  { label: 'Pricing', href: '/pricing' },
  { label: 'Blog', href: '/blog' },
  { label: 'Contact', href: '/contact' },
];

function resolveFooterLink(rawHref: unknown): { kind: 'internal' | 'external' | 'contact' | 'invalid'; href: string } {
  const value = typeof rawHref === 'string' ? rawHref.trim() : '';
  if (!value) return { kind: 'invalid', href: '' };
  const lower = value.toLowerCase();
  if (lower.startsWith('javascript:') || lower.startsWith('data:') || lower.startsWith('vbscript:')) {
    return { kind: 'invalid', href: '' };
  }
  if (lower.startsWith('mailto:') || lower.startsWith('tel:')) {
    return { kind: 'contact', href: value };
  }
  if (lower.startsWith('http://') || lower.startsWith('https://')) {
    try {
      const parsed = new URL(value);
      const host = parsed.hostname.toLowerCase();
      if (host === 'hysolutions.co.in' || host === 'www.hysolutions.co.in') {
        const internalPath = `${parsed.pathname || '/'}${parsed.search}${parsed.hash}`.replace(/\/+$/, '') || '/';
        return { kind: 'internal', href: internalPath };
      }
      return { kind: 'external', href: value };
    } catch {
      return { kind: 'invalid', href: '' };
    }
  }
  if (value.startsWith('//')) {
    return { kind: 'invalid', href: '' };
  }
  const normalized = value.startsWith('/') ? value : `/${value}`;
  return { kind: 'internal', href: normalized.length > 1 ? normalized.replace(/\/+$/, '') : normalized };
}

function FooterSmartLink({ href, label, className }: { href: string; label: string; className?: string }) {
  const resolved = resolveFooterLink(href);
  if (resolved.kind === 'invalid') return null;
  if (resolved.kind === 'external') {
    return (
      <a href={resolved.href} target="_blank" rel="noopener noreferrer" className={className}>
        {label}
      </a>
    );
  }
  if (resolved.kind === 'contact') {
    return (
      <a href={resolved.href} className={className}>
        {label}
      </a>
    );
  }
  return (
    <Link to={resolved.href} className={className}>
      {label}
    </Link>
  );
}

export function PublicLayout() {
  const { theme, toggleTheme } = useTheme();
  const { user, can } = useAuth();
  const { bundle, stale } = useSite();
  const [drawerOpen, setDrawerOpen] = useState(false);

  const business = bundle?.site_content?.business_settings || {};
  const footer = bundle?.site_content?.footer_content || {};
  const companyName = business.company_name || 'HY Solution';
  const tagline = business.tagline || 'Building Ideas. Creating Digital Solutions.';
  const contactEmail = business.email || 'support@hysolutions.co.in';
  const contactPhone = typeof business.phone === 'string' ? business.phone.trim() : '';
  const phoneHref = contactPhone ? `tel:${contactPhone.replace(/[^+\d]/g, '')}` : '';
  const quickLinks =
    Array.isArray(footer.quick_links) && footer.quick_links.length > 0
      ? footer.quick_links
      : DEFAULT_QUICK_LINKS;
  const portalPath = user?.is_staff ? '/admin' : '/portal';
  const profilePath = user?.is_staff ? '/admin/profile' : '/portal/profile';
  const avatarPath = user?.is_staff ? '/admin/avatar' : '/portal/avatar';
  const settingsPath = user?.is_staff ? '/admin/account-settings' : '/portal/settings';

  useEffect(() => {
    if (!drawerOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setDrawerOpen(false);
    };
    window.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = '';
    };
  }, [drawerOpen]);

  return (
    <div className="flex-col" style={{ minHeight: '100vh' }}>
      <header className="site-header">
        <div className="container site-header-inner">
          <Link to="/" className="brand-mark" aria-label={`${companyName} Home`}>
            <span className="brand-logo-box">
              <img src="/hy-solutions-mark.webp" alt="" width={34} height={34} />
            </span>
            <span>{companyName}</span>
          </Link>

          <nav className="desktop-nav" aria-label="Primary navigation">
            {NAV_ITEMS.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}
              >
                {item.label}
              </NavLink>
            ))}
          </nav>

          <div className="header-actions">
            <button
              type="button"
              className="icon-btn icon-btn-bordered"
              onClick={toggleTheme}
              aria-label={`Switch to ${theme === 'light' ? 'dark' : 'light'} theme`}
              title={`Switch to ${theme === 'light' ? 'dark' : 'light'} theme`}
            >
              <Icon name={theme === 'light' ? 'dark_mode' : 'light_mode'} size={20} />
            </button>

            {user ? (
              <ProfileMenu />
            ) : (
              <>
                <Link to="/login" className="btn btn-outlined btn-sm header-cta-desktop">
                  Login
                </Link>
                <Link to="/register" className="btn btn-filled btn-sm header-cta-desktop">
                  Register
                </Link>
              </>
            )}

            <button
              type="button"
              className="icon-btn icon-btn-bordered mobile-menu-btn"
              onClick={() => setDrawerOpen(true)}
              aria-label="Open navigation menu"
              aria-expanded={drawerOpen}
              aria-controls="mobile-nav-drawer"
            >
              <Icon name="menu" />
            </button>
          </div>
        </div>
      </header>

      {drawerOpen && (
        <>
          <div className="mobile-drawer-overlay" onClick={() => setDrawerOpen(false)} />
          <aside id="mobile-nav-drawer" className="mobile-drawer" role="dialog" aria-modal="true" aria-label="Mobile navigation">
            <div className="flex items-center justify-between mb-4">
              <span className="brand-mark">
                <span className="brand-logo-box">
                  <img src="/hy-solutions-mark.webp" alt="" width={34} height={34} />
                </span>
                <span>{companyName}</span>
              </span>
              <button
                type="button"
                className="icon-btn"
                onClick={() => setDrawerOpen(false)}
                aria-label="Close navigation menu"
              >
                <Icon name="close" />
              </button>
            </div>
            {NAV_ITEMS.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                onClick={() => setDrawerOpen(false)}
                className={({ isActive }) => `sidebar-link ${isActive ? 'active' : ''}`}
              >
                {item.label}
              </NavLink>
            ))}
            <div className="mt-6 flex-col gap-3">
              {user ? (
                <>
                  <Link to={portalPath} className="btn btn-filled w-full" onClick={() => setDrawerOpen(false)}>
                    Go to {user.is_staff ? 'Admin Console' : 'My Dashboard'}
                  </Link>
                  <Link to={profilePath} className="btn btn-outlined w-full" onClick={() => setDrawerOpen(false)}>
                    My Profile
                  </Link>
                  <Link to={avatarPath} className="btn btn-outlined w-full" onClick={() => setDrawerOpen(false)}>
                    Create Avatar
                  </Link>
                  <Link to={settingsPath} className="btn btn-outlined w-full" onClick={() => setDrawerOpen(false)}>
                    Account Settings
                  </Link>
                </>
              ) : (
                <>
                  <Link to="/login" className="btn btn-outlined w-full" onClick={() => setDrawerOpen(false)}>
                    Login
                  </Link>
                  <Link to="/register" className="btn btn-filled w-full" onClick={() => setDrawerOpen(false)}>
                    Register
                  </Link>
                </>
              )}
            </div>
          </aside>
        </>
      )}

      <main id="main-content" style={{ flex: 1 }}>
        {stale && <div className="container" role="status"><p className="text-sm text-muted">Showing last published information. Contact us to confirm current availability and pricing.</p></div>}
        <Suspense fallback={<div className="container section"><LoadingState label="Opening page…" /></div>}><Outlet /></Suspense>
      </main>

      <footer className="site-footer">
        <div className="container">
          <div className="footer-grid">
            <div className="footer-brand">
              <Link to="/" className="footer-brand-link" aria-label={`${companyName} Home`}>
                <span className="brand-logo-full-wrap">
                  <img src="/hy-solutions-logo.webp" alt={companyName} width={640} height={341} loading="lazy" decoding="async" className="brand-logo-full" />
                </span>
              </Link>
              <p className="text-sm mb-2">{footer.summary || tagline}</p>
              {footer.summary && footer.summary !== tagline && <p className="text-xs text-muted mb-0">{tagline}</p>}
            </div>

            <div className="footer-col footer-col-company">
              <h4>Company</h4>
              <ul className="footer-links">
                {quickLinks.map((lnk: any, idx: number) => {
                  const label = typeof lnk?.label === 'string' ? lnk.label : '';
                  const href = typeof lnk?.href === 'string' ? lnk.href : '';
                  if (!label || !href) return null;
                  const resolved = resolveFooterLink(href);
                  if (resolved.kind === 'internal' && /^\/(admin|portal)(?:[/?#]|$)/i.test(resolved.href)) return null;
                  return (
                    <li key={`${href}-${idx}`}>
                      <FooterSmartLink href={href} label={label} />
                    </li>
                  );
                })}
              </ul>
            </div>

            <div className="footer-col footer-col-access">
              <h4>Client Access</h4>
              <ul className="footer-links">
                {user ? (
                  <>
                    <li><Link to={portalPath}>{user.is_staff ? 'Admin Console' : 'My Dashboard'}</Link></li>
                    <li><Link to={profilePath}>My Profile</Link></li>
                    <li><Link to={settingsPath}>Account Settings</Link></li>
                    {user.is_staff ? (
                      can('tickets:read') && <li><Link to="/admin/tickets">Support Tickets</Link></li>
                    ) : (
                      <li><Link to="/portal/support">Support Desk</Link></li>
                    )}
                  </>
                ) : (
                  <>
                    <li><Link to="/login">Sign In</Link></li>
                    <li><Link to="/register">Customer Registration</Link></li>
                    <li><Link to="/portal">Customer Portal</Link></li>
                    <li><Link to="/portal/support">Support Desk</Link></li>
                  </>
                )}
              </ul>
            </div>

            <div className="footer-col footer-col-contact">
              <h4>Contact</h4>
              <ul className="footer-links">
                <li>
                  <a href={`mailto:${contactEmail}`}>{contactEmail}</a>
                </li>
                {contactPhone && phoneHref && (
                  <li>
                    <a href={phoneHref}>{contactPhone}</a>
                  </li>
                )}
                {business.address && <li>{business.address}</li>}
                {business.support_hours && <li className="text-xs text-muted">{business.support_hours}</li>}
              </ul>
            </div>
          </div>

          <div className="footer-bottom">
            <span className="footer-copy">© {new Date().getFullYear()} {footer.copyright_text || `${companyName}. All rights reserved.`}</span>
            <nav className="footer-legal-links" aria-label="Legal and site links">
              <Link to="/privacy-policy">Privacy Policy</Link>
              <Link to="/terms-and-conditions">Terms &amp; Conditions</Link>
              <Link to="/refund-policy">Refund Policy</Link>
              <a href="/sitemap.xml" rel="noopener">Sitemap</a>
              <a href="/robots.txt" rel="noopener">Robots</a>
            </nav>
          </div>
        </div>
      </footer>
    </div>
  );
}
