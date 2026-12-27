import React, { useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';
import { apiRequest } from '../../lib/api';
import { Icon } from '../ui/Icon';
import { ProfileMenu } from './ProfileMenu';

export interface NavGroup {
  label: string;
  items: Array<{
    to: string;
    label: string;
    icon: string;
    end?: boolean;
    permission?: string;
    anyPermission?: string[];
  }>;
}

export function DashboardLayout({
  title,
  groups,
  notificationsPath,
}: {
  title: string;
  groups: NavGroup[];
  notificationsPath: string;
}) {
  const { user, logout, can } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const navigate = useNavigate();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [unread, setUnread] = useState(0);

  useEffect(() => {
    let active = true;
    const loadUnread = async () => {
      if (document.visibilityState === 'hidden') return;
      try {
        const res = await apiRequest<{ unread_count: number }>('/api/v1/notifications?limit=1');
        if (active) setUnread(res.unread_count || 0);
      } catch {
        // silent
      }
    };
    const onVisible = () => {
      if (document.visibilityState === 'visible') void loadUnread();
    };
    void loadUnread();
    const timer = window.setInterval(loadUnread, 45000);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      active = false;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);

  useEffect(() => {
    if (!sidebarOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSidebarOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [sidebarOpen]);

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  return (
    <div className="app-shell">
      {sidebarOpen && (
        <div
          className="mobile-drawer-overlay"
          style={{ zIndex: 110 }}
          onClick={() => setSidebarOpen(false)}
        />
      )}

      <aside id="dashboard-sidebar" className={`app-sidebar ${sidebarOpen ? 'open' : ''}`} aria-label={`${title} navigation`}>
        <div className="sidebar-brand-card flex items-center justify-between">
          <Link to="/" className="brand-mark">
            <span className="brand-logo-box">
              <img src="/hy-solutions-mark.webp" alt="" width={34} height={34} />
            </span>
            <div>
              <div style={{ fontSize: '0.96rem', lineHeight: 1.15 }}>HY Solutions</div>
              <div className="text-xs text-muted" style={{ fontWeight: 500 }}>{title}</div>
            </div>
          </Link>
          <button
            type="button"
            className="icon-btn sidebar-toggle-btn"
            onClick={() => setSidebarOpen(false)}
            aria-label="Close sidebar"
          >
            <Icon name="close" />
          </button>
        </div>

        <nav style={{ flex: 1 }}>
          {groups.map((group) => {
            const visibleItems = group.items.filter(
              (item) =>
                (!item.permission || can(item.permission)) &&
                (!item.anyPermission || item.anyPermission.some((p) => can(p)))
            );
            if (visibleItems.length === 0) return null;
            return (
              <div key={group.label}>
                <div className="sidebar-group-label">{group.label}</div>
                {visibleItems.map((item) => (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    end={item.end}
                    onClick={() => setSidebarOpen(false)}
                    className={({ isActive }) => `sidebar-link ${isActive ? 'active' : ''}`}
                  >
                    <Icon name={item.icon} size={20} />
                    <span>{item.label}</span>
                  </NavLink>
                ))}
              </div>
            );
          })}
        </nav>

        <div style={{ borderTop: '1px solid var(--md-outline-variant)', paddingTop: 12, marginTop: 12 }}>
          {user?.is_staff && title === 'Customer Portal' && (
            <Link to="/admin" className="sidebar-link" style={{ color: 'var(--md-primary)', fontWeight: 600 }}>
              <Icon name="admin_panel_settings" size={20} />
              <span>Admin Console</span>
            </Link>
          )}
          <Link to="/" className="sidebar-link">
            <Icon name="open_in_new" size={20} />
            <span>Public Website</span>
          </Link>
          <button
            type="button"
            className="sidebar-link w-full"
            style={{ background: 'transparent', border: 'none', cursor: 'pointer', textAlign: 'left' }}
            onClick={handleLogout}
          >
            <Icon name="logout" size={20} />
            <span>Sign Out</span>
          </button>
        </div>
      </aside>

      <div className="app-main-col">
        <header className="app-topbar">
          <div className="flex items-center gap-3">
            <button
              type="button"
              className="icon-btn icon-btn-bordered sidebar-toggle-btn"
              onClick={() => setSidebarOpen(true)}
              aria-label="Open menu"
              aria-expanded={sidebarOpen}
              aria-controls="dashboard-sidebar"
            >
              <Icon name="menu" />
            </button>
            <span className="workspace-pill">
              <Icon name={title === 'Admin Console' ? 'admin_panel_settings' : 'dashboard'} size={14} />
              {title}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              className="icon-btn"
              onClick={toggleTheme}
              aria-label="Toggle color theme"
            >
              <Icon name={theme === 'light' ? 'dark_mode' : 'light_mode'} />
            </button>
            <Link to={notificationsPath} className="icon-btn" aria-label="Notifications">
              <Icon name="notifications" />
              {unread > 0 && <span className="notif-badge">{unread > 99 ? '99+' : unread}</span>}
            </Link>
            <div style={{ paddingLeft: 8, borderLeft: '1px solid var(--md-outline-variant)' }}>
              <ProfileMenu compact />
            </div>
          </div>
        </header>

        <main id="main-content" className="app-content">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
