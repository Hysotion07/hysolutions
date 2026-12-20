import React, { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Icon } from '../../components/ui/Icon';
import { SeoHead } from '../../components/ui/SeoHead';
import { EmptyState, ErrorState, LoadingState, StatusChip } from '../../components/ui/States';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { apiRequest, downloadProtectedFile } from '../../lib/api';
import { formatBytes, formatCurrency, formatDate } from '../../lib/format';
import type { DocumentItem, ProjectItem } from '../../types';

export function PortalDashboardPage() {
  const { user } = useAuth();
  const [summary, setSummary] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try { setSummary(await apiRequest('/api/v1/portal/summary')); }
    catch (err: any) { setError(err.message); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  if (loading) return <LoadingState label="Loading your portal..." />;
  if (error) return <ErrorState message={error} onRetry={load} />;
  const m = summary.metrics || {};

  return (
    <div className="animate-in">
      <SeoHead title="Customer Portal" noIndex />
      <div className="page-title-row">
        <div>
          <h1>Welcome, {user?.full_name}</h1>
          <p className="text-muted mb-0">Track your projects, approve quotations, manage documents, pay invoices, and contact support.</p>
        </div>
        <Link to="/contact" className="btn btn-gradient btn-sm">
          <Icon name="add_circle" size={18} />
          New Project Enquiry
        </Link>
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

      <div className="grid grid-2">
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
            <EmptyState icon="check_circle" title="All caught up" description="New quotations sent by HY Solution will show up here for your review and approval." />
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
    </div>
  );
}

export function PortalProjectsPage() {
  const [projects, setProjects] = useState<ProjectItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    apiRequest<{ items: ProjectItem[] }>('/api/v1/projects')
      .then((r) => setProjects(r.items))
      .catch((e: any) => setError(e.message))
      .finally(() => setLoading(false));
  }, []);

  return (
    <div>
      <SeoHead title="My Projects" noIndex />
      <div className="page-title-row"><div><h1>My Projects</h1><p className="text-muted mb-0">Live project progress, milestones, assigned tasks, and private documents.</p></div></div>
      {loading ? <LoadingState /> : error ? <ErrorState message={error} /> : projects.length === 0 ? (
        <EmptyState icon="workspaces" title="No projects yet" description="Submit an enquiry or approve a quotation to start your first project." action={<Link to="/contact" className="btn btn-filled btn-sm">Start Enquiry</Link>} />
      ) : (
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
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try { const r = await apiRequest<{ items: DocumentItem[] }>('/api/v1/documents'); setDocs(r.items); }
    finally { setLoading(false); }
  }, []);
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
      {loading ? <LoadingState /> : docs.length === 0 ? (
        <EmptyState icon="folder_open" title="No documents yet" description="Upload project briefs, logos, or legal files safely here." />
      ) : (
        <div className="table-wrap">
          <table className="data-table">
            <thead><tr><th>File</th><th>Size</th><th>Uploaded</th><th>Action</th></tr></thead>
            <tbody>
              {docs.map((d) => (
                <tr key={d.id}>
                  <td className="font-semibold">{d.title}</td>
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

export function PortalProfilePage() {
  const { user, refreshUser } = useAuth();
  const { showToast } = useToast();
  const [form, setForm] = useState({
    full_name: user?.full_name || '',
    phone: user?.phone || '',
    company_name: user?.company_name || '',
    address: user?.address || '',
    gstin: user?.gstin || '',
  });
  const [pwForm, setPwForm] = useState({ current_password: '', new_password: '' });

  const saveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/api/v1/auth/me', { method: 'PATCH', body: JSON.stringify(form) });
      await refreshUser();
      showToast('Profile updated.', 'success');
    } catch (err: any) { showToast(err.message, 'error'); }
  };

  const changePw = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/api/v1/auth/change-password', { method: 'POST', body: JSON.stringify(pwForm) });
      setPwForm({ current_password: '', new_password: '' });
      showToast('Password updated.', 'success');
    } catch (err: any) { showToast(err.message, 'error'); }
  };

  return (
    <div>
      <SeoHead title="Profile Settings" noIndex />
      <div className="page-title-row"><div><h1>Profile &amp; Security</h1><p className="text-muted mb-0">Keep your billing address, contact details, and password up to date.</p></div></div>
      <div className="grid grid-2" style={{ alignItems: 'start' }}>
        <form onSubmit={saveProfile} className="card">
          <h3>Account Details</h3>
          <div className="field"><label>Full Name</label><input className="input" required value={form.full_name} onChange={(e) => setForm({ ...form, full_name: e.target.value })} /></div>
          <div className="field"><label>Email (read-only)</label><input className="input" disabled value={user?.email || ''} /></div>
          <div className="form-row">
            <div className="field"><label>Phone</label><input className="input" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></div>
            <div className="field"><label>Company</label><input className="input" value={form.company_name} onChange={(e) => setForm({ ...form, company_name: e.target.value })} /></div>
          </div>
          <div className="field"><label>Billing Address</label><input className="input" value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} /></div>
          <div className="field"><label>GSTIN (optional)</label><input className="input" value={form.gstin} onChange={(e) => setForm({ ...form, gstin: e.target.value })} /></div>
          <button type="submit" className="btn btn-filled">Save Profile</button>
        </form>

        <form onSubmit={changePw} className="card">
          <h3>Change Password</h3>
          <div className="field"><label>Current Password</label><input type="password" className="input" required value={pwForm.current_password} onChange={(e) => setPwForm({ ...pwForm, current_password: e.target.value })} /></div>
          <div className="field"><label>New Password</label><input type="password" className="input" minLength={8} required value={pwForm.new_password} onChange={(e) => setPwForm({ ...pwForm, new_password: e.target.value })} /></div>
          <button type="submit" className="btn btn-tonal">Update Password</button>
        </form>
      </div>
    </div>
  );
}
