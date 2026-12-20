import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Icon } from '../../components/ui/Icon';
import { Modal } from '../../components/ui/Modal';
import { SeoHead } from '../../components/ui/SeoHead';
import { EmptyState, ErrorState, LoadingState, StatusChip } from '../../components/ui/States';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { apiRequest, downloadProtectedFile } from '../../lib/api';
import { formatCurrency, formatDate } from '../../lib/format';
import type { InvoiceItem, PaymentItem, RefundItem, User } from '../../types';

export function AdminPaymentsPage() {
  const { can } = useAuth();
  const { showToast } = useToast();
  const [items, setItems] = useState<PaymentItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [refundTarget, setRefundTarget] = useState<PaymentItem | null>(null);
  const [refundForm, setRefundForm] = useState({ amount: '', reason: '' });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<{ items: PaymentItem[] }>('/api/v1/payments?page_size=50');
      setItems(res.items);
    } catch (err: any) { setError(err.message); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);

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
      {loading ? <LoadingState /> : error ? <ErrorState message={error} onRetry={load} /> : items.length === 0 ? (
        <EmptyState
          icon="payments"
          title="No payments yet"
          description="To accept or test a Cashfree payment: create & send a Quotation (or issue an Invoice) for a customer account, then sign into the Customer Portal (/portal/quotations or /portal/invoices) to pay securely."
          action={
            <div className="flex gap-2 justify-center wrap">
              <Link to="/admin/quotations" className="btn btn-filled btn-sm">Create Quotation</Link>
              <Link to="/admin/invoices" className="btn btn-tonal btn-sm">Issue Invoice</Link>
            </div>
          }
        />
      ) : (
        <div className="table-wrap">
          <table className="data-table">
            <thead><tr><th>Payment #</th><th>Customer</th><th>Order ID</th><th>Amount</th><th>Refunded</th><th>Status</th><th>Actions</th></tr></thead>
            <tbody>
              {items.map((p) => (
                <tr key={p.id}>
                  <td className="font-semibold">{p.payment_number}</td>
                  <td><div>{p.customer_name}</div><div className="text-xs text-muted">{p.customer_email}</div></td>
                  <td className="text-xs">{p.cf_order_id_local}</td>
                  <td className="font-semibold">{formatCurrency(p.amount, p.currency)}</td>
                  <td>{p.refunded_amount > 0 ? formatCurrency(p.refunded_amount, p.currency) : '—'}</td>
                  <td><StatusChip status={p.status} /></td>
                  <td className="flex gap-2">
                    {p.status === 'pending' && (
                      <button type="button" className="btn btn-tonal btn-sm" onClick={() => void verify(p.id)}>Verify</button>
                    )}
                    {can('payments:refund') && ['paid', 'partially_refunded'].includes(p.status) && (
                      <button type="button" className="btn btn-danger btn-sm" onClick={() => {
                        setRefundTarget(p);
                        setRefundForm({ amount: String(p.amount - p.refunded_amount), reason: '' });
                      }}>Refund</button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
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
  const [items, setItems] = useState<RefundItem[]>([]);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    apiRequest<{ items: RefundItem[] }>('/api/v1/refunds').then((r) => setItems(r.items)).finally(() => setLoading(false));
  }, []);

  return (
    <div>
      <SeoHead title="Refund Tracking" noIndex />
      <div className="page-title-row"><div><h1>Refunds</h1><p className="text-muted mb-0">Track Cashfree refunds and reconciliation statuses.</p></div></div>
      {loading ? <LoadingState /> : items.length === 0 ? (
        <EmptyState icon="currency_exchange" title="No refunds recorded" description="Refunds initiated from the Payments module appear here." />
      ) : (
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
      )}
    </div>
  );
}

export function AdminInvoicesPage() {
  const { can } = useAuth();
  const { showToast } = useToast();
  const [items, setItems] = useState<InvoiceItem[]>([]);
  const [customers, setCustomers] = useState<User[]>([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ customer_id: '', description: '', amount: '', tax_rate_percent: 18, notes: '', status: 'issued' });

  const load = useCallback(async () => {
    setLoading(true);
    try { const r = await apiRequest<{ items: InvoiceItem[] }>('/api/v1/invoices?page_size=50'); setItems(r.items); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const openCreate = async () => {
    try { const c = await apiRequest<{ items: User[] }>('/api/v1/users?type=customers&page_size=100'); setCustomers(c.items); } catch { /* ignore */ }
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

  return (
    <div>
      <SeoHead title="Invoices" noIndex />
      <div className="page-title-row">
        <div><h1>Invoices</h1><p className="text-muted mb-0">Generate tax invoices and download branded ReportLab PDFs.</p></div>
        {can('invoices:write') && (
          <button type="button" className="btn btn-filled" onClick={openCreate}><Icon name="receipt_long" size={18} />Generate Invoice</button>
        )}
      </div>
      {loading ? <LoadingState /> : items.length === 0 ? (
        <EmptyState icon="receipt_long" title="No invoices yet" description="Invoices auto-generate upon verified payments or can be issued manually." />
      ) : (
        <div className="table-wrap">
          <table className="data-table">
            <thead><tr><th>Invoice #</th><th>Customer</th><th>Total</th><th>Paid</th><th>Status</th><th>Date</th><th>PDF</th></tr></thead>
            <tbody>
              {items.map((inv) => (
                <tr key={inv.id}>
                  <td className="font-semibold">{inv.invoice_number}</td>
                  <td><div>{inv.customer_name}</div><div className="text-xs text-muted">{inv.customer_email}</div></td>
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
      )}
      <Modal open={open} title="Generate Invoice" onClose={() => setOpen(false)}>
        <form onSubmit={create}>
          <div className="field"><label>Customer *</label>
            <select className="select" required value={form.customer_id} onChange={(e) => setForm({ ...form, customer_id: e.target.value })}>
              <option value="">Select customer...</option>
              {customers.map((c) => <option key={c.id} value={c.id}>{c.full_name} ({c.email})</option>)}
            </select>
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
