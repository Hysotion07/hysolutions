import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Icon } from '../../components/ui/Icon';
import { SeoHead } from '../../components/ui/SeoHead';
import { EmptyState, ErrorState, LoadingState, StatusChip } from '../../components/ui/States';
import { useAuth } from '../../context/AuthContext';
import { apiRequest, downloadProtectedFile } from '../../lib/api';
import { formatBytes, formatCurrency, formatDate, formatDateTime, humanizeStatus } from '../../lib/format';
import type { HistorySubject, UserHistoryResponse } from '../../types';

const SECTION_LABELS: Record<string, string> = {
  quotations: 'Quotations',
  payments: 'Payments',
  invoices: 'Invoices',
  refunds: 'Refunds',
  projects: 'Projects',
  managed_projects: 'Managed Projects',
  assigned_tasks: 'Assigned Tasks',
  enquiries: 'Enquiries',
  tickets: 'Support Tickets',
  documents: 'Documents',
  audit_logs: 'Audit Logs',
};

const CUSTOMER_STATUS_OPTIONS = [
  'draft',
  'new',
  'sent',
  'approved',
  'advance_paid',
  'fully_paid',
  'pending',
  'paid',
  'failed',
  'partially_refunded',
  'refunded',
  'issued',
  'partially_paid',
  'planning',
  'in_progress',
  'review',
  'completed',
  'open',
  'waiting_customer',
  'resolved',
  'closed',
  'rejected',
  'cancelled',
  'expired',
  'superseded',
];

const STAFF_STATUS_OPTIONS = [
  'draft',
  'sent',
  'approved',
  'advance_paid',
  'fully_paid',
  'planning',
  'in_progress',
  'on_hold',
  'review',
  'todo',
  'done',
  'completed',
  'open',
  'waiting_customer',
  'resolved',
  'closed',
  'pending',
  'processed',
  'failed',
  'cancelled',
];

export function AdminHistoryPage() {
  const { user: currentUser, can } = useAuth();
  const [params, setParams] = useSearchParams();

  const initialUserId = params.get('userId') || '';
  const initialMode: 'customers' | 'staff' = params.get('type') === 'staff' ? 'staff' : 'customers';

  const canBrowseStaff = can('users:read') || can('audit:read');

  const [mode, setMode] = useState<'customers' | 'staff'>(initialMode === 'staff' && canBrowseStaff ? 'staff' : 'customers');
  const [subjectQuery, setSubjectQuery] = useState('');
  const [subjects, setSubjects] = useState<HistorySubject[]>([]);
  const [subjectsLoading, setSubjectsLoading] = useState(true);
  const [subjectsError, setSubjectsError] = useState('');
  const [serverCanBrowseStaff, setServerCanBrowseStaff] = useState(canBrowseStaff);

  const [selectedUserId, setSelectedUserId] = useState(initialUserId);
  const [history, setHistory] = useState<UserHistoryResponse | null>(null);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState('');
  const [activeTab, setActiveTab] = useState('');

  const [q, setQ] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [includeDeleted, setIncludeDeleted] = useState(true);

  const loadSubjects = useCallback(async () => {
    setSubjectsLoading(true);
    setSubjectsError('');
    try {
      const p = new URLSearchParams({ type: mode, limit: '100' });
      if (subjectQuery.trim()) p.set('q', subjectQuery.trim());
      const res = await apiRequest<{ items: HistorySubject[]; can_browse_staff?: boolean }>(`/api/v1/history/subjects?${p}`);
      setSubjects(res.items || []);
      if (typeof res.can_browse_staff === 'boolean') {
        setServerCanBrowseStaff(res.can_browse_staff);
      }
    } catch (err: any) {
      setSubjectsError(err.message || 'Unable to load accounts.');
      setSubjects([]);
    } finally {
      setSubjectsLoading(false);
    }
  }, [mode, subjectQuery]);

  useEffect(() => {
    void loadSubjects();
  }, [loadSubjects]);

  const loadHistory = useCallback(async () => {
    if (!selectedUserId) {
      setHistory(null);
      setHistoryError('');
      return;
    }
    setHistoryLoading(true);
    setHistoryError('');
    try {
      const p = new URLSearchParams({ include_deleted: includeDeleted ? 'true' : 'false', limit: '100' });
      if (q.trim()) p.set('q', q.trim());
      if (statusFilter) p.set('status', statusFilter);
      const res = await apiRequest<UserHistoryResponse>(`/api/v1/users/${encodeURIComponent(selectedUserId)}/history?${p}`);
      setHistory(res);
      setActiveTab((prev) => (prev && res.allowed_sections.includes(prev) ? prev : res.allowed_sections[0] || ''));
    } catch (err: any) {
      setHistoryError(err.message || 'Unable to load account history.');
      setHistory(null);
    } finally {
      setHistoryLoading(false);
    }
  }, [selectedUserId, q, statusFilter, includeDeleted]);

  useEffect(() => {
    void loadHistory();
  }, [loadHistory]);

  // Keep local state in sync when navigating from other pages via query params
  useEffect(() => {
    const uid = params.get('userId') || '';
    if (uid && uid !== selectedUserId) {
      setSelectedUserId(uid);
    }
  }, [params, selectedUserId]);

  const selectUser = (id: string) => {
    setSelectedUserId(id);
    setActiveTab('');
    const next = new URLSearchParams(params);
    if (id) next.set('userId', id);
    else next.delete('userId');
    setParams(next, { replace: true });
  };

  const switchMode = (nextMode: 'customers' | 'staff') => {
    setMode(nextMode);
    setSubjectQuery('');
    setStatusFilter('');
    setQ('');
    const next = new URLSearchParams(params);
    next.set('type', nextMode);
    next.delete('userId');
    setParams(next, { replace: true });
    setSelectedUserId('');
    setHistory(null);
  };

  const hasHistoryFilters = Boolean(q.trim() || statusFilter || !includeDeleted);
  const clearHistoryFilters = () => {
    setQ('');
    setStatusFilter('');
    setIncludeDeleted(true);
  };

  const summaryCards = useMemo(() => {
    if (!history) return [];
    const s = history.summary;
    const cards: Array<{ label: string; value: string; hint?: string }> = [];
    if (history.history_type === 'customer') {
      if (s.total_quotations != null) cards.push({ label: 'Quotations', value: String(s.total_quotations) });
      if (s.total_payments != null) {
        const parts: string[] = [];
        if ((s.paid_payments_count || 0) > 0) parts.push(`${s.paid_payments_count} paid`);
        if ((s.pending_payments_count || 0) > 0) parts.push(`${s.pending_payments_count} pending`);
        if ((s.failed_payments_count || 0) > 0) parts.push(`${s.failed_payments_count} failed`);
        cards.push({ label: 'Payments', value: String(s.total_payments), hint: parts.join(' · ') || undefined });
      }
      if (s.total_paid_amount != null) {
        cards.push({
          label: 'Total Paid',
          value: formatCurrency(s.total_paid_amount),
          hint: (s.total_refunded_amount || 0) > 0 ? `Refunded ${formatCurrency(s.total_refunded_amount || 0)}` : undefined,
        });
      }
      if (s.total_invoices != null) cards.push({ label: 'Invoices', value: String(s.total_invoices) });
      if (s.total_projects != null) cards.push({ label: 'Projects', value: String(s.total_projects) });
      if (s.total_enquiries != null) cards.push({ label: 'Enquiries', value: String(s.total_enquiries) });
      if (s.total_tickets != null) cards.push({ label: 'Tickets', value: String(s.total_tickets) });
      if (s.total_documents != null) cards.push({ label: 'Documents', value: String(s.total_documents) });
      if (s.audit_events_count != null) cards.push({ label: 'Audit Events', value: String(s.audit_events_count) });
    } else {
      if (s.audit_events_count != null) cards.push({ label: 'Audit Events', value: String(s.audit_events_count) });
      if (s.managed_projects_count != null) cards.push({ label: 'Managed Projects', value: String(s.managed_projects_count) });
      if (s.assigned_tasks_count != null) cards.push({ label: 'Assigned Tasks', value: String(s.assigned_tasks_count) });
      if (s.total_quotations != null) cards.push({ label: 'Quotations Handled', value: String(s.total_quotations) });
      if (s.total_enquiries != null) cards.push({ label: 'Assigned Enquiries', value: String(s.total_enquiries) });
      if (s.total_tickets != null) cards.push({ label: 'Assigned Tickets', value: String(s.total_tickets) });
      if (s.initiated_refunds_count != null) cards.push({ label: 'Initiated Refunds', value: String(s.initiated_refunds_count) });
      if (s.total_documents != null) cards.push({ label: 'Uploaded Docs', value: String(s.total_documents) });
    }
    return cards;
  }, [history]);

  const statusOptions = history?.history_type === 'staff' ? STAFF_STATUS_OPTIONS : CUSTOMER_STATUS_OPTIONS;

  const renderSection = () => {
    if (!history || !activeTab) return null;
    const sec = history.sections;

    if (activeTab === 'quotations') {
      const rows = sec.quotations || [];
      if (rows.length === 0) return <EmptyState icon="request_quote" title="No quotations found" description="No quotations match the current filters for this account." />;
      return (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Quote #</th>
                <th>{history.history_type === 'staff' ? 'Customer' : 'Title'}</th>
                <th>Total / Paid</th>
                <th>{history.history_type === 'staff' ? 'Staff Actions' : 'Linked Payments'}</th>
                <th>Status</th>
                <th>Created</th>
                <th>Inspect</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((qt) => {
                const counts = qt.linked_payment_counts || {};
                const countEntries = Object.entries(counts).filter(([, n]) => n > 0);
                return (
                  <tr key={qt.id} style={qt.is_deleted ? { opacity: 0.7 } : undefined}>
                    <td>
                      <div className="font-semibold">{qt.quote_number}</div>
                      {(qt.revision_number || 1) > 1 && <div className="text-xs text-muted">Rev {qt.revision_number}</div>}
                    </td>
                    <td>
                      <div>{history.history_type === 'staff' ? qt.customer_name : qt.title}</div>
                      <div className="text-xs text-muted">{history.history_type === 'staff' ? qt.title : qt.customer_email}</div>
                    </td>
                    <td>
                      <div className="font-semibold">{formatCurrency(qt.total_amount, qt.currency)}</div>
                      <div className="text-xs text-muted">Paid: {formatCurrency(qt.paid_amount, qt.currency)}</div>
                    </td>
                    <td>
                      {history.history_type === 'staff' ? (
                        <div className="flex gap-1 wrap">
                          {(qt.staff_actions || []).map((act) => (
                            <span key={act} className="chip">{humanizeStatus(act)}</span>
                          ))}
                        </div>
                      ) : countEntries.length > 0 ? (
                        <div className="flex gap-1 wrap">
                          {countEntries.map(([st, n]) => (
                            <Link
                              key={st}
                              to={`/admin/payments?quotation_id=${encodeURIComponent(qt.id)}&status=${encodeURIComponent(st)}`}
                              className="chip"
                              title="View these payments"
                            >
                              {n} {humanizeStatus(st)}
                            </Link>
                          ))}
                        </div>
                      ) : (
                        <span className="text-xs text-muted">None</span>
                      )}
                    </td>
                    <td>
                      <div className="flex gap-1 wrap">
                        <StatusChip status={qt.status} />
                        {qt.is_deleted && <StatusChip status="deleted" />}
                      </div>
                    </td>
                    <td className="text-xs">{formatDate(qt.created_at)}</td>
                    <td>
                      <Link to={`/admin/payments?quotation_id=${encodeURIComponent(qt.id)}`} className="btn btn-outlined btn-sm">
                        Payments
                      </Link>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      );
    }

    if (activeTab === 'payments') {
      const rows = sec.payments || [];
      if (rows.length === 0) return <EmptyState icon="payments" title="No payments found" description="No payment orders match the current filters." />;
      return (
        <div className="table-wrap">
          <table className="data-table">
            <thead><tr><th>Payment #</th><th>Order ID</th><th>Reference</th><th>Amount</th><th>Status</th><th>Date</th></tr></thead>
            <tbody>
              {rows.map((p) => (
                <tr key={p.id}>
                  <td className="font-semibold">{p.payment_number}</td>
                  <td>
                    <div className="text-xs">{p.cf_order_id_local}</div>
                    <div className="text-xs text-muted">{p.description}</div>
                  </td>
                  <td>
                    <div className="flex gap-1 wrap">
                      {p.quote_number && (
                        <Link to={`/admin/payments?quotation_id=${encodeURIComponent(p.quotation_id || '')}`} className="chip chip-primary">
                          {p.quote_number}
                        </Link>
                      )}
                      {p.project_code && <span className="chip">{p.project_code}</span>}
                      {!p.quote_number && !p.project_code && <span className="text-xs text-muted">—</span>}
                    </div>
                  </td>
                  <td>
                    <div className="font-semibold">{formatCurrency(p.amount, p.currency)}</div>
                    {p.refunded_amount > 0 && <div className="text-xs text-muted">Refunded: {formatCurrency(p.refunded_amount, p.currency)}</div>}
                  </td>
                  <td><StatusChip status={p.status} /></td>
                  <td className="text-xs">{formatDateTime(p.paid_at || p.created_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    }

    if (activeTab === 'invoices') {
      const rows = sec.invoices || [];
      if (rows.length === 0) return <EmptyState icon="receipt_long" title="No invoices found" description="No invoices match the current filters." />;
      return (
        <div className="table-wrap">
          <table className="data-table">
            <thead><tr><th>Invoice #</th><th>Project</th><th>Total</th><th>Paid</th><th>Status</th><th>Issued</th><th>PDF</th></tr></thead>
            <tbody>
              {rows.map((inv) => (
                <tr key={inv.id}>
                  <td className="font-semibold">{inv.invoice_number}</td>
                  <td>{inv.project_code || '—'}</td>
                  <td className="font-semibold">{formatCurrency(inv.total_amount, inv.currency)}</td>
                  <td>{formatCurrency(inv.amount_paid, inv.currency)}</td>
                  <td><StatusChip status={inv.status} /></td>
                  <td className="text-xs">{formatDate(inv.issue_date)}</td>
                  <td>
                    <button type="button" className="btn btn-outlined btn-sm" onClick={() => void downloadProtectedFile(`/api/v1/invoices/${inv.id}/pdf`, `${inv.invoice_number}.pdf`)}>
                      <Icon name="download" size={16} />
                      PDF
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    }

    if (activeTab === 'refunds') {
      const rows = sec.refunds || [];
      if (rows.length === 0) return <EmptyState icon="currency_exchange" title="No refunds found" description="No refunds match the current filters." />;
      return (
        <div className="table-wrap">
          <table className="data-table">
            <thead><tr><th>Refund ID</th><th>Payment #</th><th>Customer</th><th>Amount</th><th>Reason</th><th>Status</th><th>Date</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td className="font-semibold">{r.refund_id_local}</td>
                  <td>{r.payment_number}</td>
                  <td>{r.customer_name}</td>
                  <td className="font-semibold">{formatCurrency(r.amount, r.currency)}</td>
                  <td>{r.reason}</td>
                  <td><StatusChip status={r.status} /></td>
                  <td className="text-xs">{formatDateTime(r.created_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    }

    if (activeTab === 'projects' || activeTab === 'managed_projects') {
      const rows = (activeTab === 'managed_projects' ? sec.managed_projects : sec.projects) || [];
      if (rows.length === 0) return <EmptyState icon="workspaces" title="No projects found" description="No projects match the current filters." />;
      return (
        <div className="table-wrap">
          <table className="data-table">
            <thead><tr><th>Code</th><th>Title</th><th>Budget / Paid</th><th>Progress</th><th>Status</th><th>Action</th></tr></thead>
            <tbody>
              {rows.map((pr) => (
                <tr key={pr.id} style={pr.is_deleted ? { opacity: 0.7 } : undefined}>
                  <td className="font-semibold">{pr.project_code}</td>
                  <td>
                    <div>{pr.title}</div>
                    <div className="text-xs text-muted">{history.history_type === 'staff' ? pr.customer_name : (pr.manager_name || 'Unassigned')}</div>
                  </td>
                  <td className="text-xs">
                    {formatCurrency(pr.budget_amount, pr.currency)}
                    <br />
                    Paid: {formatCurrency(pr.paid_amount, pr.currency)}
                  </td>
                  <td>{pr.progress_percent}%</td>
                  <td>
                    <div className="flex gap-1 wrap">
                      <StatusChip status={pr.status} />
                      {pr.is_deleted && <StatusChip status="deleted" />}
                    </div>
                  </td>
                  <td>
                    <Link to={`/admin/projects/${pr.id}`} className="btn btn-outlined btn-sm">Open</Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    }

    if (activeTab === 'assigned_tasks') {
      const rows = sec.assigned_tasks || [];
      if (rows.length === 0) return <EmptyState icon="task_alt" title="No assigned tasks" description="No tasks match the current filters." />;
      return (
        <div className="table-wrap">
          <table className="data-table">
            <thead><tr><th>Task</th><th>Project</th><th>Priority</th><th>Status</th><th>Due</th></tr></thead>
            <tbody>
              {rows.map((tk) => (
                <tr key={tk.id} style={tk.is_deleted ? { opacity: 0.7 } : undefined}>
                  <td className="font-semibold">{tk.title}</td>
                  <td><Link to={`/admin/projects/${tk.project_id}`} className="chip">{tk.project_code || 'Project'}</Link></td>
                  <td><StatusChip status={tk.priority} /></td>
                  <td>
                    <div className="flex gap-1 wrap">
                      <StatusChip status={tk.status} />
                      {tk.is_deleted && <StatusChip status="deleted" />}
                    </div>
                  </td>
                  <td className="text-xs">{formatDate(tk.due_date)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    }

    if (activeTab === 'enquiries') {
      const rows = sec.enquiries || [];
      if (rows.length === 0) return <EmptyState icon="forum" title="No enquiries found" description="No enquiries match the current filters." />;
      return (
        <div className="table-wrap">
          <table className="data-table">
            <thead><tr><th>Ref</th><th>Subject</th><th>Service</th><th>Budget</th><th>Status</th><th>Date</th></tr></thead>
            <tbody>
              {rows.map((en) => (
                <tr key={en.id}>
                  <td className="font-semibold">{en.reference_no}</td>
                  <td>
                    <div>{en.subject}</div>
                    <div className="text-xs text-muted">{en.email}</div>
                  </td>
                  <td>{en.service_name || 'General'}</td>
                  <td>{en.budget_range || '—'}</td>
                  <td><StatusChip status={en.status} /></td>
                  <td className="text-xs">{formatDate(en.created_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    }

    if (activeTab === 'tickets') {
      const rows = sec.tickets || [];
      if (rows.length === 0) return <EmptyState icon="support_agent" title="No tickets found" description="No support tickets match the current filters." />;
      return (
        <div className="table-wrap">
          <table className="data-table">
            <thead><tr><th>Ticket #</th><th>Subject</th><th>Category</th><th>Priority</th><th>Status</th><th>Updated</th></tr></thead>
            <tbody>
              {rows.map((t) => (
                <tr key={t.id} style={t.is_deleted ? { opacity: 0.7 } : undefined}>
                  <td className="font-semibold">{t.ticket_number}</td>
                  <td>{t.subject}</td>
                  <td>{humanizeStatus(t.category)}</td>
                  <td><StatusChip status={t.priority} /></td>
                  <td>
                    <div className="flex gap-1 wrap">
                      <StatusChip status={t.status} />
                      {t.is_deleted && <StatusChip status="deleted" />}
                    </div>
                  </td>
                  <td className="text-xs">{formatDateTime(t.updated_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    }

    if (activeTab === 'documents') {
      const rows = sec.documents || [];
      if (rows.length === 0) return <EmptyState icon="folder_open" title="No documents found" description="No documents match the current filters." />;
      return (
        <div className="table-wrap">
          <table className="data-table">
            <thead><tr><th>Title</th><th>Category</th><th>Size</th><th>Uploaded</th><th>Action</th></tr></thead>
            <tbody>
              {rows.map((d) => (
                <tr key={d.id}>
                  <td className="font-semibold">{d.title}</td>
                  <td><span className="chip">{humanizeStatus(d.category || 'project_file')}</span></td>
                  <td>{formatBytes(d.size_bytes)}</td>
                  <td className="text-xs">{formatDate(d.created_at)}</td>
                  <td>
                    <button type="button" className="btn btn-outlined btn-sm" onClick={() => void downloadProtectedFile(`/api/v1/documents/${d.id}/download`, d.original_name)}>
                      <Icon name="download" size={16} />
                      Download
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    }

    if (activeTab === 'audit_logs') {
      const rows = sec.audit_logs || [];
      if (rows.length === 0) return <EmptyState icon="history" title="No audit events found" description="No audit entries match the current filters." />;
      return (
        <div className="table-wrap">
          <table className="data-table">
            <thead><tr><th>Timestamp</th><th>Action</th><th>Actor</th><th>Summary</th><th>IP</th></tr></thead>
            <tbody>
              {rows.map((l) => (
                <tr key={l.id}>
                  <td className="text-xs">{formatDateTime(l.created_at)}</td>
                  <td><span className="chip">{l.action}</span></td>
                  <td>
                    <div>{l.actor_email}</div>
                    <div className="text-xs text-muted">{humanizeStatus(l.actor_role)}</div>
                  </td>
                  <td>{l.summary}</td>
                  <td className="text-xs">{l.ip_address || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    }

    return null;
  };

  return (
    <div>
      <SeoHead title="Check History" noIndex />
      <div className="page-title-row">
        <div>
          <h1>Check History</h1>
          <p className="text-muted mb-0">Inspect full customer records (quotations, payments, invoices, projects, tickets) and staff activity within your permissions.</p>
        </div>
        {currentUser && (
          <button
            type="button"
            className="btn btn-tonal btn-sm"
            onClick={() => selectUser(currentUser.id)}
          >
            <Icon name="person" size={16} />
            My Activity
          </button>
        )}
      </div>

      <div className="tabs-bar" role="tablist" aria-label="History account type">
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'customers'}
          className={`tab-pill ${mode === 'customers' ? 'active' : ''}`}
          onClick={() => switchMode('customers')}
        >
          <Icon name="group" size={16} />
          Customers
        </button>
        {serverCanBrowseStaff && (
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'staff'}
            className={`tab-pill ${mode === 'staff' ? 'active' : ''}`}
            onClick={() => switchMode('staff')}
          >
            <Icon name="admin_panel_settings" size={16} />
            Staff
          </button>
        )}
      </div>

      <div className="toolbar" role="search" aria-label="Select account to inspect history">
        <input
          type="search"
          className="input"
          aria-label={`Search ${mode}`}
          placeholder={`Search ${mode} by name, email, company...`}
          value={subjectQuery}
          onChange={(e) => setSubjectQuery(e.target.value)}
        />
        <select
          className="select"
          aria-label={`Select ${mode === 'customers' ? 'customer' : 'staff member'}`}
          value={selectedUserId}
          onChange={(e) => selectUser(e.target.value)}
          disabled={subjectsLoading}
        >
          <option value="">
            {subjectsLoading
              ? `Loading ${mode}...`
              : `Select ${mode === 'customers' ? 'customer' : 'staff member'} (${subjects.length})...`}
          </option>
          {subjects.map((s) => (
            <option key={s.id} value={s.id}>
              {s.full_name} ({s.email}){s.is_staff ? ` — ${humanizeStatus(s.role)}` : ''}
            </option>
          ))}
        </select>
        {subjectQuery && (
          <button type="button" className="btn btn-text btn-sm" onClick={() => setSubjectQuery('')}>
            <Icon name="close" size={16} />
            Clear Search
          </button>
        )}
      </div>

      {subjectsError && <ErrorState message={subjectsError} onRetry={loadSubjects} />}

      {!selectedUserId ? (
        <EmptyState
          icon="history"
          title={`Select a ${mode === 'customers' ? 'customer' : 'staff account'}`}
          description="Pick an account above (or click History from Users, Quotations, Payments, Invoices, Enquiries, or Tickets) to view their linked records and timeline."
        />
      ) : historyLoading ? (
        <LoadingState label="Loading account history..." />
      ) : historyError ? (
        <ErrorState message={historyError} onRetry={loadHistory} />
      ) : history ? (
        <>
          <div className="card mb-5">
            <div className="flex justify-between items-start wrap gap-3">
              <div>
                <div className="flex items-center gap-2 wrap mb-1">
                  <h2 className="mb-0" style={{ fontSize: '1.3rem' }}>{history.user.full_name}</h2>
                  <span className="chip chip-primary">{humanizeStatus(history.user.role)}</span>
                  <StatusChip status={history.user.is_active ? 'active' : 'inactive'} />
                </div>
                <div className="text-sm text-muted">
                  {history.user.email}
                  {history.user.company_name ? ` · ${history.user.company_name}` : ''}
                  {history.user.phone ? ` · ${history.user.phone}` : ''}
                </div>
                <div className="text-xs text-muted mt-1">
                  Joined {formatDate(history.user.created_at)}
                  {history.user.last_login_at ? ` · Last login ${formatDateTime(history.user.last_login_at)}` : ''}
                </div>
              </div>
              <div className="flex gap-2 wrap">
                {history.history_type === 'customer' && can('payments:read') && (
                  <Link to={`/admin/payments?customer_id=${encodeURIComponent(history.user.id)}`} className="btn btn-outlined btn-sm">
                    <Icon name="payments" size={16} />
                    Payments View
                  </Link>
                )}
                {can('audit:read') && (
                  <Link to={`/admin/audit-logs?actor_id=${encodeURIComponent(history.user.id)}`} className="btn btn-outlined btn-sm">
                    <Icon name="history" size={16} />
                    Full Audit Logs
                  </Link>
                )}
              </div>
            </div>
          </div>

          {summaryCards.length > 0 && (
            <div className="grid grid-4 mb-5">
              {summaryCards.map((card) => (
                <div key={card.label} className="stat-card">
                  <div>
                    <div className="stat-label">{card.label}</div>
                    <div className="stat-value" style={{ fontSize: '1.35rem' }}>{card.value}</div>
                    {card.hint && <div className="text-xs text-muted mt-1">{card.hint}</div>}
                  </div>
                </div>
              ))}
            </div>
          )}

          <div className="toolbar" role="search" aria-label="Filter history records">
            <input
              type="search"
              className="input"
              aria-label="Filter history records"
              placeholder="Search quote #, payment #, title, action..."
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
            <select
              className="select"
              aria-label="Filter history by status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
            >
              <option value="">All Statuses</option>
              {statusOptions.map((st) => (
                <option key={st} value={st}>{humanizeStatus(st)}</option>
              ))}
            </select>
            <label className="flex items-center gap-2 text-sm" style={{ whiteSpace: 'nowrap', cursor: 'pointer' }}>
              <input type="checkbox" checked={includeDeleted} onChange={(e) => setIncludeDeleted(e.target.checked)} />
              Include deleted
            </label>
            <button type="button" className="btn btn-outlined btn-sm" onClick={() => void loadHistory()}>
              <Icon name="refresh" size={16} />
              Refresh
            </button>
            {hasHistoryFilters && (
              <button type="button" className="btn btn-text btn-sm" onClick={clearHistoryFilters}>
                <Icon name="close" size={16} />
                Clear
              </button>
            )}
          </div>

          {history.allowed_sections.length === 0 ? (
            <EmptyState
              icon="lock"
              title="No history sections available"
              description="Your current role does not have read permissions for any history modules on this account."
            />
          ) : (
            <>
              <div className="tabs-bar" role="tablist" aria-label="History record sections">
                {history.allowed_sections.map((key) => {
                  const count = ((history.sections as Record<string, unknown[] | undefined>)[key] || []).length;
                  return (
                    <button
                      key={key}
                      type="button"
                      role="tab"
                      aria-selected={activeTab === key}
                      className={`tab-pill ${activeTab === key ? 'active' : ''}`}
                      onClick={() => setActiveTab(key)}
                    >
                      {SECTION_LABELS[key] || humanizeStatus(key)} ({count})
                    </button>
                  );
                })}
              </div>
              {renderSection()}
            </>
          )}
        </>
      ) : null}
    </div>
  );
}
