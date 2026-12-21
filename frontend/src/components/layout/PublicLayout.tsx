import React, { useState } from 'react';
import { Link, NavLink, Outlet } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { useSite } from '../../context/SiteContext';
import { useTheme } from '../../context/ThemeContext';
import { Icon } from '../ui/Icon';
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

export function PublicLayout() {
  const { theme, toggleTheme } = useTheme();
  const { user } = useAuth();
  const { bundle } = useSite();
  const [drawerOpen, setDrawerOpen] = useState(false);

  const business = bundle?.site_content?.business_settings || {};
  const footer = bundle?.site_content?.footer_content || {};
  const companyName = business.company_name || 'HY Solution';
  const tagline = business.tagline || 'Building Ideas. Creating Digital Solutions.';
  const portalPath = user?.is_staff ? '/admin' : '/portal';

  return (
    <div className="flex-col" style={{ minHeight: '100vh' }}>
      <header className="site-header">
        <div className="container site-header-inner">
          <Link to="/" className="brand-mark" aria-label={`${companyName} Home`}>
            <span className="brand-logo-box">
              <img src="/hy-solutions-mark.png" alt="" width={34} height={34} />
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
            >
              <Icon name="menu" />
            </button>
          </div>
        </div>
      </header>

      {drawerOpen && (
        <>
          <div className="mobile-drawer-overlay" onClick={() => setDrawerOpen(false)} />
          <aside className="mobile-drawer" aria-label="Mobile navigation">
            <div className="flex items-center justify-between mb-4">
              <span className="brand-mark">
                <span className="brand-logo-box">
                  <img src="/hy-solutions-mark.png" alt="" width={34} height={34} />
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
                    Go to {user.is_staff ? 'Admin Dashboard' : 'My Dashboard'}
                  </Link>
                  <Link to="/portal/profile" className="btn btn-outlined w-full" onClick={() => setDrawerOpen(false)}>
                    My Profile
                  </Link>
                  <Link to="/portal/avatar" className="btn btn-outlined w-full" onClick={() => setDrawerOpen(false)}>
                    Create Avatar
                  </Link>
                  <Link to="/portal/settings" className="btn btn-outlined w-full" onClick={() => setDrawerOpen(false)}>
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
        <Outlet />
      </main>

      <footer className="site-footer">
        <div className="container">
          <div className="footer-grid">
            <div>
              <div className="mb-4">
                <span className="brand-logo-full-wrap">
                  <img src="/hy-solutions-logo.png" alt={companyName} className="brand-logo-full" />
                </span>
              </div>
              <p className="text-sm mb-2">{footer.summary || tagline}</p>
              <p className="text-xs text-muted">{tagline}</p>
            </div>

            <div className="footer-col">
              <h4>Company</h4>
              <ul className="footer-links">
                {(footer.quick_links || [
                  { label: 'About Us', href: '/about' },
                  { label: 'Services', href: '/services' },
                  { label: 'Portfolio', href: '/portfolio' },
                  { label: 'Pricing', href: '/pricing' },
                  { label: 'Blog', href: '/blog' },
                  { label: 'Contact', href: '/contact' },
                ]).map((lnk: any) => (
                  <li key={lnk.href}>
                    <Link to={lnk.href}>{lnk.label}</Link>
                  </li>
                ))}
              </ul>
            </div>

            <div className="footer-col">
              <h4>Client Access</h4>
              <ul className="footer-links">
                <li><Link to="/login">Sign In</Link></li>
                <li><Link to="/register">Customer Registration</Link></li>
                <li><Link to="/portal">Customer Portal</Link></li>
                <li><Link to="/portal/support">Support Desk</Link></li>
              </ul>
            </div>

            <div className="footer-col">
              <h4>Contact</h4>
              <ul className="footer-links">
                {business.email && (
                  <li>
                    <a href={`mailto:${business.email}`}>{business.email}</a>
                  </li>
                )}
                {business.phone && <li>{business.phone}</li>}
                {business.address && <li>{business.address}</li>}
                {business.support_hours && <li className="text-xs text-muted">{business.support_hours}</li>}
              </ul>
            </div>
          </div>

          <div className="footer-bottom">
            <span>© {new Date().getFullYear()} {footer.copyright_text || `${companyName}. All rights reserved.`}</span>
            <div className="flex gap-4 wrap">
              <Link to="/privacy-policy" className="text-muted">Privacy Policy</Link>
              <Link to="/terms-and-conditions" className="text-muted">Terms &amp; Conditions</Link>
              <Link to="/refund-policy" className="text-muted">Refund Policy</Link>
              <a href="/sitemap.xml" className="text-muted">Sitemap</a>
              <a href="/robots.txt" className="text-muted">Robots</a>
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
}
