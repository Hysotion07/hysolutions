import React, { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Icon } from '../../components/ui/Icon';
import { Modal } from '../../components/ui/Modal';
import { SeoHead } from '../../components/ui/SeoHead';
import { EmptyState, ErrorState, LoadingState, PaginationBar, StatusChip } from '../../components/ui/States';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { apiRequest, downloadProtectedFile } from '../../lib/api';
import { fetchCustomerOptions, formatCustomerLabel, mergeCustomerOptions, type CustomerOption } from '../../lib/customers';
import { formatBytes, formatCurrency, formatDate, humanizeStatus } from '../../lib/format';
import type { DocumentItem, EligibleProjectManager, MilestoneItem, PaginationMeta, ProjectItem, TaskItem, User } from '../../types';

function toDateInput(value?: string | null): string {
  return value ? String(value).slice(0, 10) : '';
}

function toIsoDate(value: string): string | null {
  return value ? `${value}T00:00:00Z` : null;
}

export function AdminProjectsPage() {
  const { can } = useAuth();
  const { showToast } = useToast();
  const canWrite = can('projects:write');
  const canReadUsers = can('users:read');

  const [projects, setProjects] = useState<ProjectItem[]>([]);
  const [meta, setMeta] = useState<PaginationMeta | null>(null);
  const [page, setPage] = useState(1);
  const [q, setQ] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [customerFilter, setCustomerFilter] = useState('');
  const [managerFilter, setManagerFilter] = useState('');
  const [includeDeleted, setIncludeDeleted] = useState(false);
  const [filterCustomers, setFilterCustomers] = useState<CustomerOption[]>([]);
  const [customers, setCustomers] = useState<CustomerOption[]>([]);
  const [eligibleManagers, setEligibleManagers] = useState<EligibleProjectManager[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState('');
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ title: '', description: '', customer_id: '', manager_id: '', budget_amount: 0, priority: 'medium', status: 'in_progress' });

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const p = new URLSearchParams({ page: String(page), page_size: '20' });
      if (statusFilter) p.set('status', statusFilter);
      if (customerFilter) p.set('customer_id', customerFilter);
      if (managerFilter) p.set('manager_id', managerFilter);
      if (q.trim()) p.set('q', q.trim());
      if (includeDeleted) p.set('include_deleted', 'true');
      const res = await apiRequest<{ items: ProjectItem[]; meta: PaginationMeta }>(`/api/v1/projects?${p}`);
      setProjects(res.items);
      setMeta(res.meta);
      setFilterCustomers((prev) => mergeCustomerOptions(prev, res.items));
    } catch (err: any) {
      setError(err.message || 'Failed to load projects.');
    } finally {
      setLoading(false);
    }
  }, [page, statusFilter, customerFilter, managerFilter, q, includeDeleted]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    void fetchCustomerOptions(canReadUsers).then((list) => {
      if (list.length > 0) setFilterCustomers((prev) => mergeCustomerOptions(list, prev.map((c) => ({ customer_id: c.id, customer_name: c.full_name, customer_email: c.email }))));
    });
  }, [canReadUsers]);

  useEffect(() => {
    if (!canWrite) return;
    apiRequest<{ items: EligibleProjectManager[] }>('/api/v1/projects/eligible-managers')
      .then((r) => setEligibleManagers(r.items))
      .catch(() => {});
  }, [canWrite]);

  const openCreate = async () => {
    try {
      const [cList, mRes] = await Promise.all([
        fetchCustomerOptions(canReadUsers),
        apiRequest<{ items: EligibleProjectManager[] }>('/api/v1/projects/eligible-managers').catch(() => ({ items: [] })),
      ]);
      setCustomers(mergeCustomerOptions(cList, projects));
      setEligibleManagers(mRes.items);
    } catch { /* ignore */ }
    setOpen(true);
  };

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/api/v1/projects', {
        method: 'POST',
        body: JSON.stringify({
          ...form,
          manager_id: form.manager_id || null,
          budget_amount: Number(form.budget_amount || 0),
        }),
      });
      showToast('Project created.', 'success');
      setOpen(false);
      setForm({ title: '', description: '', customer_id: '', manager_id: '', budget_amount: 0, priority: 'medium', status: 'in_progress' });
      void load();
    } catch (err: any) {
      showToast(err.message || 'Failed to create project.', 'error');
    }
  };

  const restoreProject = async (project: ProjectItem) => {
    setBusyId(project.id);
    try {
      await apiRequest(`/api/v1/projects/${project.id}/restore`, { method: 'POST' });
      showToast(`Project ${project.project_code} restored.`, 'success');
      void load();
    } catch (err: any) {
      showToast(err.message || 'Failed to restore project.', 'error');
    } finally {
      setBusyId('');
    }
  };

  return (
    <div>
      <SeoHead title="Projects" noIndex />
      <div className="page-title-row">
        <div>
          <h1>Projects</h1>
          <p className="text-muted mb-0">Manage project timelines, milestones, tasks, and documents.</p>
        </div>
        {canWrite && (
          <button type="button" className="btn btn-filled" onClick={openCreate}>
            <Icon name="add" size={18} />
            New Project
          </button>
        )}
      </div>

      <div className="toolbar" role="search" aria-label="Search and filter projects">
        <input
          type="search"
          className="input"
          aria-label="Search projects"
          placeholder="Search code, title, customer..."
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
            <option key={s} value={s}>{s.replace('_', ' ')}</option>
          ))}
        </select>
        <select
          className="select"
          aria-label="Filter projects by customer"
          value={customerFilter}
          onChange={(e) => { setCustomerFilter(e.target.value); setPage(1); }}
        >
          <option value="">All Customers</option>
          {filterCustomers.map((c) => (
            <option key={c.id} value={c.id}>{formatCustomerLabel(c)}</option>
          ))}
        </select>
        {canWrite && (
          <select
            className="select"
            aria-label="Filter projects by manager"
            value={managerFilter}
            onChange={(e) => { setManagerFilter(e.target.value); setPage(1); }}
          >
            <option value="">All Managers</option>
            <option value="unassigned">Unassigned</option>
            {eligibleManagers.map((m) => (
              <option key={m.id} value={m.id}>{m.full_name} ({m.role_name || humanizeStatus(m.role)})</option>
            ))}
          </select>
        )}
        <label className="flex items-center gap-2 text-sm" style={{ whiteSpace: 'nowrap', cursor: 'pointer' }}>
          <input
            type="checkbox"
            checked={includeDeleted}
            onChange={(e) => { setIncludeDeleted(e.target.checked); setPage(1); }}
          />
          Show deleted
        </label>
        {(q.trim() || statusFilter || customerFilter || managerFilter || includeDeleted) && (
          <button type="button" className="btn btn-text btn-sm" onClick={() => { setQ(''); setStatusFilter(''); setCustomerFilter(''); setManagerFilter(''); setIncludeDeleted(false); setPage(1); }}>
            <Icon name="close" size={16} />
            Clear
          </button>
        )}
      </div>

      {loading ? <LoadingState /> : error ? <ErrorState message={error} onRetry={load} /> : projects.length === 0 ? (
        <EmptyState
          icon="workspaces"
          title="No matching projects"
          description={includeDeleted || statusFilter || q ? 'Try adjusting your search or status filter.' : 'Projects are created automatically when a quotation advance clears, or manually above.'}
        />
      ) : (
        <>
          <div className="grid grid-2">
            {projects.map((p) => (
              p.is_deleted ? (
                <div key={p.id} className="card" style={{ opacity: 0.72 }}>
                  <div className="flex justify-between items-center gap-2 wrap mb-2">
                    <span className="chip">{p.project_code}</span>
                    <div className="flex gap-1 wrap">
                      <StatusChip status={p.status} />
                      <StatusChip status="deleted" />
                    </div>
                  </div>
                  <h3 style={{ fontSize: '1.15rem' }}>{p.title}</h3>
                  <p className="text-xs text-muted mb-2">
                    Manager: <strong>{p.manager_name || 'Unassigned'}</strong>
                  </p>
                  <p className="text-xs text-muted mb-3">
                    Deleted {formatDate(p.deleted_at)} by {p.deleted_by_email || 'staff'}
                    {p.delete_reason ? ` · ${p.delete_reason}` : ''}
                  </p>
                  <div className="flex gap-2 wrap">
                    <Link to={`/admin/projects/${p.id}`} className="btn btn-outlined btn-sm">
                      <Icon name="visibility" size={16} />
                      Inspect
                    </Link>
                    {canWrite && (
                      <button
                        type="button"
                        className="btn btn-tonal btn-sm"
                        disabled={busyId === p.id}
                        onClick={() => void restoreProject(p)}
                      >
                        <Icon name="restart_alt" size={16} />
                        Restore
                      </button>
                    )}
                  </div>
                </div>
              ) : (
                <Link key={p.id} to={`/admin/projects/${p.id}`} className="card card-hover">
                  <div className="flex justify-between items-center mb-2">
                    <span className="chip chip-primary">{p.project_code}</span>
                    <StatusChip status={p.status} />
                  </div>
                  <h3 style={{ fontSize: '1.15rem' }}>{p.title}</h3>
                  <p className="text-xs text-muted mb-2">
                    {p.customer_name} · Budget {formatCurrency(p.budget_amount, p.currency)} · Paid {formatCurrency(p.paid_amount, p.currency)}
                  </p>
                  <div className="flex items-center gap-1 text-xs text-muted mb-3">
                    <Icon name="person" size={14} />
                    <span>Manager: <strong>{p.manager_name || 'Unassigned'}</strong></span>
                  </div>
                  <div className="flex justify-between text-xs mb-1"><span>Progress</span><strong>{p.progress_percent}%</strong></div>
                  <div className="progress-track"><div className="progress-fill" style={{ width: `${p.progress_percent}%` }} /></div>
                </Link>
              )
            ))}
          </div>
          <PaginationBar meta={meta} onPageChange={setPage} />
        </>
      )}

      <Modal open={open} title="Create Project" onClose={() => setOpen(false)}>
        <form onSubmit={create}>
          <div className="field"><label>Customer *</label>
            <select className="select" required value={form.customer_id} onChange={(e) => setForm({ ...form, customer_id: e.target.value })}>
              <option value="">Select customer...</option>
              {(customers.length > 0 ? customers : filterCustomers).map((c) => <option key={c.id} value={c.id}>{formatCustomerLabel(c)}</option>)}
            </select>
            {customers.length === 0 && filterCustomers.length === 0 && (
              <span className="field-hint">No customer accounts found yet. Add a customer in Users &amp; Staff first.</span>
            )}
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
          <div className="field">
            <label htmlFor="create-proj-manager">Project Manager (optional)</label>
            <select
              id="create-proj-manager"
              className="select"
              value={form.manager_id}
              onChange={(e) => setForm({ ...form, manager_id: e.target.value })}
            >
              <option value="">Unassigned</option>
              {eligibleManagers.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.full_name} — {m.role_name || humanizeStatus(m.role)} ({m.email})
                </option>
              ))}
            </select>
            <span className="field-hint">Only active staff roles with project management access (projects:write) are eligible.</span>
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

type ConfirmDeleteState =
  | { kind: 'project'; id: string; label: string }
  | { kind: 'milestone'; id: string; label: string }
  | { kind: 'task'; id: string; label: string }
  | null;

export function AdminProjectDetailPage() {
  const { projectId } = useParams();
  const { can } = useAuth();
  const { showToast } = useToast();
  const canEditProject = can('projects:write');
  const canEditMilestones = can('milestones:write');
  const canEditTasks = can('tasks:write');

  const [project, setProject] = useState<ProjectItem | null>(null);
  const [staff, setStaff] = useState<User[]>([]);
  const [eligibleManagers, setEligibleManagers] = useState<EligibleProjectManager[]>([]);
  const [includeDeleted, setIncludeDeleted] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const [mForm, setMForm] = useState({ title: '', description: '', amount: 0, order: 1 });
  const [tForm, setTForm] = useState({ title: '', description: '', priority: 'medium', assignee_id: '', visible_to_customer: true });

  const [editProjectOpen, setEditProjectOpen] = useState(false);
  const [pForm, setPForm] = useState({ title: '', description: '', status: 'planning', priority: 'medium', manager_id: '', budget_amount: 0, target_end_date: '' });

  const [assignOpen, setAssignOpen] = useState(false);
  const [assignManagerId, setAssignManagerId] = useState('');
  const [assignError, setAssignError] = useState('');

  const [editingMilestone, setEditingMilestone] = useState<MilestoneItem | null>(null);
  const [editMForm, setEditMForm] = useState({ title: '', description: '', amount: 0, status: 'pending', order: 1, due_date: '' });

  const [editingTask, setEditingTask] = useState<TaskItem | null>(null);
  const [editTForm, setEditTForm] = useState({ title: '', description: '', priority: 'medium', status: 'todo', assignee_id: '', due_date: '', visible_to_customer: true });

  const [confirmDelete, setConfirmDelete] = useState<ConfirmDeleteState>(null);
  const [deleteReason, setDeleteReason] = useState('');
  const [deleteError, setDeleteError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const qs = includeDeleted ? '?include_deleted=true' : '';
      const res = await apiRequest<ProjectItem>(`/api/v1/projects/${projectId}${qs}`);
      setProject(res);
    } catch (err: any) {
      setError(err.message || 'Project not found.');
    } finally {
      setLoading(false);
    }
  }, [projectId, includeDeleted]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    apiRequest<{ items: User[] }>('/api/v1/users?type=staff&page_size=50').then((r) => setStaff(r.items)).catch(() => {});
    if (canEditProject) {
      apiRequest<{ items: EligibleProjectManager[] }>('/api/v1/projects/eligible-managers')
        .then((r) => setEligibleManagers(r.items))
        .catch(() => {});
    }
  }, [canEditProject]);

  if (loading) return <LoadingState />;
  if (error || !project) return <ErrorState message={error || 'Project not found.'} onRetry={load} />;

  const isDeleted = !!project.is_deleted;
  const currentManagerEligible = !project.manager_id || eligibleManagers.some((m) => m.id === project.manager_id);

  const openAssignModal = () => {
    setAssignError('');
    setAssignManagerId(project.manager_id || '');
    setAssignOpen(true);
  };

  const saveAssignment = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setAssignError('');
    try {
      await apiRequest(`/api/v1/projects/${project.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ manager_id: assignManagerId || null }),
      });
      showToast(assignManagerId ? 'Project manager assignment updated.' : 'Project unassigned.', 'success');
      setAssignOpen(false);
      void load();
    } catch (err: any) {
      const msg = err.message || 'Failed to update project assignment.';
      setAssignError(msg);
      showToast(msg, 'error');
    } finally {
      setBusy(false);
    }
  };

  const openEditProject = () => {
    setPForm({
      title: project.title,
      description: project.description || '',
      status: project.status,
      priority: project.priority,
      manager_id: project.manager_id || '',
      budget_amount: Number(project.budget_amount || 0),
      target_end_date: toDateInput(project.target_end_date),
    });
    setEditProjectOpen(true);
  };

  const saveProject = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const bodyPayload: Record<string, unknown> = {
        title: pForm.title.trim(),
        description: pForm.description.trim(),
        status: pForm.status,
        priority: pForm.priority,
        budget_amount: Number(pForm.budget_amount || 0),
        target_end_date: toIsoDate(pForm.target_end_date),
      };
      if ((pForm.manager_id || '') !== (project.manager_id || '')) {
        bodyPayload.manager_id = pForm.manager_id || null;
      }
      await apiRequest(`/api/v1/projects/${project.id}`, {
        method: 'PATCH',
        body: JSON.stringify(bodyPayload),
      });
      showToast('Project updated.', 'success');
      setEditProjectOpen(false);
      void load();
    } catch (err: any) {
      showToast(err.message || 'Failed to update project.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const updateProjectStatus = async (status: string) => {
    try {
      await apiRequest(`/api/v1/projects/${project.id}`, { method: 'PATCH', body: JSON.stringify({ status }) });
      showToast('Project status updated.', 'success');
      void load();
    } catch (err: any) {
      showToast(err.message || 'Failed to update project status.', 'error');
    }
  };

  const restoreProject = async () => {
    setBusy(true);
    try {
      await apiRequest(`/api/v1/projects/${project.id}/restore`, { method: 'POST' });
      showToast(`Project ${project.project_code} restored.`, 'success');
      void load();
    } catch (err: any) {
      showToast(err.message || 'Failed to restore project.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const addMilestone = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest(`/api/v1/projects/${project.id}/milestones`, {
        method: 'POST',
        body: JSON.stringify({ ...mForm, amount: Number(mForm.amount || 0), order: Number(mForm.order || 1) }),
      });
      setMForm({ title: '', description: '', amount: 0, order: (project.milestones?.length || 0) + 2 });
      showToast('Milestone added.', 'success');
      void load();
    } catch (err: any) {
      showToast(err.message || 'Failed to add milestone.', 'error');
    }
  };

  const setMilestoneStatus = async (id: string, status: string) => {
    try {
      await apiRequest(`/api/v1/milestones/${id}`, { method: 'PATCH', body: JSON.stringify({ status }) });
      showToast('Milestone status updated.', 'success');
      void load();
    } catch (err: any) {
      showToast(err.message || 'Failed to update milestone.', 'error');
    }
  };

  const openEditMilestone = (m: MilestoneItem) => {
    setEditingMilestone(m);
    setEditMForm({
      title: m.title,
      description: m.description || '',
      amount: Number(m.amount || 0),
      status: m.status,
      order: Number(m.order || 1),
      due_date: toDateInput(m.due_date),
    });
  };

  const saveMilestone = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingMilestone) return;
    setBusy(true);
    try {
      const payload: Record<string, unknown> = {
        title: editMForm.title.trim(),
        description: editMForm.description.trim(),
        status: editMForm.status,
        order: Number(editMForm.order || 1),
        due_date: toIsoDate(editMForm.due_date),
      };
      if (editingMilestone.payment_status !== 'paid') {
        payload.amount = Number(editMForm.amount || 0);
      }
      await apiRequest(`/api/v1/milestones/${editingMilestone.id}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
      showToast('Milestone updated.', 'success');
      setEditingMilestone(null);
      void load();
    } catch (err: any) {
      showToast(err.message || 'Failed to update milestone.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const restoreMilestone = async (id: string) => {
    try {
      await apiRequest(`/api/v1/milestones/${id}/restore`, { method: 'POST' });
      showToast('Milestone restored.', 'success');
      void load();
    } catch (err: any) {
      showToast(err.message || 'Failed to restore milestone.', 'error');
    }
  };

  const addTask = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest(`/api/v1/projects/${project.id}/tasks`, {
        method: 'POST',
        body: JSON.stringify({ ...tForm, assignee_id: tForm.assignee_id || null }),
      });
      setTForm({ title: '', description: '', priority: 'medium', assignee_id: '', visible_to_customer: true });
      showToast('Task assigned.', 'success');
      void load();
    } catch (err: any) {
      showToast(err.message || 'Failed to add task.', 'error');
    }
  };

  const setTaskStatus = async (id: string, status: string) => {
    try {
      await apiRequest(`/api/v1/tasks/${id}`, { method: 'PATCH', body: JSON.stringify({ status }) });
      showToast('Task status updated.', 'success');
      void load();
    } catch (err: any) {
      showToast(err.message || 'Failed to update task.', 'error');
    }
  };

  const openEditTask = (t: TaskItem) => {
    setEditingTask(t);
    setEditTForm({
      title: t.title,
      description: t.description || '',
      priority: t.priority,
      status: t.status,
      assignee_id: t.assignee_id || '',
      due_date: toDateInput(t.due_date),
      visible_to_customer: !!t.visible_to_customer,
    });
  };

  const saveTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingTask) return;
    setBusy(true);
    try {
      await apiRequest(`/api/v1/tasks/${editingTask.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          title: editTForm.title.trim(),
          description: editTForm.description.trim(),
          priority: editTForm.priority,
          status: editTForm.status,
          assignee_id: editTForm.assignee_id || '',
          due_date: toIsoDate(editTForm.due_date),
          visible_to_customer: editTForm.visible_to_customer,
        }),
      });
      showToast('Task updated.', 'success');
      setEditingTask(null);
      void load();
    } catch (err: any) {
      showToast(err.message || 'Failed to update task.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const restoreTask = async (id: string) => {
    try {
      await apiRequest(`/api/v1/tasks/${id}/restore`, { method: 'POST' });
      showToast('Task restored.', 'success');
      void load();
    } catch (err: any) {
      showToast(err.message || 'Failed to restore task.', 'error');
    }
  };

  const executeDelete = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!confirmDelete) return;
    setBusy(true);
    setDeleteError('');
    try {
      const qs = deleteReason.trim() ? `?reason=${encodeURIComponent(deleteReason.trim())}` : '';
      const pathMap = {
        project: `/api/v1/projects/${confirmDelete.id}${qs}`,
        milestone: `/api/v1/milestones/${confirmDelete.id}${qs}`,
        task: `/api/v1/tasks/${confirmDelete.id}${qs}`,
      };
      await apiRequest(pathMap[confirmDelete.kind], { method: 'DELETE' });
      showToast(`${confirmDelete.kind[0].toUpperCase()}${confirmDelete.kind.slice(1)} archived recoverably.`, 'success');
      setConfirmDelete(null);
      setDeleteReason('');
      void load();
    } catch (err: any) {
      setDeleteError(err.message || 'Delete blocked.');
      showToast(err.message || 'Delete blocked.', 'error');
    } finally {
      setBusy(false);
    }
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
    } catch (err: any) {
      showToast(err.message || 'Upload failed.', 'error');
    }
  };

  return (
    <div>
      <SeoHead title={project.project_code} noIndex />
      <Link to="/admin/projects" className="btn btn-text btn-sm mb-3"><Icon name="arrow_back" size={18} />All Projects</Link>

      {isDeleted && (
        <div className="card card-compact mb-4" style={{ background: 'var(--md-error-container)', color: 'var(--md-on-error-container)', padding: 14 }}>
          <div className="flex justify-between items-center wrap gap-3">
            <div>
              <div className="font-semibold text-sm">This project is archived (soft-deleted)</div>
              <div className="text-xs">
                Deleted {formatDate(project.deleted_at)} by {project.deleted_by_email || 'staff'}
                {project.delete_reason ? ` · Reason: ${project.delete_reason}` : ''}
              </div>
            </div>
            {canEditProject && (
              <button type="button" className="btn btn-tonal btn-sm" disabled={busy} onClick={() => void restoreProject()}>
                <Icon name="restart_alt" size={16} />
                Restore Project
              </button>
            )}
          </div>
        </div>
      )}

      <div className="card mb-6">
        <div className="flex justify-between items-start wrap gap-4">
          <div>
            <div className="flex items-center gap-2 wrap mb-2">
              <span className="chip chip-primary">{project.project_code}</span>
              <StatusChip status={project.status} />
              <StatusChip status={project.priority} />
              {isDeleted && <StatusChip status="deleted" />}
            </div>
            <h1 style={{ fontSize: '1.65rem' }}>{project.title}</h1>
            <p className="text-sm mb-2">{project.description || 'No description provided.'}</p>
            <div className="flex items-center gap-2 wrap text-xs text-muted">
              <span className="flex items-center gap-1">
                <Icon name="person" size={15} />
                <span>
                  Project Manager:{' '}
                  <strong style={{ color: 'var(--md-on-surface)' }}>
                    {project.manager_name || 'Unassigned'}
                  </strong>
                  {project.manager_email ? ` (${project.manager_email})` : ''}
                </span>
              </span>
              {project.manager_role && <span className="chip">{humanizeStatus(project.manager_role)}</span>}
              {project.manager_id && eligibleManagers.length > 0 && !currentManagerEligible && (
                <span className="chip chip-warning">Inactive / Ineligible</span>
              )}
              {project.target_end_date && (
                <span>· Target end: {formatDate(project.target_end_date)}</span>
              )}
            </div>
          </div>
          {canEditProject && !isDeleted && (
            <div className="flex gap-2 wrap items-center">
              <select
                className="select"
                aria-label="Project status"
                style={{ maxWidth: 165 }}
                value={project.status}
                onChange={(e) => void updateProjectStatus(e.target.value)}
              >
                {['planning', 'in_progress', 'on_hold', 'review', 'completed', 'cancelled'].map((s) => (
                  <option key={s} value={s}>{s.replace('_', ' ')}</option>
                ))}
              </select>
              <button type="button" className="btn btn-tonal btn-sm" onClick={openAssignModal}>
                <Icon name="person_add" size={16} />
                {project.manager_id ? 'Reassign' : 'Assign'}
              </button>
              <button type="button" className="btn btn-outlined btn-sm" onClick={openEditProject}>
                <Icon name="edit_note" size={16} />
                Edit
              </button>
              <button
                type="button"
                className="btn btn-danger btn-sm"
                onClick={() => { setDeleteError(''); setDeleteReason(''); setConfirmDelete({ kind: 'project', id: project.id, label: `${project.project_code} — ${project.title}` }); }}
              >
                <Icon name="delete" size={16} />
                Delete
              </button>
            </div>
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

      <div className="flex justify-end mb-3">
        <label className="flex items-center gap-2 text-sm" style={{ cursor: 'pointer' }}>
          <input type="checkbox" checked={includeDeleted} onChange={(e) => setIncludeDeleted(e.target.checked)} />
          Show deleted milestones &amp; tasks
        </label>
      </div>

      <div className="grid grid-2 mb-6" style={{ alignItems: 'start' }}>
        <div className="card">
          <h3>Milestones</h3>
          {(project.milestones || []).length === 0 && <p className="text-sm text-muted">No milestones yet.</p>}
          {(project.milestones || []).map((m) => (
            <div
              key={m.id}
              className="flex justify-between items-center gap-3 mb-3 wrap"
              style={{ borderBottom: '1px solid var(--md-outline-variant)', paddingBottom: 10, opacity: m.is_deleted ? 0.65 : 1 }}
            >
              <div>
                <div className="flex items-center gap-2 wrap">
                  <span className="font-semibold text-sm">{m.title}</span>
                  {m.payment_status === 'paid' && <StatusChip status="paid" />}
                  {m.is_deleted && <StatusChip status="deleted" />}
                </div>
                <div className="text-xs text-muted">
                  {m.amount > 0 ? formatCurrency(m.amount, project.currency) : 'Deliverable milestone'}
                  {m.due_date ? ` · Due ${formatDate(m.due_date)}` : ''}
                </div>
              </div>
              <div className="flex gap-2 items-center wrap">
                {canEditMilestones && !m.is_deleted && !isDeleted ? (
                  <>
                    <select className="select" aria-label={`Status for milestone ${m.title}`} style={{ maxWidth: 135, minHeight: 34 }} value={m.status} onChange={(e) => void setMilestoneStatus(m.id, e.target.value)}>
                      {['pending', 'in_progress', 'review', 'completed'].map((s) => <option key={s} value={s}>{s.replace('_', ' ')}</option>)}
                    </select>
                    <button type="button" className="icon-btn" aria-label={`Edit milestone ${m.title}`} onClick={() => openEditMilestone(m)}>
                      <Icon name="edit_note" size={18} />
                    </button>
                    {m.payment_status !== 'paid' && (
                      <button
                        type="button"
                        className="icon-btn"
                        aria-label={`Delete milestone ${m.title}`}
                        onClick={() => { setDeleteError(''); setDeleteReason(''); setConfirmDelete({ kind: 'milestone', id: m.id, label: m.title }); }}
                      >
                        <Icon name="delete" size={18} />
                      </button>
                    )}
                  </>
                ) : m.is_deleted && canEditMilestones && !isDeleted ? (
                  <button type="button" className="btn btn-tonal btn-sm" onClick={() => void restoreMilestone(m.id)}>
                    <Icon name="restart_alt" size={16} />
                    Restore
                  </button>
                ) : <StatusChip status={m.status} />}
              </div>
            </div>
          ))}
          {canEditMilestones && !isDeleted && (
            <form onSubmit={addMilestone} className="mt-4 flex-col gap-2">
              <input className="input" aria-label="New milestone title" placeholder="New milestone title..." required value={mForm.title} onChange={(e) => setMForm({ ...mForm, title: e.target.value })} />
              <div className="flex gap-2">
                <input className="input" aria-label="New milestone amount" type="number" min="0" placeholder="Amount (optional)" value={mForm.amount} onChange={(e) => setMForm({ ...mForm, amount: Number(e.target.value) })} />
                <button type="submit" className="btn btn-tonal">Add</button>
              </div>
            </form>
          )}
        </div>

        <div className="card">
          <h3>Tasks</h3>
          {(project.tasks || []).length === 0 && <p className="text-sm text-muted">No tasks yet.</p>}
          {(project.tasks || []).map((t) => (
            <div
              key={t.id}
              className="flex justify-between items-center gap-3 mb-3 wrap"
              style={{ borderBottom: '1px solid var(--md-outline-variant)', paddingBottom: 10, opacity: t.is_deleted ? 0.65 : 1 }}
            >
              <div>
                <div className="flex items-center gap-2 wrap">
                  <span className="font-semibold text-sm">{t.title}</span>
                  {t.is_deleted && <StatusChip status="deleted" />}
                </div>
                <div className="text-xs text-muted">
                  {t.assignee_name || 'Unassigned'} · {t.visible_to_customer ? 'Client visible' : 'Internal'}
                  {t.due_date ? ` · Due ${formatDate(t.due_date)}` : ''}
                </div>
              </div>
              <div className="flex gap-2 items-center wrap">
                {canEditTasks && !t.is_deleted && !isDeleted ? (
                  <>
                    <select className="select" aria-label={`Status for task ${t.title}`} style={{ maxWidth: 135, minHeight: 34 }} value={t.status} onChange={(e) => void setTaskStatus(t.id, e.target.value)}>
                      {['todo', 'in_progress', 'review', 'done'].map((s) => <option key={s} value={s}>{s.replace('_', ' ')}</option>)}
                    </select>
                    <button type="button" className="icon-btn" aria-label={`Edit task ${t.title}`} onClick={() => openEditTask(t)}>
                      <Icon name="edit_note" size={18} />
                    </button>
                    <button
                      type="button"
                      className="icon-btn"
                      aria-label={`Delete task ${t.title}`}
                      onClick={() => { setDeleteError(''); setDeleteReason(''); setConfirmDelete({ kind: 'task', id: t.id, label: t.title }); }}
                    >
                      <Icon name="delete" size={18} />
                    </button>
                  </>
                ) : t.is_deleted && canEditTasks && !isDeleted ? (
                  <button type="button" className="btn btn-tonal btn-sm" onClick={() => void restoreTask(t.id)}>
                    <Icon name="restart_alt" size={16} />
                    Restore
                  </button>
                ) : <StatusChip status={t.status} />}
              </div>
            </div>
          ))}
          {canEditTasks && !isDeleted && (
            <form onSubmit={addTask} className="mt-4 flex-col gap-2">
              <input className="input" aria-label="New task title" placeholder="New task title..." required value={tForm.title} onChange={(e) => setTForm({ ...tForm, title: e.target.value })} />
              <div className="flex gap-2 wrap">
                <select className="select" aria-label="Assign new task to staff" style={{ flex: 1 }} value={tForm.assignee_id} onChange={(e) => setTForm({ ...tForm, assignee_id: e.target.value })}>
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

      {(project.assignment_history || []).length > 0 && (
        <div className="card mt-6">
          <div className="flex items-center gap-2 mb-3">
            <Icon name="history" size={18} />
            <h3 className="mb-0">Assignment History</h3>
          </div>
          <div className="flex-col gap-2">
            {[...(project.assignment_history || [])].reverse().map((h, idx) => (
              <div
                key={idx}
                className="flex justify-between items-center wrap gap-2 text-sm"
                style={{ borderBottom: '1px solid var(--md-outline-variant)', paddingBottom: 8 }}
              >
                <span>
                  <strong>{h.from_manager_name || 'Unassigned'}</strong> → <strong>{h.to_manager_name || 'Unassigned'}</strong>
                  {h.to_manager_email ? ` (${h.to_manager_email})` : ''}
                </span>
                <span className="text-xs text-muted">
                  by {h.assigned_by_email || 'staff'} · {formatDate(h.assigned_at)}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Assign / Reassign Project Modal */}
      <Modal
        open={assignOpen}
        title={`${project.manager_id ? 'Reassign' : 'Assign'} ${project.project_code}`}
        onClose={() => { if (!busy) { setAssignOpen(false); setAssignError(''); } }}
      >
        <form onSubmit={saveAssignment}>
          {assignError && (
            <div className="card card-compact mb-3" style={{ background: 'var(--md-error-container)', color: 'var(--md-on-error-container)', padding: 12 }}>
              <span className="text-sm">{assignError}</span>
            </div>
          )}
          <div className="card card-tonal card-compact mb-3" style={{ padding: 12 }}>
            <div className="text-xs text-muted">Current Assignee</div>
            <div className="font-semibold text-sm">
              {project.manager_name ? `${project.manager_name}${project.manager_email ? ` (${project.manager_email})` : ''}` : 'Unassigned'}
            </div>
          </div>
          <div className="field">
            <label htmlFor="assign-proj-manager">Assign To</label>
            <select
              id="assign-proj-manager"
              className="select"
              value={assignManagerId}
              onChange={(e) => setAssignManagerId(e.target.value)}
            >
              <option value="">Unassigned</option>
              {project.manager_id && !currentManagerEligible && (
                <option value={project.manager_id}>
                  {project.manager_name || project.manager_id} (current — inactive / ineligible)
                </option>
              )}
              {eligibleManagers.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.full_name} — {m.role_name || humanizeStatus(m.role)} ({m.email})
                </option>
              ))}
            </select>
            <span className="field-hint">
              Only active staff with project management access (projects:write) can be assigned. Changes are recorded in assignment history and audit logs. No email notification is sent.
            </span>
          </div>
          <div className="flex gap-2 justify-end">
            <button type="button" className="btn btn-outlined" disabled={busy} onClick={() => { setAssignOpen(false); setAssignError(''); }}>Cancel</button>
            <button type="submit" className="btn btn-filled" disabled={busy}>
              <Icon name="save" size={16} />
              {busy ? 'Saving...' : 'Save Assignment'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Edit Project Modal */}
      <Modal open={editProjectOpen} title={`Edit ${project.project_code}`} onClose={() => { if (!busy) setEditProjectOpen(false); }}>
        <form onSubmit={saveProject}>
          <div className="field"><label>Title *</label><input className="input" required value={pForm.title} onChange={(e) => setPForm({ ...pForm, title: e.target.value })} /></div>
          <div className="field"><label>Description</label><textarea className="textarea" value={pForm.description} onChange={(e) => setPForm({ ...pForm, description: e.target.value })} /></div>
          <div className="field">
            <label htmlFor="edit-proj-manager">Project Manager</label>
            <select
              id="edit-proj-manager"
              className="select"
              value={pForm.manager_id}
              onChange={(e) => setPForm({ ...pForm, manager_id: e.target.value })}
            >
              <option value="">Unassigned</option>
              {project.manager_id && !currentManagerEligible && (
                <option value={project.manager_id}>
                  {project.manager_name || project.manager_id} (current — inactive / ineligible)
                </option>
              )}
              {eligibleManagers.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.full_name} — {m.role_name || humanizeStatus(m.role)} ({m.email})
                </option>
              ))}
            </select>
          </div>
          <div className="form-row">
            <div className="field">
              <label>Status</label>
              <select className="select" value={pForm.status} onChange={(e) => setPForm({ ...pForm, status: e.target.value })}>
                {['planning', 'in_progress', 'on_hold', 'review', 'completed', 'cancelled'].map((s) => <option key={s} value={s}>{s.replace('_', ' ')}</option>)}
              </select>
            </div>
            <div className="field">
              <label>Priority</label>
              <select className="select" value={pForm.priority} onChange={(e) => setPForm({ ...pForm, priority: e.target.value })}>
                {['low', 'medium', 'high', 'urgent'].map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
            </div>
          </div>
          <div className="form-row">
            <div className="field"><label>Budget ({project.currency})</label><input className="input" type="number" min="0" step="any" value={pForm.budget_amount} onChange={(e) => setPForm({ ...pForm, budget_amount: Number(e.target.value) })} /></div>
            <div className="field"><label>Target End Date</label><input className="input" type="date" value={pForm.target_end_date} onChange={(e) => setPForm({ ...pForm, target_end_date: e.target.value })} /></div>
          </div>
          <div className="flex gap-2 justify-end">
            <button type="button" className="btn btn-outlined" disabled={busy} onClick={() => setEditProjectOpen(false)}>Cancel</button>
            <button type="submit" className="btn btn-filled" disabled={busy}><Icon name="save" size={16} />{busy ? 'Saving...' : 'Save Changes'}</button>
          </div>
        </form>
      </Modal>

      {/* Edit Milestone Modal */}
      <Modal open={!!editingMilestone} title="Edit Milestone" onClose={() => { if (!busy) setEditingMilestone(null); }}>
        {editingMilestone && (
          <form onSubmit={saveMilestone}>
            <div className="field"><label>Title *</label><input className="input" required value={editMForm.title} onChange={(e) => setEditMForm({ ...editMForm, title: e.target.value })} /></div>
            <div className="field"><label>Description</label><textarea className="textarea" value={editMForm.description} onChange={(e) => setEditMForm({ ...editMForm, description: e.target.value })} /></div>
            <div className="form-row">
              <div className="field">
                <label>Amount ({project.currency})</label>
                <input
                  className="input"
                  type="number"
                  min="0"
                  step="any"
                  disabled={editingMilestone.payment_status === 'paid'}
                  value={editMForm.amount}
                  onChange={(e) => setEditMForm({ ...editMForm, amount: Number(e.target.value) })}
                />
                {editingMilestone.payment_status === 'paid' && <span className="text-xs text-muted">Amount locked on paid milestones.</span>}
              </div>
              <div className="field"><label>Order</label><input className="input" type="number" min="1" value={editMForm.order} onChange={(e) => setEditMForm({ ...editMForm, order: Number(e.target.value) })} /></div>
            </div>
            <div className="form-row">
              <div className="field">
                <label>Status</label>
                <select className="select" value={editMForm.status} onChange={(e) => setEditMForm({ ...editMForm, status: e.target.value })}>
                  {['pending', 'in_progress', 'review', 'completed'].map((s) => <option key={s} value={s}>{s.replace('_', ' ')}</option>)}
                </select>
              </div>
              <div className="field"><label>Due Date</label><input className="input" type="date" value={editMForm.due_date} onChange={(e) => setEditMForm({ ...editMForm, due_date: e.target.value })} /></div>
            </div>
            <div className="flex gap-2 justify-end">
              <button type="button" className="btn btn-outlined" disabled={busy} onClick={() => setEditingMilestone(null)}>Cancel</button>
              <button type="submit" className="btn btn-filled" disabled={busy}><Icon name="save" size={16} />{busy ? 'Saving...' : 'Save Milestone'}</button>
            </div>
          </form>
        )}
      </Modal>

      {/* Edit Task Modal */}
      <Modal open={!!editingTask} title="Edit Task" onClose={() => { if (!busy) setEditingTask(null); }}>
        {editingTask && (
          <form onSubmit={saveTask}>
            <div className="field"><label>Title *</label><input className="input" required value={editTForm.title} onChange={(e) => setEditTForm({ ...editTForm, title: e.target.value })} /></div>
            <div className="field"><label>Description</label><textarea className="textarea" value={editTForm.description} onChange={(e) => setEditTForm({ ...editTForm, description: e.target.value })} /></div>
            <div className="form-row">
              <div className="field">
                <label>Status</label>
                <select className="select" value={editTForm.status} onChange={(e) => setEditTForm({ ...editTForm, status: e.target.value })}>
                  {['todo', 'in_progress', 'review', 'done'].map((s) => <option key={s} value={s}>{s.replace('_', ' ')}</option>)}
                </select>
              </div>
              <div className="field">
                <label>Priority</label>
                <select className="select" value={editTForm.priority} onChange={(e) => setEditTForm({ ...editTForm, priority: e.target.value })}>
                  {['low', 'medium', 'high', 'urgent'].map((s) => <option key={s} value={s}>{s}</option>)}
                </select>
              </div>
            </div>
            <div className="form-row">
              <div className="field">
                <label>Assignee</label>
                <select className="select" value={editTForm.assignee_id} onChange={(e) => setEditTForm({ ...editTForm, assignee_id: e.target.value })}>
                  <option value="">Unassigned</option>
                  {staff.map((s) => <option key={s.id} value={s.id}>{s.full_name}</option>)}
                </select>
              </div>
              <div className="field"><label>Due Date</label><input className="input" type="date" value={editTForm.due_date} onChange={(e) => setEditTForm({ ...editTForm, due_date: e.target.value })} /></div>
            </div>
            <label className="flex items-center gap-2 mb-4 text-sm">
              <input type="checkbox" checked={editTForm.visible_to_customer} onChange={(e) => setEditTForm({ ...editTForm, visible_to_customer: e.target.checked })} />
              Visible in customer portal
            </label>
            <div className="flex gap-2 justify-end">
              <button type="button" className="btn btn-outlined" disabled={busy} onClick={() => setEditingTask(null)}>Cancel</button>
              <button type="submit" className="btn btn-filled" disabled={busy}><Icon name="save" size={16} />{busy ? 'Saving...' : 'Save Task'}</button>
            </div>
          </form>
        )}
      </Modal>

      {/* Shared Recoverable Delete Confirmation Modal */}
      <Modal
        open={!!confirmDelete}
        title={confirmDelete ? `Delete ${confirmDelete.kind[0].toUpperCase()}${confirmDelete.kind.slice(1)}` : ''}
        onClose={() => { if (!busy) setConfirmDelete(null); }}
      >
        {confirmDelete && (
          <form onSubmit={executeDelete}>
            {deleteError && (
              <div className="card card-compact mb-3" style={{ background: 'var(--md-error-container)', color: 'var(--md-on-error-container)', padding: 12 }}>
                <span className="text-sm">{deleteError}</span>
              </div>
            )}
            <p className="text-sm">
              Archive <strong>{confirmDelete.label}</strong>? Records are soft-deleted and remain recoverable with audit history.
              {confirmDelete.kind === 'project' && ' Deletion is blocked automatically if payments, invoices, or paid milestones are linked.'}
              {confirmDelete.kind === 'milestone' && ' Paid milestones or milestones with linked payments cannot be deleted.'}
            </p>
            <div className="field">
              <label>Reason (optional, saved in audit log)</label>
              <input className="input" value={deleteReason} onChange={(e) => setDeleteReason(e.target.value)} placeholder="Optional note..." />
            </div>
            <div className="flex gap-2 justify-end">
              <button type="button" className="btn btn-outlined" disabled={busy} onClick={() => setConfirmDelete(null)}>Cancel</button>
              <button type="submit" className="btn btn-danger" disabled={busy}>
                <Icon name="delete" size={16} />
                {busy ? 'Deleting...' : `Delete ${confirmDelete.kind[0].toUpperCase()}${confirmDelete.kind.slice(1)}`}
              </button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}

export function AdminTasksPage() {
  const { can } = useAuth();
  const { showToast } = useToast();
  const canWrite = can('tasks:write');

  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [staff, setStaff] = useState<User[]>([]);
  const [q, setQ] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [includeDeleted, setIncludeDeleted] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const [editingTask, setEditingTask] = useState<TaskItem | null>(null);
  const [editForm, setEditForm] = useState({ title: '', description: '', priority: 'medium', status: 'todo', assignee_id: '', due_date: '', visible_to_customer: true });
  const [deleteTarget, setDeleteTarget] = useState<TaskItem | null>(null);
  const [deleteReason, setDeleteReason] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const p = new URLSearchParams();
      if (statusFilter) p.set('status', statusFilter);
      if (q.trim()) p.set('q', q.trim());
      if (includeDeleted) p.set('include_deleted', 'true');
      const r = await apiRequest<{ items: TaskItem[] }>(`/api/v1/tasks${p.toString() ? `?${p}` : ''}`);
      setTasks(r.items);
    } catch (err: any) {
      setError(err.message || 'Failed to load tasks.');
    } finally {
      setLoading(false);
    }
  }, [statusFilter, q, includeDeleted]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    apiRequest<{ items: User[] }>('/api/v1/users?type=staff&page_size=50').then((r) => setStaff(r.items)).catch(() => {});
  }, []);

  const updateStatus = async (id: string, status: string) => {
    try {
      await apiRequest(`/api/v1/tasks/${id}`, { method: 'PATCH', body: JSON.stringify({ status }) });
      showToast('Task updated.', 'success');
      void load();
    } catch (err: any) {
      showToast(err.message || 'Failed to update task.', 'error');
    }
  };

  const openEdit = (t: TaskItem) => {
    setEditingTask(t);
    setEditForm({
      title: t.title,
      description: t.description || '',
      priority: t.priority,
      status: t.status,
      assignee_id: t.assignee_id || '',
      due_date: toDateInput(t.due_date),
      visible_to_customer: !!t.visible_to_customer,
    });
  };

  const saveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingTask) return;
    setBusy(true);
    try {
      await apiRequest(`/api/v1/tasks/${editingTask.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          title: editForm.title.trim(),
          description: editForm.description.trim(),
          priority: editForm.priority,
          status: editForm.status,
          assignee_id: editForm.assignee_id || '',
          due_date: toIsoDate(editForm.due_date),
          visible_to_customer: editForm.visible_to_customer,
        }),
      });
      showToast('Task updated.', 'success');
      setEditingTask(null);
      void load();
    } catch (err: any) {
      showToast(err.message || 'Failed to update task.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const confirmDelete = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!deleteTarget) return;
    setBusy(true);
    try {
      const qs = deleteReason.trim() ? `?reason=${encodeURIComponent(deleteReason.trim())}` : '';
      await apiRequest(`/api/v1/tasks/${deleteTarget.id}${qs}`, { method: 'DELETE' });
      showToast(`Task "${deleteTarget.title}" archived recoverably.`, 'success');
      setDeleteTarget(null);
      setDeleteReason('');
      void load();
    } catch (err: any) {
      showToast(err.message || 'Failed to delete task.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const restore = async (t: TaskItem) => {
    try {
      await apiRequest(`/api/v1/tasks/${t.id}/restore`, { method: 'POST' });
      showToast(`Task "${t.title}" restored.`, 'success');
      void load();
    } catch (err: any) {
      showToast(err.message || 'Failed to restore task.', 'error');
    }
  };

  return (
    <div>
      <SeoHead title="All Tasks" noIndex />
      <div className="page-title-row">
        <div>
          <h1>Tasks</h1>
          <p className="text-muted mb-0">Track engineering tasks across every active project.</p>
        </div>
      </div>

      <div className="toolbar">
        <input
          className="input"
          aria-label="Search tasks"
          placeholder="Search task, project code, assignee..."
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <select className="select" aria-label="Filter tasks by status" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
          <option value="">All Statuses</option>
          {['todo', 'in_progress', 'review', 'done'].map((s) => (
            <option key={s} value={s}>{s.replace('_', ' ')}</option>
          ))}
        </select>
        <label className="flex items-center gap-2 text-sm" style={{ whiteSpace: 'nowrap', cursor: 'pointer' }}>
          <input type="checkbox" checked={includeDeleted} onChange={(e) => setIncludeDeleted(e.target.checked)} />
          Show deleted
        </label>
      </div>

      {loading ? <LoadingState /> : error ? <ErrorState message={error} onRetry={load} /> : tasks.length === 0 ? (
        <EmptyState
          icon="task_alt"
          title="No matching tasks"
          description={includeDeleted || statusFilter || q ? 'Try adjusting your search or status filter.' : 'Create tasks from any Project workspace.'}
        />
      ) : (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Task</th>
                <th>Project</th>
                <th>Assignee</th>
                <th>Priority</th>
                <th>Status</th>
                {canWrite && <th>Actions</th>}
              </tr>
            </thead>
            <tbody>
              {tasks.map((t) => (
                <tr key={t.id} style={t.is_deleted ? { opacity: 0.65 } : undefined}>
                  <td>
                    <div className="flex items-center gap-2 wrap">
                      <span className="font-semibold">{t.title}</span>
                      {t.is_deleted && <StatusChip status="deleted" />}
                    </div>
                    {t.is_deleted && t.delete_reason && (
                      <div className="text-xs text-muted">Reason: {t.delete_reason}</div>
                    )}
                  </td>
                  <td><Link to={`/admin/projects/${t.project_id}`}>{t.project_code || 'Project'}</Link></td>
                  <td>{t.assignee_name || 'Unassigned'}</td>
                  <td><StatusChip status={t.priority} /></td>
                  <td>
                    {canWrite && !t.is_deleted ? (
                      <select className="select" aria-label={`Status for task ${t.title}`} style={{ minWidth: 136, maxWidth: 160, minHeight: 36, whiteSpace: 'nowrap' }} value={t.status} onChange={(e) => void updateStatus(t.id, e.target.value)}>
                        {['todo', 'in_progress', 'review', 'done'].map((s) => <option key={s} value={s}>{s.replace('_', ' ')}</option>)}
                      </select>
                    ) : <StatusChip status={t.status} />}
                  </td>
                  {canWrite && (
                    <td>
                      <div className="flex gap-2 wrap">
                        {t.is_deleted ? (
                          <button type="button" className="btn btn-tonal btn-sm" onClick={() => void restore(t)}>
                            <Icon name="restart_alt" size={16} />
                            Restore
                          </button>
                        ) : (
                          <>
                            <button type="button" className="btn btn-outlined btn-sm" onClick={() => openEdit(t)}>
                              <Icon name="edit_note" size={16} />
                              Edit
                            </button>
                            <button
                              type="button"
                              className="btn btn-danger btn-sm"
                              onClick={() => { setDeleteReason(''); setDeleteTarget(t); }}
                            >
                              <Icon name="delete" size={16} />
                              Delete
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Modal open={!!editingTask} title="Edit Task" onClose={() => { if (!busy) setEditingTask(null); }}>
        {editingTask && (
          <form onSubmit={saveEdit}>
            <div className="field"><label>Title *</label><input className="input" required value={editForm.title} onChange={(e) => setEditForm({ ...editForm, title: e.target.value })} /></div>
            <div className="field"><label>Description</label><textarea className="textarea" value={editForm.description} onChange={(e) => setEditForm({ ...editForm, description: e.target.value })} /></div>
            <div className="form-row">
              <div className="field">
                <label>Status</label>
                <select className="select" value={editForm.status} onChange={(e) => setEditForm({ ...editForm, status: e.target.value })}>
                  {['todo', 'in_progress', 'review', 'done'].map((s) => <option key={s} value={s}>{s.replace('_', ' ')}</option>)}
                </select>
              </div>
              <div className="field">
                <label>Priority</label>
                <select className="select" value={editForm.priority} onChange={(e) => setEditForm({ ...editForm, priority: e.target.value })}>
                  {['low', 'medium', 'high', 'urgent'].map((s) => <option key={s} value={s}>{s}</option>)}
                </select>
              </div>
            </div>
            <div className="form-row">
              <div className="field">
                <label>Assignee</label>
                <select className="select" value={editForm.assignee_id} onChange={(e) => setEditForm({ ...editForm, assignee_id: e.target.value })}>
                  <option value="">Unassigned</option>
                  {staff.map((s) => <option key={s.id} value={s.id}>{s.full_name}</option>)}
                </select>
              </div>
              <div className="field"><label>Due Date</label><input className="input" type="date" value={editForm.due_date} onChange={(e) => setEditForm({ ...editForm, due_date: e.target.value })} /></div>
            </div>
            <label className="flex items-center gap-2 mb-4 text-sm">
              <input type="checkbox" checked={editForm.visible_to_customer} onChange={(e) => setEditForm({ ...editForm, visible_to_customer: e.target.checked })} />
              Visible in customer portal
            </label>
            <div className="flex gap-2 justify-end">
              <button type="button" className="btn btn-outlined" disabled={busy} onClick={() => setEditingTask(null)}>Cancel</button>
              <button type="submit" className="btn btn-filled" disabled={busy}><Icon name="save" size={16} />{busy ? 'Saving...' : 'Save Task'}</button>
            </div>
          </form>
        )}
      </Modal>

      <Modal open={!!deleteTarget} title="Delete Task" onClose={() => { if (!busy) setDeleteTarget(null); }}>
        {deleteTarget && (
          <form onSubmit={confirmDelete}>
            <p className="text-sm">
              Archive task <strong>{deleteTarget.title}</strong>? It will be hidden from active views and excluded from progress calculations, while staying recoverable with audit history.
            </p>
            <div className="field">
              <label>Reason (optional, saved in audit log)</label>
              <input className="input" value={deleteReason} onChange={(e) => setDeleteReason(e.target.value)} placeholder="Optional note..." />
            </div>
            <div className="flex gap-2 justify-end">
              <button type="button" className="btn btn-outlined" disabled={busy} onClick={() => setDeleteTarget(null)}>Cancel</button>
              <button type="submit" className="btn btn-danger" disabled={busy}><Icon name="delete" size={16} />{busy ? 'Deleting...' : 'Delete Task'}</button>
            </div>
          </form>
        )}
      </Modal>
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
