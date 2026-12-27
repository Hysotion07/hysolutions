import React, { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Icon } from '../../components/ui/Icon';
import { Modal } from '../../components/ui/Modal';
import { SeoHead } from '../../components/ui/SeoHead';
import { EmptyState, ErrorState, LoadingState, PaginationBar, StatusChip } from '../../components/ui/States';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { apiRequest, downloadProtectedFile } from '../../lib/api';
import { fetchCustomerOptions, formatCustomerLabel, mergeCustomerOptions, type CustomerOption } from '../../lib/customers';
import { formatCurrency, formatDate, humanizeStatus } from '../../lib/format';
import type { InvoiceItem, PaginationMeta, PaymentItem, RefundItem } from '../../types';

export function AdminPaymentsPage() {
  const { can } = useAuth();
  const { showToast } = useToast();
  const canReadUsers = can('users:read');
  const [params, setParams] = useSearchParams();
  const [items, setItems] = useState<PaymentItem[]>([]);
  const [meta, setMeta] = useState<PaginationMeta | null>(null);
  const [customers, setCustomers] = useState<CustomerOption[]>([]);
  const [page, setPage] = useState(1);
  const [q, setQ] = useState(params.get('q') || '');
  const [statusFilter, setStatusFilter] = useState(params.get('status') || '');
  const [customerFilter, setCustomerFilter] = useState(params.get('customer_id') || '');
  const [quotationFilter, setQuotationFilter] = useState(params.get('quotation_id') || '');
  const [projectFilter, setProjectFilter] = useState(params.get('project_id') || '');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [refundTarget, setRefundTarget] = useState<PaymentItem | null>(null);
  const [refundForm, setRefundForm] = useState({ amount: '', reason: '' });

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const p = new URLSearchParams({ page: String(page), page_size: '25' });
      if (q.trim()) p.set('q', q.trim());
      if (statusFilter) p.set('status', statusFilter);
      if (customerFilter) p.set('customer_id', customerFilter);
      if (quotationFilter) p.set('quotation_id', quotationFilter);
      if (projectFilter) p.set('project_id', projectFilter);
      const res = await apiRequest<{ items: PaymentItem[]; meta: PaginationMeta }>(`/api/v1/payments?${p}`);
      setItems(res.items);
      setMeta(res.meta);
      setCustomers((prev) => mergeCustomerOptions(prev, res.items));
    } catch (err: any) { setError(err.message); }
    finally { setLoading(false); }
  }, [page, q, statusFilter, customerFilter, quotationFilter, projectFilter]);
  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    void fetchCustomerOptions(canReadUsers).then((list) => {
      if (list.length > 0) setCustomers((prev) => mergeCustomerOptions(list, prev.map((c) => ({ customer_id: c.id, customer_name: c.full_name, customer_email: c.email }))));
    });
  }, [canReadUsers]);

  const hasFilters = Boolean(q.trim() || statusFilter || customerFilter || quotationFilter || projectFilter);
  const clearFilters = () => {
    setQ('');
    setStatusFilter('');
    setCustomerFilter('');
    setQuotationFilter('');
    setProjectFilter('');
    setPage(1);
    setParams({}, { replace: true });
  };

  const verify = async (id: string) => {
    try {
      const res = await apiRequest<{ verified: boolean }>(`/api/v1/payments/${id}/verify`, { method: 'POST' });
      showToast(res.verified ? 'Payment verified with Cashfree!' : 'Payment still not completed on Cashfree.', res.verified ? 'success' : 'info');
      void load();
    } catch (err: any) { showToast(err.message, 'error'); }
  };

  const issueRefund = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!refundTarget) return;
    try {
      await apiRequest(`/api/v1/payments/${refundTarget.id}/refunds`, {
        method: 'POST',
        body: JSON.stringify({ amount: Number(refundForm.amount), reason: refundForm.reason }),
      });
      showToast('Refund submitted to Cashfree.', 'success');
      setRefundTarget(null);
      void load();
    } catch (err: any) { showToast(err.message, 'error'); }
  };

  return (
    <div>
      <SeoHead title="Payments" noIndex />
      <div className="page-title-row"><div><h1>Payments</h1><p className="text-muted mb-0">Server-verified Cashfree transactions, status reconciliation, and refunds.</p></div></div>
      <div className="toolbar" role="search" aria-label="Search and filter payments">
        <input
          type="search"
          className="input"
          aria-label="Search payments"
          placeholder="Search payment #, order ID, customer..."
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
        <select
          className="select"
          aria-label="Filter payments by customer"
          value={customerFilter}
          onChange={(e) => { setCustomerFilter(e.target.value); setPage(1); }}
        >
          <option value="">All Customers</option>
          {customers.map((c) => (
            <option key={c.id} value={c.id}>{formatCustomerLabel(c)}</option>
          ))}
        </select>
        {quotationFilter && (
          <button
            type="button"
            className="chip chip-primary"
            style={{ cursor: 'pointer', border: 'none' }}
            onClick={() => {
              setQuotationFilter('');
              const next = new URLSearchParams(params);
              next.delete('quotation_id');
              setParams(next, { replace: true });
              setPage(1);
            }}
          >
            Quotation filter ×
          </button>
        )}
        {projectFilter && (
          <button
            type="button"
            className="chip chip-primary"
            style={{ cursor: 'pointer', border: 'none' }}
            onClick={() => {
              setProjectFilter('');
              const next = new URLSearchParams(params);
              next.delete('project_id');
              setParams(next, { replace: true });
              setPage(1);
            }}
          >
            Project filter ×
          </button>
        )}
        {hasFilters && (
          <button type="button" className="btn btn-text btn-sm" onClick={clearFilters}>
            <Icon name="close" size={16} />
            Clear
          </button>
        )}
      </div>
      {loading ? <LoadingState /> : error ? <ErrorState message={error} onRetry={load} /> : items.length === 0 ? (
        <EmptyState
          icon="payments"
          title={hasFilters ? 'No matching payments' : 'No payments yet'}
          description={hasFilters
            ? 'Try adjusting your search, status, or customer filter.'
            : 'To accept or test a Cashfree payment: create & send a Quotation (or issue an Invoice) for a customer account, then sign into the Customer Portal (/portal/quotations or /portal/invoices) to pay securely.'}
          action={hasFilters ? (
            <button type="button" className="btn btn-outlined btn-sm" onClick={clearFilters}>Clear Filters</button>
          ) : (
            <div className="flex gap-2 justify-center wrap">
              <Link to="/admin/quotations" className="btn btn-filled btn-sm">Create Quotation</Link>
              <Link to="/admin/invoices" className="btn btn-tonal btn-sm">Issue Invoice</Link>
            </div>
          )}
        />
      ) : (
        <>
          <div className="table-wrap">
            <table className="data-table">
              <thead><tr><th>Payment #</th><th>Customer</th><th>Order / Ref</th><th>Amount</th><th>Refunded</th><th>Status</th><th>Actions</th></tr></thead>
              <tbody>
                {items.map((p) => (
                  <tr key={p.id}>
                    <td className="font-semibold">{p.payment_number}</td>
                    <td><div>{p.customer_name}</div><div className="text-xs text-muted">{p.customer_email}</div></td>
                    <td>
                      <div className="text-xs">{p.cf_order_id_local}</div>
                      <div className="flex gap-1 wrap mt-1">
                        {p.quote_number && <span className="chip chip-primary">{p.quote_number}</span>}
                        {p.project_code && <span className="chip">{p.project_code}</span>}
                      </div>
                    </td>
                    <td className="font-semibold">{formatCurrency(p.amount, p.currency)}</td>
                    <td>{p.refunded_amount > 0 ? formatCurrency(p.refunded_amount, p.currency) : '—'}</td>
                    <td><StatusChip status={p.status} /></td>
                    <td>
                      <div className="flex gap-2 wrap">
                        {p.status === 'pending' && (
                          <button type="button" className="btn btn-tonal btn-sm" onClick={() => void verify(p.id)}>Verify</button>
                        )}
                        {can('payments:refund') && ['paid', 'partially_refunded'].includes(p.status) && (
                          <button type="button" className="btn btn-danger btn-sm" onClick={() => {
                            setRefundTarget(p);
                            setRefundForm({ amount: String(p.amount - p.refunded_amount), reason: '' });
                          }}>Refund</button>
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

      <Modal open={!!refundTarget} title={`Refund ${refundTarget?.payment_number || ''}`} onClose={() => setRefundTarget(null)}>
        <form onSubmit={issueRefund}>
          <div className="field"><label>Refund Amount *</label><input type="number" step="0.01" min="0.01" className="input" required value={refundForm.amount} onChange={(e) => setRefundForm({ ...refundForm, amount: e.target.value })} /></div>
          <div className="field"><label>Reason *</label><textarea className="textarea" required minLength={3} value={refundForm.reason} onChange={(e) => setRefundForm({ ...refundForm, reason: e.target.value })} /></div>
          <div className="flex gap-2 justify-end">
            <button type="button" className="btn btn-outlined" onClick={() => setRefundTarget(null)}>Cancel</button>
            <button type="submit" className="btn btn-danger">Submit Refund</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

export function AdminRefundsPage() {
  const { can } = useAuth();
  const canReadUsers = can('users:read');
  const [items, setItems] = useState<RefundItem[]>([]);
  const [meta, setMeta] = useState<PaginationMeta | null>(null);
  const [customers, setCustomers] = useState<CustomerOption[]>([]);
  const [page, setPage] = useState(1);
  const [q, setQ] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [customerFilter, setCustomerFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const p = new URLSearchParams({ page: String(page), page_size: '25' });
      if (q.trim()) p.set('q', q.trim());
      if (statusFilter) p.set('status', statusFilter);
      if (customerFilter) p.set('customer_id', customerFilter);
      const r = await apiRequest<{ items: RefundItem[]; meta: PaginationMeta }>(`/api/v1/refunds?${p}`);
      setItems(r.items);
      setMeta(r.meta || null);
    } catch (err: any) {
      setError(err.message || 'Failed to load refunds.');
    } finally {
      setLoading(false);
    }
  }, [page, q, statusFilter, customerFilter]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    void fetchCustomerOptions(canReadUsers).then((list) => {
      if (list.length > 0) setCustomers(list);
    });
  }, [canReadUsers]);

  const hasFilters = Boolean(q.trim() || statusFilter || customerFilter);
  const clearFilters = () => {
    setQ('');
    setStatusFilter('');
    setCustomerFilter('');
    setPage(1);
  };

  return (
    <div>
      <SeoHead title="Refund Tracking" noIndex />
      <div className="page-title-row"><div><h1>Refunds</h1><p className="text-muted mb-0">Track Cashfree refunds and reconciliation statuses.</p></div></div>
      <div className="toolbar" role="search" aria-label="Search and filter refunds">
        <input
          type="search"
          className="input"
          aria-label="Search refunds"
          placeholder="Search refund ID, payment #, customer..."
          value={q}
          onChange={(e) => { setQ(e.target.value); setPage(1); }}
        />
        <select
          className="select"
          aria-label="Filter refunds by status"
          value={statusFilter}
          onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }}
        >
          <option value="">All Statuses</option>
          {['pending', 'processed', 'failed'].map((s) => (
            <option key={s} value={s}>{humanizeStatus(s)}</option>
          ))}
        </select>
        <select
          className="select"
          aria-label="Filter refunds by customer"
          value={customerFilter}
          onChange={(e) => { setCustomerFilter(e.target.value); setPage(1); }}
        >
          <option value="">All Customers</option>
          {customers.map((c) => (
            <option key={c.id} value={c.id}>{formatCustomerLabel(c)}</option>
          ))}
        </select>
        {hasFilters && (
          <button type="button" className="btn btn-text btn-sm" onClick={clearFilters}>
            <Icon name="close" size={16} />
            Clear
          </button>
        )}
      </div>
      {loading ? <LoadingState /> : error ? <ErrorState message={error} onRetry={load} /> : items.length === 0 ? (
        <EmptyState
          icon="currency_exchange"
          title={hasFilters ? 'No matching refunds' : 'No refunds recorded'}
          description={hasFilters ? 'Try adjusting your search or filters.' : 'Refunds initiated from the Payments module appear here.'}
          action={hasFilters ? <button type="button" className="btn btn-outlined btn-sm" onClick={clearFilters}>Clear Filters</button> : undefined}
        />
      ) : (
        <>
          <div className="table-wrap">
            <table className="data-table">
              <thead><tr><th>Refund ID</th><th>Payment #</th><th>Customer</th><th>Amount</th><th>Reason</th><th>Status</th><th>Date</th></tr></thead>
              <tbody>
                {items.map((r) => (
                  <tr key={r.id}>
                    <td className="font-semibold">{r.refund_id_local}</td>
                    <td>{r.payment_number}</td>
                    <td>{r.customer_name}</td>
                    <td>{formatCurrency(r.amount, r.currency)}</td>
                    <td>{r.reason}</td>
                    <td><StatusChip status={r.status} /></td>
                    <td>{formatDate(r.created_at)}</td>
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

export function AdminInvoicesPage() {
  const { can } = useAuth();
  const { showToast } = useToast();
  const canReadUsers = can('users:read');
  const [items, setItems] = useState<InvoiceItem[]>([]);
  const [meta, setMeta] = useState<PaginationMeta | null>(null);
  const [customers, setCustomers] = useState<CustomerOption[]>([]);
  const [modalCustomers, setModalCustomers] = useState<CustomerOption[]>([]);
  const [page, setPage] = useState(1);
  const [q, setQ] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [customerFilter, setCustomerFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ customer_id: '', description: '', amount: '', tax_rate_percent: 18, notes: '', status: 'issued' });

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const p = new URLSearchParams({ page: String(page), page_size: '25' });
      if (q.trim()) p.set('q', q.trim());
      if (statusFilter) p.set('status', statusFilter);
      if (customerFilter) p.set('customer_id', customerFilter);
      const r = await apiRequest<{ items: InvoiceItem[]; meta: PaginationMeta }>(`/api/v1/invoices?${p}`);
      setItems(r.items);
      setMeta(r.meta);
      setCustomers((prev) => mergeCustomerOptions(prev, r.items));
    } catch (err: any) {
      setError(err.message || 'Failed to load invoices.');
    } finally { setLoading(false); }
  }, [page, q, statusFilter, customerFilter]);
  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    void fetchCustomerOptions(canReadUsers).then((list) => {
      if (list.length > 0) setCustomers((prev) => mergeCustomerOptions(list, prev.map((c) => ({ customer_id: c.id, customer_name: c.full_name, customer_email: c.email }))));
    });
  }, [canReadUsers]);

  const openCreate = async () => {
    const list = await fetchCustomerOptions(canReadUsers);
    setModalCustomers(mergeCustomerOptions(list, items));
    setOpen(true);
  };

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/api/v1/invoices', {
        method: 'POST',
        body: JSON.stringify({
          customer_id: form.customer_id,
          items: [{ description: form.description, quantity: 1, unit_price: Number(form.amount) }],
          tax_rate_percent: Number(form.tax_rate_percent || 0),
          notes: form.notes,
          status: form.status,
        }),
      });
      showToast('Invoice generated.', 'success');
      setOpen(false);
      void load();
    } catch (err: any) { showToast(err.message, 'error'); }
  };

  const hasFilters = Boolean(q.trim() || statusFilter || customerFilter);
  const clearFilters = () => {
    setQ('');
    setStatusFilter('');
    setCustomerFilter('');
    setPage(1);
  };

  return (
    <div>
      <SeoHead title="Invoices" noIndex />
      <div className="page-title-row">
        <div><h1>Invoices</h1><p className="text-muted mb-0">Generate tax invoices and download branded ReportLab PDFs.</p></div>
        {can('invoices:write') && (
          <button type="button" className="btn btn-filled" onClick={openCreate}><Icon name="receipt_long" size={18} />Generate Invoice</button>
        )}
      </div>
      <div className="toolbar" role="search" aria-label="Search and filter invoices">
        <input
          type="search"
          className="input"
          aria-label="Search invoices"
          placeholder="Search invoice #, project, customer..."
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
          {['draft', 'issued', 'partially_paid', 'paid', 'refunded', 'cancelled', 'void'].map((s) => (
            <option key={s} value={s}>{humanizeStatus(s)}</option>
          ))}
        </select>
        <select
          className="select"
          aria-label="Filter invoices by customer"
          value={customerFilter}
          onChange={(e) => { setCustomerFilter(e.target.value); setPage(1); }}
        >
          <option value="">All Customers</option>
          {customers.map((c) => (
            <option key={c.id} value={c.id}>{formatCustomerLabel(c)}</option>
          ))}
        </select>
        {hasFilters && (
          <button type="button" className="btn btn-text btn-sm" onClick={clearFilters}>
            <Icon name="close" size={16} />
            Clear
          </button>
        )}
      </div>
      {loading ? <LoadingState /> : error ? <ErrorState message={error} onRetry={load} /> : items.length === 0 ? (
        <EmptyState
          icon="receipt_long"
          title={hasFilters ? 'No matching invoices' : 'No invoices yet'}
          description={hasFilters ? 'Try adjusting your search or filter selections.' : 'Invoices auto-generate upon verified payments or can be issued manually.'}
          action={hasFilters ? <button type="button" className="btn btn-outlined btn-sm" onClick={clearFilters}>Clear Filters</button> : undefined}
        />
      ) : (
        <>
          <div className="table-wrap">
            <table className="data-table">
              <thead><tr><th>Invoice #</th><th>Customer</th><th>Project</th><th>Total</th><th>Paid</th><th>Status</th><th>Date</th><th>Actions</th></tr></thead>
              <tbody>
                {items.map((inv) => (
                  <tr key={inv.id}>
                    <td className="font-semibold">{inv.invoice_number}</td>
                    <td><div>{inv.customer_name}</div><div className="text-xs text-muted">{inv.customer_email}</div></td>
                    <td>{inv.project_code || '—'}</td>
                    <td className="font-semibold">{formatCurrency(inv.total_amount, inv.currency)}</td>
                    <td>{formatCurrency(inv.amount_paid, inv.currency)}</td>
                    <td><StatusChip status={inv.status} /></td>
                    <td>{formatDate(inv.issue_date)}</td>
                    <td>
                      <button type="button" className="btn btn-outlined btn-sm" onClick={() => void downloadProtectedFile(`/api/v1/invoices/${inv.id}/pdf`, `${inv.invoice_number}.pdf`)}>
                        <Icon name="download" size={16} />PDF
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
      <Modal open={open} title="Generate Invoice" onClose={() => setOpen(false)}>
        <form onSubmit={create}>
          <div className="field"><label>Customer *</label>
            <select className="select" required value={form.customer_id} onChange={(e) => setForm({ ...form, customer_id: e.target.value })}>
              <option value="">Select customer...</option>
              {(modalCustomers.length > 0 ? modalCustomers : customers).map((c) => (
                <option key={c.id} value={c.id}>{formatCustomerLabel(c)}</option>
              ))}
            </select>
            {modalCustomers.length === 0 && customers.length === 0 && (
              <span className="field-hint">No customer accounts found yet. Register or add a customer first.</span>
            )}
          </div>
          <div className="field"><label>Description *</label><input className="input" required value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></div>
          <div className="form-row">
            <div className="field"><label>Amount (before tax) *</label><input type="number" min="0" step="0.01" className="input" required value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} /></div>
            <div className="field"><label>GST / Tax (%)</label><input type="number" min="0" max="50" className="input" value={form.tax_rate_percent} onChange={(e) => setForm({ ...form, tax_rate_percent: Number(e.target.value) })} /></div>
          </div>
          <div className="field"><label>Status</label>
            <select className="select" value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>
              <option value="issued">Issued (Unpaid)</option><option value="paid">Paid</option><option value="draft">Draft</option>
            </select>
          </div>
          <div className="field"><label>Notes</label><textarea className="textarea" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></div>
          <div className="flex gap-2 justify-end">
            <button type="button" className="btn btn-outlined" onClick={() => setOpen(false)}>Cancel</button>
            <button type="submit" className="btn btn-filled">Create Invoice</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
