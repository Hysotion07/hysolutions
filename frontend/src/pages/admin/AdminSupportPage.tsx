import React, { useCallback, useEffect, useState } from 'react';
import { SeoHead } from '../../components/ui/SeoHead';
import { EmptyState, LoadingState, StatusChip } from '../../components/ui/States';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { apiRequest } from '../../lib/api';
import { formatDateTime } from '../../lib/format';
import type { TicketItem } from '../../types';

export function AdminSupportPage() {
  const { can } = useAuth();
  const { showToast } = useToast();
  const [tickets, setTickets] = useState<TicketItem[]>([]);
  const [selected, setSelected] = useState<TicketItem | null>(null);
  const [reply, setReply] = useState('');
  const [isInternal, setIsInternal] = useState(false);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const r = await apiRequest<{ items: TicketItem[] }>('/api/v1/tickets?page_size=50');
      setTickets(r.items);
      if (selected) {
        const refreshed = r.items.find((t) => t.id === selected.id);
        if (refreshed) setSelected(refreshed);
      }
    } finally { setLoading(false); }
  }, [selected]);

  useEffect(() => {
    apiRequest<{ items: TicketItem[] }>('/api/v1/tickets?page_size=50')
      .then((r) => setTickets(r.items))
      .finally(() => setLoading(false));
  }, []);

  const sendReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected || !reply.trim()) return;
    try {
      const updated = await apiRequest<TicketItem>(`/api/v1/tickets/${selected.id}/reply`, {
        method: 'POST',
        body: JSON.stringify({ message: reply, is_internal: isInternal }),
      });
      setSelected(updated);
      setTickets((prev) => prev.map((t) => (t.id === updated.id ? updated : t)));
      setReply('');
      showToast(isInternal ? 'Internal note saved.' : 'Reply sent to customer.', 'success');
    } catch (err: any) { showToast(err.message, 'error'); }
  };

  const changeStatus = async (status: string) => {
    if (!selected) return;
    const updated = await apiRequest<TicketItem>(`/api/v1/tickets/${selected.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    });
    setSelected(updated);
    setTickets((prev) => prev.map((t) => (t.id === updated.id ? updated : t)));
    showToast('Ticket status updated.', 'success');
  };

  return (
    <div>
      <SeoHead title="Support Tickets" noIndex />
      <div className="page-title-row"><div><h1>Support Tickets</h1><p className="text-muted mb-0">Respond to customers and leave internal-only notes hidden from portals.</p></div></div>
      {loading ? <LoadingState /> : tickets.length === 0 ? (
        <EmptyState icon="support_agent" title="No support tickets" description="Customer requests submitted from the portal appear here." />
      ) : (
        <div className="grid grid-2" style={{ alignItems: 'start', gridTemplateColumns: 'minmax(280px, 0.9fr) minmax(320px, 1.3fr)' }}>
          <div className="flex-col gap-3">
            {tickets.map((t) => (
              <button
                key={t.id}
                type="button"
                className="card card-compact w-full"
                style={{
                  textAlign: 'left',
                  cursor: 'pointer',
                  borderColor: selected?.id === t.id ? 'var(--md-primary)' : undefined,
                  background: selected?.id === t.id ? 'var(--md-surface-container-low)' : undefined,
                }}
                onClick={() => setSelected(t)}
              >
                <div className="flex justify-between items-center mb-1">
                  <span className="text-xs font-bold">{t.ticket_number}</span>
                  <StatusChip status={t.status} />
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
                <div className="flex justify-between items-start wrap gap-2 mb-4" style={{ borderBottom: '1px solid var(--md-outline-variant)', paddingBottom: 12 }}>
                  <div>
                    <div className="text-xs text-muted">{selected.ticket_number} · {selected.customer_email}</div>
                    <h3 className="mb-0" style={{ fontSize: '1.15rem' }}>{selected.subject}</h3>
                  </div>
                  {can('tickets:write') && (
                    <select className="select" style={{ maxWidth: 165, minHeight: 36 }} value={selected.status} onChange={(e) => void changeStatus(e.target.value)}>
                      {['open', 'in_progress', 'waiting_customer', 'resolved', 'closed'].map((s) => <option key={s} value={s}>{s.replace('_', ' ')}</option>)}
                    </select>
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
                      }}
                    >
                      <div className="flex justify-between text-xs mb-1">
                        <strong>{m.sender_name} {m.is_internal ? '(Internal Note)' : m.is_staff ? '(Staff)' : ''}</strong>
                        <span>{formatDateTime(m.created_at)}</span>
                      </div>
                      <div className="text-sm" style={{ whiteSpace: 'pre-line' }}>{m.message}</div>
                    </div>
                  ))}
                </div>

                {can('tickets:write') && (
                  <form onSubmit={sendReply}>
                    <textarea className="textarea mb-2" required placeholder="Write a reply or internal note..." value={reply} onChange={(e) => setReply(e.target.value)} />
                    <div className="flex justify-between items-center wrap gap-2">
                      <label className="flex items-center gap-2 text-xs">
                        <input type="checkbox" checked={isInternal} onChange={(e) => setIsInternal(e.target.checked)} />
                        Internal staff note (hidden from customer)
                      </label>
                      <button type="submit" className="btn btn-filled btn-sm">{isInternal ? 'Save Note' : 'Send Reply'}</button>
                    </div>
                  </form>
                )}
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
