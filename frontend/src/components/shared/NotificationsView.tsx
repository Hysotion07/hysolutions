import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { apiRequest } from '../../lib/api';
import { formatDateTime } from '../../lib/format';
import type { NotificationItem } from '../../types';
import { Icon } from '../ui/Icon';
import { Modal } from '../ui/Modal';
import { SeoHead } from '../ui/SeoHead';
import { EmptyState, ErrorState, LoadingState } from '../ui/States';

export function NotificationsView({ allowBroadcast = false }: { allowBroadcast?: boolean }) {
  const { can } = useAuth();
  const { showToast } = useToast();
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [broadcastOpen, setBroadcastOpen] = useState(false);
  const [form, setForm] = useState({ title: '', message: '', target_role: '', link: '', send_email_alert: false });
  const [submitting, setSubmitting] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await apiRequest<{ items: NotificationItem[] }>('/api/v1/notifications?limit=100');
      setItems(res.items);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const markRead = async (id: string) => {
    await apiRequest(`/api/v1/notifications/${id}/read`, { method: 'PATCH' });
    setItems((prev) => prev.map((n) => (n.id === id ? { ...n, is_read: true } : n)));
  };

  const markAllRead = async () => {
    await apiRequest('/api/v1/notifications/read-all', { method: 'POST' });
    setItems((prev) => prev.map((n) => ({ ...n, is_read: true })));
    showToast('All notifications marked as read.', 'success');
  };

  const sendBroadcast = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const res = await apiRequest<{ sent_count: number }>('/api/v1/notifications/broadcast', {
        method: 'POST',
        body: JSON.stringify({
          title: form.title,
          message: form.message,
          link: form.link,
          target_role: form.target_role || null,
          send_email_alert: form.send_email_alert,
        }),
      });
      showToast(`Sent to ${res.sent_count} recipient(s).`, 'success');
      setBroadcastOpen(false);
      setForm({ title: '', message: '', target_role: '', link: '', send_email_alert: false });
      void load();
    } catch (err: any) {
      showToast(err.message, 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div>
      <SeoHead title="Notifications" noIndex />
      <div className="page-title-row">
        <div>
          <h1>Notifications</h1>
          <p className="text-muted mb-0">Real-time updates across enquiries, quotations, projects, payments, and support.</p>
        </div>
        <div className="flex gap-2 wrap">
          <button type="button" className="btn btn-outlined btn-sm" onClick={markAllRead}>
            <Icon name="done_all" size={18} />
            Mark All Read
          </button>
          {allowBroadcast && can('notifications:write') && (
            <button type="button" className="btn btn-filled btn-sm" onClick={() => setBroadcastOpen(true)}>
              <Icon name="campaign" size={18} />
              Send Announcement
            </button>
          )}
        </div>
      </div>

      {loading ? (
        <LoadingState />
      ) : error ? (
        <ErrorState message={error} onRetry={load} />
      ) : items.length === 0 ? (
        <EmptyState icon="notifications_none" title="You are all caught up" description="New alerts for projects, payments, quotations, and tickets will appear here." />
      ) : (
        <div className="flex-col gap-3">
          {items.map((n) => (
            <div
              key={n.id}
              className="card card-compact flex items-center justify-between gap-4 wrap"
              style={{
                borderColor: n.is_read ? undefined : 'var(--md-primary)',
                background: n.is_read ? undefined : 'var(--md-surface-container-low)',
              }}
            >
              <div style={{ flex: '1 1 220px', minWidth: 0 }}>
                <div className="flex items-center wrap gap-2 mb-1">
                  {!n.is_read && <span className="chip chip-primary">New</span>}
                  <span className="chip">{n.category}</span>
                  <span className="text-xs text-muted">{formatDateTime(n.created_at)}</span>
                </div>
                <div className="font-semibold">{n.title}</div>
                <p className="text-sm text-muted mb-0">{n.message}</p>
              </div>
              <div className="flex gap-2">
                {n.link && (
                  <Link to={n.link} className="btn btn-tonal btn-sm" onClick={() => !n.is_read && void markRead(n.id)}>
                    Open
                  </Link>
                )}
                {!n.is_read && (
                  <button type="button" className="btn btn-outlined btn-sm" onClick={() => void markRead(n.id)}>
                    Mark Read
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      <Modal open={broadcastOpen} title="Send Notification Broadcast" onClose={() => setBroadcastOpen(false)}>
        <form onSubmit={sendBroadcast}>
          <div className="field">
            <label htmlFor="nb-title">Title</label>
            <input id="nb-title" className="input" required value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
          </div>
          <div className="field">
            <label htmlFor="nb-msg">Message</label>
            <textarea id="nb-msg" className="textarea" required value={form.message} onChange={(e) => setForm({ ...form, message: e.target.value })} />
          </div>
          <div className="form-row">
            <div className="field">
              <label htmlFor="nb-role">Target Audience</label>
              <select id="nb-role" className="select" value={form.target_role} onChange={(e) => setForm({ ...form, target_role: e.target.value })}>
                <option value="">All active users</option>
                <option value="customer">Customers only</option>
                <option value="manager">Managers</option>
                <option value="project_manager">Project Managers</option>
                <option value="support_staff">Support Staff</option>
                <option value="finance_admin">Finance Admins</option>
              </select>
            </div>
            <div className="field">
              <label htmlFor="nb-link">Optional Link Path</label>
              <input id="nb-link" className="input" placeholder="/portal/projects" value={form.link} onChange={(e) => setForm({ ...form, link: e.target.value })} />
            </div>
          </div>
          <label className="flex items-center gap-2 mb-4 text-sm">
            <input type="checkbox" checked={form.send_email_alert} onChange={(e) => setForm({ ...form, send_email_alert: e.target.checked })} />
            Also send email notification using configured provider
          </label>
          <div className="flex gap-2 justify-end">
            <button type="button" className="btn btn-outlined" onClick={() => setBroadcastOpen(false)}>Cancel</button>
            <button type="submit" className="btn btn-filled" disabled={submitting}>{submitting ? 'Sending...' : 'Send Notification'}</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
