import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Icon } from '../../components/ui/Icon';
import { Modal } from '../../components/ui/Modal';
import { PasswordInput } from '../../components/ui/PasswordInput';
import { SeoHead } from '../../components/ui/SeoHead';
import { EmptyState, ErrorState, LoadingState, PaginationBar, StatusChip } from '../../components/ui/States';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { apiRequest } from '../../lib/api';
import { formatDate, humanizeStatus } from '../../lib/format';
import type { PaginationMeta, PermissionItem, RoleDefinition, User } from '../../types';

export function AdminUsersPage() {
  const { user: currentUser, can } = useAuth();
  const { showToast } = useToast();
  const [users, setUsers] = useState<User[]>([]);
  const [roles, setRoles] = useState<RoleDefinition[]>([]);
  const [meta, setMeta] = useState<PaginationMeta | null>(null);
  const [page, setPage] = useState(1);
  const [q, setQ] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<User | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<User | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [form, setForm] = useState({ full_name: '', email: '', password: '', role: 'customer', phone: '', company_name: '', is_active: true });

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams({ page: String(page), page_size: '20' });
      if (q) params.set('q', q);
      if (typeFilter) params.set('type', typeFilter);
      const res = await apiRequest<{ items: User[]; meta: PaginationMeta }>(`/api/v1/users?${params}`);
      setUsers(res.items);
      setMeta(res.meta);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [page, q, typeFilter]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    apiRequest<{ items: RoleDefinition[] }>('/api/v1/roles').then((r) => setRoles(r.items)).catch(() => {});
  }, []);

  const openCreate = () => {
    setEditing(null);
    setForm({ full_name: '', email: '', password: '', role: 'project_manager', phone: '', company_name: '', is_active: true });
    setModalOpen(true);
  };

  const openEdit = (u: User) => {
    setEditing(u);
    setForm({ full_name: u.full_name, email: u.email, password: '', role: u.role, phone: u.phone || '', company_name: u.company_name || '', is_active: u.is_active });
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      if (editing) {
        await apiRequest(`/api/v1/users/${editing.id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            full_name: form.full_name,
            role: form.role,
            phone: form.phone,
            company_name: form.company_name,
            is_active: form.is_active,
          }),
        });
        showToast('User updated.', 'success');
      } else {
        await apiRequest('/api/v1/users', { method: 'POST', body: JSON.stringify(form) });
        showToast('User created.', 'success');
      }
      setModalOpen(false);
      void load();
    } catch (err: any) {
      showToast(err.message, 'error');
    }
  };

  const canDeleteUser = (u: User) => {
    if (!can('users:write')) return false;
    if (u.id === currentUser?.id) return false;
    if (u.role === 'super_admin' && currentUser?.role !== 'super_admin') return false;
    return true;
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await apiRequest(`/api/v1/users/${deleteTarget.id}`, { method: 'DELETE' });
      showToast(`Deleted user ${deleteTarget.email}.`, 'success');
      setDeleteTarget(null);
      if (users.length === 1 && page > 1) {
        setPage((prev) => prev - 1);
      } else {
        void load();
      }
    } catch (err: any) {
      showToast(err.message, 'error');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div>
      <SeoHead title="Users & Staff" noIndex />
      <div className="page-title-row">
        <div>
          <h1>Users &amp; Staff</h1>
          <p className="text-muted mb-0">Manage staff roles, customer accounts, and account status.</p>
        </div>
        {can('users:write') && (
          <button type="button" className="btn btn-filled" onClick={openCreate}>
            <Icon name="person_add" size={18} />
            Add User / Staff
          </button>
        )}
      </div>

      <div className="toolbar">
        <input className="input" placeholder="Search name, email, company..." value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
        <select className="select" value={typeFilter} onChange={(e) => { setTypeFilter(e.target.value); setPage(1); }}>
          <option value="">All Accounts</option>
          <option value="staff">Staff Only</option>
          <option value="customers">Customers Only</option>
        </select>
      </div>

      {loading ? <LoadingState /> : error ? <ErrorState message={error} onRetry={load} /> : users.length === 0 ? (
        <EmptyState icon="group" title="No matching users" description="Adjust your search filter or add a new account." />
      ) : (
        <>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Email</th>
                  <th>Role</th>
                  <th>Status</th>
                  <th>Joined</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {users.map((u) => (
                  <tr key={u.id}>
                    <td>
                      <div className="font-semibold">{u.full_name}</div>
                      {u.company_name && <div className="text-xs text-muted">{u.company_name}</div>}
                    </td>
                    <td>{u.email}</td>
                    <td><span className="chip chip-primary">{humanizeStatus(u.role)}</span></td>
                    <td>
                      <div className="flex items-center gap-1 wrap">
                        <StatusChip status={u.is_active ? 'active' : 'inactive'} />
                        {u.deletion_requested_at && (
                          <span className="chip chip-warning" title={`Deletion requested on ${formatDate(u.deletion_requested_at)}`}>
                            Deletion Requested
                          </span>
                        )}
                      </div>
                    </td>
                    <td>{formatDate(u.created_at)}</td>
                    <td>
                      <div className="flex gap-2 wrap">
                        <Link
                          to={`/admin/history?type=${u.is_staff ? 'staff' : 'customers'}&userId=${encodeURIComponent(u.id)}`}
                          className="btn btn-tonal btn-sm"
                          title={`Check history for ${u.full_name}`}
                        >
                          <Icon name="history" size={16} />
                          History
                        </Link>
                        {can('users:write') && (
                          <>
                            <button type="button" className="btn btn-outlined btn-sm" onClick={() => openEdit(u)}>Edit</button>
                            <button
                              type="button"
                              className="btn btn-danger btn-sm"
                              disabled={!canDeleteUser(u)}
                              title={
                                u.id === currentUser?.id
                                  ? 'You cannot delete your own account'
                                  : u.role === 'super_admin' && currentUser?.role !== 'super_admin'
                                    ? 'Only Super Admin can delete a Super Admin account'
                                    : `Delete ${u.email}`
                              }
                              onClick={() => setDeleteTarget(u)}
                            >
                              Delete
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <PaginationBar meta={meta} onPageChange={setPage} />
        </>
      )}

      <Modal open={modalOpen} title={editing ? 'Edit User' : 'Create User / Staff'} onClose={() => setModalOpen(false)}>
        <form onSubmit={handleSave}>
          <div className="form-row">
            <div className="field">
              <label>Full Name *</label>
              <input className="input" required value={form.full_name} onChange={(e) => setForm({ ...form, full_name: e.target.value })} />
            </div>
            <div className="field">
              <label>Email *</label>
              <input type="email" className="input" required disabled={!!editing} value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
            </div>
          </div>
          {!editing && (
            <div className="field">
              <label htmlFor="admin-user-pw">Temporary Password *</label>
              <PasswordInput
                id="admin-user-pw"
                autoComplete="new-password"
                required
                minLength={8}
                showStrength
                value={form.password}
                onChange={(val) => setForm({ ...form, password: val })}
              />
              <span className="field-hint">Minimum 8 characters with at least one letter and one number.</span>
            </div>
          )}
          <div className="form-row">
            <div className="field">
              <label>Role *</label>
              <select className="select" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })}>
                {(roles.length ? roles : [
                  { slug: 'customer', name: 'Customer' },
                  { slug: 'support_staff', name: 'Support Staff' },
                  { slug: 'project_manager', name: 'Project Manager' },
                  { slug: 'finance_admin', name: 'Finance Admin' },
                  { slug: 'manager', name: 'Manager' },
                  { slug: 'super_admin', name: 'Super Admin' },
                ]).map((r) => (
                  <option key={r.slug} value={r.slug}>{r.name}</option>
                ))}
              </select>
            </div>
            <div className="field">
              <label>Phone</label>
              <input className="input" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
            </div>
          </div>
          <div className="field">
            <label>Company</label>
            <input className="input" value={form.company_name} onChange={(e) => setForm({ ...form, company_name: e.target.value })} />
          </div>
          <label className="flex items-center gap-2 mb-4 text-sm">
            <input type="checkbox" checked={form.is_active} onChange={(e) => setForm({ ...form, is_active: e.target.checked })} />
            Account active (unchecking revokes active sessions)
          </label>
          <div className="flex gap-2 justify-end">
            <button type="button" className="btn btn-outlined" onClick={() => setModalOpen(false)}>Cancel</button>
            <button type="submit" className="btn btn-filled">Save User</button>
          </div>
        </form>
      </Modal>

      <Modal
        open={!!deleteTarget}
        title="Delete User Account"
        onClose={() => { if (!deleting) setDeleteTarget(null); }}
      >
        {deleteTarget && (
          <div>
            <div className="alert-banner error mb-4">
              <Icon name="warning" />
              <span>
                Permanently delete <strong>{deleteTarget.full_name}</strong> ({deleteTarget.email})?
              </span>
            </div>
            <p className="text-sm text-muted">
              This removes the user account, revokes all active sessions, invalidates pending reset/verification links,
              and cancels pending follow-up emails. Existing invoices, payments, projects, and audit logs are retained.
            </p>
            {deleteTarget.deletion_requested_at && (
              <p className="text-sm text-muted">
                Note: This user submitted an account deletion request on <strong>{formatDate(deleteTarget.deletion_requested_at)}</strong>.
                It will be marked as completed.
              </p>
            )}
            <div className="flex gap-2 justify-end mt-4">
              <button type="button" className="btn btn-outlined" disabled={deleting} onClick={() => setDeleteTarget(null)}>
                Cancel
              </button>
              <button type="button" className="btn btn-danger" disabled={deleting} onClick={() => void handleDelete()}>
                {deleting ? 'Deleting...' : 'Delete User'}
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}

export function AdminRolesPage() {
  const { can } = useAuth();
  const { showToast } = useToast();
  const [roles, setRoles] = useState<RoleDefinition[]>([]);
  const [perms, setPerms] = useState<PermissionItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<RoleDefinition | null>(null);
  const [form, setForm] = useState({ name: '', slug: '', description: '', is_staff: true, permissions: [] as string[] });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [r, p] = await Promise.all([
        apiRequest<{ items: RoleDefinition[] }>('/api/v1/roles'),
        apiRequest<{ items: PermissionItem[] }>('/api/v1/permissions'),
      ]);
      setRoles(r.items);
      setPerms(p.items);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const togglePerm = (key: string) => {
    setForm((prev) => ({
      ...prev,
      permissions: prev.permissions.includes(key)
        ? prev.permissions.filter((p) => p !== key)
        : [...prev.permissions, key],
    }));
  };

  const openEdit = (r: RoleDefinition) => {
    setEditing(r);
    setForm({ name: r.name, slug: r.slug, description: r.description, is_staff: r.is_staff, permissions: [...r.permissions] });
    setModalOpen(true);
  };

  const openCreate = () => {
    setEditing(null);
    setForm({ name: '', slug: '', description: '', is_staff: true, permissions: ['dashboard:read'] });
    setModalOpen(true);
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      if (editing) {
        await apiRequest(`/api/v1/roles/${editing.id}`, { method: 'PATCH', body: JSON.stringify(form) });
        showToast('Role permissions updated.', 'success');
      } else {
        await apiRequest('/api/v1/roles', { method: 'POST', body: JSON.stringify(form) });
        showToast('Custom role created.', 'success');
      }
      setModalOpen(false);
      void load();
    } catch (err: any) {
      showToast(err.message, 'error');
    }
  };

  const grouped = perms.reduce<Record<string, PermissionItem[]>>((acc, item) => {
    acc[item.module] = acc[item.module] || [];
    acc[item.module].push(item);
    return acc;
  }, {});

  return (
    <div>
      <SeoHead title="Roles & Permissions" noIndex />
      <div className="page-title-row">
        <div>
          <h1>Roles &amp; Permissions</h1>
          <p className="text-muted mb-0">Backend-enforced RBAC matrix governing every admin endpoint.</p>
        </div>
        {can('roles:write') && (
          <button type="button" className="btn btn-filled" onClick={openCreate}>
            <Icon name="add_moderator" size={18} />
            Create Custom Role
          </button>
        )}
      </div>

      {loading ? <LoadingState /> : error ? <ErrorState message={error} onRetry={load} /> : (
        <div className="grid grid-2">
          {roles.map((r) => (
            <div key={r.id} className="card">
              <div className="flex items-center justify-between mb-2">
                <div className="flex items-center gap-2">
                  <h3 className="mb-0" style={{ fontSize: '1.15rem' }}>{r.name}</h3>
                  {r.is_system && <span className="chip">System</span>}
                </div>
                {can('roles:write') && (
                  <button type="button" className="btn btn-outlined btn-sm" onClick={() => openEdit(r)}>Configure</button>
                )}
              </div>
              <p className="text-sm">{r.description}</p>
              <div className="flex wrap gap-1">
                {r.permissions.includes('*') ? (
                  <span className="chip chip-primary">Full Wildcard Access (*)</span>
                ) : r.permissions.length === 0 ? (
                  <span className="text-xs text-muted">Customer-isolated scope only</span>
                ) : (
                  r.permissions.slice(0, 10).map((p) => <span key={p} className="chip">{p}</span>)
                )}
                {r.permissions.length > 10 && <span className="chip">+{r.permissions.length - 10} more</span>}
              </div>
            </div>
          ))}
        </div>
      )}

      <Modal open={modalOpen} title={editing ? `Configure ${editing.name}` : 'Create Custom Role'} onClose={() => setModalOpen(false)} wide>
        <form onSubmit={save}>
          <div className="form-row">
            <div className="field">
              <label>Role Name *</label>
              <input className="input" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            </div>
            <div className="field">
              <label>Slug</label>
              <input className="input" disabled={!!editing} placeholder="auto-generated" value={form.slug} onChange={(e) => setForm({ ...form, slug: e.target.value })} />
            </div>
          </div>
          <div className="field">
            <label>Description</label>
            <input className="input" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
          </div>
          {!form.permissions.includes('*') && (
            <div className="grid grid-2 mb-4" style={{ gap: 12 }}>
              {Object.entries(grouped).map(([mod, list]) => (
                <div key={mod} className="card card-tonal card-compact" style={{ padding: 12 }}>
                  <div className="font-semibold text-sm mb-2">{mod}</div>
                  {list.map((p) => (
                    <label key={p.key} className="flex items-center gap-2 text-xs mb-1">
                      <input type="checkbox" checked={form.permissions.includes(p.key)} onChange={() => togglePerm(p.key)} />
                      <span>{p.label}</span>
                    </label>
                  ))}
                </div>
              ))}
            </div>
          )}
          <div className="flex gap-2 justify-end">
            <button type="button" className="btn btn-outlined" onClick={() => setModalOpen(false)}>Cancel</button>
            <button type="submit" className="btn btn-filled">Save Role</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
