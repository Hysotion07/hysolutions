import React, { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { UserAvatar } from '../../components/avatar/UserAvatar';
import { Icon } from '../../components/ui/Icon';
import { PasswordInput } from '../../components/ui/PasswordInput';
import { SeoHead } from '../../components/ui/SeoHead';
import { EmptyState, ErrorState, LoadingState, PaginationBar, StatusChip } from '../../components/ui/States';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { apiRequest, downloadProtectedFile, setTokens } from '../../lib/api';
import { formatBytes, formatCurrency, formatDate, humanizeStatus } from '../../lib/format';
import type { AccountActivityItem, DocumentItem, PaginationMeta, ProjectItem, User } from '../../types';

export function PortalDashboardPage() {
  const { user } = useAuth();
  const { showToast } = useToast();
  const [summary, setSummary] = useState<any>(null);
  const [activity, setActivity] = useState<AccountActivityItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [sendingVerify, setSendingVerify] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [sumRes, actRes] = await Promise.all([
        apiRequest('/api/v1/portal/summary'),
        apiRequest<{ items: AccountActivityItem[] }>('/api/v1/auth/activity').catch(() => ({ items: [] })),
      ]);
      setSummary(sumRes);
      setActivity(actRes.items || []);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const sendVerify = async () => {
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

  if (loading) return <LoadingState label="Loading your portal..." />;
  if (error) return <ErrorState message={error} onRetry={load} />;
  const m = summary.metrics || {};

  return (
    <div className="animate-in">
      <SeoHead title="My Dashboard" noIndex />

      <div className="account-hero-card">
        <div className="flex items-center gap-4 wrap">
          <UserAvatar config={user?.avatar_config} size={76} name={user?.full_name} />
          <div>
            <h1 style={{ fontSize: '1.6rem', marginBottom: 4 }}>
              Welcome, {user?.display_name || user?.full_name}
            </h1>
            <div className="account-hero-meta">{user?.email}</div>
            <div className="flex gap-2 wrap items-center mt-2">
              <span className={`chip ${user?.email_verified ? 'chip-success' : 'chip-warning'}`}>
                <Icon name={user?.email_verified ? 'verified' : 'mark_email_unread'} size={14} />
                {user?.email_verified ? 'Email Verified' : 'Verification Pending'}
              </span>
              {user?.created_at && (
                <span className="account-hero-meta">Member since {formatDate(user.created_at)}</span>
              )}
            </div>
          </div>
        </div>

        <div className="flex gap-2 wrap">
          {!user?.email_verified && (
            <button type="button" className="btn btn-white btn-sm" disabled={sendingVerify} onClick={() => void sendVerify()}>
              {sendingVerify ? 'Sending...' : 'Verify Email'}
            </button>
          )}
          <Link to="/portal/profile" className="btn btn-glass btn-sm">
            Edit Profile
          </Link>
          <Link to="/portal/avatar" className="btn btn-glass btn-sm">
            Create Avatar
          </Link>
          <Link to="/portal/settings" className="btn btn-glass btn-sm">
            Settings
          </Link>
          <Link to="/portal/settings?tab=security" className="btn btn-glass btn-sm">
            Security
          </Link>
        </div>
      </div>

      <div className="grid grid-4 mb-6">
        <div className="stat-card">
          <div><div className="stat-label">Active Projects</div><div className="stat-value">{m.active_projects ?? 0}</div></div>
          <span className="icon-badge mb-0" style={{ marginBottom: 0 }}><Icon name="rocket_launch" /></span>
        </div>
        <div className="stat-card">
          <div><div className="stat-label">Pending Quotations</div><div className="stat-value">{m.pending_quotations ?? 0}</div></div>
          <span className="icon-badge violet mb-0" style={{ marginBottom: 0 }}><Icon name="request_quote" /></span>
        </div>
        <div className="stat-card">
          <div><div className="stat-label">Total Paid</div><div className="stat-value">{formatCurrency(m.total_paid || 0)}</div></div>
          <span className="icon-badge blue mb-0" style={{ marginBottom: 0 }}><Icon name="payments" /></span>
        </div>
        <div className="stat-card">
          <div><div className="stat-label">Open Tickets</div><div className="stat-value">{m.open_tickets ?? 0}</div></div>
          <span className="icon-badge mb-0" style={{ marginBottom: 0 }}><Icon name="support_agent" /></span>
        </div>
      </div>

      <div className="grid grid-2 mb-6">
        <div className="card">
          <div className="flex justify-between items-center mb-4">
            <h3 className="mb-0" style={{ fontSize: '1.1rem' }}>Your Projects</h3>
            <Link to="/portal/projects" className="text-sm font-medium">View all →</Link>
          </div>
          {(summary.recent_projects || []).length === 0 ? (
            <EmptyState icon="workspaces" title="No active projects" description="Once you approve a quotation and pay the advance, your project will appear here." />
          ) : (
            <div className="flex-col gap-3">
              {summary.recent_projects.map((p: ProjectItem) => (
                <Link key={p.id} to={`/portal/projects/${p.id}`} className="card card-compact card-hover">
                  <div className="flex justify-between items-center mb-2">
                    <span className="font-semibold">{p.title}</span>
                    <StatusChip status={p.status} />
                  </div>
                  <div className="flex justify-between text-xs text-muted mb-1">
                    <span>{p.project_code}</span><strong>{p.progress_percent}%</strong>
                  </div>
                  <div className="progress-track"><div className="progress-fill" style={{ width: `${p.progress_percent}%` }} /></div>
                </Link>
              ))}
            </div>
          )}
        </div>

        <div className="card">
          <div className="flex justify-between items-center mb-4">
            <h3 className="mb-0" style={{ fontSize: '1.1rem' }}>Action Required: Quotations</h3>
            <Link to="/portal/quotations" className="text-sm font-medium">View all →</Link>
          </div>
          {(summary.pending_quotes || []).length === 0 ? (
            <EmptyState icon="check_circle" title="All caught up" description="New quotations sent by HY Solutions will show up here for your review and approval." />
          ) : (
            <div className="flex-col gap-3">
              {summary.pending_quotes.map((q: any) => (
                <Link key={q.id} to="/portal/quotations" className="card card-compact card-hover flex justify-between items-center">
                  <div>
                    <div className="font-semibold text-sm">{q.title}</div>
                    <div className="text-xs text-muted">{q.quote_number} · {formatCurrency(q.total_amount, q.currency)}</div>
                  </div>
                  <StatusChip status={q.status} />
                </Link>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="card">
        <div className="flex justify-between items-center mb-4">
          <h3 className="mb-0" style={{ fontSize: '1.1rem' }}>Recent Account Activity</h3>
          <Link to="/portal/settings?tab=security" className="text-sm font-medium">Security settings →</Link>
        </div>
        {activity.length === 0 ? (
          <p className="text-sm text-muted mb-0">No account activity recorded yet.</p>
        ) : (
          <div className="flex-col">
            {activity.slice(0, 8).map((item) => (
              <div key={item.id} className="setting-row">
                <div>
                  <div className="font-medium text-sm">{item.summary}</div>
                  <div className="text-xs text-muted">{item.action} · {formatDate(item.created_at)}</div>
                </div>
                {item.ip_address && <span className="chip">{item.ip_address}</span>}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

export function PortalProjectsPage() {
  const [projects, setProjects] = useState<ProjectItem[]>([]);
  const [meta, setMeta] = useState<PaginationMeta | null>(null);
  const [page, setPage] = useState(1);
  const [q, setQ] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [priorityFilter, setPriorityFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const p = new URLSearchParams({ page: String(page), page_size: '20' });
      if (q.trim()) p.set('q', q.trim());
      if (statusFilter) p.set('status', statusFilter);
      if (priorityFilter) p.set('priority', priorityFilter);
      const r = await apiRequest<{ items: ProjectItem[]; meta: PaginationMeta }>(`/api/v1/projects?${p}`);
      setProjects(r.items);
      setMeta(r.meta);
    } catch (e: any) {
      setError(e.message || 'Failed to load projects.');
    } finally {
      setLoading(false);
    }
  }, [page, q, statusFilter, priorityFilter]);

  useEffect(() => {
    void load();
  }, [load]);

  const hasFilters = Boolean(q.trim() || statusFilter || priorityFilter);
  const clearFilters = () => {
    setQ('');
    setStatusFilter('');
    setPriorityFilter('');
    setPage(1);
  };

  return (
    <div>
      <SeoHead title="My Projects" noIndex />
      <div className="page-title-row"><div><h1>My Projects</h1><p className="text-muted mb-0">Live project progress, milestones, assigned tasks, and private documents.</p></div></div>
      <div className="toolbar" role="search" aria-label="Search and filter projects">
        <input
          type="search"
          className="input"
          aria-label="Search projects"
          placeholder="Search project code or title..."
          value={q}
          onChange={(e) => { setQ(e.target.value); setPage(1); }}
        />
        <select
          className="select"
          aria-label="Filter projects by status"
          value={statusFilter}
          onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }}
        >
          <option value="">All Statuses</option>
          {['planning', 'in_progress', 'on_hold', 'review', 'completed', 'cancelled'].map((s) => (
            <option key={s} value={s}>{humanizeStatus(s)}</option>
          ))}
        </select>
        <select
          className="select"
          aria-label="Filter projects by priority"
          value={priorityFilter}
          onChange={(e) => { setPriorityFilter(e.target.value); setPage(1); }}
        >
          <option value="">All Priorities</option>
          {['low', 'medium', 'high', 'urgent'].map((s) => (
            <option key={s} value={s}>{humanizeStatus(s)}</option>
          ))}
        </select>
        {hasFilters && (
          <button type="button" className="btn btn-text btn-sm" onClick={clearFilters}>
            <Icon name="close" size={16} />
            Clear
          </button>
        )}
      </div>
      {loading ? <LoadingState /> : error ? <ErrorState message={error} onRetry={load} /> : projects.length === 0 ? (
        <EmptyState
          icon="workspaces"
          title={hasFilters ? 'No matching projects' : 'No projects yet'}
          description={hasFilters ? 'Try adjusting your search or filter selections.' : 'Submit an enquiry or approve a quotation to start your first project.'}
          action={hasFilters
            ? <button type="button" className="btn btn-outlined btn-sm" onClick={clearFilters}>Clear Filters</button>
            : <Link to="/contact" className="btn btn-filled btn-sm">Start Enquiry</Link>}
        />
      ) : (
        <>
          <div className="grid grid-2">
            {projects.map((p) => (
              <Link key={p.id} to={`/portal/projects/${p.id}`} className="card card-hover">
                <div className="flex justify-between items-center mb-2">
                  <span className="chip chip-primary">{p.project_code}</span>
                  <StatusChip status={p.status} />
                </div>
                <h3 style={{ fontSize: '1.18rem' }}>{p.title}</h3>
                <p className="text-sm text-muted">{p.description || 'No summary added yet.'}</p>
                <div className="flex justify-between text-xs mb-1">
                  <span>Paid {formatCurrency(p.paid_amount, p.currency)} / {formatCurrency(p.budget_amount, p.currency)}</span>
                  <strong>{p.progress_percent}%</strong>
                </div>
                <div className="progress-track"><div className="progress-fill" style={{ width: `${p.progress_percent}%` }} /></div>
              </Link>
            ))}
          </div>
          <PaginationBar meta={meta} onPageChange={setPage} />
        </>
      )}
    </div>
  );
}

export function PortalProjectDetailPage() {
  const { projectId } = useParams();
  const { showToast } = useToast();
  const [project, setProject] = useState<ProjectItem | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try { setProject(await apiRequest<ProjectItem>(`/api/v1/projects/${projectId}`)); }
    catch (err: any) { setError(err.message); }
    finally { setLoading(false); }
  }, [projectId]);

  useEffect(() => { void load(); }, [load]);

  const uploadDoc = async (file: File) => {
    if (!project) return;
    const fd = new FormData();
    fd.append('file', file);
    fd.append('project_id', project.id);
    fd.append('title', file.name);
    try {
      await apiRequest('/api/v1/documents/upload', { method: 'POST', body: fd });
      showToast('File uploaded securely.', 'success');
      void load();
    } catch (err: any) { showToast(err.message, 'error'); }
  };

  if (loading) return <LoadingState />;
  if (error || !project) return <ErrorState message={error || 'Project unavailable.'} />;

  return (
    <div>
      <SeoHead title={project.project_code} noIndex />
      <Link to="/portal/projects" className="btn btn-text btn-sm mb-3"><Icon name="arrow_back" size={18} />Back to Projects</Link>
      <div className="card mb-6">
        <div className="flex justify-between items-center wrap gap-2 mb-2">
          <span className="chip chip-primary">{project.project_code}</span>
          <StatusChip status={project.status} />
        </div>
        <h1 style={{ fontSize: '1.65rem' }}>{project.title}</h1>
        <p className="text-sm">{project.description}</p>
        <div className="flex justify-between text-xs mb-1">
          <span>Paid {formatCurrency(project.paid_amount, project.currency)} of {formatCurrency(project.budget_amount, project.currency)}</span>
          <strong>{project.progress_percent}% Complete</strong>
        </div>
        <div className="progress-track"><div className="progress-fill" style={{ width: `${project.progress_percent}%` }} /></div>
      </div>

      <div className="grid grid-2 mb-6" style={{ alignItems: 'start' }}>
        <div className="card">
          <h3>Milestone Timeline</h3>
          {(project.milestones || []).length === 0 ? (
            <p className="text-sm text-muted mb-0">Milestones will appear here as scheduled.</p>
          ) : (
            <div className="flex-col gap-3">
              {(project.milestones || []).map((m, i) => (
                <div key={m.id} className="hero-stage-row" style={{ justifyContent: 'space-between' }}>
                  <div className="flex items-center gap-3">
                    <span className="chip chip-primary">{i + 1}</span>
                    <div>
                      <div className="font-semibold text-sm">{m.title}</div>
                      <div className="text-xs text-muted">{m.description || (m.amount > 0 ? formatCurrency(m.amount, project.currency) : 'Deliverable')}</div>
                    </div>
                  </div>
                  <StatusChip status={m.status} />
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="card">
          <h3>Tasks &amp; Deliverables</h3>
          {(project.tasks || []).length === 0 ? (
            <p className="text-sm text-muted mb-0">No tasks assigned yet.</p>
          ) : (
            <div className="flex-col gap-3">
              {(project.tasks || []).map((t) => (
                <div key={t.id} className="flex justify-between items-center" style={{ borderBottom: '1px solid var(--md-outline-variant)', paddingBottom: 10 }}>
                  <div>
                    <div className="font-semibold text-sm">{t.title}</div>
                    <div className="text-xs text-muted">Priority: {t.priority}</div>
                  </div>
                  <StatusChip status={t.status} />
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="card">
        <div className="flex justify-between items-center wrap gap-3 mb-4">
          <h3 className="mb-0">Documents</h3>
          <label className="btn btn-tonal btn-sm" style={{ cursor: 'pointer' }}>
            <Icon name="upload_file" size={18} />
            Upload Document
            <input type="file" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void uploadDoc(f); }} />
          </label>
        </div>
        {(project.documents || []).length === 0 ? (
          <p className="text-sm text-muted mb-0">Upload briefs, brand assets, or review deliverables securely here.</p>
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead><tr><th>Document</th><th>Size</th><th>Date</th><th>Action</th></tr></thead>
              <tbody>
                {(project.documents || []).map((d) => (
                  <tr key={d.id}>
                    <td className="font-medium">{d.title}</td>
                    <td>{formatBytes(d.size_bytes)}</td>
                    <td>{formatDate(d.created_at)}</td>
                    <td><button type="button" className="btn btn-outlined btn-sm" onClick={() => void downloadProtectedFile(`/api/v1/documents/${d.id}/download`, d.original_name)}>Download</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

export function PortalDocumentsPage() {
  const { showToast } = useToast();
  const [docs, setDocs] = useState<DocumentItem[]>([]);
  const [q, setQ] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const p = new URLSearchParams();
      if (q.trim()) p.set('q', q.trim());
      if (categoryFilter) p.set('category', categoryFilter);
      const r = await apiRequest<{ items: DocumentItem[] }>(`/api/v1/documents${p.toString() ? `?${p}` : ''}`);
      setDocs(r.items);
    } catch (err: any) {
      setError(err.message || 'Failed to load documents.');
    } finally {
      setLoading(false);
    }
  }, [q, categoryFilter]);
  useEffect(() => { void load(); }, [load]);

  const upload = async (file: File) => {
    const fd = new FormData();
    fd.append('file', file);
    fd.append('title', file.name);
    try {
      await apiRequest('/api/v1/documents/upload', { method: 'POST', body: fd });
      showToast('File uploaded to your private vault.', 'success');
      void load();
    } catch (err: any) { showToast(err.message, 'error'); }
  };

  const hasFilters = Boolean(q.trim() || categoryFilter);
  const clearFilters = () => {
    setQ('');
    setCategoryFilter('');
  };

  return (
    <div>
      <SeoHead title="My Documents" noIndex />
      <div className="page-title-row">
        <div><h1>Documents</h1><p className="text-muted mb-0">Private, access-controlled files strictly isolated to your account.</p></div>
        <label className="btn btn-filled btn-sm" style={{ cursor: 'pointer' }}>
          <Icon name="upload_file" size={18} />
          Upload File
          <input type="file" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void upload(f); }} />
        </label>
      </div>
      <div className="toolbar" role="search" aria-label="Search and filter documents">
        <input
          type="search"
          className="input"
          aria-label="Search documents"
          placeholder="Search file name or title..."
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <select
          className="select"
          aria-label="Filter documents by category"
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
        >
          <option value="">All Categories</option>
          {['project_file', 'brief', 'contract', 'invoice', 'other'].map((c) => (
            <option key={c} value={c}>{humanizeStatus(c)}</option>
          ))}
        </select>
        {hasFilters && (
          <button type="button" className="btn btn-text btn-sm" onClick={clearFilters}>
            <Icon name="close" size={16} />
            Clear
          </button>
        )}
      </div>
      {loading ? <LoadingState /> : error ? <ErrorState message={error} onRetry={load} /> : docs.length === 0 ? (
        <EmptyState
          icon="folder_open"
          title={hasFilters ? 'No matching documents' : 'No documents yet'}
          description={hasFilters ? 'Try adjusting your search or category filter.' : 'Upload project briefs, logos, or legal files safely here.'}
          action={hasFilters ? <button type="button" className="btn btn-outlined btn-sm" onClick={clearFilters}>Clear Filters</button> : undefined}
        />
      ) : (
        <div className="table-wrap">
          <table className="data-table">
            <thead><tr><th>File</th><th>Category</th><th>Size</th><th>Uploaded</th><th>Action</th></tr></thead>
            <tbody>
              {docs.map((d) => (
                <tr key={d.id}>
                  <td className="font-semibold">{d.title}</td>
                  <td><span className="chip">{humanizeStatus(d.category || 'project_file')}</span></td>
                  <td>{formatBytes(d.size_bytes)}</td>
                  <td>{formatDate(d.created_at)}</td>
                  <td><button type="button" className="btn btn-outlined btn-sm" onClick={() => void downloadProtectedFile(`/api/v1/documents/${d.id}/download`, d.original_name)}>Download</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export function PortalProfilePage({ basePath = '/portal' }: { basePath?: '/portal' | '/admin' } = {}) {
  const { user, updateLocalUser } = useAuth();
  const { showToast } = useToast();
  const avatarPath = `${basePath}/avatar`;
  const settingsPath = basePath === '/admin' ? '/admin/account-settings' : '/portal/settings';
  const [form, setForm] = useState({
    first_name: user?.first_name || '',
    last_name: user?.last_name || '',
    display_name: user?.display_name || user?.full_name || '',
    phone: user?.phone || '',
    company_name: user?.company_name || '',
    address: user?.address || '',
    gstin: user?.gstin || '',
  });
  const [pwForm, setPwForm] = useState({ current_password: '', new_password: '' });
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!user) return;
    setForm({
      first_name: user.first_name || '',
      last_name: user.last_name || '',
      display_name: user.display_name || user.full_name || '',
      phone: user.phone || '',
      company_name: user.company_name || '',
      address: user.address || '',
      gstin: user.gstin || '',
    });
  }, [user]);

  const saveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const updated = await apiRequest<User>('/api/v1/auth/me', { method: 'PATCH', body: JSON.stringify(form) });
      updateLocalUser(updated);
      showToast('Profile updated.', 'success');
    } catch (err: any) { showToast(err.message, 'error'); }
    finally { setSaving(false); }
  };

  const changePw = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiRequest<{ message: string; access_token?: string; refresh_token?: string; user?: User }>(
        '/api/v1/auth/change-password',
        { method: 'POST', body: JSON.stringify(pwForm) }
      );
      if (res.access_token && res.refresh_token) setTokens(res.access_token, res.refresh_token);
      if (res.user) updateLocalUser(res.user);
      setPwForm({ current_password: '', new_password: '' });
      showToast(res.message || 'Password updated.', 'success');
    } catch (err: any) { showToast(err.message, 'error'); }
  };

  return (
    <div className="animate-in">
      <SeoHead title="My Profile" noIndex />
      <div className="page-title-row">
        <div>
          <h1>My Profile</h1>
          <p className="text-muted mb-0">Keep your personal details, avatar, billing address, and password up to date.</p>
        </div>
        <div className="flex gap-2 wrap">
          <Link to={avatarPath} className="btn btn-tonal btn-sm">
            <Icon name="palette" size={16} />
            Create Avatar
          </Link>
          <Link to={settingsPath} className="btn btn-outlined btn-sm">
            <Icon name="settings" size={16} />
            Account Settings
          </Link>
        </div>
      </div>

      <div className="card mb-6 flex items-center justify-between wrap gap-4">
        <div className="flex items-center gap-4">
          <UserAvatar config={user?.avatar_config} size={76} name={user?.full_name} />
          <div>
            <h2 style={{ fontSize: '1.35rem', marginBottom: 4 }}>{user?.display_name || user?.full_name}</h2>
            <div className="text-sm text-muted">{user?.email}</div>
            <div className="flex gap-2 wrap items-center mt-2">
              <span className={`chip ${user?.email_verified ? 'chip-success' : 'chip-warning'}`}>
                <Icon name={user?.email_verified ? 'verified' : 'mark_email_unread'} size={14} />
                {user?.email_verified ? 'Verified' : 'Unverified'}
              </span>
              {user?.created_at && <span className="text-xs text-muted">Joined {formatDate(user.created_at)}</span>}
            </div>
          </div>
        </div>
        <Link to={avatarPath} className="btn btn-outlined btn-sm">Customize Avatar</Link>
      </div>

      <div className="grid grid-2" style={{ alignItems: 'start' }}>
        <form onSubmit={saveProfile} className="card">
          <h3>Account Details</h3>
          <div className="form-row">
            <div className="field"><label htmlFor="p-fname">First Name</label><input id="p-fname" className="input" required value={form.first_name} onChange={(e) => setForm({ ...form, first_name: e.target.value })} /></div>
            <div className="field"><label htmlFor="p-lname">Last Name</label><input id="p-lname" className="input" value={form.last_name} onChange={(e) => setForm({ ...form, last_name: e.target.value })} /></div>
          </div>
          <div className="field"><label htmlFor="p-dname">Display Name</label><input id="p-dname" className="input" value={form.display_name} onChange={(e) => setForm({ ...form, display_name: e.target.value })} /></div>
          <div className="field"><label htmlFor="p-email">Email (read-only)</label><input id="p-email" className="input" disabled value={user?.email || ''} /></div>
          <div className="form-row">
            <div className="field"><label htmlFor="p-phone">Phone</label><input id="p-phone" className="input" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></div>
            <div className="field"><label htmlFor="p-comp">Company</label><input id="p-comp" className="input" value={form.company_name} onChange={(e) => setForm({ ...form, company_name: e.target.value })} /></div>
          </div>
          <div className="field"><label htmlFor="p-addr">Billing Address</label><input id="p-addr" className="input" value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} /></div>
          <div className="field"><label htmlFor="p-gstin">GSTIN (optional)</label><input id="p-gstin" className="input" value={form.gstin} onChange={(e) => setForm({ ...form, gstin: e.target.value })} /></div>
          <button type="submit" className="btn btn-filled" disabled={saving}>{saving ? 'Saving...' : 'Save Profile'}</button>
        </form>

        <form onSubmit={changePw} className="card">
          <h3>Quick Password Change</h3>
          <div className="field"><label htmlFor="p-cpw">Current Password</label><PasswordInput id="p-cpw" required value={pwForm.current_password} onChange={(v) => setPwForm({ ...pwForm, current_password: v })} /></div>
          <div className="field"><label htmlFor="p-npw">New Password</label><PasswordInput id="p-npw" minLength={8} required showStrength value={pwForm.new_password} onChange={(v) => setPwForm({ ...pwForm, new_password: v })} /></div>
          <div className="flex gap-3 wrap items-center">
            <button type="submit" className="btn btn-tonal">Update Password</button>
            <Link to={`${settingsPath}?tab=security`} className="text-sm">Manage sessions &amp; security →</Link>
          </div>
        </form>
      </div>
    </div>
  );
}
