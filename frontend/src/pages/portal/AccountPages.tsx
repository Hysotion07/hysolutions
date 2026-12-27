import React, { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { AvatarCreator } from '../../components/avatar/AvatarCreator';
import { UserAvatar } from '../../components/avatar/UserAvatar';
import { Icon } from '../../components/ui/Icon';
import { PasswordInput } from '../../components/ui/PasswordInput';
import { SeoHead } from '../../components/ui/SeoHead';
import { useAuth } from '../../context/AuthContext';
import { useTheme, type ThemeMode } from '../../context/ThemeContext';
import { useToast } from '../../context/ToastContext';
import { apiRequest, getRefreshToken, setTokens } from '../../lib/api';
import { formatDate } from '../../lib/format';
import type { AvatarConfig, NotificationPreferences, User, UserSession } from '../../types';

export function PortalAvatarPage({ basePath = '/portal' }: { basePath?: '/portal' | '/admin' } = {}) {
  const { user, updateLocalUser } = useAuth();
  const { showToast } = useToast();
  const navigate = useNavigate();
  const [saving, setSaving] = useState(false);
  const profilePath = `${basePath}/profile`;

  const handleSave = async (avatar_config: AvatarConfig) => {
    setSaving(true);
    try {
      const updated = await apiRequest<User>('/api/v1/auth/me', {
        method: 'PATCH',
        body: JSON.stringify({ avatar_config }),
      });
      updateLocalUser(updated);
      showToast('Avatar saved across your account!', 'success');
    } catch (err: any) {
      showToast(err.message || 'Unable to save avatar.', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="animate-in">
      <SeoHead title="Create Avatar" noIndex />
      <div className="page-title-row">
        <div>
          <h1>Create Avatar</h1>
          <p className="text-muted mb-0">
            Design your illustrated 2D or 3D avatar with curated styles — no photo upload required.
          </p>
        </div>
        <Link to={profilePath} className="btn btn-outlined btn-sm">
          <Icon name="arrow_back" size={16} />
          Back to Profile
        </Link>
      </div>
      <AvatarCreator
        initialConfig={user?.avatar_config}
        saving={saving}
        onSave={handleSave}
        onCancel={() => navigate(profilePath)}
      />
    </div>
  );
}

type SettingsTab = 'personal' | 'security' | 'notifications' | 'appearance' | 'privacy';

const SETTINGS_TABS: Array<{ key: SettingsTab; label: string; icon: string }> = [
  { key: 'personal', label: 'Personal Info', icon: 'person' },
  { key: 'security', label: 'Security', icon: 'lock' },
  { key: 'notifications', label: 'Notifications', icon: 'notifications' },
  { key: 'appearance', label: 'Appearance', icon: 'contrast' },
  { key: 'privacy', label: 'Privacy', icon: 'privacy_tip' },
];

export function PortalSettingsPage({ basePath = '/portal' }: { basePath?: '/portal' | '/admin' } = {}) {
  const { user, updateLocalUser, logout } = useAuth();
  const { themeMode, setThemeMode } = useTheme();
  const { showToast } = useToast();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const avatarPath = `${basePath}/avatar`;
  const requestedTab = params.get('tab') as SettingsTab | null;
  const activeTab: SettingsTab = SETTINGS_TABS.some((t) => t.key === requestedTab) ? requestedTab! : 'personal';

  const setTab = (tab: SettingsTab) => {
    setParams({ tab }, { replace: true });
  };

  // Personal Info State
  const [personalForm, setPersonalForm] = useState({
    first_name: user?.first_name || '',
    last_name: user?.last_name || '',
    display_name: user?.display_name || user?.full_name || '',
    phone: user?.phone || '',
    company_name: user?.company_name || '',
  });
  const [savingPersonal, setSavingPersonal] = useState(false);

  // Security State
  const [pwForm, setPwForm] = useState({ current_password: '', new_password: '', confirm_password: '' });
  const [savingPw, setSavingPw] = useState(false);
  const [sendingVerify, setSendingVerify] = useState(false);
  const [sessions, setSessions] = useState<UserSession[]>([]);
  const [loadingSessions, setLoadingSessions] = useState(false);

  // Notification Preferences State
  const [notifPrefs, setNotifPrefs] = useState<NotificationPreferences>({
    account_alerts: user?.notification_preferences?.account_alerts ?? true,
    product_updates: user?.notification_preferences?.product_updates ?? true,
    promotional_emails: user?.notification_preferences?.promotional_emails ?? false,
    newsletter: user?.notification_preferences?.newsletter ?? false,
  });
  const [savingPrefs, setSavingPrefs] = useState(false);

  // Privacy / Deletion State
  const [delPassword, setDelPassword] = useState('');
  const [delReason, setDelReason] = useState('');
  const [delLoading, setDelLoading] = useState(false);

  useEffect(() => {
    if (!user) return;
    setPersonalForm({
      first_name: user.first_name || '',
      last_name: user.last_name || '',
      display_name: user.display_name || user.full_name || '',
      phone: user.phone || '',
      company_name: user.company_name || '',
    });
    if (user.notification_preferences) {
      setNotifPrefs(user.notification_preferences);
    }
  }, [user]);

  const loadSessions = useCallback(async () => {
    setLoadingSessions(true);
    try {
      const rt = encodeURIComponent(getRefreshToken() || '');
      const res = await apiRequest<{ items: UserSession[] }>(`/api/v1/auth/sessions?refresh_token=${rt}`);
      setSessions(res.items || []);
    } catch {
      setSessions([]);
    } finally {
      setLoadingSessions(false);
    }
  }, []);

  useEffect(() => {
    if (activeTab === 'security') {
      void loadSessions();
    }
  }, [activeTab, loadSessions]);

  const savePersonal = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingPersonal(true);
    try {
      const updated = await apiRequest<User>('/api/v1/auth/me', {
        method: 'PATCH',
        body: JSON.stringify(personalForm),
      });
      updateLocalUser(updated);
      showToast('Personal information updated.', 'success');
    } catch (err: any) {
      showToast(err.message, 'error');
    } finally {
      setSavingPersonal(false);
    }
  };

  const changePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (pwForm.new_password !== pwForm.confirm_password) {
      showToast('New passwords do not match.', 'error');
      return;
    }
    setSavingPw(true);
    try {
      const res = await apiRequest<{ message: string; access_token?: string; refresh_token?: string; user?: User }>(
        '/api/v1/auth/change-password',
        {
          method: 'POST',
          body: JSON.stringify({
            current_password: pwForm.current_password,
            new_password: pwForm.new_password,
          }),
        }
      );
      if (res.access_token && res.refresh_token) {
        setTokens(res.access_token, res.refresh_token);
      }
      if (res.user) updateLocalUser(res.user);
      setPwForm({ current_password: '', new_password: '', confirm_password: '' });
      showToast(res.message || 'Password updated.', 'success');
      void loadSessions();
    } catch (err: any) {
      showToast(err.message, 'error');
    } finally {
      setSavingPw(false);
    }
  };

  const resendVerification = async () => {
    setSendingVerify(true);
    try {
      const res = await apiRequest<{ message: string }>('/api/v1/auth/send-verification', { method: 'POST' });
      showToast(res.message, 'success');
    } catch (err: any) {
      showToast(err.message, 'error');
    } finally {
      setSendingVerify(false);
    }
  };

  const revokeOneSession = async (id: string) => {
    try {
      await apiRequest(`/api/v1/auth/sessions/${id}`, { method: 'DELETE' });
      showToast('Session revoked.', 'success');
      void loadSessions();
    } catch (err: any) {
      showToast(err.message, 'error');
    }
  };

  const revokeAll = async () => {
    try {
      await apiRequest('/api/v1/auth/sessions/revoke-all', { method: 'POST' });
      await logout();
      showToast('Signed out of all active devices.', 'success');
      navigate('/login');
    } catch (err: any) {
      showToast(err.message, 'error');
    }
  };

  const saveNotifications = async () => {
    setSavingPrefs(true);
    try {
      const updated = await apiRequest<User>('/api/v1/auth/me', {
        method: 'PATCH',
        body: JSON.stringify({ notification_preferences: notifPrefs }),
      });
      updateLocalUser(updated);
      showToast('Notification preferences saved.', 'success');
    } catch (err: any) {
      showToast(err.message, 'error');
    } finally {
      setSavingPrefs(false);
    }
  };

  const selectTheme = async (mode: ThemeMode) => {
    setThemeMode(mode);
    try {
      const updated = await apiRequest<User>('/api/v1/auth/me', {
        method: 'PATCH',
        body: JSON.stringify({ theme_preference: mode }),
      });
      updateLocalUser(updated);
      showToast(`Appearance set to ${mode}.`, 'success');
    } catch (err: any) {
      showToast(err.message, 'error');
    }
  };

  const exportAccountData = () => {
    if (!user) return;
    const blob = new Blob([JSON.stringify(user, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `hy-solutions-account-${user.id}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const requestDeletion = async (e: React.FormEvent) => {
    e.preventDefault();
    setDelLoading(true);
    try {
      const res = await apiRequest<{ message: string }>('/api/v1/auth/account-deletion-request', {
        method: 'POST',
        body: JSON.stringify({ current_password: delPassword, reason: delReason }),
      });
      setDelPassword('');
      setDelReason('');
      const refreshed = await apiRequest<User>('/api/v1/auth/me');
      updateLocalUser(refreshed);
      showToast(res.message, 'success');
    } catch (err: any) {
      showToast(err.message, 'error');
    } finally {
      setDelLoading(false);
    }
  };

  const cancelDeletion = async () => {
    setDelLoading(true);
    try {
      const res = await apiRequest<{ message: string }>('/api/v1/auth/account-deletion-request', {
        method: 'DELETE',
      });
      const refreshed = await apiRequest<User>('/api/v1/auth/me');
      updateLocalUser(refreshed);
      showToast(res.message, 'success');
    } catch (err: any) {
      showToast(err.message, 'error');
    } finally {
      setDelLoading(false);
    }
  };

  return (
    <div className="animate-in">
      <SeoHead title="Account Settings" noIndex />
      <div className="page-title-row">
        <div>
          <h1>Account Settings</h1>
          <p className="text-muted mb-0">Manage your personal info, security, notifications, appearance, and privacy.</p>
        </div>
      </div>

      <div className="tabs-bar" role="tablist" aria-label="Account settings sections">
        {SETTINGS_TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            role="tab"
            aria-selected={activeTab === t.key}
            className={`tab-pill flex items-center gap-2 ${activeTab === t.key ? 'active' : ''}`}
            onClick={() => setTab(t.key)}
          >
            <Icon name={t.icon} size={18} />
            <span>{t.label}</span>
          </button>
        ))}
      </div>

      {activeTab === 'personal' && (
        <div className="grid grid-2" style={{ alignItems: 'start' }}>
          <form onSubmit={savePersonal} className="card">
            <h3>Personal Information</h3>
            <div className="form-row">
              <div className="field">
                <label htmlFor="s-fname">First Name</label>
                <input id="s-fname" className="input" required value={personalForm.first_name} onChange={(e) => setPersonalForm({ ...personalForm, first_name: e.target.value })} />
              </div>
              <div className="field">
                <label htmlFor="s-lname">Last Name</label>
                <input id="s-lname" className="input" value={personalForm.last_name} onChange={(e) => setPersonalForm({ ...personalForm, last_name: e.target.value })} />
              </div>
            </div>
            <div className="field">
              <label htmlFor="s-dname">Display Name</label>
              <input id="s-dname" className="input" value={personalForm.display_name} onChange={(e) => setPersonalForm({ ...personalForm, display_name: e.target.value })} />
            </div>
            <div className="field">
              <label htmlFor="s-email">Email Address (read-only)</label>
              <input id="s-email" className="input" disabled value={user?.email || ''} />
            </div>
            <div className="form-row">
              <div className="field">
                <label htmlFor="s-phone">Phone</label>
                <input id="s-phone" className="input" value={personalForm.phone} onChange={(e) => setPersonalForm({ ...personalForm, phone: e.target.value })} />
              </div>
              <div className="field">
                <label htmlFor="s-comp">Company</label>
                <input id="s-comp" className="input" value={personalForm.company_name} onChange={(e) => setPersonalForm({ ...personalForm, company_name: e.target.value })} />
              </div>
            </div>
            <button type="submit" className="btn btn-filled" disabled={savingPersonal}>
              {savingPersonal ? 'Saving...' : 'Save Changes'}
            </button>
          </form>

          <div className="card">
            <h3>Profile Avatar</h3>
            <div className="flex items-center gap-4 mb-4">
              <UserAvatar config={user?.avatar_config} size={84} name={user?.full_name} />
              <div>
                <div className="font-semibold">{user?.display_name || user?.full_name}</div>
                <div className="text-xs text-muted mb-3">Your illustrated avatar appears in your header menu and workspace.</div>
                <Link to={avatarPath} className="btn btn-tonal btn-sm">
                  <Icon name="palette" size={16} />
                  Open Avatar Creator
                </Link>
              </div>
            </div>
            <div className="alert-banner">
              <Icon name={user?.email_verified ? 'verified' : 'mark_email_unread'} />
              <span>
                {user?.email_verified
                  ? 'Your email address is verified.'
                  : 'Your email address is not yet verified. Open Security to resend the verification email.'}
              </span>
            </div>
          </div>
        </div>
      )}

      {activeTab === 'security' && (
        <div className="grid grid-2" style={{ alignItems: 'start' }}>
          <form onSubmit={changePassword} className="card">
            <h3>Change Password</h3>
            <div className="field">
              <label htmlFor="sec-cur">Current Password</label>
              <PasswordInput id="sec-cur" autoComplete="current-password" required value={pwForm.current_password} onChange={(v) => setPwForm({ ...pwForm, current_password: v })} />
            </div>
            <div className="field">
              <label htmlFor="sec-new">New Password</label>
              <PasswordInput id="sec-new" autoComplete="new-password" minLength={8} required showStrength value={pwForm.new_password} onChange={(v) => setPwForm({ ...pwForm, new_password: v })} />
            </div>
            <div className="field">
              <label htmlFor="sec-conf">Confirm New Password</label>
              <PasswordInput id="sec-conf" autoComplete="new-password" minLength={8} required value={pwForm.confirm_password} onChange={(v) => setPwForm({ ...pwForm, confirm_password: v })} />
            </div>
            <div className="flex gap-3 wrap items-center">
              <button type="submit" className="btn btn-filled" disabled={savingPw}>
                {savingPw ? 'Updating...' : 'Update Password'}
              </button>
              <Link to="/forgot-password" className="text-sm">Forgot password?</Link>
            </div>
          </form>

          <div className="flex-col gap-6">
            <div className="card">
              <h3>Email Verification</h3>
              {user?.email_verified ? (
                <div className="alert-banner success">
                  <Icon name="verified" />
                  <span><strong>{user.email}</strong> is verified.</span>
                </div>
              ) : (
                <div>
                  <div className="alert-banner warning mb-4">
                    <Icon name="mark_email_unread" />
                    <span>Verify <strong>{user?.email}</strong> to secure account recovery and notifications.</span>
                  </div>
                  <button type="button" className="btn btn-tonal btn-sm" disabled={sendingVerify} onClick={() => void resendVerification()}>
                    <Icon name="send" size={16} />
                    {sendingVerify ? 'Sending...' : 'Send Verification Email'}
                  </button>
                </div>
              )}
            </div>

            <div className="card">
              <div className="flex justify-between items-center mb-3">
                <h3 className="mb-0" style={{ fontSize: '1.1rem' }}>Active Sessions</h3>
                <button type="button" className="btn btn-danger btn-sm" onClick={() => void revokeAll()}>
                  Sign out all devices
                </button>
              </div>
              {loadingSessions ? (
                <p className="text-sm text-muted mb-0">Loading active sessions...</p>
              ) : sessions.length === 0 ? (
                <p className="text-sm text-muted mb-0">No active refresh sessions recorded.</p>
              ) : (
                <div className="flex-col">
                  {sessions.map((s) => (
                    <div key={s.id} className="setting-row">
                      <div style={{ minWidth: 0 }}>
                        <div className="font-semibold text-sm flex items-center gap-2">
                          <Icon name="devices" size={16} />
                          <span>{s.user_agent ? s.user_agent.slice(0, 42) : 'Web session'}</span>
                          {s.is_current && <span className="chip chip-success" style={{ fontSize: '0.68rem', padding: '2px 8px' }}>Current</span>}
                        </div>
                        <div className="text-xs text-muted">
                          {s.ip_address || 'Unknown IP'} · Created {formatDate(s.created_at)}
                        </div>
                      </div>
                      {!s.is_current && (
                        <button type="button" className="btn btn-outlined btn-sm" onClick={() => void revokeOneSession(s.id)}>
                          Revoke
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {activeTab === 'notifications' && (
        <div className="card" style={{ maxWidth: 680 }}>
          <h3>Email &amp; Account Notifications</h3>
          <p className="text-sm text-muted mb-4">Choose which updates you would like to receive from HY Solutions. Turning off promotional emails or product updates immediately cancels pending follow-up emails.</p>
          {[
            { key: 'account_alerts' as const, title: 'Account & Security Alerts', desc: 'Important sign-in, password, quotation, and project updates.' },
            { key: 'product_updates' as const, title: 'Product Updates', desc: 'New platform features, portal improvements, and service releases.' },
            { key: 'promotional_emails' as const, title: 'Promotional Emails', desc: 'Occasional offers and seasonal service packages.' },
            { key: 'newsletter' as const, title: 'Newsletter', desc: 'Guides, design insights, and engineering notes from our team.' },
          ].map((item) => (
            <div key={item.key} className="setting-row">
              <div>
                <div className="font-semibold text-sm">{item.title}</div>
                <div className="text-xs text-muted">{item.desc}</div>
              </div>
              <label className="toggle-switch" aria-label={item.title}>
                <input
                  type="checkbox"
                  checked={notifPrefs[item.key]}
                  onChange={(e) => setNotifPrefs({ ...notifPrefs, [item.key]: e.target.checked })}
                />
                <span className="toggle-slider" />
              </label>
            </div>
          ))}
          <div className="mt-6">
            <button type="button" className="btn btn-filled" disabled={savingPrefs} onClick={() => void saveNotifications()}>
              {savingPrefs ? 'Saving...' : 'Save Preferences'}
            </button>
          </div>
        </div>
      )}

      {activeTab === 'appearance' && (
        <div className="card" style={{ maxWidth: 720 }}>
          <h3>Appearance</h3>
          <p className="text-sm text-muted mb-4">Select how HY Solutions looks on your device. Your choice is saved to your account.</p>
          <div className="theme-mode-grid">
            {[
              { mode: 'light' as ThemeMode, icon: 'light_mode', title: 'Light Mode', desc: 'Crisp white & navy interface.' },
              { mode: 'dark' as ThemeMode, icon: 'dark_mode', title: 'Dark Mode', desc: 'Deep navy low-glare interface.' },
              { mode: 'system' as ThemeMode, icon: 'devices', title: 'System Default', desc: 'Matches your OS preference.' },
            ].map((opt) => (
              <button
                key={opt.mode}
                type="button"
                className={`theme-mode-card ${themeMode === opt.mode ? 'selected' : ''}`}
                onClick={() => void selectTheme(opt.mode)}
              >
                <Icon name={opt.icon} size={24} />
                <div className="font-semibold text-sm">{opt.title}</div>
                <div className="text-xs text-muted">{opt.desc}</div>
              </button>
            ))}
          </div>
        </div>
      )}

      {activeTab === 'privacy' && (
        <div className="grid grid-2" style={{ alignItems: 'start' }}>
          <div className="card">
            <h3>Your Account Data</h3>
            <p className="text-sm">
              We store your profile details, avatar configuration, notification preferences, and project records securely inside Cloud Firestore.
              Passwords and security tokens are only stored as cryptographic hashes.
            </p>
            <div className="flex gap-3 wrap">
              <button type="button" className="btn btn-outlined btn-sm" onClick={exportAccountData}>
                <Icon name="download" size={16} />
                Export Profile JSON
              </button>
              <Link to="/privacy-policy" className="btn btn-text btn-sm">Privacy Policy</Link>
            </div>
          </div>

          <div className="card">
            <h3>Account Deletion Request</h3>
            {user?.deletion_requested_at ? (
              <div>
                <div className="alert-banner warning mb-4">
                  <Icon name="pending" />
                  <span>
                    Deletion request submitted on <strong>{formatDate(user.deletion_requested_at)}</strong>. Our team reviews active projects and billing obligations before processing.
                  </span>
                </div>
                <button type="button" className="btn btn-outlined btn-sm" disabled={delLoading} onClick={() => void cancelDeletion()}>
                  Cancel Request
                </button>
              </div>
            ) : (
              <form onSubmit={requestDeletion}>
                <p className="text-sm text-muted">Submit a verified request to permanently delete your account. Statutory invoices may be retained as required by law.</p>
                <div className="field">
                  <label htmlFor="del-reason">Reason (optional)</label>
                  <textarea id="del-reason" className="textarea" style={{ minHeight: 80 }} value={delReason} onChange={(e) => setDelReason(e.target.value)} />
                </div>
                <div className="field">
                  <label htmlFor="del-pw">Confirm Current Password *</label>
                  <PasswordInput id="del-pw" autoComplete="current-password" required value={delPassword} onChange={setDelPassword} />
                </div>
                <button type="submit" className="btn btn-danger btn-sm" disabled={delLoading}>
                  {delLoading ? 'Submitting...' : 'Request Account Deletion'}
                </button>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
