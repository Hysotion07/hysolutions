import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Icon } from '../../components/ui/Icon';
import { Modal } from '../../components/ui/Modal';
import { SeoHead } from '../../components/ui/SeoHead';
import { EmptyState, ErrorState, LoadingState, PaginationBar, StatusChip } from '../../components/ui/States';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { apiRequest } from '../../lib/api';
import { formatCurrency, formatDate } from '../../lib/format';
import type { EnquiryItem, HistorySubject, LineItem, PaginationMeta, QuotationItem, User } from '../../types';

export function AdminEnquiriesPage() {
  const { can } = useAuth();
  const { showToast } = useToast();
  const [items, setItems] = useState<EnquiryItem[]>([]);
  const [customers, setCustomers] = useState<HistorySubject[]>([]);
  const [meta, setMeta] = useState<PaginationMeta | null>(null);
  const [page, setPage] = useState(1);
  const [statusFilter, setStatusFilter] = useState('');
  const [customerFilter, setCustomerFilter] = useState('');
  const [q, setQ] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState<EnquiryItem | null>(null);
  const [notes, setNotes] = useState('');
  const [nextStatus, setNextStatus] = useState('in_review');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const p = new URLSearchParams({ page: String(page), page_size: '20' });
      if (statusFilter) p.set('status', statusFilter);
      if (customerFilter) p.set('customer_id', customerFilter);
      if (q) p.set('q', q);
      const res = await apiRequest<{ items: EnquiryItem[]; meta: PaginationMeta }>(`/api/v1/enquiries?${p}`);
      setItems(res.items);
      setMeta(res.meta);
    } catch (err: any) { setError(err.message); }
    finally { setLoading(false); }
  }, [page, statusFilter, customerFilter, q]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    apiRequest<{ items: HistorySubject[] }>('/api/v1/history/subjects?type=customers&limit=100')
      .then((r) => setCustomers(r.items || []))
      .catch(() => {});
  }, []);

  const saveReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected) return;
    try {
      await apiRequest(`/api/v1/enquiries/${selected.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus, internal_notes: notes }),
      });
      showToast('Enquiry updated.', 'success');
      setSelected(null);
      void load();
    } catch (err: any) { showToast(err.message, 'error'); }
  };

  return (
    <div>
      <SeoHead title="Customer Enquiries" noIndex />
      <div className="page-title-row">
        <div><h1>Enquiries</h1><p className="text-muted mb-0">Review incoming project requests and move qualified leads to quotations.</p></div>
      </div>
      <div className="toolbar" role="search" aria-label="Search and filter enquiries">
        <input type="search" className="input" aria-label="Search enquiries" placeholder="Search ref, name, subject..." value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
        <select className="select" aria-label="Filter enquiries by status" value={statusFilter} onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }}>
          <option value="">All Statuses</option>
          {['new', 'in_review', 'qualified', 'quoted', 'closed', 'archived'].map((s) => <option key={s} value={s}>{s.replace('_', ' ')}</option>)}
        </select>
        <select className="select" aria-label="Filter enquiries by customer" value={customerFilter} onChange={(e) => { setCustomerFilter(e.target.value); setPage(1); }}>
          <option value="">All Customers</option>
          {customers.map((c) => <option key={c.id} value={c.id}>{c.full_name} ({c.email})</option>)}
        </select>
        {(q || statusFilter || customerFilter) && (
          <button type="button" className="btn btn-text btn-sm" onClick={() => { setQ(''); setStatusFilter(''); setCustomerFilter(''); setPage(1); }}>
            <Icon name="close" size={16} />
            Clear
          </button>
        )}
      </div>
      {loading ? <LoadingState /> : error ? <ErrorState message={error} onRetry={load} /> : items.length === 0 ? (
        <EmptyState icon="forum" title="No enquiries yet" description="Submissions from the public Contact page appear here immediately." />
      ) : (
        <>
          <div className="table-wrap">
            <table className="data-table">
              <thead><tr><th>Ref</th><th>Client</th><th>Subject</th><th>Budget</th><th>Status</th><th>Date</th><th>Action</th></tr></thead>
              <tbody>
                {items.map((item) => (
                  <tr key={item.id}>
                    <td className="font-semibold">{item.reference_no}</td>
                    <td><div>{item.name}</div><div className="text-xs text-muted">{item.email}</div></td>
                    <td><div>{item.subject}</div><div className="text-xs text-muted">{item.service_name || 'General'}</div></td>
                    <td>{item.budget_range || '—'}</td>
                    <td><StatusChip status={item.status} /></td>
                    <td>{formatDate(item.created_at)}</td>
                    <td>
                      <button type="button" className="btn btn-outlined btn-sm" onClick={() => { setSelected(item); setNextStatus(item.status); setNotes(item.internal_notes || ''); }}>
                        Review
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <PaginationBar meta={meta} onPageChange={setPage} />
        </>
      )}

      <Modal open={!!selected} title={`Enquiry ${selected?.reference_no || ''}`} onClose={() => setSelected(null)}>
        {selected && (
          <form onSubmit={saveReview}>
            <div className="card card-tonal card-compact mb-4">
              <div className="font-semibold mb-1">{selected.subject}</div>
              <div className="text-xs text-muted mb-2">{selected.name} · {selected.email} {selected.phone ? `· ${selected.phone}` : ''}</div>
              <p className="text-sm mb-0" style={{ whiteSpace: 'pre-line' }}>{selected.message}</p>
            </div>
            <div className="field">
              <label>Status</label>
              <select className="select" value={nextStatus} onChange={(e) => setNextStatus(e.target.value)}>
                {['new', 'in_review', 'qualified', 'quoted', 'closed', 'archived'].map((s) => <option key={s} value={s}>{s.replace('_', ' ')}</option>)}
              </select>
            </div>
            <div className="field">
              <label>Internal Review Notes (hidden from customer)</label>
              <textarea className="textarea" value={notes} onChange={(e) => setNotes(e.target.value)} />
            </div>
            <div className="flex gap-2 justify-end wrap">
              {selected.customer_id && (
                <Link
                  to={`/admin/history?type=customers&userId=${encodeURIComponent(selected.customer_id)}`}
                  className="btn btn-tonal"
                  onClick={() => setSelected(null)}
                >
                  <Icon name="history" size={16} />
                  Customer History
                </Link>
              )}
              <button type="button" className="btn btn-outlined" onClick={() => setSelected(null)}>Close</button>
              {can('enquiries:write') && <button type="submit" className="btn btn-filled">Update Enquiry</button>}
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}

function toDateInput(value?: string | null): string {
  if (!value) return '';
  return String(value).slice(0, 10);
}

function toExpiryIso(dateValue: string): string | null {
  if (!dateValue) return null;
  return `${dateValue}T23:59:59Z`;
}

type QuoteFormState = {
  customer_id: string;
  enquiry_id: string;
  title: string;
  scope_summary: string;
  currency: string;
  discount_amount: number;
  tax_rate_percent: number;
  advance_percent: number;
  valid_until: string;
  terms: string;
  send_immediately: boolean;
  items: LineItem[];
  milestones: Array<{ title: string; description: string; amount: number; order: number }>;
};

const EMPTY_QUOTE_FORM: QuoteFormState = {
  customer_id: '',
  enquiry_id: '',
  title: '',
  scope_summary: '',
  currency: 'INR',
  discount_amount: 0,
  tax_rate_percent: 18,
  advance_percent: 50,
  valid_until: '',
  terms: '50% advance to kick off development. Balance upon final milestone approval.',
  send_immediately: false,
  items: [{ description: '', quantity: 1, unit_price: 0 }],
  milestones: [],
};

const QUOTE_STATUSES = [
  'draft',
  'sent',
  'revision_requested',
  'approved',
  'rejected',
  'expired',
  'superseded',
  'advance_paid',
  'fully_paid',
];

const REVISABLE_STATUSES = new Set([
  'sent',
  'revision_requested',
  'approved',
  'rejected',
  'expired',
  'advance_paid',
]);

export function AdminQuotationsPage() {
  const { can } = useAuth();
  const { showToast } = useToast();
  const canWrite = can('quotations:write');

  const [items, setItems] = useState<QuotationItem[]>([]);
  const [filterCustomers, setFilterCustomers] = useState<HistorySubject[]>([]);
  const [customers, setCustomers] = useState<User[]>([]);
  const [enquiries, setEnquiries] = useState<EnquiryItem[]>([]);
  const [meta, setMeta] = useState<PaginationMeta | null>(null);
  const [page, setPage] = useState(1);
  const [q, setQ] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [customerFilter, setCustomerFilter] = useState('');
  const [includeDeleted, setIncludeDeleted] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const [editorOpen, setEditorOpen] = useState(false);
  const [editingQuote, setEditingQuote] = useState<QuotationItem | null>(null);
  const [form, setForm] = useState<QuoteFormState>(EMPTY_QUOTE_FORM);

  const [viewing, setViewing] = useState<QuotationItem | null>(null);
  const [sendTarget, setSendTarget] = useState<QuotationItem | null>(null);
  const [sendNotes, setSendNotes] = useState('');
  const [reviseTarget, setReviseTarget] = useState<QuotationItem | null>(null);
  const [reviseReason, setReviseReason] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<QuotationItem | null>(null);
  const [deleteReason, setDeleteReason] = useState('');
  const [actionError, setActionError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const p = new URLSearchParams({ page: String(page), page_size: '20' });
      if (statusFilter) p.set('status', statusFilter);
      if (customerFilter) p.set('customer_id', customerFilter);
      if (q.trim()) p.set('q', q.trim());
      if (includeDeleted) p.set('include_deleted', 'true');
      const res = await apiRequest<{ items: QuotationItem[]; meta: PaginationMeta }>(`/api/v1/quotations?${p}`);
      setItems(res.items);
      setMeta(res.meta);
    } catch (err: any) {
      setError(err.message || 'Failed to load quotations.');
    } finally {
      setLoading(false);
    }
  }, [page, statusFilter, customerFilter, q, includeDeleted]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    apiRequest<{ items: HistorySubject[] }>('/api/v1/history/subjects?type=customers&limit=100')
      .then((r) => setFilterCustomers(r.items || []))
      .catch(() => {});
  }, []);

  const openCreate = async () => {
    setEditingQuote(null);
    setForm({ ...EMPTY_QUOTE_FORM, items: [{ description: '', quantity: 1, unit_price: 0 }], milestones: [] });
    setActionError('');
    try {
      const [cRes, eRes] = await Promise.all([
        apiRequest<{ items: User[] }>('/api/v1/users?type=customers&page_size=100').catch(() => ({ items: [] })),
        apiRequest<{ items: EnquiryItem[] }>('/api/v1/enquiries?page_size=50').catch(() => ({ items: [] })),
      ]);
      setCustomers(cRes.items);
      setEnquiries(eRes.items);
    } catch { /* ignore */ }
    setEditorOpen(true);
  };

  const openEdit = (quote: QuotationItem) => {
    setEditingQuote(quote);
    setActionError('');
    setViewing(null);
    setForm({
      customer_id: quote.customer_id,
      enquiry_id: quote.enquiry_id || '',
      title: quote.title,
      scope_summary: quote.scope_summary || '',
      currency: quote.currency || 'INR',
      discount_amount: quote.discount_amount || 0,
      tax_rate_percent: quote.tax_rate_percent ?? 18,
      advance_percent: quote.advance_percent ?? 50,
      valid_until: toDateInput(quote.valid_until),
      terms: quote.terms || '',
      send_immediately: false,
      items: (quote.items && quote.items.length > 0)
        ? quote.items.map((it) => ({ description: it.description, quantity: it.quantity, unit_price: it.unit_price }))
        : [{ description: '', quantity: 1, unit_price: 0 }],
      milestones: (quote.milestones || []).map((m, idx) => ({
        title: m.title,
        description: m.description || '',
        amount: Number(m.amount || 0),
        order: Number(m.order || idx + 1),
      })),
    });
    setEditorOpen(true);
  };

  const subtotal = form.items.reduce((sum, it) => sum + Number(it.quantity || 0) * Number(it.unit_price || 0), 0);
  const taxable = Math.max(0, subtotal - Number(form.discount_amount || 0));
  const taxAmt = taxable * (Number(form.tax_rate_percent || 0) / 100);
  const total = taxable + taxAmt;
  const advance = total * (Number(form.advance_percent || 0) / 100);

  const saveQuote = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setActionError('');
    try {
      const normalizedItems = form.items.map((it) => ({
        description: it.description.trim(),
        quantity: Number(it.quantity),
        unit_price: Number(it.unit_price),
      }));
      const normalizedMilestones = form.milestones
        .filter((m) => m.title.trim().length >= 2)
        .map((m, idx) => ({
          title: m.title.trim(),
          description: m.description.trim(),
          amount: Number(m.amount || 0),
          order: Number(m.order || idx + 1),
        }));

      if (editingQuote) {
        await apiRequest(`/api/v1/quotations/${editingQuote.id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            title: form.title.trim(),
            scope_summary: form.scope_summary.trim(),
            discount_amount: Number(form.discount_amount || 0),
            tax_rate_percent: Number(form.tax_rate_percent || 0),
            advance_percent: Number(form.advance_percent || 0),
            valid_until: toExpiryIso(form.valid_until),
            terms: form.terms.trim(),
            items: normalizedItems,
            milestones: normalizedMilestones,
          }),
        });
        showToast(`Draft quotation ${editingQuote.quote_number} updated.`, 'success');
      } else {
        await apiRequest('/api/v1/quotations', {
          method: 'POST',
          body: JSON.stringify({
            customer_id: form.customer_id,
            enquiry_id: form.enquiry_id || null,
            title: form.title.trim(),
            scope_summary: form.scope_summary.trim(),
            currency: form.currency || 'INR',
            discount_amount: Number(form.discount_amount || 0),
            tax_rate_percent: Number(form.tax_rate_percent || 0),
            advance_percent: Number(form.advance_percent || 0),
            valid_until: toExpiryIso(form.valid_until),
            terms: form.terms.trim(),
            items: normalizedItems,
            milestones: normalizedMilestones,
            send_immediately: form.send_immediately,
          }),
        });
        showToast(form.send_immediately ? 'Quotation created and sent to customer.' : 'Draft quotation created.', 'success');
      }
      setEditorOpen(false);
      setEditingQuote(null);
      void load();
    } catch (err: any) {
      setActionError(err.message || 'Unable to save quotation.');
      showToast(err.message || 'Unable to save quotation.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const confirmSendQuote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sendTarget) return;
    setBusy(true);
    setActionError('');
    try {
      const res = await apiRequest<QuotationItem & { parent_superseded?: boolean; parent_kept_active?: boolean }>(
        `/api/v1/quotations/${sendTarget.id}/send`,
        {
          method: 'POST',
          body: JSON.stringify({ notes: sendNotes.trim() }),
        }
      );
      if (res.parent_superseded) {
        showToast(`Sent ${sendTarget.quote_number}. Previous revision marked superseded.`, 'success');
      } else if (res.parent_kept_active) {
        showToast(`Sent ${sendTarget.quote_number}. Previous quotation was kept active due to linked financial/project records.`, 'info');
      } else {
        showToast(`Quotation ${sendTarget.quote_number} sent to customer.`, 'success');
      }
      setSendTarget(null);
      setSendNotes('');
      setViewing(null);
      void load();
    } catch (err: any) {
      setActionError(err.message || 'Failed to send quotation.');
      showToast(err.message || 'Failed to send quotation.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const confirmReviseQuote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reviseTarget) return;
    setBusy(true);
    setActionError('');
    try {
      const draft = await apiRequest<QuotationItem & { warning?: string }>(
        `/api/v1/quotations/${reviseTarget.id}/revise`,
        {
          method: 'POST',
          body: JSON.stringify({ reason: reviseReason.trim() }),
        }
      );
      showToast(
        draft.warning || `Created draft revision ${draft.quote_number} (Rev ${draft.revision_number || 2}). Original history preserved.`,
        draft.warning ? 'info' : 'success'
      );
      setReviseTarget(null);
      setReviseReason('');
      setViewing(null);
      if (statusFilter && statusFilter !== 'draft') setStatusFilter('');
      await load();
      openEdit(draft);
    } catch (err: any) {
      setActionError(err.message || 'Failed to create revision.');
      showToast(err.message || 'Failed to create revision.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const confirmDeleteQuote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!deleteTarget) return;
    setBusy(true);
    setActionError('');
    try {
      const params = new URLSearchParams();
      if (deleteReason.trim()) params.set('reason', deleteReason.trim());
      await apiRequest(`/api/v1/quotations/${deleteTarget.id}${params.toString() ? `?${params}` : ''}`, {
        method: 'DELETE',
      });
      showToast(`Quotation ${deleteTarget.quote_number} archived recoverably.`, 'success');
      setDeleteTarget(null);
      setDeleteReason('');
      setViewing(null);
      void load();
    } catch (err: any) {
      setActionError(err.message || 'Cannot delete this quotation.');
      showToast(err.message || 'Cannot delete this quotation.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const restoreQuote = async (quote: QuotationItem) => {
    setBusy(true);
    try {
      await apiRequest(`/api/v1/quotations/${quote.id}/restore`, { method: 'POST' });
      showToast(`Quotation ${quote.quote_number} restored.`, 'success');
      setViewing(null);
      void load();
    } catch (err: any) {
      showToast(err.message || 'Failed to restore quotation.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const canDeleteQuote = (quote: QuotationItem) =>
    !quote.is_deleted &&
    canWrite &&
    !['advance_paid', 'fully_paid', 'superseded'].includes(quote.status) &&
    Number(quote.paid_amount || 0) <= 0;

  return (
    <div>
      <SeoHead title="Quotations" noIndex />
      <div className="page-title-row">
        <div>
          <h1>Quotations &amp; Approvals</h1>
          <p className="text-muted mb-0">
            Draft proposals are directly editable. Issued or approved quotations use a revision flow to preserve history and linked payments.
          </p>
        </div>
        {canWrite && (
          <button type="button" className="btn btn-filled" onClick={openCreate}>
            <Icon name="request_quote" size={18} />
            New Quotation
          </button>
        )}
      </div>

      <div className="toolbar" role="search" aria-label="Search and filter quotations">
        <input
          type="search"
          className="input"
          aria-label="Search quotations"
          placeholder="Search quote #, title, customer..."
          value={q}
          onChange={(e) => { setQ(e.target.value); setPage(1); }}
        />
        <select
          className="select"
          aria-label="Filter quotations by status"
          value={statusFilter}
          onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }}
        >
          <option value="">All Statuses</option>
          {QUOTE_STATUSES.map((s) => (
            <option key={s} value={s}>{s.replace(/_/g, ' ')}</option>
          ))}
        </select>
        <select
          className="select"
          aria-label="Filter quotations by customer"
          value={customerFilter}
          onChange={(e) => { setCustomerFilter(e.target.value); setPage(1); }}
        >
          <option value="">All Customers</option>
          {filterCustomers.map((c) => (
            <option key={c.id} value={c.id}>{c.full_name} ({c.email})</option>
          ))}
        </select>
        <label className="flex items-center gap-2 text-sm" style={{ whiteSpace: 'nowrap', cursor: 'pointer' }}>
          <input
            type="checkbox"
            checked={includeDeleted}
            onChange={(e) => { setIncludeDeleted(e.target.checked); setPage(1); }}
          />
          Show deleted
        </label>
        {(q.trim() || statusFilter || customerFilter || includeDeleted) && (
          <button type="button" className="btn btn-text btn-sm" onClick={() => { setQ(''); setStatusFilter(''); setCustomerFilter(''); setIncludeDeleted(false); setPage(1); }}>
            <Icon name="close" size={16} />
            Clear
          </button>
        )}
      </div>

      {loading ? <LoadingState /> : error ? <ErrorState message={error} onRetry={load} /> : items.length === 0 ? (
        <EmptyState
          icon="request_quote"
          title="No matching quotations"
          description={includeDeleted || statusFilter || q ? 'Try adjusting your search or status filter.' : 'Create a quotation for a registered customer to start the billing and project workflow.'}
        />
      ) : (
        <>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Quote #</th>
                  <th>Client</th>
                  <th>Title</th>
                  <th>Total</th>
                  <th>Advance / Paid</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {items.map((item) => (
                  <tr key={item.id} style={item.is_deleted ? { opacity: 0.68 } : undefined}>
                    <td>
                      <div className="flex items-center gap-1 wrap">
                        <span className="font-semibold">{item.quote_number}</span>
                        {(item.revision_number || 1) > 1 && (
                          <span className="chip chip-secondary">Rev {item.revision_number}</span>
                        )}
                      </div>
                      {item.parent_quote_number && (
                        <div className="text-xs text-muted">from {item.parent_quote_number}</div>
                      )}
                      {item.superseded_by_quote_number && (
                        <div className="text-xs text-muted">→ {item.superseded_by_quote_number}</div>
                      )}
                    </td>
                    <td>
                      <div>{item.customer_name}</div>
                      <div className="text-xs text-muted">{item.customer_email}</div>
                    </td>
                    <td>
                      <div>{item.title}</div>
                      {item.valid_until && (
                        <div className="text-xs text-muted">Valid until {formatDate(item.valid_until)}</div>
                      )}
                    </td>
                    <td className="font-semibold">{formatCurrency(item.total_amount, item.currency)}</td>
                    <td className="text-xs">
                      Adv: {formatCurrency(item.advance_amount, item.currency)}
                      <br />
                      Paid: {formatCurrency(item.paid_amount, item.currency)}
                    </td>
                    <td>
                      <div className="flex gap-1 wrap">
                        <StatusChip status={item.status} />
                        {item.is_deleted && <StatusChip status="deleted" />}
                      </div>
                    </td>
                    <td>
                      <div className="flex gap-2 wrap">
                        <button
                          type="button"
                          className="btn btn-outlined btn-sm"
                          onClick={() => setViewing(item)}
                        >
                          <Icon name="visibility" size={16} />
                          View
                        </button>
                        {item.is_deleted && canWrite && (
                          <button
                            type="button"
                            className="btn btn-tonal btn-sm"
                            disabled={busy}
                            onClick={() => void restoreQuote(item)}
                          >
                            <Icon name="restart_alt" size={16} />
                            Restore
                          </button>
                        )}
                        {!item.is_deleted && canWrite && item.status === 'draft' && (
                          <>
                            <button
                              type="button"
                              className="btn btn-outlined btn-sm"
                              onClick={() => openEdit(item)}
                            >
                              <Icon name="edit_note" size={16} />
                              Edit
                            </button>
                            <button
                              type="button"
                              className="btn btn-tonal btn-sm"
                              onClick={() => { setActionError(''); setSendNotes(''); setSendTarget(item); }}
                            >
                              <Icon name="send" size={16} />
                              Send
                            </button>
                          </>
                        )}
                        {!item.is_deleted && canWrite && REVISABLE_STATUSES.has(item.status) && (
                          <button
                            type="button"
                            className="btn btn-tonal btn-sm"
                            onClick={() => { setActionError(''); setReviseReason(''); setReviseTarget(item); }}
                          >
                            <Icon name="history" size={16} />
                            Revise
                          </button>
                        )}
                        {canDeleteQuote(item) && (
                          <button
                            type="button"
                            className="btn btn-danger btn-sm"
                            onClick={() => { setActionError(''); setDeleteReason(''); setDeleteTarget(item); }}
                          >
                            <Icon name="delete" size={16} />
                            Delete
                          </button>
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

      {/* Create / Edit Draft Modal */}
      <Modal
        open={editorOpen}
        title={editingQuote ? `Edit Draft ${editingQuote.quote_number}` : 'Create Quotation'}
        onClose={() => { if (!busy) { setEditorOpen(false); setEditingQuote(null); } }}
        wide
      >
        <form onSubmit={saveQuote}>
          {actionError && (
            <div className="card card-compact mb-3" style={{ background: 'var(--md-error-container)', color: 'var(--md-on-error-container)', padding: 12 }}>
              <span className="text-sm">{actionError}</span>
            </div>
          )}
          {editingQuote?.parent_quote_number && (
            <div className="card card-compact mb-3" style={{ background: 'var(--md-primary-container)', color: 'var(--md-on-primary-container)', padding: 12 }}>
              <div className="text-xs font-semibold">
                Draft revision (Rev {editingQuote.revision_number || 2}) of {editingQuote.parent_quote_number}. Sending this revision will preserve the original history.
              </div>
            </div>
          )}
          {!editingQuote && (
            <div className="form-row">
              <div className="field">
                <label>Customer *</label>
                <select className="select" required value={form.customer_id} onChange={(e) => setForm({ ...form, customer_id: e.target.value })}>
                  <option value="">Select customer...</option>
                  {customers.map((c) => <option key={c.id} value={c.id}>{c.full_name} ({c.email})</option>)}
                </select>
              </div>
              <div className="field">
                <label>Linked Enquiry (optional)</label>
                <select className="select" value={form.enquiry_id} onChange={(e) => setForm({ ...form, enquiry_id: e.target.value })}>
                  <option value="">None</option>
                  {enquiries.map((en) => <option key={en.id} value={en.id}>{en.reference_no} — {en.subject}</option>)}
                </select>
              </div>
            </div>
          )}
          <div className="form-row">
            <div className="field" style={{ flex: 2 }}>
              <label>Quotation Title *</label>
              <input className="input" required value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
            </div>
            <div className="field">
              <label>Valid Until</label>
              <input className="input" type="date" value={form.valid_until} onChange={(e) => setForm({ ...form, valid_until: e.target.value })} />
            </div>
          </div>
          {!editingQuote && (
            <div className="field" style={{ maxWidth: 200 }}>
              <label>Currency</label>
              <select className="select" value={form.currency} onChange={(e) => setForm({ ...form, currency: e.target.value })}>
                {['INR', 'USD', 'EUR', 'GBP'].map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>
          )}
          <div className="field">
            <label>Scope Summary</label>
            <textarea className="textarea" value={form.scope_summary} onChange={(e) => setForm({ ...form, scope_summary: e.target.value })} />
          </div>

          <div className="mb-4">
            <div className="flex justify-between items-center mb-2">
              <span className="font-semibold text-sm">Line Items</span>
              <button
                type="button"
                className="btn btn-text btn-sm"
                onClick={() => setForm({ ...form, items: [...form.items, { description: '', quantity: 1, unit_price: 0 }] })}
              >
                + Add Item
              </button>
            </div>
            {form.items.map((it, idx) => (
              <div key={idx} className="quote-item-row">
                <input
                  className="input"
                  aria-label={`Line item ${idx + 1} description`}
                  required
                  placeholder="Description"
                  value={it.description}
                  onChange={(e) => {
                    const next = [...form.items];
                    next[idx] = { ...next[idx], description: e.target.value };
                    setForm({ ...form, items: next });
                  }}
                />
                <input
                  className="input"
                  aria-label={`Line item ${idx + 1} quantity`}
                  type="number"
                  min="0.1"
                  step="any"
                  required
                  value={it.quantity}
                  onChange={(e) => {
                    const next = [...form.items];
                    next[idx] = { ...next[idx], quantity: Number(e.target.value) };
                    setForm({ ...form, items: next });
                  }}
                />
                <input
                  className="input"
                  aria-label={`Line item ${idx + 1} unit price`}
                  type="number"
                  min="0"
                  step="any"
                  required
                  value={it.unit_price}
                  onChange={(e) => {
                    const next = [...form.items];
                    next[idx] = { ...next[idx], unit_price: Number(e.target.value) };
                    setForm({ ...form, items: next });
                  }}
                />
                <button
                  type="button"
                  className="icon-btn"
                  aria-label="Remove line item"
                  disabled={form.items.length === 1}
                  onClick={() => setForm({ ...form, items: form.items.filter((_, i) => i !== idx) })}
                >
                  <Icon name="delete" size={18} />
                </button>
              </div>
            ))}
          </div>

          <div className="mb-4">
            <div className="flex justify-between items-center mb-2">
              <span className="font-semibold text-sm">Planned Milestones (optional)</span>
              <button
                type="button"
                className="btn btn-text btn-sm"
                onClick={() => setForm({
                  ...form,
                  milestones: [...form.milestones, { title: '', description: '', amount: 0, order: form.milestones.length + 1 }],
                })}
              >
                + Add Milestone
              </button>
            </div>
            {form.milestones.map((m, idx) => (
              <div key={idx} className="quote-milestone-row">
                <input
                  className="input"
                  aria-label={`Milestone ${idx + 1} title`}
                  placeholder="Milestone title"
                  value={m.title}
                  onChange={(e) => {
                    const next = [...form.milestones];
                    next[idx] = { ...next[idx], title: e.target.value };
                    setForm({ ...form, milestones: next });
                  }}
                />
                <input
                  className="input"
                  aria-label={`Milestone ${idx + 1} description`}
                  placeholder="Short description"
                  value={m.description}
                  onChange={(e) => {
                    const next = [...form.milestones];
                    next[idx] = { ...next[idx], description: e.target.value };
                    setForm({ ...form, milestones: next });
                  }}
                />
                <input
                  className="input"
                  aria-label={`Milestone ${idx + 1} amount`}
                  type="number"
                  min="0"
                  step="any"
                  placeholder="Amount"
                  value={m.amount}
                  onChange={(e) => {
                    const next = [...form.milestones];
                    next[idx] = { ...next[idx], amount: Number(e.target.value) };
                    setForm({ ...form, milestones: next });
                  }}
                />
                <button
                  type="button"
                  className="icon-btn"
                  aria-label="Remove milestone"
                  onClick={() => setForm({ ...form, milestones: form.milestones.filter((_, i) => i !== idx) })}
                >
                  <Icon name="delete" size={18} />
                </button>
              </div>
            ))}
          </div>

          <div className="form-row">
            <div className="field">
              <label>Discount ({form.currency})</label>
              <input className="input" type="number" min="0" step="any" value={form.discount_amount} onChange={(e) => setForm({ ...form, discount_amount: Number(e.target.value) })} />
            </div>
            <div className="field">
              <label>Tax / GST (%)</label>
              <input className="input" type="number" min="0" max="50" step="any" value={form.tax_rate_percent} onChange={(e) => setForm({ ...form, tax_rate_percent: Number(e.target.value) })} />
            </div>
          </div>
          <div className="form-row">
            <div className="field">
              <label>Advance Required (%)</label>
              <input className="input" type="number" min="0" max="100" step="any" value={form.advance_percent} onChange={(e) => setForm({ ...form, advance_percent: Number(e.target.value) })} />
            </div>
            <div className="card card-tonal card-compact" style={{ padding: 12 }}>
              <div className="text-xs text-muted">Total (incl. tax): <strong>{formatCurrency(total, form.currency)}</strong></div>
              <div className="text-xs text-muted">Advance Payment: <strong>{formatCurrency(advance, form.currency)}</strong></div>
            </div>
          </div>
          <div className="field">
            <label>Terms &amp; Conditions</label>
            <textarea className="textarea" value={form.terms} onChange={(e) => setForm({ ...form, terms: e.target.value })} />
          </div>
          {!editingQuote && (
            <label className="flex items-center gap-2 mb-4 text-sm">
              <input type="checkbox" checked={form.send_immediately} onChange={(e) => setForm({ ...form, send_immediately: e.target.checked })} />
              Send immediately to customer portal &amp; email (leave unchecked to review as draft first)
            </label>
          )}
          <div className="flex gap-2 justify-end">
            <button type="button" className="btn btn-outlined" disabled={busy} onClick={() => { setEditorOpen(false); setEditingQuote(null); }}>Cancel</button>
            <button type="submit" className="btn btn-filled" disabled={busy}>
              <Icon name="save" size={16} />
              {busy ? 'Saving...' : editingQuote ? 'Save Draft' : 'Create Quotation'}
            </button>
          </div>
        </form>
      </Modal>

      {/* View Quotation Details Modal */}
      <Modal open={!!viewing} title={viewing ? `${viewing.quote_number} — ${viewing.title}` : ''} onClose={() => setViewing(null)} wide>
        {viewing && (
          <div>
            {viewing.is_deleted && (
              <div className="card card-compact mb-3" style={{ background: 'var(--md-error-container)', color: 'var(--md-on-error-container)', padding: 12 }}>
                <div className="font-semibold text-sm">Archived (Soft-Deleted)</div>
                <div className="text-xs">
                  Deleted {formatDate(viewing.deleted_at)} by {viewing.deleted_by_email || 'staff'}
                  {viewing.previous_status ? ` · Previous status: ${viewing.previous_status.replace(/_/g, ' ')}` : ''}
                  {viewing.delete_reason ? ` · Reason: ${viewing.delete_reason}` : ''}
                </div>
              </div>
            )}
            <div className="flex justify-between items-start wrap gap-3 mb-4">
              <div>
                <div className="flex items-center gap-2 wrap mb-1">
                  <StatusChip status={viewing.status} />
                  {(viewing.revision_number || 1) > 1 && <span className="chip chip-secondary">Rev {viewing.revision_number}</span>}
                  {viewing.parent_quote_number && <span className="text-xs text-muted">Revised from {viewing.parent_quote_number}</span>}
                  {viewing.superseded_by_quote_number && <span className="text-xs text-muted">Superseded by {viewing.superseded_by_quote_number}</span>}
                </div>
                <div className="text-sm">{viewing.customer_name} · <span className="text-muted">{viewing.customer_email}</span></div>
                <div className="text-xs text-muted">
                  Created {formatDate(viewing.created_at)}
                  {viewing.sent_at ? ` · Sent ${formatDate(viewing.sent_at)}` : ''}
                  {viewing.valid_until ? ` · Valid until ${formatDate(viewing.valid_until)}` : ''}
                </div>
              </div>
              <div style={{ textAlign: 'right' }}>
                <div style={{ fontSize: '1.35rem', fontWeight: 700 }}>{formatCurrency(viewing.total_amount, viewing.currency)}</div>
                <div className="text-xs text-muted">
                  Advance: {formatCurrency(viewing.advance_amount, viewing.currency)} ({viewing.advance_percent}%) · Paid: {formatCurrency(viewing.paid_amount, viewing.currency)}
                </div>
              </div>
            </div>
            {viewing.revision_reason && (
              <p className="text-xs text-muted mb-3"><strong>Revision reason:</strong> {viewing.revision_reason}</p>
            )}
            {viewing.scope_summary && (
              <div className="mb-3">
                <div className="text-xs font-semibold text-muted mb-1">Scope Summary</div>
                <p className="text-sm mb-0" style={{ whiteSpace: 'pre-line' }}>{viewing.scope_summary}</p>
              </div>
            )}
            <div className="table-wrap mb-3">
              <table className="data-table" style={{ minWidth: 420 }}>
                <thead><tr><th>Description</th><th>Qty</th><th>Unit Price</th><th>Amount</th></tr></thead>
                <tbody>
                  {viewing.items.map((it, idx) => (
                    <tr key={idx}>
                      <td>{it.description}</td>
                      <td>{it.quantity}</td>
                      <td>{formatCurrency(it.unit_price, viewing.currency)}</td>
                      <td>{formatCurrency(it.amount ?? it.quantity * it.unit_price, viewing.currency)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="text-xs text-muted mb-3" style={{ textAlign: 'right' }}>
              Subtotal: {formatCurrency(viewing.subtotal, viewing.currency)} · Discount: {formatCurrency(viewing.discount_amount, viewing.currency)} · Tax ({viewing.tax_rate_percent}%): {formatCurrency(viewing.tax_amount, viewing.currency)}
            </div>
            {(viewing.milestones || []).length > 0 && (
              <div className="mb-3">
                <div className="text-xs font-semibold text-muted mb-1">Planned Milestones</div>
                {(viewing.milestones || []).map((m, idx) => (
                  <div key={idx} className="text-sm">{idx + 1}. {m.title} {m.amount ? `(${formatCurrency(m.amount, viewing.currency)})` : ''}</div>
                ))}
              </div>
            )}
            {viewing.terms && (
              <div className="mb-3">
                <div className="text-xs font-semibold text-muted mb-1">Terms</div>
                <p className="text-xs text-muted mb-0" style={{ whiteSpace: 'pre-line' }}>{viewing.terms}</p>
              </div>
            )}
            {viewing.customer_notes && (
              <div className="card card-tonal card-compact mb-3" style={{ padding: 12 }}>
                <div className="text-xs font-semibold mb-1">Customer Response Notes</div>
                <div className="text-sm">{viewing.customer_notes}</div>
              </div>
            )}
            <div className="flex gap-2 justify-end wrap">
              {viewing.customer_id && (
                <Link
                  to={`/admin/history?type=customers&userId=${encodeURIComponent(viewing.customer_id)}`}
                  className="btn btn-outlined"
                  onClick={() => setViewing(null)}
                >
                  <Icon name="history" size={16} />
                  Customer History
                </Link>
              )}
              {can('payments:read') && (
                <Link
                  to={`/admin/payments?quotation_id=${encodeURIComponent(viewing.id)}`}
                  className="btn btn-outlined"
                  onClick={() => setViewing(null)}
                >
                  <Icon name="payments" size={16} />
                  Linked Payments
                </Link>
              )}
              <button type="button" className="btn btn-outlined" onClick={() => setViewing(null)}>Close</button>
              {viewing.is_deleted && canWrite && (
                <button type="button" className="btn btn-tonal" disabled={busy} onClick={() => void restoreQuote(viewing)}>
                  <Icon name="restart_alt" size={16} />
                  Restore Quotation
                </button>
              )}
              {!viewing.is_deleted && canWrite && viewing.status === 'draft' && (
                <>
                  <button type="button" className="btn btn-outlined" onClick={() => openEdit(viewing)}>
                    <Icon name="edit_note" size={16} />
                    Edit Draft
                  </button>
                  <button type="button" className="btn btn-filled" onClick={() => { setActionError(''); setSendNotes(''); setSendTarget(viewing); }}>
                    <Icon name="send" size={16} />
                    Send Quotation
                  </button>
                </>
              )}
              {!viewing.is_deleted && canWrite && REVISABLE_STATUSES.has(viewing.status) && (
                <button type="button" className="btn btn-tonal" onClick={() => { setActionError(''); setReviseReason(''); setReviseTarget(viewing); }}>
                  <Icon name="history" size={16} />
                  Create Revision
                </button>
              )}
              {canDeleteQuote(viewing) && (
                <button type="button" className="btn btn-danger" onClick={() => { setActionError(''); setDeleteReason(''); setDeleteTarget(viewing); }}>
                  <Icon name="delete" size={16} />
                  Delete
                </button>
              )}
            </div>
          </div>
        )}
      </Modal>

      {/* Send Quotation Confirmation Modal */}
      <Modal open={!!sendTarget} title={`Send ${sendTarget?.quote_number || ''}`} onClose={() => { if (!busy) { setSendTarget(null); setActionError(''); } }}>
        {sendTarget && (
          <form onSubmit={confirmSendQuote}>
            {actionError && (
              <div className="card card-compact mb-3" style={{ background: 'var(--md-error-container)', color: 'var(--md-on-error-container)', padding: 12 }}>
                <span className="text-sm">{actionError}</span>
              </div>
            )}
            <p className="text-sm">
              This will publish <strong>{sendTarget.quote_number}</strong> to <strong>{sendTarget.customer_name}</strong> ({sendTarget.customer_email}) and trigger a portal and email notification.
            </p>
            <div className="card card-tonal card-compact mb-3" style={{ padding: 12 }}>
              <div className="text-sm"><strong>{sendTarget.title}</strong></div>
              <div className="text-xs text-muted">
                Total: {formatCurrency(sendTarget.total_amount, sendTarget.currency)} · Advance: {formatCurrency(sendTarget.advance_amount, sendTarget.currency)}
              </div>
            </div>
            {sendTarget.parent_quote_number && (
              <div className="card card-compact mb-3" style={{ background: 'var(--md-warning-container)', color: 'var(--md-on-warning-container)', padding: 12 }}>
                <div className="text-xs">
                  Sending this revision marks <strong>{sendTarget.parent_quote_number}</strong> as <em>superseded</em> if it has no linked payments, invoices, or projects. If financial links exist, the original remains preserved and active.
                </div>
              </div>
            )}
            <div className="field">
              <label>Optional Internal Send Note</label>
              <textarea className="textarea" value={sendNotes} onChange={(e) => setSendNotes(e.target.value)} placeholder="Optional note recorded with this send..." />
            </div>
            <div className="flex gap-2 justify-end">
              <button type="button" className="btn btn-outlined" disabled={busy} onClick={() => setSendTarget(null)}>Cancel</button>
              <button type="submit" className="btn btn-filled" disabled={busy}>
                <Icon name="send" size={16} />
                {busy ? 'Sending...' : 'Confirm & Send'}
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* Revise Quotation Confirmation Modal */}
      <Modal open={!!reviseTarget} title={`Revise ${reviseTarget?.quote_number || ''}`} onClose={() => { if (!busy) { setReviseTarget(null); setActionError(''); } }}>
        {reviseTarget && (
          <form onSubmit={confirmReviseQuote}>
            {actionError && (
              <div className="card card-compact mb-3" style={{ background: 'var(--md-error-container)', color: 'var(--md-on-error-container)', padding: 12 }}>
                <span className="text-sm">{actionError}</span>
              </div>
            )}
            <p className="text-sm">
              Issued quotations cannot be overwritten directly. This creates a new editable <strong>draft revision</strong> copied from <strong>{reviseTarget.quote_number}</strong> while keeping the original record intact.
            </p>
            {(reviseTarget.status === 'advance_paid' || Number(reviseTarget.paid_amount || 0) > 0) && (
              <div className="card card-compact mb-3" style={{ background: 'var(--md-warning-container)', color: 'var(--md-on-warning-container)', padding: 12 }}>
                <div className="text-xs">
                  <strong>Payments recorded:</strong> {formatCurrency(reviseTarget.paid_amount, reviseTarget.currency)} paid on {reviseTarget.quote_number}. Linked payments, invoices, and projects stay attached to the original record.
                </div>
              </div>
            )}
            <div className="field">
              <label>Reason for Revision (recorded in audit log)</label>
              <textarea className="textarea" value={reviseReason} onChange={(e) => setReviseReason(e.target.value)} placeholder="e.g., Adjusted scope or updated delivery timeline..." />
            </div>
            <div className="flex gap-2 justify-end">
              <button type="button" className="btn btn-outlined" disabled={busy} onClick={() => setReviseTarget(null)}>Cancel</button>
              <button type="submit" className="btn btn-filled" disabled={busy}>
                <Icon name="history" size={16} />
                {busy ? 'Creating...' : 'Create Draft Revision'}
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* Soft-Delete Quotation Confirmation Modal */}
      <Modal open={!!deleteTarget} title={`Delete ${deleteTarget?.quote_number || ''}`} onClose={() => { if (!busy) { setDeleteTarget(null); setActionError(''); } }}>
        {deleteTarget && (
          <form onSubmit={confirmDeleteQuote}>
            {actionError && (
              <div className="card card-compact mb-3" style={{ background: 'var(--md-error-container)', color: 'var(--md-on-error-container)', padding: 12 }}>
                <span className="text-sm">{actionError}</span>
              </div>
            )}
            <p className="text-sm">
              This performs a <strong>recoverable soft-delete</strong> on <strong>{deleteTarget.quote_number}</strong> ({deleteTarget.title}). It will be hidden from customers and default lists, while preserving full audit history so authorized staff can restore it later.
            </p>
            {deleteTarget.status === 'approved' && (
              <div className="card card-compact mb-3" style={{ background: 'var(--md-warning-container)', color: 'var(--md-on-warning-container)', padding: 12 }}>
                <div className="text-xs">
                  <strong>Customer-approved quote:</strong> Archiving is blocked automatically if any payments, invoices, or projects are linked. Proceed only if you intend to withdraw this approval recoverably.
                </div>
              </div>
            )}
            <div className="field">
              <label>Reason (optional, saved in audit log)</label>
              <input className="input" value={deleteReason} onChange={(e) => setDeleteReason(e.target.value)} placeholder="e.g., Duplicate draft or withdrawn by customer" />
            </div>
            <div className="flex gap-2 justify-end">
              <button type="button" className="btn btn-outlined" disabled={busy} onClick={() => setDeleteTarget(null)}>Cancel</button>
              <button type="submit" className="btn btn-danger" disabled={busy}>
                <Icon name="delete" size={16} />
                {busy ? 'Deleting...' : 'Archive Quotation'}
              </button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
