import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Icon } from '../../components/ui/Icon';
import { SeoHead } from '../../components/ui/SeoHead';
import { ErrorState, LoadingState, StatusChip } from '../../components/ui/States';
import { apiRequest } from '../../lib/api';
import { formatCurrency, formatDateTime, humanizeStatus } from '../../lib/format';

export function AdminDashboardPage() {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await apiRequest('/api/v1/analytics/dashboard');
      setData(res);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  if (loading) return <LoadingState label="Aggregating live business analytics..." />;
  if (error) return <ErrorState message={error} onRetry={load} />;

  const m = data.metrics || {};

  return (
    <div className="animate-in">
      <SeoHead title="Admin Dashboard" noIndex />
      <div className="page-title-row">
        <div>
          <h1>Business Overview</h1>
          <p className="text-muted mb-0">Live metrics aggregated from Cloud Firestore collections.</p>
        </div>
        <div className="flex gap-2 wrap">
          <Link to="/admin/quotations" className="btn btn-outlined btn-sm">
            <Icon name="request_quote" size={18} />
            Quotations
          </Link>
          <Link to="/admin/projects" className="btn btn-gradient btn-sm">
            <Icon name="workspaces" size={18} />
            Projects
          </Link>
        </div>
      </div>

      <div className="grid grid-4 mb-6">
        <div className="stat-card">
          <div>
            <div className="stat-label">Net Revenue</div>
            <div className="stat-value">{formatCurrency(m.net_revenue || 0)}</div>
            <div className="text-xs text-muted mt-2">Refunds: {formatCurrency(m.total_refunds || 0)}</div>
          </div>
          <span className="icon-badge mb-0" style={{ marginBottom: 0 }}><Icon name="payments" /></span>
        </div>
        <div className="stat-card">
          <div>
            <div className="stat-label">Active Projects</div>
            <div className="stat-value">{m.active_projects ?? 0}</div>
            <div className="text-xs text-muted mt-2">{m.total_projects ?? 0} total projects</div>
          </div>
          <span className="icon-badge violet mb-0" style={{ marginBottom: 0 }}><Icon name="rocket_launch" /></span>
        </div>
        <div className="stat-card">
          <div>
            <div className="stat-label">Open Enquiries</div>
            <div className="stat-value">{m.open_enquiries ?? 0}</div>
            <div className="text-xs text-muted mt-2">{m.approved_quotations ?? 0} approved quotes</div>
          </div>
          <span className="icon-badge blue mb-0" style={{ marginBottom: 0 }}><Icon name="forum" /></span>
        </div>
        <div className="stat-card">
          <div>
            <div className="stat-label">Open Support Tickets</div>
            <div className="stat-value">{m.open_tickets ?? 0}</div>
            <div className="text-xs text-muted mt-2">{m.total_customers ?? 0} customers · {m.unpaid_invoices ?? 0} unpaid inv.</div>
          </div>
          <span className="icon-badge mb-0" style={{ marginBottom: 0 }}><Icon name="support_agent" /></span>
        </div>
      </div>

      <div className="grid grid-2 mb-6">
        <div className="card">
          <h3 style={{ fontSize: '1.1rem' }}>6-Month Net Revenue Trend</h3>
          <div style={{ width: '100%', height: 260 }}>
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={data.revenue_series || []}>
                <defs>
                  <linearGradient id="hyRevGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#2864B4" stopOpacity={0.34} />
                    <stop offset="95%" stopColor="#2864B4" stopOpacity={0.0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" opacity={0.45} />
                <XAxis dataKey="month" fontSize={12} axisLine={false} tickLine={false} />
                <YAxis fontSize={12} axisLine={false} tickLine={false} />
                <Tooltip
                  formatter={(val: any) => formatCurrency(Number(val))}
                  contentStyle={{
                    backgroundColor: 'var(--md-surface-container-lowest)',
                    border: '1px solid var(--md-outline-variant)',
                    borderRadius: 12,
                    color: 'var(--md-on-surface)',
                    boxShadow: 'var(--md-elevation-2)',
                  }}
                />
                <Area type="monotone" dataKey="revenue" stroke="var(--md-tertiary)" strokeWidth={2.5} fill="url(#hyRevGrad)" />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="card">
          <h3 style={{ fontSize: '1.1rem' }}>Projects by Status</h3>
          <div style={{ width: '100%', height: 260 }}>
            {(data.project_breakdown || []).length === 0 ? (
              <div className="flex items-center justify-center text-sm text-muted" style={{ height: '100%' }}>
                No projects created yet.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={(data.project_breakdown || []).map((b: any) => ({ name: humanizeStatus(b.status), count: b.count }))}>
                  <CartesianGrid strokeDasharray="3 3" opacity={0.45} />
                  <XAxis dataKey="name" fontSize={12} axisLine={false} tickLine={false} />
                  <YAxis allowDecimals={false} fontSize={12} axisLine={false} tickLine={false} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: 'var(--md-surface-container-lowest)',
                      border: '1px solid var(--md-outline-variant)',
                      borderRadius: 12,
                      color: 'var(--md-on-surface)',
                      boxShadow: 'var(--md-elevation-2)',
                    }}
                  />
                  <Bar dataKey="count" fill="var(--md-tertiary)" radius={[8, 8, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>
      </div>

      <div className="grid grid-2">
        <div className="card">
          <div className="flex items-center justify-between mb-4">
            <h3 className="mb-0" style={{ fontSize: '1.1rem' }}>Recent Enquiries</h3>
            <Link to="/admin/enquiries" className="text-sm font-medium">View all →</Link>
          </div>
          {(data.recent_enquiries || []).length === 0 ? (
            <p className="text-sm text-muted mb-0">No enquiries submitted yet.</p>
          ) : (
            <div className="flex-col gap-3">
              {data.recent_enquiries.map((e: any) => (
                <div key={e.id} className="flex items-center justify-between gap-3" style={{ borderBottom: '1px solid var(--md-outline-variant)', paddingBottom: 10 }}>
                  <div>
                    <div className="font-semibold text-sm">{e.subject}</div>
                    <div className="text-xs text-muted">{e.reference_no} · {e.name}</div>
                  </div>
                  <StatusChip status={e.status} />
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="card">
          <div className="flex items-center justify-between mb-4">
            <h3 className="mb-0" style={{ fontSize: '1.1rem' }}>Recent Audit Activity</h3>
            <Link to="/admin/audit-logs" className="text-sm font-medium">View logs →</Link>
          </div>
          {(data.recent_activity || []).length === 0 ? (
            <p className="text-sm text-muted mb-0">No activity recorded yet.</p>
          ) : (
            <div className="flex-col gap-3">
              {data.recent_activity.map((log: any) => (
                <div key={log.id} style={{ borderBottom: '1px solid var(--md-outline-variant)', paddingBottom: 10 }}>
                  <div className="text-sm font-medium">{log.summary || log.action}</div>
                  <div className="text-xs text-muted">{log.actor_email} · {formatDateTime(log.created_at)}</div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
