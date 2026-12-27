import React, { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { UserAvatar } from '../avatar/UserAvatar';
import { Icon } from '../ui/Icon';

interface ProfileMenuProps {
  compact?: boolean;
}

export function ProfileMenu({ compact = false }: ProfileMenuProps) {
  const { user, logout, can } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setOpen(false);
  }, [location.pathname, location.search]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  if (!user) return null;

  const firstName =
    user.first_name?.trim() ||
    user.display_name?.trim().split(/\s+/)[0] ||
    user.full_name?.trim().split(/\s+/)[0] ||
    'Account';

  const handleSignOut = async () => {
    setOpen(false);
    await logout();
    navigate('/login');
  };

  return (
    <div className="profile-menu" ref={containerRef}>
      <button
        type="button"
        className={`profile-menu-trigger ${open ? 'open' : ''}`}
        aria-expanded={open}
        aria-haspopup="menu"
        aria-label={`${firstName}'s account menu`}
        onClick={() => setOpen((prev) => !prev)}
      >
        <span className="profile-avatar-wrap">
          <UserAvatar config={user.avatar_config} size={compact ? 32 : 34} name={user.full_name} />
          <span
            className={`profile-verify-dot ${user.email_verified ? 'verified' : 'unverified'}`}
            title={user.email_verified ? 'Email verified' : 'Email not verified yet'}
          />
        </span>
        <span className="profile-trigger-name">{firstName}</span>
        <Icon name="expand_more" size={18} className="profile-trigger-chevron" />
      </button>

      {open && (
        <div className="profile-dropdown" role="menu" aria-label="Account navigation">
          <div className="profile-dropdown-header">
            <UserAvatar config={user.avatar_config} size={42} name={user.full_name} />
            <div style={{ minWidth: 0 }}>
              <div className="font-semibold text-sm" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {user.display_name || user.full_name}
              </div>
              <div className="text-xs text-muted" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {user.email}
              </div>
              <span className={`chip mt-2 ${user.email_verified ? 'chip-success' : 'chip-warning'}`} style={{ padding: '2px 8px', fontSize: '0.68rem' }}>
                <Icon name={user.email_verified ? 'verified' : 'mark_email_unread'} size={13} />
                {user.email_verified ? 'Verified' : 'Unverified'}
              </span>
            </div>
          </div>

          <div className="profile-dropdown-list">
            {user.is_staff ? (
              <>
                <Link to="/admin" role="menuitem" className="profile-dropdown-item">
                  <Icon name="admin_panel_settings" size={18} />
                  <span>Admin Console</span>
                </Link>
                <Link to="/admin/profile" role="menuitem" className="profile-dropdown-item">
                  <Icon name="person" size={18} />
                  <span>My Profile</span>
                </Link>
                <Link to="/admin/avatar" role="menuitem" className="profile-dropdown-item">
                  <Icon name="face" size={18} />
                  <span>Create Avatar</span>
                </Link>
                <Link to="/admin/account-settings" role="menuitem" className="profile-dropdown-item">
                  <Icon name="settings" size={18} />
                  <span>Account Settings</span>
                </Link>
                <Link to="/admin/account-settings?tab=security" role="menuitem" className="profile-dropdown-item">
                  <Icon name="lock" size={18} />
                  <span>Security &amp; Password</span>
                </Link>
                {can('tickets:read') && (
                  <Link to="/admin/tickets" role="menuitem" className="profile-dropdown-item">
                    <Icon name="support_agent" size={18} />
                    <span>Support Tickets</span>
                  </Link>
                )}
              </>
            ) : (
              <>
                <Link to="/portal" role="menuitem" className="profile-dropdown-item">
                  <Icon name="dashboard" size={18} />
                  <span>My Dashboard</span>
                </Link>
                <Link to="/portal/profile" role="menuitem" className="profile-dropdown-item">
                  <Icon name="person" size={18} />
                  <span>My Profile</span>
                </Link>
                <Link to="/portal/avatar" role="menuitem" className="profile-dropdown-item">
                  <Icon name="face" size={18} />
                  <span>Create Avatar</span>
                </Link>
                <Link to="/portal/settings" role="menuitem" className="profile-dropdown-item">
                  <Icon name="settings" size={18} />
                  <span>Account Settings</span>
                </Link>
                <Link to="/portal/settings?tab=security" role="menuitem" className="profile-dropdown-item">
                  <Icon name="lock" size={18} />
                  <span>Security &amp; Password</span>
                </Link>
                <Link to="/portal/support" role="menuitem" className="profile-dropdown-item">
                  <Icon name="help" size={18} />
                  <span>Help &amp; Support</span>
                </Link>
              </>
            )}
          </div>

          <div className="profile-dropdown-footer">
            <button type="button" role="menuitem" className="profile-dropdown-item danger w-full" onClick={handleSignOut}>
              <Icon name="logout" size={18} />
              <span>Sign Out</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
