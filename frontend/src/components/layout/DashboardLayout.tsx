import React, { useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';
import { apiRequest } from '../../lib/api';
import { humanizeStatus } from '../../lib/format';
import { Icon } from '../ui/Icon';

export interface NavGroup {
  label: string;
  items: Array<{
    to: string;
    label: string;
    icon: string;
    end?: boolean;
    permission?: string;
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
      try {
        const res = await apiRequest<{ unread_count: number }>('/api/v1/notifications?limit=1');
        if (active) setUnread(res.unread_count || 0);
      } catch {
        // silent
      }
    };
    void loadUnread();
    const timer = window.setInterval(loadUnread, 45000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, []);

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

      <aside className={`app-sidebar ${sidebarOpen ? 'open' : ''}`} aria-label={`${title} navigation`}>
        <div className="flex items-center justify-between mb-4" style={{ padding: '4px 8px' }}>
          <Link to="/" className="brand-mark">
            <span className="brand-logo-box">HY</span>
            <div>
              <div style={{ fontSize: '0.98rem', lineHeight: 1.1 }}>HY Solution</div>
              <div className="text-xs text-muted">{title}</div>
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
            const visibleItems = group.items.filter((item) => !item.permission || can(item.permission));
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
              className="icon-btn sidebar-toggle-btn"
              onClick={() => setSidebarOpen(true)}
              aria-label="Open menu"
            >
              <Icon name="menu" />
            </button>
            <span className="font-semibold text-sm">{title}</span>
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
            <div className="flex items-center gap-2" style={{ paddingLeft: 8, borderLeft: '1px solid var(--md-outline-variant)' }}>
              <div style={{ textAlign: 'right', lineHeight: 1.2 }}>
                <div className="text-sm font-semibold">{user?.full_name}</div>
                <div className="text-xs text-muted">{humanizeStatus(user?.role || '')}</div>
              </div>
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
