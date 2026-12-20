import React, { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Icon } from '../../components/ui/Icon';
import { Modal } from '../../components/ui/Modal';
import { SeoHead } from '../../components/ui/SeoHead';
import { EmptyState, ErrorState, LoadingState, StatusChip } from '../../components/ui/States';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { apiRequest, downloadProtectedFile } from '../../lib/api';
import { formatBytes, formatCurrency, formatDate } from '../../lib/format';
import type { DocumentItem, ProjectItem, TaskItem, User } from '../../types';

export function AdminProjectsPage() {
  const { can } = useAuth();
  const { showToast } = useToast();
  const [projects, setProjects] = useState<ProjectItem[]>([]);
  const [customers, setCustomers] = useState<User[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ title: '', description: '', customer_id: '', budget_amount: 0, priority: 'medium', status: 'in_progress' });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<{ items: ProjectItem[] }>('/api/v1/projects?page_size=50');
      setProjects(res.items);
    } catch (err: any) { setError(err.message); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const openCreate = async () => {
    try { const r = await apiRequest<{ items: User[] }>('/api/v1/users?type=customers&page_size=100'); setCustomers(r.items); } catch { /* ignore */ }
    setOpen(true);
  };

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/api/v1/projects', { method: 'POST', body: JSON.stringify({ ...form, budget_amount: Number(form.budget_amount || 0) }) });
      showToast('Project created.', 'success');
      setOpen(false);
      void load();
    } catch (err: any) { showToast(err.message, 'error'); }
  };

  return (
    <div>
      <SeoHead title="Projects" noIndex />
      <div className="page-title-row">
        <div><h1>Projects</h1><p className="text-muted mb-0">Manage project timelines, milestones, tasks, and documents.</p></div>
        {can('projects:write') && (
          <button type="button" className="btn btn-filled" onClick={openCreate}><Icon name="add" size={18} />New Project</button>
        )}
      </div>
      {loading ? <LoadingState /> : error ? <ErrorState message={error} onRetry={load} /> : projects.length === 0 ? (
        <EmptyState icon="workspaces" title="No projects yet" description="Projects are created automatically when a quotation advance clears, or manually above." />
      ) : (
        <div className="grid grid-2">
          {projects.map((p) => (
            <Link key={p.id} to={`/admin/projects/${p.id}`} className="card card-hover">
              <div className="flex justify-between items-center mb-2">
                <span className="chip chip-primary">{p.project_code}</span>
                <StatusChip status={p.status} />
              </div>
              <h3 style={{ fontSize: '1.15rem' }}>{p.title}</h3>
              <p className="text-xs text-muted mb-3">{p.customer_name} · Budget {formatCurrency(p.budget_amount, p.currency)} · Paid {formatCurrency(p.paid_amount, p.currency)}</p>
              <div className="flex justify-between text-xs mb-1"><span>Progress</span><strong>{p.progress_percent}%</strong></div>
              <div className="progress-track"><div className="progress-fill" style={{ width: `${p.progress_percent}%` }} /></div>
            </Link>
          ))}
        </div>
      )}
      <Modal open={open} title="Create Project" onClose={() => setOpen(false)}>
        <form onSubmit={create}>
          <div className="field"><label>Customer *</label>
            <select className="select" required value={form.customer_id} onChange={(e) => setForm({ ...form, customer_id: e.target.value })}>
              <option value="">Select customer...</option>
              {customers.map((c) => <option key={c.id} value={c.id}>{c.full_name} ({c.email})</option>)}
            </select>
          </div>
          <div className="field"><label>Title *</label><input className="input" required value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} /></div>
          <div className="field"><label>Description</label><textarea className="textarea" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></div>
          <div className="form-row">
            <div className="field"><label>Budget (INR)</label><input type="number" min="0" className="input" value={form.budget_amount} onChange={(e) => setForm({ ...form, budget_amount: Number(e.target.value) })} /></div>
            <div className="field"><label>Priority</label>
              <select className="select" value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value })}>
                <option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option><option value="urgent">Urgent</option>
              </select>
            </div>
          </div>
          <div className="flex gap-2 justify-end">
            <button type="button" className="btn btn-outlined" onClick={() => setOpen(false)}>Cancel</button>
            <button type="submit" className="btn btn-filled">Create Project</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

export function AdminProjectDetailPage() {
  const { projectId } = useParams();
  const { can } = useAuth();
  const { showToast } = useToast();
  const [project, setProject] = useState<ProjectItem | null>(null);
  const [staff, setStaff] = useState<User[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [mForm, setMForm] = useState({ title: '', description: '', amount: 0, order: 1 });
  const [tForm, setTForm] = useState({ title: '', description: '', priority: 'medium', assignee_id: '', visible_to_customer: true });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<ProjectItem>(`/api/v1/projects/${projectId}`);
      setProject(res);
    } catch (err: any) { setError(err.message); }
    finally { setLoading(false); }
  }, [projectId]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    apiRequest<{ items: User[] }>('/api/v1/users?type=staff&page_size=50').then((r) => setStaff(r.items)).catch(() => {});
  }, []);

  if (loading) return <LoadingState />;
  if (error || !project) return <ErrorState message={error || 'Project not found.'} onRetry={load} />;

  const addMilestone = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest(`/api/v1/projects/${project.id}/milestones`, { method: 'POST', body: JSON.stringify({ ...mForm, amount: Number(mForm.amount || 0), order: Number(mForm.order || 1) }) });
      setMForm({ title: '', description: '', amount: 0, order: (project.milestones?.length || 0) + 2 });
      showToast('Milestone added.', 'success');
      void load();
    } catch (err: any) { showToast(err.message, 'error'); }
  };

  const setMilestoneStatus = async (id: string, status: string) => {
    await apiRequest(`/api/v1/milestones/${id}`, { method: 'PATCH', body: JSON.stringify({ status }) });
    void load();
  };

  const addTask = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest(`/api/v1/projects/${project.id}/tasks`, { method: 'POST', body: JSON.stringify({ ...tForm, assignee_id: tForm.assignee_id || null }) });
      setTForm({ title: '', description: '', priority: 'medium', assignee_id: '', visible_to_customer: true });
      showToast('Task assigned.', 'success');
      void load();
    } catch (err: any) { showToast(err.message, 'error'); }
  };

  const setTaskStatus = async (id: string, status: string) => {
    await apiRequest(`/api/v1/tasks/${id}`, { method: 'PATCH', body: JSON.stringify({ status }) });
    void load();
  };

  const uploadDoc = async (file: File) => {
    const fd = new FormData();
    fd.append('file', file);
    fd.append('project_id', project.id);
    fd.append('title', file.name);
    try {
      await apiRequest('/api/v1/documents/upload', { method: 'POST', body: fd });
      showToast('Document uploaded securely.', 'success');
      void load();
    } catch (err: any) { showToast(err.message, 'error'); }
  };

  return (
    <div>
      <SeoHead title={project.project_code} noIndex />
      <Link to="/admin/projects" className="btn btn-text btn-sm mb-3"><Icon name="arrow_back" size={18} />All Projects</Link>
      <div className="card mb-6">
        <div className="flex justify-between items-start wrap gap-4">
          <div>
            <div className="flex items-center gap-2 mb-2">
              <span className="chip chip-primary">{project.project_code}</span>
              <StatusChip status={project.status} />
            </div>
            <h1 style={{ fontSize: '1.65rem' }}>{project.title}</h1>
            <p className="text-sm mb-0">{project.description || 'No description provided.'}</p>
          </div>
          {can('projects:write') && (
            <select
              className="select"
              style={{ maxWidth: 190 }}
              value={project.status}
              onChange={async (e) => {
                await apiRequest(`/api/v1/projects/${project.id}`, { method: 'PATCH', body: JSON.stringify({ status: e.target.value }) });
                showToast('Project status updated.', 'success');
                void load();
              }}
            >
              {['planning', 'in_progress', 'on_hold', 'review', 'completed', 'cancelled'].map((s) => <option key={s} value={s}>{s.replace('_', ' ')}</option>)}
            </select>
          )}
        </div>
        <div className="mt-4">
          <div className="flex justify-between text-xs mb-1">
            <span>Paid {formatCurrency(project.paid_amount, project.currency)} / {formatCurrency(project.budget_amount, project.currency)}</span>
            <strong>{project.progress_percent}% Complete</strong>
          </div>
          <div className="progress-track"><div className="progress-fill" style={{ width: `${project.progress_percent}%` }} /></div>
        </div>
      </div>

      <div className="grid grid-2 mb-6" style={{ alignItems: 'start' }}>
        <div className="card">
          <h3>Milestones</h3>
          {(project.milestones || []).map((m) => (
            <div key={m.id} className="flex justify-between items-center gap-3 mb-3" style={{ borderBottom: '1px solid var(--md-outline-variant)', paddingBottom: 10 }}>
              <div>
                <div className="font-semibold text-sm">{m.title}</div>
                <div className="text-xs text-muted">{m.amount > 0 ? formatCurrency(m.amount, project.currency) : 'Deliverable milestone'}</div>
              </div>
              {can('milestones:write') ? (
                <select className="select" style={{ maxWidth: 145, minHeight: 34 }} value={m.status} onChange={(e) => void setMilestoneStatus(m.id, e.target.value)}>
                  {['pending', 'in_progress', 'review', 'completed'].map((s) => <option key={s} value={s}>{s.replace('_', ' ')}</option>)}
                </select>
              ) : <StatusChip status={m.status} />}
            </div>
          ))}
          {can('milestones:write') && (
            <form onSubmit={addMilestone} className="mt-4 flex-col gap-2">
              <input className="input" placeholder="New milestone title..." required value={mForm.title} onChange={(e) => setMForm({ ...mForm, title: e.target.value })} />
              <div className="flex gap-2">
                <input className="input" type="number" min="0" placeholder="Amount (optional)" value={mForm.amount} onChange={(e) => setMForm({ ...mForm, amount: Number(e.target.value) })} />
                <button type="submit" className="btn btn-tonal">Add</button>
              </div>
            </form>
          )}
        </div>

        <div className="card">
          <h3>Tasks</h3>
          {(project.tasks || []).map((t) => (
            <div key={t.id} className="flex justify-between items-center gap-3 mb-3" style={{ borderBottom: '1px solid var(--md-outline-variant)', paddingBottom: 10 }}>
              <div>
                <div className="font-semibold text-sm">{t.title}</div>
                <div className="text-xs text-muted">{t.assignee_name || 'Unassigned'} · {t.visible_to_customer ? 'Client visible' : 'Internal'}</div>
              </div>
              {can('tasks:write') ? (
                <select className="select" style={{ maxWidth: 145, minHeight: 34 }} value={t.status} onChange={(e) => void setTaskStatus(t.id, e.target.value)}>
                  {['todo', 'in_progress', 'review', 'done'].map((s) => <option key={s} value={s}>{s.replace('_', ' ')}</option>)}
                </select>
              ) : <StatusChip status={t.status} />}
            </div>
          ))}
          {can('tasks:write') && (
            <form onSubmit={addTask} className="mt-4 flex-col gap-2">
              <input className="input" placeholder="New task title..." required value={tForm.title} onChange={(e) => setTForm({ ...tForm, title: e.target.value })} />
              <div className="flex gap-2 wrap">
                <select className="select" style={{ flex: 1 }} value={tForm.assignee_id} onChange={(e) => setTForm({ ...tForm, assignee_id: e.target.value })}>
                  <option value="">Unassigned</option>
                  {staff.map((s) => <option key={s.id} value={s.id}>{s.full_name}</option>)}
                </select>
                <button type="submit" className="btn btn-tonal">Assign</button>
              </div>
            </form>
          )}
        </div>
      </div>

      <div className="card">
        <div className="flex justify-between items-center wrap gap-3 mb-4">
          <h3 className="mb-0">Private Project Documents</h3>
          {can('documents:write') && (
            <label className="btn btn-tonal btn-sm" style={{ cursor: 'pointer' }}>
              <Icon name="upload_file" size={18} />
              Upload File
              <input type="file" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void uploadDoc(f); }} />
            </label>
          )}
        </div>
        {(project.documents || []).length === 0 ? (
          <p className="text-sm text-muted mb-0">No documents attached yet.</p>
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead><tr><th>File</th><th>Size</th><th>Uploaded By</th><th>Date</th><th>Download</th></tr></thead>
              <tbody>
                {(project.documents || []).map((d) => (
                  <tr key={d.id}>
                    <td className="font-medium">{d.title}</td>
                    <td>{formatBytes(d.size_bytes)}</td>
                    <td>{d.uploaded_by_name}</td>
                    <td>{formatDate(d.created_at)}</td>
                    <td>
                      <button type="button" className="btn btn-outlined btn-sm" onClick={() => void downloadProtectedFile(`/api/v1/documents/${d.id}/download`, d.original_name)}>
                        Download
                      </button>
                    </td>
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

export function AdminTasksPage() {
  const { showToast } = useToast();
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try { const r = await apiRequest<{ items: TaskItem[] }>('/api/v1/tasks'); setTasks(r.items); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const update = async (id: string, status: string) => {
    await apiRequest(`/api/v1/tasks/${id}`, { method: 'PATCH', body: JSON.stringify({ status }) });
    showToast('Task updated.', 'success');
    void load();
  };

  return (
    <div>
      <SeoHead title="All Tasks" noIndex />
      <div className="page-title-row"><div><h1>Tasks</h1><p className="text-muted mb-0">Track engineering tasks across every active project.</p></div></div>
      {loading ? <LoadingState /> : tasks.length === 0 ? (
        <EmptyState icon="task_alt" title="No tasks assigned" description="Create tasks from any Project workspace." />
      ) : (
        <div className="table-wrap">
          <table className="data-table">
            <thead><tr><th>Task</th><th>Project</th><th>Assignee</th><th>Priority</th><th>Status</th></tr></thead>
            <tbody>
              {tasks.map((t) => (
                <tr key={t.id}>
                  <td className="font-semibold">{t.title}</td>
                  <td><Link to={`/admin/projects/${t.project_id}`}>{t.project_code || 'Project'}</Link></td>
                  <td>{t.assignee_name || 'Unassigned'}</td>
                  <td><StatusChip status={t.priority} /></td>
                  <td>
                    <select className="select" style={{ maxWidth: 150, minHeight: 34 }} value={t.status} onChange={(e) => void update(t.id, e.target.value)}>
                      {['todo', 'in_progress', 'review', 'done'].map((s) => <option key={s} value={s}>{s.replace('_', ' ')}</option>)}
                    </select>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export function AdminDocumentsPage() {
  const { showToast } = useToast();
  const [docs, setDocs] = useState<DocumentItem[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try { const r = await apiRequest<{ items: DocumentItem[] }>('/api/v1/documents'); setDocs(r.items); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  return (
    <div>
      <SeoHead title="Documents Vault" noIndex />
      <div className="page-title-row"><div><h1>Documents</h1><p className="text-muted mb-0">Access-controlled private customer and project files.</p></div></div>
      {loading ? <LoadingState /> : docs.length === 0 ? (
        <EmptyState icon="folder_open" title="No documents uploaded" description="Private files uploaded by customers or staff appear here securely." />
      ) : (
        <div className="table-wrap">
          <table className="data-table">
            <thead><tr><th>Title</th><th>Category</th><th>Size</th><th>Visibility</th><th>Uploaded</th><th>Action</th></tr></thead>
            <tbody>
              {docs.map((d) => (
                <tr key={d.id}>
                  <td><div className="font-semibold">{d.title}</div><div className="text-xs text-muted">{d.original_name}</div></td>
                  <td><span className="chip">{d.category}</span></td>
                  <td>{formatBytes(d.size_bytes)}</td>
                  <td><StatusChip status={d.visibility} /></td>
                  <td>{formatDate(d.created_at)}</td>
                  <td className="flex gap-2">
                    <button type="button" className="btn btn-outlined btn-sm" onClick={() => void downloadProtectedFile(`/api/v1/documents/${d.id}/download`, d.original_name)}>Download</button>
                    <button type="button" className="btn btn-danger btn-sm" onClick={async () => {
                      if (!window.confirm('Delete file?')) return;
                      await apiRequest(`/api/v1/documents/${d.id}`, { method: 'DELETE' });
                      showToast('Deleted.', 'success');
                      void load();
                    }}>Delete</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
