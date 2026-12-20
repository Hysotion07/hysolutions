import React, { useCallback, useEffect, useState } from 'react';
import { Icon } from '../../components/ui/Icon';
import { Modal } from '../../components/ui/Modal';
import { SeoHead } from '../../components/ui/SeoHead';
import { EmptyState, ErrorState, LoadingState, PaginationBar, StatusChip } from '../../components/ui/States';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { apiRequest } from '../../lib/api';
import { formatCurrency, formatDate } from '../../lib/format';
import type { EnquiryItem, LineItem, PaginationMeta, QuotationItem, User } from '../../types';

export function AdminEnquiriesPage() {
  const { can } = useAuth();
  const { showToast } = useToast();
  const [items, setItems] = useState<EnquiryItem[]>([]);
  const [meta, setMeta] = useState<PaginationMeta | null>(null);
  const [page, setPage] = useState(1);
  const [statusFilter, setStatusFilter] = useState('');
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
      if (q) p.set('q', q);
      const res = await apiRequest<{ items: EnquiryItem[]; meta: PaginationMeta }>(`/api/v1/enquiries?${p}`);
      setItems(res.items);
      setMeta(res.meta);
    } catch (err: any) { setError(err.message); }
    finally { setLoading(false); }
  }, [page, statusFilter, q]);

  useEffect(() => { void load(); }, [load]);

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
      <div className="toolbar">
        <input className="input" placeholder="Search ref, name, subject..." value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
        <select className="select" value={statusFilter} onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }}>
          <option value="">All Statuses</option>
          {['new', 'in_review', 'qualified', 'quoted', 'closed', 'archived'].map((s) => <option key={s} value={s}>{s.replace('_', ' ')}</option>)}
        </select>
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
            <div className="flex gap-2 justify-end">
              <button type="button" className="btn btn-outlined" onClick={() => setSelected(null)}>Close</button>
              {can('enquiries:write') && <button type="submit" className="btn btn-filled">Update Enquiry</button>}
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}

export function AdminQuotationsPage() {
  const { can } = useAuth();
  const { showToast } = useToast();
  const [items, setItems] = useState<QuotationItem[]>([]);
  const [customers, setCustomers] = useState<User[]>([]);
  const [enquiries, setEnquiries] = useState<EnquiryItem[]>([]);
  const [meta, setMeta] = useState<PaginationMeta | null>(null);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({
    customer_id: '', enquiry_id: '', title: '', scope_summary: '', discount_amount: 0, tax_rate_percent: 18, advance_percent: 50, terms: '50% advance to kick off development. Balance upon final milestone approval.', send_immediately: true,
    items: [{ description: '', quantity: 1, unit_price: 0 }] as LineItem[],
  });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<{ items: QuotationItem[]; meta: PaginationMeta }>(`/api/v1/quotations?page=${page}&page_size=20`);
      setItems(res.items);
      setMeta(res.meta);
    } catch (err: any) { setError(err.message); }
    finally { setLoading(false); }
  }, [page]);

  useEffect(() => { void load(); }, [load]);

  const openCreate = async () => {
    try {
      const [cRes, eRes] = await Promise.all([
        apiRequest<{ items: User[] }>('/api/v1/users?type=customers&page_size=100').catch(() => ({ items: [] })),
        apiRequest<{ items: EnquiryItem[] }>('/api/v1/enquiries?page_size=50').catch(() => ({ items: [] })),
      ]);
      setCustomers(cRes.items);
      setEnquiries(eRes.items);
    } catch { /* ignore */ }
    setOpen(true);
  };

  const subtotal = form.items.reduce((sum, it) => sum + Number(it.quantity || 0) * Number(it.unit_price || 0), 0);
  const taxable = Math.max(0, subtotal - Number(form.discount_amount || 0));
  const taxAmt = taxable * (Number(form.tax_rate_percent || 0) / 100);
  const total = taxable + taxAmt;
  const advance = total * (Number(form.advance_percent || 0) / 100);

  const createQuote = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/api/v1/quotations', {
        method: 'POST',
        body: JSON.stringify({
          ...form,
          enquiry_id: form.enquiry_id || null,
          discount_amount: Number(form.discount_amount || 0),
          tax_rate_percent: Number(form.tax_rate_percent || 0),
          advance_percent: Number(form.advance_percent || 0),
          items: form.items.map((it) => ({ description: it.description, quantity: Number(it.quantity), unit_price: Number(it.unit_price) })),
        }),
      });
      showToast('Quotation created.', 'success');
      setOpen(false);
      void load();
    } catch (err: any) { showToast(err.message, 'error'); }
  };

  const sendQuote = async (id: string) => {
    try {
      await apiRequest(`/api/v1/quotations/${id}`, { method: 'PATCH', body: JSON.stringify({ status: 'sent' }) });
      showToast('Quotation sent to customer!', 'success');
      void load();
    } catch (err: any) { showToast(err.message, 'error'); }
  };

  return (
    <div>
      <SeoHead title="Quotations" noIndex />
      <div className="page-title-row">
        <div><h1>Quotations &amp; Approvals</h1><p className="text-muted mb-0">Prepare itemized proposals with taxes, advance percentages, and customer approval tracking.</p></div>
        {can('quotations:write') && (
          <button type="button" className="btn btn-filled" onClick={openCreate}><Icon name="request_quote" size={18} />New Quotation</button>
        )}
      </div>
      {loading ? <LoadingState /> : error ? <ErrorState message={error} onRetry={load} /> : items.length === 0 ? (
        <EmptyState icon="request_quote" title="No quotations created yet" description="Create a quotation for a registered customer to start the billing and project workflow." />
      ) : (
        <>
          <div className="table-wrap">
            <table className="data-table">
              <thead><tr><th>Quote #</th><th>Client</th><th>Title</th><th>Total</th><th>Advance / Paid</th><th>Status</th><th>Action</th></tr></thead>
              <tbody>
                {items.map((q) => (
                  <tr key={q.id}>
                    <td className="font-semibold">{q.quote_number}</td>
                    <td><div>{q.customer_name}</div><div className="text-xs text-muted">{q.customer_email}</div></td>
                    <td>{q.title}</td>
                    <td className="font-semibold">{formatCurrency(q.total_amount, q.currency)}</td>
                    <td className="text-xs">Adv: {formatCurrency(q.advance_amount, q.currency)}<br />Paid: {formatCurrency(q.paid_amount, q.currency)}</td>
                    <td><StatusChip status={q.status} /></td>
                    <td>
                      {q.status === 'draft' && can('quotations:write') ? (
                        <button type="button" className="btn btn-tonal btn-sm" onClick={() => sendQuote(q.id)}>Send</button>
                      ) : <span className="text-xs text-muted">{formatDate(q.created_at)}</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <PaginationBar meta={meta} onPageChange={setPage} />
        </>
      )}

      <Modal open={open} title="Create Quotation" onClose={() => setOpen(false)} wide>
        <form onSubmit={createQuote}>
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
          <div className="field"><label>Quotation Title *</label><input className="input" required value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} /></div>
          <div className="field"><label>Scope Summary</label><textarea className="textarea" value={form.scope_summary} onChange={(e) => setForm({ ...form, scope_summary: e.target.value })} /></div>

          <div className="mb-4">
            <div className="flex justify-between items-center mb-2">
              <span className="font-semibold text-sm">Line Items</span>
              <button type="button" className="btn btn-text btn-sm" onClick={() => setForm({ ...form, items: [...form.items, { description: '', quantity: 1, unit_price: 0 }] })}>+ Add Item</button>
            </div>
            {form.items.map((it, idx) => (
              <div key={idx} className="grid mb-2" style={{ gridTemplateColumns: '2fr 0.7fr 1fr auto', gap: 8, alignItems: 'center' }}>
                <input className="input" required placeholder="Description" value={it.description} onChange={(e) => {
                  const next = [...form.items]; next[idx] = { ...next[idx], description: e.target.value }; setForm({ ...form, items: next });
                }} />
                <input className="input" type="number" min="0.1" step="any" required value={it.quantity} onChange={(e) => {
                  const next = [...form.items]; next[idx] = { ...next[idx], quantity: Number(e.target.value) }; setForm({ ...form, items: next });
                }} />
                <input className="input" type="number" min="0" step="any" required value={it.unit_price} onChange={(e) => {
                  const next = [...form.items]; next[idx] = { ...next[idx], unit_price: Number(e.target.value) }; setForm({ ...form, items: next });
                }} />
                <button type="button" className="icon-btn" disabled={form.items.length === 1} onClick={() => setForm({ ...form, items: form.items.filter((_, i) => i !== idx) })}>
                  <Icon name="delete" size={18} />
                </button>
              </div>
            ))}
          </div>

          <div className="form-row">
            <div className="field"><label>Discount (INR)</label><input type="number" min="0" className="input" value={form.discount_amount} onChange={(e) => setForm({ ...form, discount_amount: Number(e.target.value) })} /></div>
            <div className="field"><label>Tax / GST (%)</label><input type="number" min="0" max="50" className="input" value={form.tax_rate_percent} onChange={(e) => setForm({ ...form, tax_rate_percent: Number(e.target.value) })} /></div>
          </div>
          <div className="form-row">
            <div className="field"><label>Advance Required (%)</label><input type="number" min="0" max="100" className="input" value={form.advance_percent} onChange={(e) => setForm({ ...form, advance_percent: Number(e.target.value) })} /></div>
            <div className="card card-tonal card-compact" style={{ padding: 12 }}>
              <div className="text-xs text-muted">Total (incl. tax): <strong>{formatCurrency(total)}</strong></div>
              <div className="text-xs text-muted">Advance Payment: <strong>{formatCurrency(advance)}</strong></div>
            </div>
          </div>
          <div className="field"><label>Terms &amp; Conditions</label><textarea className="textarea" value={form.terms} onChange={(e) => setForm({ ...form, terms: e.target.value })} /></div>
          <label className="flex items-center gap-2 mb-4 text-sm">
            <input type="checkbox" checked={form.send_immediately} onChange={(e) => setForm({ ...form, send_immediately: e.target.checked })} />
            Send immediately to customer portal
          </label>
          <div className="flex gap-2 justify-end">
            <button type="button" className="btn btn-outlined" onClick={() => setOpen(false)}>Cancel</button>
            <button type="submit" className="btn btn-filled">Create Quotation</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
