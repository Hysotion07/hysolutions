import React, { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { load as loadCashfree } from '@cashfreepayments/cashfree-js';
import { Icon } from '../../components/ui/Icon';
import { Modal } from '../../components/ui/Modal';
import { SeoHead } from '../../components/ui/SeoHead';
import { EmptyState, ErrorState, LoadingState, PaginationBar, StatusChip } from '../../components/ui/States';
import { useToast } from '../../context/ToastContext';
import { apiRequest, downloadProtectedFile } from '../../lib/api';
import { formatCurrency, formatDate, formatDateTime, humanizeStatus } from '../../lib/format';
import type { InvoiceItem, PaginationMeta, PaymentItem, QuotationItem, TicketItem } from '../../types';

async function launchCashfreeCheckout(
  sessionId: string,
  orderId: string,
  environment: 'sandbox' | 'production'
): Promise<{ verified?: boolean; message?: string }> {
  const cf = await loadCashfree({ mode: environment });
  if (!cf) throw new Error('Unable to load Cashfree checkout SDK.');
  const result = await cf.checkout({ paymentSessionId: sessionId, redirectTarget: '_modal' });
  if (result?.error) {
    return { verified: false, message: result.error.message || 'Payment window closed or failed.' };
  }
  if (result?.paymentDetails || !result?.redirect) {
    const verifyRes = await apiRequest<{ verified: boolean; gateway_status?: string }>(
      `/api/v1/payments/${encodeURIComponent(orderId)}/verify`,
      { method: 'POST' }
    );
    return {
      verified: verifyRes.verified,
      message: verifyRes.verified
        ? 'Payment verified and invoice generated!'
        : `Payment status: ${verifyRes.gateway_status || 'PENDING'}`,
    };
  }
  return {};
}

export function PortalQuotationsPage() {
  const { showToast } = useToast();
  const [quotes, setQuotes] = useState<QuotationItem[]>([]);
  const [meta, setMeta] = useState<PaginationMeta | null>(null);
  const [page, setPage] = useState(1);
  const [q, setQ] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const p = new URLSearchParams({ page: String(page), page_size: '20' });
      if (q.trim()) p.set('q', q.trim());
      if (statusFilter) p.set('status', statusFilter);
      const r = await apiRequest<{ items: QuotationItem[]; meta: PaginationMeta }>(`/api/v1/quotations?${p}`);
      setQuotes(r.items);
      setMeta(r.meta);
    }
    catch (err: any) { setError(err.message); }
    finally { setLoading(false); }
  }, [page, q, statusFilter]);
  useEffect(() => { void load(); }, [load]);

  const hasFilters = Boolean(q.trim() || statusFilter);
  const clearFilters = () => {
    setQ('');
    setStatusFilter('');
    setPage(1);
  };

  const decide = async (id: string, decision: 'approve' | 'reject' | 'request_revision') => {
    setBusyId(id);
    try {
      await apiRequest(`/api/v1/quotations/${id}/decision`, {
        method: 'POST',
        body: JSON.stringify({ decision }),
      });
      showToast(`Quotation ${decision === 'approve' ? 'approved' : decision.replace('_', ' ')}!`, 'success');
      void load();
    } catch (err: any) { showToast(err.message, 'error'); }
    finally { setBusyId(''); }
  };

  const payQuotation = async (q: QuotationItem, paymentType: 'advance' | 'final') => {
    setBusyId(q.id);
    try {
      const order = await apiRequest<{ checkout: { order_id: string; payment_session_id: string; environment: 'sandbox' | 'production' } }>(
        '/api/v1/payments/orders',
        {
          method: 'POST',
          body: JSON.stringify({ quotation_id: q.id, payment_type: paymentType }),
        }
      );
      const outcome = await launchCashfreeCheckout(
        order.checkout.payment_session_id,
        order.checkout.order_id,
        order.checkout.environment
      );
      if (outcome.message) {
        showToast(outcome.message, outcome.verified ? 'success' : 'info');
      }
      void load();
    } catch (err: any) {
      showToast(err.message, 'error');
    } finally {
      setBusyId('');
    }
  };

  return (
    <div>
      <SeoHead title="Quotations" noIndex />
      <div className="page-title-row"><div><h1>Quotations</h1><p className="text-muted mb-0">Review itemized project quotes, approve scope, and pay securely via Cashfree.</p></div></div>
      <div className="toolbar" role="search" aria-label="Search and filter quotations">
        <input
          type="search"
          className="input"
          aria-label="Search quotations"
          placeholder="Search quote # or title..."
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
          {['sent', 'revision_requested', 'approved', 'rejected', 'expired', 'superseded', 'advance_paid', 'fully_paid'].map((s) => (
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
      {loading ? <LoadingState /> : error ? <ErrorState message={error} onRetry={load} /> : quotes.length === 0 ? (
        <EmptyState
          icon="request_quote"
          title={hasFilters ? 'No matching quotations' : 'No quotations yet'}
          description={hasFilters ? 'Try adjusting your search or status filter.' : 'Quotations prepared for your enquiries will appear here.'}
          action={hasFilters ? <button type="button" className="btn btn-outlined btn-sm" onClick={clearFilters}>Clear Filters</button> : undefined}
        />
      ) : (
        <>
          <div className="flex-col gap-4">
            {quotes.map((q) => {
              const remaining = Math.max(0, q.total_amount - q.paid_amount);
              return (
                <div key={q.id} className="card">
                  <div className="flex justify-between items-start wrap gap-3 mb-3">
                    <div>
                      <div className="flex items-center gap-2 mb-1 wrap">
                        <span className="chip chip-primary">{q.quote_number}</span>
                        {(q.revision_number || 1) > 1 && <span className="chip chip-secondary">Rev {q.revision_number}</span>}
                        <StatusChip status={q.status} />
                      </div>
                      <h3 className="mb-0" style={{ fontSize: '1.2rem' }}>{q.title}</h3>
                      {q.superseded_by_quote_number && (
                        <div className="text-xs text-muted mt-1">Replaced by newer quotation {q.superseded_by_quote_number}. Kept for your history.</div>
                      )}
                      {!q.superseded_by_quote_number && q.parent_quote_number && (
                        <div className="text-xs text-muted mt-1">Revised from {q.parent_quote_number}.</div>
                      )}
                    </div>
                    <div style={{ textAlign: 'right' }}>
                      <div style={{ fontSize: '1.4rem', fontWeight: 700 }}>{formatCurrency(q.total_amount, q.currency)}</div>
                      <div className="text-xs text-muted">Advance: {formatCurrency(q.advance_amount, q.currency)} · Paid: {formatCurrency(q.paid_amount, q.currency)}</div>
                    </div>
                  </div>
                  {q.scope_summary && <p className="text-sm">{q.scope_summary}</p>}
                  <div className="table-wrap mb-4">
                    <table className="data-table" style={{ minWidth: 420 }}>
                      <thead><tr><th>Item</th><th>Qty</th><th>Unit</th><th>Amount</th></tr></thead>
                      <tbody>
                        {q.items.map((it, idx) => (
                          <tr key={idx}>
                            <td>{it.description}</td>
                            <td>{it.quantity}</td>
                            <td>{formatCurrency(it.unit_price, q.currency)}</td>
                            <td>{formatCurrency(it.amount ?? it.quantity * it.unit_price, q.currency)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <div className="flex gap-2 wrap justify-end">
                    {q.status === 'sent' && (
                      <>
                        <button type="button" className="btn btn-outlined btn-sm" disabled={busyId === q.id} onClick={() => void decide(q.id, 'request_revision')}>Request Revision</button>
                        <button type="button" className="btn btn-danger btn-sm" disabled={busyId === q.id} onClick={() => void decide(q.id, 'reject')}>Decline</button>
                        <button type="button" className="btn btn-gradient btn-sm" disabled={busyId === q.id} onClick={() => void decide(q.id, 'approve')}>Approve Quotation</button>
                      </>
                    )}
                    {q.status === 'approved' && (
                      <button type="button" className="btn btn-gradient btn-sm" disabled={busyId === q.id} onClick={() => void payQuotation(q, 'advance')}>
                        <Icon name="payments" size={18} />
                        Pay Advance ({formatCurrency(Math.min(remaining, q.advance_amount), q.currency)})
                      </button>
                    )}
                    {q.status === 'advance_paid' && remaining > 0 && (
                      <button type="button" className="btn btn-filled btn-sm" disabled={busyId === q.id} onClick={() => void payQuotation(q, 'final')}>
                        Pay Final Balance ({formatCurrency(remaining, q.currency)})
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
          <PaginationBar meta={meta} onPageChange={setPage} />
        </>
      )}
    </div>
  );
}

export function PortalPaymentsPage() {
  const [params, setParams] = useSearchParams();
  const { showToast } = useToast();
  const [payments, setPayments] = useState<PaymentItem[]>([]);
  const [meta, setMeta] = useState<PaginationMeta | null>(null);
  const [page, setPage] = useState(1);
  const [q, setQ] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [verifyingOrder, setVerifyingOrder] = useState<string>('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const p = new URLSearchParams({ page: String(page), page_size: '20' });
      if (q.trim()) p.set('q', q.trim());
      if (statusFilter) p.set('status', statusFilter);
      const r = await apiRequest<{ items: PaymentItem[]; meta: PaginationMeta }>(`/api/v1/payments?${p}`);
      setPayments(r.items);
      setMeta(r.meta);
    } catch (err: any) {
      setError(err.message || 'Failed to load payments.');
    } finally {
      setLoading(false);
    }
  }, [page, q, statusFilter]);

  useEffect(() => {
    const returnOrderId = params.get('order_id');
    if (returnOrderId) {
      setVerifyingOrder(returnOrderId);
      apiRequest<{ verified: boolean }>(`/api/v1/payments/${encodeURIComponent(returnOrderId)}/verify`, { method: 'POST' })
        .then((res) => {
          showToast(res.verified ? 'Payment verified and invoice generated!' : 'Payment verification pending or failed.', res.verified ? 'success' : 'info');
          setParams({});
        })
        .catch((err: any) => showToast(err.message, 'error'))
        .finally(() => {
          setVerifyingOrder('');
          void load();
        });
    } else {
      void load();
    }
  }, [params, setParams, load, showToast]);

  const hasFilters = Boolean(q.trim() || statusFilter);
  const clearFilters = () => {
    setQ('');
    setStatusFilter('');
    setPage(1);
  };

  return (
    <div>
      <SeoHead title="Payment History" noIndex />
      <div className="page-title-row"><div><h1>Payments</h1><p className="text-muted mb-0">All payments are verified server-side with Cashfree before activation.</p></div></div>
      <div className="toolbar" role="search" aria-label="Search and filter payments">
        <input
          type="search"
          className="input"
          aria-label="Search payments"
          placeholder="Search payment #, order ID, description..."
          value={q}
          onChange={(e) => { setQ(e.target.value); setPage(1); }}
        />
        <select
          className="select"
          aria-label="Filter payments by status"
          value={statusFilter}
          onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }}
        >
          <option value="">All Statuses</option>
          {['pending', 'paid', 'failed', 'partially_refunded', 'refunded'].map((s) => (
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
      {verifyingOrder && (
        <div className="alert-banner mb-4">
          <Icon name="sync" />
          <span>Verifying Cashfree order <strong>{verifyingOrder}</strong> directly with payment gateway...</span>
        </div>
      )}
      {loading ? <LoadingState /> : error ? <ErrorState message={error} onRetry={load} /> : payments.length === 0 ? (
        <EmptyState
          icon="payments"
          title={hasFilters ? 'No matching payments' : 'No payments recorded yet'}
          description={hasFilters ? 'Try adjusting your search or status filter.' : 'Approved quotations and open invoices can be paid securely from your portal.'}
          action={hasFilters ? <button type="button" className="btn btn-outlined btn-sm" onClick={clearFilters}>Clear Filters</button> : undefined}
        />
      ) : (
        <>
          <div className="table-wrap">
            <table className="data-table">
              <thead><tr><th>Payment #</th><th>Description</th><th>Reference</th><th>Amount</th><th>Status</th><th>Date</th><th>Action</th></tr></thead>
              <tbody>
                {payments.map((p) => (
                  <tr key={p.id}>
                    <td className="font-semibold">{p.payment_number}</td>
                    <td><div>{p.description}</div><div className="text-xs text-muted">{p.cf_order_id_local}</div></td>
                    <td>
                      <div className="flex gap-1 wrap">
                        {p.quote_number && <span className="chip chip-primary">{p.quote_number}</span>}
                        {p.project_code && <span className="chip">{p.project_code}</span>}
                        {!p.quote_number && !p.project_code && <span className="text-muted text-xs">—</span>}
                      </div>
                    </td>
                    <td className="font-semibold">{formatCurrency(p.amount, p.currency)}</td>
                    <td><StatusChip status={p.status} /></td>
                    <td>{formatDate(p.paid_at || p.created_at)}</td>
                    <td>
                      {p.status === 'pending' && (
                        <button type="button" className="btn btn-tonal btn-sm" onClick={async () => {
                          try {
                            const r = await apiRequest<{ verified: boolean }>(`/api/v1/payments/${p.id}/verify`, { method: 'POST' });
                            showToast(r.verified ? 'Payment confirmed!' : 'Still pending on Cashfree.', r.verified ? 'success' : 'info');
                            void load();
                          } catch (err: any) { showToast(err.message, 'error'); }
                        }}>Verify Status</button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <PaginationBar meta={meta} onPageChange={setPage} />
        </>
      )}
    </div>
  );
}

export function PortalInvoicesPage() {
  const { showToast } = useToast();
  const [invoices, setInvoices] = useState<InvoiceItem[]>([]);
  const [meta, setMeta] = useState<PaginationMeta | null>(null);
  const [page, setPage] = useState(1);
  const [q, setQ] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const p = new URLSearchParams({ page: String(page), page_size: '20' });
      if (q.trim()) p.set('q', q.trim());
      if (statusFilter) p.set('status', statusFilter);
      const r = await apiRequest<{ items: InvoiceItem[]; meta: PaginationMeta }>(`/api/v1/invoices?${p}`);
      setInvoices(r.items);
      setMeta(r.meta);
    } catch (err: any) {
      setError(err.message || 'Failed to load invoices.');
    } finally {
      setLoading(false);
    }
  }, [page, q, statusFilter]);

  useEffect(() => {
    void load();
  }, [load]);

  const payInvoice = async (inv: InvoiceItem) => {
    try {
      const order = await apiRequest<{ checkout: { order_id: string; payment_session_id: string; environment: 'sandbox' | 'production' } }>('/api/v1/payments/orders', {
        method: 'POST',
        body: JSON.stringify({ invoice_id: inv.id, payment_type: 'invoice' }),
      });
      const outcome = await launchCashfreeCheckout(
        order.checkout.payment_session_id,
        order.checkout.order_id,
        order.checkout.environment
      );
      if (outcome.message) {
        showToast(outcome.message, outcome.verified ? 'success' : 'info');
      }
      void load();
    } catch (err: any) { showToast(err.message, 'error'); }
  };

  const hasFilters = Boolean(q.trim() || statusFilter);
  const clearFilters = () => {
    setQ('');
    setStatusFilter('');
    setPage(1);
  };

  return (
    <div>
      <SeoHead title="Invoices" noIndex />
      <div className="page-title-row"><div><h1>Invoices &amp; Receipts</h1><p className="text-muted mb-0">Download tax invoice PDFs or pay open balances online.</p></div></div>
      <div className="toolbar" role="search" aria-label="Search and filter invoices">
        <input
          type="search"
          className="input"
          aria-label="Search invoices"
          placeholder="Search invoice # or project code..."
          value={q}
          onChange={(e) => { setQ(e.target.value); setPage(1); }}
        />
        <select
          className="select"
          aria-label="Filter invoices by status"
          value={statusFilter}
          onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }}
        >
          <option value="">All Statuses</option>
          {['issued', 'partially_paid', 'paid', 'refunded', 'cancelled', 'void'].map((s) => (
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
      {loading ? <LoadingState /> : error ? <ErrorState message={error} onRetry={load} /> : invoices.length === 0 ? (
        <EmptyState
          icon="receipt_long"
          title={hasFilters ? 'No matching invoices' : 'No invoices yet'}
          description={hasFilters ? 'Try adjusting your search or status filter.' : 'Invoices generated for your projects and payments appear here.'}
          action={hasFilters ? <button type="button" className="btn btn-outlined btn-sm" onClick={clearFilters}>Clear Filters</button> : undefined}
        />
      ) : (
        <>
          <div className="table-wrap">
            <table className="data-table">
              <thead><tr><th>Invoice #</th><th>Project</th><th>Total</th><th>Paid</th><th>Status</th><th>Date</th><th>Actions</th></tr></thead>
              <tbody>
                {invoices.map((inv) => (
                  <tr key={inv.id}>
                    <td className="font-semibold">{inv.invoice_number}</td>
                    <td>{inv.project_code || '—'}</td>
                    <td className="font-semibold">{formatCurrency(inv.total_amount, inv.currency)}</td>
                    <td>{formatCurrency(inv.amount_paid, inv.currency)}</td>
                    <td><StatusChip status={inv.status} /></td>
                    <td>{formatDate(inv.issue_date)}</td>
                    <td className="flex gap-2">
                      <button type="button" className="btn btn-outlined btn-sm" onClick={() => void downloadProtectedFile(`/api/v1/invoices/${inv.id}/pdf`, `${inv.invoice_number}.pdf`)}>
                        <Icon name="download" size={16} />PDF
                      </button>
                      {['issued', 'partially_paid'].includes(inv.status) && inv.total_amount > inv.amount_paid && (
                        <button type="button" className="btn btn-filled btn-sm" onClick={() => void payInvoice(inv)}>Pay Now</button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <PaginationBar meta={meta} onPageChange={setPage} />
        </>
      )}
    </div>
  );
}

export function PortalSupportPage() {
  const { showToast } = useToast();
  const [tickets, setTickets] = useState<TicketItem[]>([]);
  const [meta, setMeta] = useState<PaginationMeta | null>(null);
  const [page, setPage] = useState(1);
  const [q, setQ] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [priorityFilter, setPriorityFilter] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [selected, setSelected] = useState<TicketItem | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [reply, setReply] = useState('');
  const [form, setForm] = useState({ subject: '', message: '', category: 'general', priority: 'medium' });

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const p = new URLSearchParams({ page: String(page), page_size: '20' });
      if (q.trim()) p.set('q', q.trim());
      if (statusFilter) p.set('status', statusFilter);
      if (priorityFilter) p.set('priority', priorityFilter);
      if (categoryFilter) p.set('category', categoryFilter);
      const r = await apiRequest<{ items: TicketItem[]; meta: PaginationMeta }>(`/api/v1/tickets?${p}`);
      setTickets(r.items);
      setMeta(r.meta);
      setSelected((prev) => (prev ? r.items.find((t) => t.id === prev.id) || null : null));
    } catch (err: any) {
      setError(err.message || 'Failed to load support tickets.');
    } finally {
      setLoading(false);
    }
  }, [page, q, statusFilter, priorityFilter, categoryFilter]);
  useEffect(() => { void load(); }, [load]);

  const hasFilters = Boolean(q.trim() || statusFilter || priorityFilter || categoryFilter);
  const clearFilters = () => {
    setQ('');
    setStatusFilter('');
    setPriorityFilter('');
    setCategoryFilter('');
    setPage(1);
  };

  const createTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const created = await apiRequest<TicketItem>('/api/v1/tickets', { method: 'POST', body: JSON.stringify(form) });
      setTickets((prev) => [created, ...prev]);
      setSelected(created);
      setCreateOpen(false);
      setForm({ subject: '', message: '', category: 'general', priority: 'medium' });
      showToast(`Ticket ${created.ticket_number} created.`, 'success');
    } catch (err: any) { showToast(err.message, 'error'); }
  };

  const sendReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected || !reply.trim()) return;
    try {
      const updated = await apiRequest<TicketItem>(`/api/v1/tickets/${selected.id}/reply`, {
        method: 'POST',
        body: JSON.stringify({ message: reply }),
      });
      setSelected(updated);
      setTickets((prev) => prev.map((t) => (t.id === updated.id ? updated : t)));
      setReply('');
      showToast('Reply sent.', 'success');
    } catch (err: any) { showToast(err.message, 'error'); }
  };

  return (
    <div>
      <SeoHead title="Support Desk" noIndex />
      <div className="page-title-row">
        <div><h1>Support Tickets</h1><p className="text-muted mb-0">Raise questions, track responses, and stay updated on resolutions.</p></div>
        <button type="button" className="btn btn-filled btn-sm" onClick={() => setCreateOpen(true)}><Icon name="add" size={18} />New Ticket</button>
      </div>
      <div className="toolbar" role="search" aria-label="Search and filter support tickets">
        <input
          type="search"
          className="input"
          aria-label="Search support tickets"
          placeholder="Search ticket # or subject..."
          value={q}
          onChange={(e) => { setQ(e.target.value); setPage(1); }}
        />
        <select
          className="select"
          aria-label="Filter tickets by status"
          value={statusFilter}
          onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }}
        >
          <option value="">All Statuses</option>
          {['open', 'in_progress', 'waiting_customer', 'resolved', 'closed'].map((s) => (
            <option key={s} value={s}>{humanizeStatus(s)}</option>
          ))}
        </select>
        <select
          className="select"
          aria-label="Filter tickets by priority"
          value={priorityFilter}
          onChange={(e) => { setPriorityFilter(e.target.value); setPage(1); }}
        >
          <option value="">All Priorities</option>
          {['low', 'medium', 'high', 'urgent'].map((s) => (
            <option key={s} value={s}>{humanizeStatus(s)}</option>
          ))}
        </select>
        <select
          className="select"
          aria-label="Filter tickets by category"
          value={categoryFilter}
          onChange={(e) => { setCategoryFilter(e.target.value); setPage(1); }}
        >
          <option value="">All Categories</option>
          {['general', 'technical', 'billing', 'project', 'feature_request'].map((s) => (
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
      {loading ? <LoadingState /> : error ? <ErrorState message={error} onRetry={load} /> : tickets.length === 0 ? (
        <EmptyState
          icon="support_agent"
          title={hasFilters ? 'No matching tickets' : 'No support tickets yet'}
          description={hasFilters ? 'Try adjusting your search or filter selections.' : 'Create a ticket anytime you need help with billing, projects, or technical questions.'}
          action={hasFilters ? <button type="button" className="btn btn-outlined btn-sm" onClick={clearFilters}>Clear Filters</button> : undefined}
        />
      ) : (
        <>
          <div className="split-pane">
            <div className="flex-col gap-3">
              {tickets.map((t) => (
                <button key={t.id} type="button" className="card card-compact w-full" style={{ textAlign: 'left', cursor: 'pointer', borderColor: selected?.id === t.id ? 'var(--md-primary)' : undefined }} onClick={() => setSelected(t)}>
                  <div className="flex justify-between items-center wrap gap-2 mb-1"><span className="text-xs font-bold">{t.ticket_number}</span><StatusChip status={t.status} /></div>
                  <div className="font-semibold text-sm">{t.subject}</div>
                  <div className="text-xs text-muted mt-1">{t.category} · {t.priority}</div>
                </button>
              ))}
            </div>
            <div className="card">
              {!selected ? (
                <p className="text-sm text-muted mb-0">Select a ticket to view conversation history.</p>
              ) : (
                <>
                  <div className="flex justify-between items-center wrap gap-2 mb-4">
                    <h3 className="mb-0" style={{ fontSize: '1.15rem' }}>{selected.subject}</h3>
                    <StatusChip status={selected.status} />
                  </div>
                  <div className="flex-col gap-3 mb-4" style={{ maxHeight: 340, overflowY: 'auto' }}>
                    {selected.messages.map((m, idx) => (
                      <div
                        key={idx}
                        className="card card-compact"
                        style={{
                          padding: 12,
                          background: m.is_staff ? 'var(--md-primary-container)' : 'var(--md-surface-container-low)',
                          color: m.is_staff ? 'var(--md-on-primary-container)' : 'var(--md-on-surface)',
                        }}
                      >
                        <div className="flex justify-between wrap gap-2 text-xs mb-1"><strong>{m.sender_name}</strong><span>{formatDateTime(m.created_at)}</span></div>
                        <div className="text-sm" style={{ whiteSpace: 'pre-line' }}>{m.message}</div>
                      </div>
                    ))}
                  </div>
                  <form onSubmit={sendReply}>
                    <textarea className="textarea mb-2" required placeholder="Add a reply..." value={reply} onChange={(e) => setReply(e.target.value)} />
                    <button type="submit" className="btn btn-filled btn-sm">Send Reply</button>
                  </form>
                </>
              )}
            </div>
          </div>
          <PaginationBar meta={meta} onPageChange={setPage} />
        </>
      )}

      <Modal open={createOpen} title="Create Support Ticket" onClose={() => setCreateOpen(false)}>
        <form onSubmit={createTicket}>
          <div className="field"><label>Subject *</label><input className="input" required minLength={3} value={form.subject} onChange={(e) => setForm({ ...form, subject: e.target.value })} /></div>
          <div className="form-row">
            <div className="field"><label>Category</label>
              <select className="select" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>
                <option value="general">General</option><option value="technical">Technical</option><option value="billing">Billing</option><option value="project">Project</option><option value="feature_request">Feature Request</option>
              </select>
            </div>
            <div className="field"><label>Priority</label>
              <select className="select" value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value })}>
                <option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option><option value="urgent">Urgent</option>
              </select>
            </div>
          </div>
          <div className="field"><label>Details *</label><textarea className="textarea" required minLength={10} value={form.message} onChange={(e) => setForm({ ...form, message: e.target.value })} /></div>
          <div className="flex gap-2 justify-end">
            <button type="button" className="btn btn-outlined" onClick={() => setCreateOpen(false)}>Cancel</button>
            <button type="submit" className="btn btn-filled">Submit Ticket</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
