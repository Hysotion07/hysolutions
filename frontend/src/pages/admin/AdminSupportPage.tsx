import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Icon } from '../../components/ui/Icon';
import { Modal } from '../../components/ui/Modal';
import { SeoHead } from '../../components/ui/SeoHead';
import { EmptyState, ErrorState, LoadingState, StatusChip } from '../../components/ui/States';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { apiRequest } from '../../lib/api';
import { formatDate, formatDateTime, humanizeStatus } from '../../lib/format';
import type { HistorySubject, TicketItem } from '../../types';

export function AdminSupportPage() {
  const { can } = useAuth();
  const { showToast } = useToast();
  const canWrite = can('tickets:write');

  const [tickets, setTickets] = useState<TicketItem[]>([]);
  const [customers, setCustomers] = useState<HistorySubject[]>([]);
  const [selectedId, setSelectedId] = useState<string>('');
  const [q, setQ] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [priorityFilter, setPriorityFilter] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [customerFilter, setCustomerFilter] = useState('');
  const [includeDeleted, setIncludeDeleted] = useState(false);
  const [reply, setReply] = useState('');
  const [isInternal, setIsInternal] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<TicketItem | null>(null);
  const [deleteReason, setDeleteReason] = useState('');

  const selected = tickets.find((t) => t.id === selectedId) || null;

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const p = new URLSearchParams({ page_size: '50' });
      if (statusFilter) p.set('status', statusFilter);
      if (priorityFilter) p.set('priority', priorityFilter);
      if (categoryFilter) p.set('category', categoryFilter);
      if (customerFilter) p.set('customer_id', customerFilter);
      if (q.trim()) p.set('q', q.trim());
      if (includeDeleted) p.set('include_deleted', 'true');
      const r = await apiRequest<{ items: TicketItem[] }>(`/api/v1/tickets?${p}`);
      setTickets(r.items);
    } catch (err: any) {
      setError(err.message || 'Failed to load tickets.');
    } finally {
      setLoading(false);
    }
  }, [statusFilter, priorityFilter, categoryFilter, customerFilter, q, includeDeleted]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    apiRequest<{ items: HistorySubject[] }>('/api/v1/history/subjects?type=customers&limit=100')
      .then((r) => setCustomers(r.items || []))
      .catch(() => {});
  }, []);

  const sendReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected || !reply.trim()) return;
    setBusy(true);
    try {
      const updated = await apiRequest<TicketItem>(`/api/v1/tickets/${selected.id}/reply`, {
        method: 'POST',
        body: JSON.stringify({ message: reply, is_internal: isInternal }),
      });
      setTickets((prev) => prev.map((t) => (t.id === updated.id ? updated : t)));
      setReply('');
      showToast(isInternal ? 'Internal note saved.' : 'Reply sent to customer.', 'success');
    } catch (err: any) {
      showToast(err.message || 'Failed to send reply.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const patchTicket = async (updates: { status?: string; priority?: string }, label: string) => {
    if (!selected) return;
    try {
      const updated = await apiRequest<TicketItem>(`/api/v1/tickets/${selected.id}`, {
        method: 'PATCH',
        body: JSON.stringify(updates),
      });
      setTickets((prev) => prev.map((t) => (t.id === updated.id ? updated : t)));
      showToast(`${label} updated.`, 'success');
    } catch (err: any) {
      showToast(err.message || `Failed to update ${label.toLowerCase()}.`, 'error');
    }
  };

  const confirmDelete = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!deleteTarget) return;
    setBusy(true);
    try {
      const qs = deleteReason.trim() ? `?reason=${encodeURIComponent(deleteReason.trim())}` : '';
      await apiRequest(`/api/v1/tickets/${deleteTarget.id}${qs}`, { method: 'DELETE' });
      showToast(`Ticket ${deleteTarget.ticket_number} archived recoverably.`, 'success');
      if (!includeDeleted && selectedId === deleteTarget.id) {
        setSelectedId('');
      }
      setDeleteTarget(null);
      setDeleteReason('');
      void load();
    } catch (err: any) {
      showToast(err.message || 'Failed to delete ticket.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const restoreTicket = async (ticket: TicketItem) => {
    setBusy(true);
    try {
      const updated = await apiRequest<TicketItem>(`/api/v1/tickets/${ticket.id}/restore`, { method: 'POST' });
      setTickets((prev) => prev.map((t) => (t.id === updated.id ? updated : t)));
      showToast(`Ticket ${ticket.ticket_number} restored.`, 'success');
    } catch (err: any) {
      showToast(err.message || 'Failed to restore ticket.', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <SeoHead title="Support Tickets" noIndex />
      <div className="page-title-row">
        <div>
          <h1>Support Tickets</h1>
          <p className="text-muted mb-0">Respond to customers, manage priorities, and archive tickets recoverably with full message history preserved.</p>
        </div>
      </div>

      <div className="toolbar" role="search" aria-label="Search and filter support tickets">
        <input
          type="search"
          className="input"
          aria-label="Search tickets"
          placeholder="Search ticket #, subject, customer..."
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <select className="select" aria-label="Filter tickets by status" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
          <option value="">All Statuses</option>
          {['open', 'in_progress', 'waiting_customer', 'resolved', 'closed'].map((s) => (
            <option key={s} value={s}>{humanizeStatus(s)}</option>
          ))}
        </select>
        <select className="select" aria-label="Filter tickets by priority" value={priorityFilter} onChange={(e) => setPriorityFilter(e.target.value)}>
          <option value="">All Priorities</option>
          {['low', 'medium', 'high', 'urgent'].map((p) => (
            <option key={p} value={p}>{humanizeStatus(p)}</option>
          ))}
        </select>
        <select className="select" aria-label="Filter tickets by category" value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)}>
          <option value="">All Categories</option>
          {['general', 'technical', 'billing', 'project', 'feature_request'].map((c) => (
            <option key={c} value={c}>{humanizeStatus(c)}</option>
          ))}
        </select>
        <select className="select" aria-label="Filter tickets by customer" value={customerFilter} onChange={(e) => setCustomerFilter(e.target.value)}>
          <option value="">All Customers</option>
          {customers.map((c) => (
            <option key={c.id} value={c.id}>{c.full_name} ({c.email})</option>
          ))}
        </select>
        <label className="flex items-center gap-2 text-sm" style={{ whiteSpace: 'nowrap', cursor: 'pointer' }}>
          <input type="checkbox" checked={includeDeleted} onChange={(e) => setIncludeDeleted(e.target.checked)} />
          Show deleted
        </label>
        {(q.trim() || statusFilter || priorityFilter || categoryFilter || customerFilter || includeDeleted) && (
          <button type="button" className="btn btn-text btn-sm" onClick={() => { setQ(''); setStatusFilter(''); setPriorityFilter(''); setCategoryFilter(''); setCustomerFilter(''); setIncludeDeleted(false); }}>
            <Icon name="close" size={16} />
            Clear
          </button>
        )}
      </div>

      {loading ? <LoadingState /> : error ? <ErrorState message={error} onRetry={load} /> : tickets.length === 0 ? (
        <EmptyState
          icon="support_agent"
          title="No matching support tickets"
          description={includeDeleted || statusFilter || priorityFilter || q ? 'Try adjusting your filters.' : 'Customer requests submitted from the portal appear here.'}
        />
      ) : (
        <div className="split-pane">
          <div className="flex-col gap-3">
            {tickets.map((t) => (
              <button
                key={t.id}
                type="button"
                className="card card-compact w-full"
                style={{
                  textAlign: 'left',
                  cursor: 'pointer',
                  opacity: t.is_deleted ? 0.68 : 1,
                  borderColor: selected?.id === t.id ? 'var(--md-primary)' : undefined,
                  background: selected?.id === t.id ? 'var(--md-surface-container-low)' : undefined,
                }}
                onClick={() => setSelectedId(t.id)}
              >
                <div className="flex justify-between items-center gap-2 wrap mb-1">
                  <span className="text-xs font-bold">{t.ticket_number}</span>
                  <div className="flex gap-1 wrap">
                    <StatusChip status={t.status} />
                    {t.is_deleted && <StatusChip status="deleted" />}
                  </div>
                </div>
                <div className="font-semibold text-sm">{t.subject}</div>
                <div className="text-xs text-muted mt-1">{t.customer_name} · {t.priority}</div>
              </button>
            ))}
          </div>

          <div className="card">
            {!selected ? (
              <p className="text-sm text-muted mb-0">Select a ticket to inspect the thread and reply.</p>
            ) : (
              <>
                {selected.is_deleted && (
                  <div className="card card-compact mb-4" style={{ background: 'var(--md-error-container)', color: 'var(--md-on-error-container)', padding: 12 }}>
                    <div className="flex justify-between items-center wrap gap-2">
                      <div>
                        <div className="font-semibold text-sm">Archived (Soft-Deleted)</div>
                        <div className="text-xs">
                          Deleted {formatDate(selected.deleted_at)} by {selected.deleted_by_email || 'staff'}
                          {selected.delete_reason ? ` · Reason: ${selected.delete_reason}` : ''}
                        </div>
                      </div>
                      {canWrite && (
                        <button type="button" className="btn btn-tonal btn-sm" disabled={busy} onClick={() => void restoreTicket(selected)}>
                          <Icon name="restart_alt" size={16} />
                          Restore Ticket
                        </button>
                      )}
                    </div>
                  </div>
                )}

                <div className="flex justify-between items-start wrap gap-2 mb-4" style={{ borderBottom: '1px solid var(--md-outline-variant)', paddingBottom: 12 }}>
                  <div>
                    <div className="text-xs text-muted">{selected.ticket_number} · {selected.customer_email}</div>
                    <h3 className="mb-1" style={{ fontSize: '1.15rem' }}>{selected.subject}</h3>
                    {selected.customer_id && (
                      <Link to={`/admin/history?type=customers&userId=${encodeURIComponent(selected.customer_id)}`} className="text-xs font-medium">
                        View customer history →
                      </Link>
                    )}
                  </div>
                  {canWrite && !selected.is_deleted && (
                    <div className="flex gap-2 wrap items-center">
                      <select
                        className="select"
                        aria-label="Ticket priority"
                        style={{ maxWidth: 120, minHeight: 36 }}
                        value={selected.priority}
                        onChange={(e) => void patchTicket({ priority: e.target.value }, 'Ticket priority')}
                      >
                        {['low', 'medium', 'high', 'urgent'].map((p) => <option key={p} value={p}>{p}</option>)}
                      </select>
                      <select
                        className="select"
                        aria-label="Ticket status"
                        style={{ maxWidth: 160, minHeight: 36 }}
                        value={selected.status}
                        onChange={(e) => void patchTicket({ status: e.target.value }, 'Ticket status')}
                      >
                        {['open', 'in_progress', 'waiting_customer', 'resolved', 'closed'].map((s) => (
                          <option key={s} value={s}>{s.replace('_', ' ')}</option>
                        ))}
                      </select>
                      <button
                        type="button"
                        className="btn btn-danger btn-sm"
                        onClick={() => { setDeleteReason(''); setDeleteTarget(selected); }}
                      >
                        <Icon name="delete" size={16} />
                        Delete
                      </button>
                    </div>
                  )}
                </div>

                <div className="flex-col gap-3 mb-4" style={{ maxHeight: 360, overflowY: 'auto' }}>
                  {selected.messages.map((m, idx) => (
                    <div
                      key={idx}
                      className="card card-compact"
                      style={{
                        padding: 12,
                        background: m.is_internal ? 'var(--md-warning-container)' : m.is_staff ? 'var(--md-primary-container)' : 'var(--md-surface-container-low)',
                        color: m.is_internal ? 'var(--md-on-warning-container)' : m.is_staff ? 'var(--md-on-primary-container)' : 'var(--md-on-surface)',
                      }}
                    >
                      <div className="flex justify-between wrap gap-2 text-xs mb-1">
                        <strong>{m.sender_name} {m.is_internal ? '(Internal Note)' : m.is_staff ? '(Staff)' : ''}</strong>
                        <span>{formatDateTime(m.created_at)}</span>
                      </div>
                      <div className="text-sm" style={{ whiteSpace: 'pre-line' }}>{m.message}</div>
                    </div>
                  ))}
                </div>

                {canWrite && !selected.is_deleted && (
                  <form onSubmit={sendReply}>
                    <textarea className="textarea mb-2" aria-label="Reply or internal note" required placeholder="Write a reply or internal note..." value={reply} onChange={(e) => setReply(e.target.value)} />
                    <div className="flex justify-between items-center wrap gap-2">
                      <label className="flex items-center gap-2 text-xs">
                        <input type="checkbox" checked={isInternal} onChange={(e) => setIsInternal(e.target.checked)} />
                        Internal staff note (hidden from customer)
                      </label>
                      <button type="submit" className="btn btn-filled btn-sm" disabled={busy}>
                        {isInternal ? 'Save Note' : 'Send Reply'}
                      </button>
                    </div>
                  </form>
                )}
              </>
            )}
          </div>
        </div>
      )}

      <Modal open={!!deleteTarget} title={`Delete ${deleteTarget?.ticket_number || ''}`} onClose={() => { if (!busy) setDeleteTarget(null); }}>
        {deleteTarget && (
          <form onSubmit={confirmDelete}>
            <p className="text-sm">
              Archive ticket <strong>{deleteTarget.ticket_number}</strong> ({deleteTarget.subject})? The complete conversation history (including internal notes) and audit log are retained recoverably. Customers will no longer see it while archived.
            </p>
            <div className="field">
              <label>Reason (optional, saved in audit log)</label>
              <input className="input" value={deleteReason} onChange={(e) => setDeleteReason(e.target.value)} placeholder="e.g., Duplicate ticket or spam" />
            </div>
            <div className="flex gap-2 justify-end">
              <button type="button" className="btn btn-outlined" disabled={busy} onClick={() => setDeleteTarget(null)}>Cancel</button>
              <button type="submit" className="btn btn-danger" disabled={busy}>
                <Icon name="delete" size={16} />
                {busy ? 'Deleting...' : 'Archive Ticket'}
              </button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
