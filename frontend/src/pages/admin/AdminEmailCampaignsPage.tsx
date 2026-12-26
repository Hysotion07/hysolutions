import React, { useCallback, useEffect, useState } from 'react';
import { Icon } from '../../components/ui/Icon';
import { Modal } from '../../components/ui/Modal';
import { SeoHead } from '../../components/ui/SeoHead';
import { EmptyState, ErrorState, LoadingState, PaginationBar, StatusChip } from '../../components/ui/States';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { apiRequest } from '../../lib/api';
import { formatDateTime, humanizeStatus } from '../../lib/format';
import type {
  EmailCampaignItem,
  EmailJobItem,
  EmailLogItem,
  EmailOverviewResponse,
  EmailSuppressionItem,
  EmailTemplateMeta,
  PaginationMeta,
  ResendAudienceInfo,
  User,
} from '../../types';

type TabKey = 'overview' | 'campaigns' | 'logs' | 'automation';

const CAMPAIGN_TYPES: Array<{ value: EmailCampaignItem['campaign_type']; label: string }> = [
  { value: 'promotion', label: 'Offer / Promotion' },
  { value: 'service_announcement', label: 'New Service / Announcement' },
  { value: 'website_update', label: 'Website Update' },
  { value: 'offer', label: 'Special Deal' },
  { value: 'newsletter', label: 'Newsletter' },
];

const RECIPIENT_MODES: Array<{ value: EmailCampaignItem['recipient_mode']; label: string; hint: string }> = [
  { value: 'consented_all', label: 'All Marketing-Consented Users', hint: 'Only active users with explicit consent and not unsubscribed.' },
  { value: 'promotional', label: 'Promotional Opt-Ins', hint: 'Users opted into promotional offers.' },
  { value: 'newsletter', label: 'Newsletter Subscribers', hint: 'Users opted into the newsletter.' },
  { value: 'product_updates', label: 'Product Update Opt-Ins', hint: 'Users with product updates enabled (and not unsubscribed).' },
  { value: 'verified_customers', label: 'Verified + Consented Customers', hint: 'Email verified AND marketing consented.' },
  { value: 'selected_users', label: 'Selected Users', hint: 'Choose specific accounts (consent & suppression still enforced).' },
  { value: 'manual_emails', label: 'Manual Email List', hint: 'Comma/newline emails (consent confirmation required).' },
  { value: 'resend_audience', label: 'Resend Broadcast Segment', hint: 'Send via Resend Broadcasts API to a configured Segment/Audience.' },
];

const EMPTY_FORM = {
  name: '',
  campaign_type: 'promotion' as EmailCampaignItem['campaign_type'],
  template_name: 'hy-promotion' as EmailCampaignItem['template_name'],
  subject: '',
  campaign_title: '',
  campaign_description: '',
  custom_html_note: '',
  banner_url: '',
  campaign_url: 'https://hysolutions.co.in/',
  button_text: 'EXPLORE HY SOLUTIONS',
  recipient_mode: 'consented_all' as EmailCampaignItem['recipient_mode'],
  selected_user_ids: [] as string[],
  manual_emails_text: '',
  manual_consent_confirmed: false,
  use_resend_broadcast: false,
  resend_audience_id: '',
};

export function AdminEmailCampaignsPage() {
  const { user, can } = useAuth();
  const { showToast } = useToast();
  const canWrite = can('emails:write');

  const [tab, setTab] = useState<TabKey>('overview');
  const [overview, setOverview] = useState<EmailOverviewResponse | null>(null);
  const [audiences, setAudiences] = useState<ResendAudienceInfo | null>(null);
  const [templates, setTemplates] = useState<EmailTemplateMeta[]>([]);
  const [usersList, setUsersList] = useState<User[]>([]);

  // Campaigns state
  const [campaigns, setCampaigns] = useState<EmailCampaignItem[]>([]);
  const [campMeta, setCampMeta] = useState<PaginationMeta | null>(null);
  const [campPage, setCampPage] = useState(1);
  const [campStatus, setCampStatus] = useState('');
  const [campQuery, setCampQuery] = useState('');

  // Logs state
  const [logs, setLogs] = useState<EmailLogItem[]>([]);
  const [logMeta, setLogMeta] = useState<PaginationMeta | null>(null);
  const [logPage, setLogPage] = useState(1);
  const [logStatus, setLogStatus] = useState('');
  const [logTemplate, setLogTemplate] = useState('');
  const [logCampaignId, setLogCampaignId] = useState('');
  const [logQuery, setLogQuery] = useState('');

  // Jobs & Suppressions
  const [jobs, setJobs] = useState<EmailJobItem[]>([]);
  const [suppressions, setSuppressions] = useState<EmailSuppressionItem[]>([]);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busyAction, setBusyAction] = useState(false);

  // Create / Edit modal
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<EmailCampaignItem | null>(null);
  const [form, setForm] = useState({ ...EMPTY_FORM });

  // Preview modal
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewTitle, setPreviewTitle] = useState('');
  const [previewSubject, setPreviewSubject] = useState('');
  const [previewHtml, setPreviewHtml] = useState('');
  const [previewDevice, setPreviewDevice] = useState<'desktop' | 'mobile'>('desktop');
  const [previewStats, setPreviewStats] = useState<EmailCampaignItem['recipient_preview'] | null>(null);

  // Test send modal
  const [testTarget, setTestTarget] = useState<EmailCampaignItem | null>(null);
  const [testEmail, setTestEmail] = useState(user?.email || '');
  const [testFirstName, setTestFirstName] = useState(user?.first_name || 'Admin');

  // Schedule modal
  const [scheduleTarget, setScheduleTarget] = useState<EmailCampaignItem | null>(null);
  const [scheduleAt, setScheduleAt] = useState('');
  const [schedulePhrase, setSchedulePhrase] = useState('');

  // Send confirmation modal
  const [sendTarget, setSendTarget] = useState<EmailCampaignItem | null>(null);
  const [sendPhrase, setSendPhrase] = useState('');
  const [sendChecked, setSendChecked] = useState(false);

  // Log detail modal
  const [selectedLog, setSelectedLog] = useState<EmailLogItem | null>(null);

  const loadOverview = useCallback(async () => {
    const [ov, aud] = await Promise.all([
      apiRequest<EmailOverviewResponse>('/api/v1/emails/overview'),
      apiRequest<ResendAudienceInfo>('/api/v1/emails/audiences'),
    ]);
    setOverview(ov);
    setTemplates(ov.templates || []);
    setAudiences(aud);
  }, []);

  const loadCampaigns = useCallback(async () => {
    const p = new URLSearchParams({ page: String(campPage), page_size: '20' });
    if (campStatus) p.set('status', campStatus);
    if (campQuery) p.set('q', campQuery);
    const res = await apiRequest<{ items: EmailCampaignItem[]; meta: PaginationMeta }>(`/api/v1/emails/campaigns?${p}`);
    setCampaigns(res.items || []);
    setCampMeta(res.meta);
  }, [campPage, campStatus, campQuery]);

  const loadLogs = useCallback(async () => {
    const p = new URLSearchParams({ page: String(logPage), page_size: '25' });
    if (logStatus) p.set('status', logStatus);
    if (logTemplate) p.set('template_name', logTemplate);
    if (logCampaignId) p.set('campaign_id', logCampaignId);
    if (logQuery) p.set('q', logQuery);
    const res = await apiRequest<{ items: EmailLogItem[]; meta: PaginationMeta }>(`/api/v1/emails/logs?${p}`);
    setLogs(res.items || []);
    setLogMeta(res.meta);
  }, [logPage, logStatus, logTemplate, logCampaignId, logQuery]);

  const loadAutomation = useCallback(async () => {
    const [jRes, sRes] = await Promise.all([
      apiRequest<{ items: EmailJobItem[] }>('/api/v1/emails/jobs?page_size=50'),
      apiRequest<{ items: EmailSuppressionItem[] }>('/api/v1/emails/suppressions?page_size=50'),
    ]);
    setJobs(jRes.items || []);
    setSuppressions(sRes.items || []);
  }, []);

  const refreshActive = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      await loadOverview();
      if (tab === 'campaigns') await loadCampaigns();
      if (tab === 'logs') await loadLogs();
      if (tab === 'automation') await loadAutomation();
    } catch (err: any) {
      setError(err.message || 'Failed loading email dashboard.');
    } finally {
      setLoading(false);
    }
  }, [tab, loadOverview, loadCampaigns, loadLogs, loadAutomation]);

  useEffect(() => {
    void refreshActive();
  }, [refreshActive]);

  useEffect(() => {
    if (formOpen && can('users:read') && usersList.length === 0) {
      apiRequest<{ items: User[] }>('/api/v1/users?page_size=100')
        .then((r) => setUsersList(r.items || []))
        .catch(() => {});
    }
  }, [formOpen, can, usersList.length]);

  const openCreate = () => {
    setEditing(null);
    setForm({
      ...EMPTY_FORM,
      resend_audience_id: audiences?.default_audience_id || '',
    });
    setFormOpen(true);
  };

  const openEdit = (c: EmailCampaignItem) => {
    setEditing(c);
    setForm({
      name: c.name,
      campaign_type: c.campaign_type,
      template_name: c.template_name,
      subject: c.subject,
      campaign_title: c.campaign_title,
      campaign_description: c.campaign_description,
      custom_html_note: c.custom_html_note || '',
      banner_url: c.banner_url || '',
      campaign_url: c.campaign_url,
      button_text: c.button_text,
      recipient_mode: c.recipient_mode,
      selected_user_ids: c.selected_user_ids || [],
      manual_emails_text: (c.manual_emails || []).join('\n'),
      manual_consent_confirmed: Boolean(c.manual_consent_confirmed),
      use_resend_broadcast: Boolean(c.use_resend_broadcast),
      resend_audience_id: c.resend_audience_id || audiences?.default_audience_id || '',
    });
    setFormOpen(true);
  };

  const saveCampaign = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusyAction(true);
    try {
      const manual_emails = form.manual_emails_text
        .split(/[\n,;]+/)
        .map((s) => s.trim())
        .filter(Boolean);
      const body = {
        name: form.name,
        campaign_type: form.campaign_type,
        template_name: form.template_name,
        subject: form.subject,
        campaign_title: form.campaign_title,
        campaign_description: form.campaign_description,
        custom_html_note: form.custom_html_note,
        banner_url: form.banner_url,
        campaign_url: form.campaign_url,
        button_text: form.button_text,
        recipient_mode: form.recipient_mode,
        selected_user_ids: form.selected_user_ids,
        manual_emails,
        manual_consent_confirmed: form.manual_consent_confirmed,
        use_resend_broadcast: form.recipient_mode === 'resend_audience' || form.use_resend_broadcast,
        resend_audience_id: form.resend_audience_id,
      };
      if (editing) {
        await apiRequest(`/api/v1/emails/campaigns/${editing.id}`, { method: 'PATCH', body: JSON.stringify(body) });
        showToast('Campaign updated. Confirm before sending.', 'success');
      } else {
        await apiRequest('/api/v1/emails/campaigns', { method: 'POST', body: JSON.stringify(body) });
        showToast('Campaign saved as draft.', 'success');
      }
      setFormOpen(false);
      setTab('campaigns');
      await loadCampaigns();
      await loadOverview();
    } catch (err: any) {
      showToast(err.message || 'Failed saving campaign.', 'error');
    } finally {
      setBusyAction(false);
    }
  };

  const previewTemplate = async (t: EmailTemplateMeta) => {
    try {
      const res = await apiRequest<{ subject: string; html: string }>('/api/v1/emails/templates/preview', {
        method: 'POST',
        body: JSON.stringify({
          template_name: t.name,
          first_name: 'Aarav',
        }),
      });
      setPreviewTitle(`Template: ${t.name}`);
      setPreviewSubject(res.subject);
      setPreviewHtml(res.html);
      setPreviewStats(null);
      setPreviewDevice('desktop');
      setPreviewOpen(true);
    } catch (err: any) {
      showToast(err.message, 'error');
    }
  };

  const previewCampaign = async (c: EmailCampaignItem) => {
    try {
      const res = await apiRequest<{
        subject: string;
        html: string;
        recipient_preview: EmailCampaignItem['recipient_preview'];
      }>(`/api/v1/emails/campaigns/${c.id}/preview`, { method: 'POST' });
      setPreviewTitle(`Preview: ${c.name}`);
      setPreviewSubject(res.subject);
      setPreviewHtml(res.html);
      setPreviewStats(res.recipient_preview || null);
      setPreviewDevice('desktop');
      setPreviewOpen(true);
    } catch (err: any) {
      showToast(err.message, 'error');
    }
  };

  const submitTestSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!testTarget) return;
    setBusyAction(true);
    try {
      await apiRequest(`/api/v1/emails/campaigns/${testTarget.id}/test-send`, {
        method: 'POST',
        body: JSON.stringify({ to_email: testEmail, first_name: testFirstName }),
      });
      showToast(`Test email sent to ${testEmail}.`, 'success');
      setTestTarget(null);
    } catch (err: any) {
      showToast(err.message, 'error');
    } finally {
      setBusyAction(false);
    }
  };

  const submitSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!scheduleTarget || !scheduleAt) return;
    setBusyAction(true);
    try {
      const iso = new Date(scheduleAt).toISOString();
      await apiRequest(`/api/v1/emails/campaigns/${scheduleTarget.id}/schedule`, {
        method: 'POST',
        body: JSON.stringify({ scheduled_at: iso, confirm: true, confirmation_phrase: schedulePhrase }),
      });
      showToast('Campaign scheduled successfully.', 'success');
      setScheduleTarget(null);
      setSchedulePhrase('');
      await loadCampaigns();
      await loadOverview();
    } catch (err: any) {
      showToast(err.message, 'error');
    } finally {
      setBusyAction(false);
    }
  };

  const submitSendNow = async () => {
    if (!sendTarget) return;
    setBusyAction(true);
    try {
      const res = await apiRequest<{ result: { status: string; stats?: { sent?: number; failed?: number } } }>(
        `/api/v1/emails/campaigns/${sendTarget.id}/send`,
        {
          method: 'POST',
          body: JSON.stringify({ confirm: sendChecked, confirmation_phrase: sendPhrase }),
        }
      );
      showToast(
        `Campaign processed (${humanizeStatus(res.result.status)})${res.result.stats ? ` — Sent: ${res.result.stats.sent ?? 0}, Failed: ${res.result.stats.failed ?? 0}` : ''}`,
        res.result.status === 'failed' ? 'error' : 'success'
      );
      setSendTarget(null);
      setSendPhrase('');
      setSendChecked(false);
      await loadCampaigns();
      await loadOverview();
    } catch (err: any) {
      showToast(err.message, 'error');
    } finally {
      setBusyAction(false);
    }
  };

  const cancelCampaign = async (c: EmailCampaignItem) => {
    try {
      await apiRequest(`/api/v1/emails/campaigns/${c.id}/cancel`, { method: 'POST' });
      showToast('Campaign cancelled.', 'success');
      await loadCampaigns();
      await loadOverview();
    } catch (err: any) {
      showToast(err.message, 'error');
    }
  };

  const deleteDraft = async (c: EmailCampaignItem) => {
    try {
      await apiRequest(`/api/v1/emails/campaigns/${c.id}`, { method: 'DELETE' });
      showToast('Draft campaign deleted.', 'success');
      await loadCampaigns();
      await loadOverview();
    } catch (err: any) {
      showToast(err.message, 'error');
    }
  };

  const runSchedulerNow = async () => {
    setBusyAction(true);
    try {
      const res = await apiRequest<{ processed: number; sent: number; skipped: number; cancelled: number; failed: number }>(
        '/api/v1/emails/cron/run',
        { method: 'POST' }
      );
      showToast(`Scheduler ran: processed=${res.processed}, sent=${res.sent}, cancelled=${res.cancelled}, failed=${res.failed}.`, 'success');
      await refreshActive();
    } catch (err: any) {
      showToast(err.message, 'error');
    } finally {
      setBusyAction(false);
    }
  };

  const syncResendAudience = async () => {
    setBusyAction(true);
    try {
      const res = await apiRequest<{ ok: boolean; synced: number; skipped: number; failed: number; error?: string }>(
        '/api/v1/emails/audiences/sync',
        { method: 'POST', body: JSON.stringify({ segment_id: audiences?.default_audience_id || '' }) }
      );
      if (!res.ok) {
        showToast(res.error || 'Sync failed.', 'error');
      } else {
        showToast(`Synced ${res.synced} consented contact(s) to Resend (skipped=${res.skipped}, failed=${res.failed}).`, 'success');
      }
      await loadOverview();
    } catch (err: any) {
      showToast(err.message, 'error');
    } finally {
      setBusyAction(false);
    }
  };

  const openCampaignLogs = (c: EmailCampaignItem) => {
    setLogCampaignId(c.id);
    setLogStatus('');
    setLogTemplate('');
    setLogPage(1);
    setTab('logs');
  };

  const openFailedLogs = () => {
    setLogCampaignId('');
    setLogStatus('failed');
    setLogPage(1);
    setTab('logs');
  };

  const quotaPct = overview?.metrics.campaign_daily_limit
    ? Math.min(100, Math.round((overview.metrics.campaign_sent_today / overview.metrics.campaign_daily_limit) * 100))
    : 0;

  return (
    <div className="animate-in">
      <SeoHead title="Email Campaigns & Automation" noIndex />
      <div className="page-title-row">
        <div>
          <h1>Email Campaigns &amp; Automation</h1>
          <p className="text-muted mb-0">
            Manage Resend templates, verified welcome triggers, Day 3/7 follow-ups, promotional broadcasts, and delivery logs.
          </p>
        </div>
        <div className="flex gap-2 wrap">
          {canWrite && (
            <>
              <button type="button" className="btn btn-outlined btn-sm" disabled={busyAction} onClick={() => void runSchedulerNow()}>
                <Icon name="schedule_send" size={16} />
                Run Due Jobs
              </button>
              <button type="button" className="btn btn-filled" style={{ background: '#173B72' }} onClick={openCreate}>
                <Icon name="add" size={18} />
                New Campaign
              </button>
            </>
          )}
        </div>
      </div>

      <div className="tabs-bar" role="tablist" aria-label="Email management tabs">
        {([
          { key: 'overview', label: 'Overview & Templates', icon: 'dashboard' },
          { key: 'campaigns', label: 'Campaigns', icon: 'campaign' },
          { key: 'logs', label: 'Delivery Logs', icon: 'receipt_long' },
          { key: 'automation', label: 'Queue & Unsubscribes', icon: 'schedule' },
        ] as Array<{ key: TabKey; label: string; icon: string }>).map((item) => (
          <button
            key={item.key}
            type="button"
            role="tab"
            aria-selected={tab === item.key}
            className={`tab-pill flex items-center gap-2 ${tab === item.key ? 'active' : ''}`}
            onClick={() => setTab(item.key)}
          >
            <Icon name={item.icon} size={18} />
            <span>{item.label}</span>
          </button>
        ))}
      </div>

      {loading ? (
        <LoadingState />
      ) : error ? (
        <ErrorState message={error} onRetry={refreshActive} />
      ) : (
        <>
          {tab === 'overview' && overview && (
            <div className="flex-col gap-6">
              <div className="grid grid-4">
                <div className="card">
                  <div className="text-xs text-muted">Total Sent</div>
                  <div style={{ fontSize: '1.75rem', fontWeight: 700, color: '#101C35' }}>{overview.metrics.total_sent}</div>
                  <div className="text-xs text-muted">Delivered: {overview.metrics.total_delivered}</div>
                </div>
                <div className="card">
                  <div className="text-xs text-muted">Failed / Bounced</div>
                  <div style={{ fontSize: '1.75rem', fontWeight: 700, color: overview.metrics.total_failed > 0 ? '#B3261E' : '#101C35' }}>
                    {overview.metrics.total_failed} / {overview.metrics.total_bounced}
                  </div>
                  <button type="button" className="btn btn-text btn-sm" style={{ padding: 0 }} onClick={openFailedLogs}>
                    Inspect failures
                  </button>
                </div>
                <div className="card">
                  <div className="text-xs text-muted">Consented Audience</div>
                  <div style={{ fontSize: '1.75rem', fontWeight: 700, color: '#173B72' }}>{overview.metrics.consented_contacts}</div>
                  <div className="text-xs text-muted">Suppressed: {overview.metrics.suppressed_contacts}</div>
                </div>
                <div className="card">
                  <div className="text-xs text-muted">Pending Follow-Ups / Jobs</div>
                  <div style={{ fontSize: '1.75rem', fontWeight: 700, color: '#101C35' }}>{overview.metrics.pending_jobs}</div>
                  <div className="text-xs text-muted">Scheduled campaigns: {overview.metrics.scheduled_campaigns}</div>
                </div>
              </div>

              <div className="grid grid-2" style={{ alignItems: 'start' }}>
                <div className="card">
                  <h3 style={{ marginBottom: 10 }}>Provider &amp; Safety Status</h3>
                  <div className="flex-col gap-2 text-sm">
                    <div className="flex justify-between items-center wrap gap-2">
                      <span className="text-muted">Active Provider</span>
                      <span className="chip chip-primary">{overview.provider.email_provider.toUpperCase()}</span>
                    </div>
                    <div className="flex justify-between items-center wrap gap-2">
                      <span className="text-muted">Resend API Key</span>
                      <StatusChip status={overview.provider.resend_configured ? 'active' : 'pending'} />
                    </div>
                    <div className="flex justify-between items-center wrap gap-2">
                      <span className="text-muted">Published Resend Templates</span>
                      <strong>{overview.provider.templates_configured} / {overview.provider.templates_total}</strong>
                    </div>
                    <div className="flex justify-between items-center wrap gap-2">
                      <span className="text-muted">Webhook Signature Verification</span>
                      <StatusChip status={overview.provider.resend_webhook_configured ? 'active' : 'pending'} />
                    </div>
                    <div className="mt-3">
                      <div className="flex justify-between text-xs mb-1">
                        <span>Daily Campaign Quota</span>
                        <span>{overview.metrics.campaign_sent_today} / {overview.metrics.campaign_daily_limit} ({quotaPct}%)</span>
                      </div>
                      <div style={{ height: 8, background: '#E2E8F0', borderRadius: 99, overflow: 'hidden' }}>
                        <div style={{ width: `${quotaPct}%`, height: '100%', background: '#173B72' }} />
                      </div>
                    </div>
                  </div>
                </div>

                <div className="card">
                  <div className="flex justify-between items-center wrap gap-2 mb-3">
                    <h3 className="mb-0" style={{ minWidth: 'min(180px, 100%)' }}>Resend Audiences &amp; Segments</h3>
                    {canWrite && (
                      <button type="button" className="btn btn-tonal btn-sm" disabled={busyAction} onClick={() => void syncResendAudience()}>
                        <Icon name="sync" size={16} />
                        Sync Consented Contacts
                      </button>
                    )}
                  </div>
                  <p className="text-xs text-muted mb-3">
                    Only users with explicit marketing consent (and not in the suppression list) are synced to Resend.
                  </p>
                  {audiences?.segments && audiences.segments.length > 0 ? (
                    <div className="flex-col gap-2">
                      {audiences.segments.map((seg) => (
                        <div key={seg.id} className="setting-row wrap" style={{ padding: '8px 0' }}>
                          <div style={{ minWidth: 0 }}>
                            <div className="font-semibold text-sm">{seg.name}</div>
                            <div className="text-xs text-muted" style={{ fontFamily: 'monospace', overflowWrap: 'anywhere' }}>{seg.id}</div>
                          </div>
                          {seg.id === audiences.default_audience_id && <span className="chip chip-primary">Default</span>}
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-sm text-muted mb-0">
                      {audiences?.remote_error || 'No Resend segments listed.'}
                    </p>
                  )}
                </div>
              </div>

              <div className="card">
                <h3>Reusable Resend Templates (6)</h3>
                <div className="table-wrap">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Template</th>
                        <th>Category</th>
                        <th>From</th>
                        <th>Published Resend ID</th>
                        <th>Consent</th>
                        <th>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {templates.map((t) => (
                        <tr key={t.name}>
                          <td>
                            <div className="font-semibold">{t.display_name}</div>
                            <div className="text-xs text-muted" style={{ fontFamily: 'monospace' }}>{t.name}</div>
                          </td>
                          <td><span className="chip">{humanizeStatus(t.category)}</span></td>
                          <td className="text-xs">{t.from_email}</td>
                          <td className="text-xs" style={{ fontFamily: 'monospace' }}>
                            {t.resend_template_id || <span className="text-muted">Not configured</span>}
                          </td>
                          <td className="text-xs">{t.requires_marketing_consent ? 'Required' : 'Transactional'}</td>
                          <td>
                            <button type="button" className="btn btn-outlined btn-sm" onClick={() => void previewTemplate(t)}>
                              <Icon name="visibility" size={16} />
                              Preview
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {tab === 'campaigns' && (
            <div>
              <div className="toolbar">
                <input
                  className="input"
                  placeholder="Search campaigns..."
                  value={campQuery}
                  onChange={(e) => { setCampQuery(e.target.value); setCampPage(1); }}
                />
                <select className="select" value={campStatus} onChange={(e) => { setCampStatus(e.target.value); setCampPage(1); }}>
                  <option value="">All Statuses</option>
                  <option value="draft">Draft</option>
                  <option value="scheduled">Scheduled</option>
                  <option value="sent">Sent</option>
                  <option value="partial_failed">Partial Failed</option>
                  <option value="failed">Failed</option>
                  <option value="cancelled">Cancelled</option>
                </select>
              </div>

              {campaigns.length === 0 ? (
                <EmptyState
                  icon="campaign"
                  title="No email campaigns yet"
                  description="Create your first promotional campaign, service announcement, or newsletter."
                />
              ) : (
                <>
                  <div className="table-wrap">
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>Campaign</th>
                          <th>Template</th>
                          <th>Audience</th>
                          <th>Status</th>
                          <th>Results</th>
                          <th>Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {campaigns.map((c) => (
                          <tr key={c.id}>
                            <td>
                              <div className="font-semibold">{c.name}</div>
                              <div className="text-xs text-muted">{c.subject}</div>
                              {c.scheduled_at && c.status === 'scheduled' && (
                                <div className="text-xs" style={{ color: '#173B72' }}>Due: {formatDateTime(c.scheduled_at)}</div>
                              )}
                            </td>
                            <td className="text-xs" style={{ fontFamily: 'monospace' }}>{c.template_name}</td>
                            <td className="text-xs">{humanizeStatus(c.recipient_mode)}</td>
                            <td>
                              <StatusChip status={c.status} />
                              {c.last_error && <div className="text-xs" style={{ color: '#B3261E', maxWidth: 200 }}>{c.last_error}</div>}
                            </td>
                            <td className="text-xs">
                              Sent: <strong>{c.stats?.sent ?? 0}</strong> · Del: {c.stats?.delivered ?? 0} · Fail: {c.stats?.failed ?? 0}
                            </td>
                            <td>
                              <div className="flex gap-2 wrap">
                                <button type="button" className="btn btn-outlined btn-sm" onClick={() => void previewCampaign(c)}>
                                  Preview
                                </button>
                                <button type="button" className="btn btn-outlined btn-sm" onClick={() => openCampaignLogs(c)}>
                                  Results
                                </button>
                                {canWrite && (
                                  <>
                                    <button type="button" className="btn btn-outlined btn-sm" onClick={() => { setTestTarget(c); setTestEmail(user?.email || ''); }}>
                                      Test
                                    </button>
                                    {['draft', 'scheduled', 'failed', 'cancelled'].includes(c.status) && (
                                      <button type="button" className="btn btn-outlined btn-sm" onClick={() => openEdit(c)}>
                                        Edit
                                      </button>
                                    )}
                                    {['draft', 'scheduled', 'failed'].includes(c.status) && (
                                      <>
                                        <button type="button" className="btn btn-tonal btn-sm" onClick={() => { setScheduleTarget(c); setSchedulePhrase(''); }}>
                                          Schedule
                                        </button>
                                        <button
                                          type="button"
                                          className="btn btn-filled btn-sm"
                                          style={{ background: '#173B72' }}
                                          onClick={() => { setSendTarget(c); setSendPhrase(''); setSendChecked(false); }}
                                        >
                                          Send
                                        </button>
                                      </>
                                    )}
                                    {c.status === 'scheduled' && (
                                      <button type="button" className="btn btn-danger btn-sm" onClick={() => void cancelCampaign(c)}>
                                        Cancel
                                      </button>
                                    )}
                                    {['draft', 'cancelled'].includes(c.status) && (
                                      <button type="button" className="btn btn-text btn-sm" onClick={() => void deleteDraft(c)}>
                                        Delete
                                      </button>
                                    )}
                                  </>
                                )}
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <PaginationBar meta={campMeta} onPageChange={setCampPage} />
                </>
              )}
            </div>
          )}

          {tab === 'logs' && (
            <div>
              <div className="toolbar">
                <input
                  className="input"
                  placeholder="Search email, subject, Resend ID, error..."
                  value={logQuery}
                  onChange={(e) => { setLogQuery(e.target.value); setLogPage(1); }}
                />
                <select className="select" value={logStatus} onChange={(e) => { setLogStatus(e.target.value); setLogPage(1); }}>
                  <option value="">All Statuses</option>
                  <option value="sent">Sent</option>
                  <option value="failed">Failed</option>
                  <option value="skipped">Skipped</option>
                </select>
                <select className="select" value={logTemplate} onChange={(e) => { setLogTemplate(e.target.value); setLogPage(1); }}>
                  <option value="">All Templates</option>
                  {templates.map((t) => (
                    <option key={t.name} value={t.name}>{t.name}</option>
                  ))}
                </select>
                {logCampaignId && (
                  <button type="button" className="btn btn-outlined btn-sm" onClick={() => setLogCampaignId('')}>
                    Clear Campaign Filter
                  </button>
                )}
              </div>

              {logs.length === 0 ? (
                <EmptyState icon="receipt_long" title="No email logs found" description="Sent, failed, and tracked emails will appear here." />
              ) : (
                <>
                  <div className="table-wrap">
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>Timestamp</th>
                          <th>Recipient</th>
                          <th>Template</th>
                          <th>Send / Delivery</th>
                          <th>Resend ID</th>
                          <th>Error / Events</th>
                        </tr>
                      </thead>
                      <tbody>
                        {logs.map((l) => (
                          <tr key={l.id}>
                            <td className="text-xs">{formatDateTime(l.sent_at || l.created_at)}</td>
                            <td>
                              <div className="font-semibold text-sm">{l.email}</div>
                              {l.user_id && <div className="text-xs text-muted" style={{ fontFamily: 'monospace' }}>uid: {l.user_id}</div>}
                            </td>
                            <td className="text-xs" style={{ fontFamily: 'monospace' }}>{l.template_name}</td>
                            <td>
                              <div className="flex gap-1 wrap">
                                <StatusChip status={l.status} />
                                <span className="chip">{humanizeStatus(l.delivery_status)}</span>
                              </div>
                            </td>
                            <td className="text-xs" style={{ fontFamily: 'monospace' }}>{l.resend_email_id || '—'}</td>
                            <td className="text-xs">
                              {l.error_message ? (
                                <span style={{ color: '#B3261E' }}>{l.error_message.slice(0, 80)}</span>
                              ) : (
                                <button type="button" className="btn btn-text btn-sm" style={{ padding: 0 }} onClick={() => setSelectedLog(l)}>
                                  {l.events?.length || 0} event(s)
                                </button>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <PaginationBar meta={logMeta} onPageChange={setLogPage} />
                </>
              )}
            </div>
          )}

          {tab === 'automation' && (
            <div className="grid grid-2" style={{ alignItems: 'start' }}>
              <div className="card">
                <h3>Follow-Up &amp; Campaign Queue</h3>
                {jobs.length === 0 ? (
                  <p className="text-sm text-muted mb-0">No scheduled jobs recorded yet.</p>
                ) : (
                  <div className="table-wrap">
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>Job</th>
                          <th>Scheduled For</th>
                          <th>Status</th>
                          <th>Attempts</th>
                        </tr>
                      </thead>
                      <tbody>
                        {jobs.map((j) => (
                          <tr key={j.id}>
                            <td className="text-xs">
                              <div className="font-semibold">{humanizeStatus(j.job_type)}</div>
                              <div className="text-muted" style={{ fontFamily: 'monospace' }}>{j.job_key}</div>
                              {j.last_error && <div style={{ color: '#B3261E' }}>{j.last_error}</div>}
                            </td>
                            <td className="text-xs">{formatDateTime(j.scheduled_for)}</td>
                            <td><StatusChip status={j.status} /></td>
                            <td className="text-xs">{j.attempts} / {j.max_attempts}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              <div className="card">
                <h3>Unsubscribes &amp; Suppressions</h3>
                {suppressions.length === 0 ? (
                  <p className="text-sm text-muted mb-0">No suppressed or unsubscribed emails.</p>
                ) : (
                  <div className="table-wrap">
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>Email</th>
                          <th>Reason</th>
                          <th>Source</th>
                          <th>Updated</th>
                        </tr>
                      </thead>
                      <tbody>
                        {suppressions.map((s) => (
                          <tr key={s.id}>
                            <td className="text-sm font-semibold">{s.email}</td>
                            <td><span className="chip">{humanizeStatus(s.reason)}</span></td>
                            <td className="text-xs">{humanizeStatus(s.source)}</td>
                            <td className="text-xs">{formatDateTime(s.updated_at || s.created_at || '')}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}
        </>
      )}

      {/* Create / Edit Campaign Modal */}
      <Modal open={formOpen} wide title={editing ? `Edit Campaign: ${editing.name}` : 'Create Email Campaign'} onClose={() => setFormOpen(false)}>
        <form onSubmit={saveCampaign}>
          <div className="form-row">
            <div className="field">
              <label>Campaign Name *</label>
              <input className="input" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="e.g. January Web Launch Offer" />
            </div>
            <div className="field">
              <label>Campaign Type</label>
              <select className="select" value={form.campaign_type} onChange={(e) => setForm({ ...form, campaign_type: e.target.value as any })}>
                {CAMPAIGN_TYPES.map((ct) => <option key={ct.value} value={ct.value}>{ct.label}</option>)}
              </select>
            </div>
          </div>

          <div className="form-row">
            <div className="field">
              <label>Resend Template *</label>
              <select className="select" value={form.template_name} onChange={(e) => setForm({ ...form, template_name: e.target.value as any })}>
                {templates.map((t) => (
                  <option key={t.name} value={t.name}>{t.display_name} ({t.name})</option>
                ))}
              </select>
            </div>
            <div className="field">
              <label>Email Subject *</label>
              <input className="input" required value={form.subject} onChange={(e) => setForm({ ...form, subject: e.target.value })} placeholder="Special Launch Offer from HY Solutions" />
            </div>
          </div>

          <div className="field">
            <label>Headline / CAMPAIGN_TITLE *</label>
            <input className="input" required value={form.campaign_title} onChange={(e) => setForm({ ...form, campaign_title: e.target.value })} />
          </div>
          <div className="field">
            <label>Email Content / CAMPAIGN_DESCRIPTION *</label>
            <textarea className="textarea" required style={{ minHeight: 110 }} value={form.campaign_description} onChange={(e) => setForm({ ...form, campaign_description: e.target.value })} />
          </div>
          <div className="field">
            <label>Promotional Banner Image URL (optional, https://)</label>
            <input className="input" type="url" value={form.banner_url} onChange={(e) => setForm({ ...form, banner_url: e.target.value })} placeholder="https://hysolutions.co.in/banner.png" />
          </div>

          <div className="form-row">
            <div className="field">
              <label>CTA Button Text *</label>
              <input className="input" required value={form.button_text} onChange={(e) => setForm({ ...form, button_text: e.target.value })} />
            </div>
            <div className="field">
              <label>CTA Destination URL / CAMPAIGN_URL *</label>
              <input className="input" required value={form.campaign_url} onChange={(e) => setForm({ ...form, campaign_url: e.target.value })} placeholder="https://hysolutions.co.in/services" />
            </div>
          </div>

          <div className="field">
            <label>Recipient Audience *</label>
            <select className="select" value={form.recipient_mode} onChange={(e) => setForm({ ...form, recipient_mode: e.target.value as any })}>
              {RECIPIENT_MODES.map((rm) => <option key={rm.value} value={rm.value}>{rm.label}</option>)}
            </select>
            <span className="field-hint">{RECIPIENT_MODES.find((r) => r.value === form.recipient_mode)?.hint}</span>
          </div>

          {form.recipient_mode === 'selected_users' && (
            <div className="field">
              <label>Select Users ({form.selected_user_ids.length} selected)</label>
              <div style={{ maxHeight: 180, overflowY: 'auto', border: '1px solid var(--md-outline-variant)', borderRadius: 8, padding: 8 }}>
                {usersList.map((u) => {
                  const checked = form.selected_user_ids.includes(u.id);
                  return (
                    <label key={u.id} className="flex items-center gap-2 text-xs" style={{ padding: '4px 0', cursor: 'pointer' }}>
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) => {
                          setForm({
                            ...form,
                            selected_user_ids: e.target.checked
                              ? [...form.selected_user_ids, u.id]
                              : form.selected_user_ids.filter((id) => id !== u.id),
                          });
                        }}
                      />
                      <span>{u.full_name} ({u.email})</span>
                      {u.marketing_unsubscribed && <span className="chip">Unsubscribed</span>}
                    </label>
                  );
                })}
              </div>
            </div>
          )}

          {form.recipient_mode === 'manual_emails' && (
            <div className="field">
              <label>Manual Emails (one per line or comma-separated)</label>
              <textarea className="textarea" style={{ minHeight: 80 }} value={form.manual_emails_text} onChange={(e) => setForm({ ...form, manual_emails_text: e.target.value })} />
              <label className="flex items-center gap-2 text-xs mt-2">
                <input
                  type="checkbox"
                  checked={form.manual_consent_confirmed}
                  onChange={(e) => setForm({ ...form, manual_consent_confirmed: e.target.checked })}
                />
                <span>I confirm these external recipients have given explicit marketing consent.</span>
              </label>
            </div>
          )}

          {form.recipient_mode === 'resend_audience' && (
            <div className="field">
              <label>Resend Segment / Audience ID</label>
              <input
                className="input"
                value={form.resend_audience_id}
                onChange={(e) => setForm({ ...form, resend_audience_id: e.target.value })}
                placeholder={audiences?.default_audience_id || 'Segment UUID'}
              />
            </div>
          )}

          <div className="flex gap-3 justify-end mt-6">
            <button type="button" className="btn btn-outlined" onClick={() => setFormOpen(false)}>Cancel</button>
            <button type="submit" className="btn btn-filled" style={{ background: '#173B72' }} disabled={busyAction}>
              {busyAction ? 'Saving...' : editing ? 'Save Changes' : 'Save Draft'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Preview Modal (Desktop & Mobile 375px) */}
      <Modal open={previewOpen} wide title={previewTitle} onClose={() => setPreviewOpen(false)}>
        <div className="flex justify-between items-center wrap gap-2 mb-3">
          <div className="text-sm"><strong>Subject:</strong> {previewSubject}</div>
          <div className="flex gap-2">
            <button type="button" className={`btn btn-sm ${previewDevice === 'desktop' ? 'btn-filled' : 'btn-outlined'}`} onClick={() => setPreviewDevice('desktop')}>
              Desktop (680px)
            </button>
            <button type="button" className={`btn btn-sm ${previewDevice === 'mobile' ? 'btn-filled' : 'btn-outlined'}`} onClick={() => setPreviewDevice('mobile')}>
              Mobile (375px)
            </button>
          </div>
        </div>
        {previewStats && (
          <div className="alert-banner mb-3 text-xs">
            Eligible: <strong>{previewStats.eligible}</strong> / {previewStats.targeted} targeted ·
            Skipped no consent: {previewStats.skipped_no_consent} ·
            Skipped unsubscribed: {previewStats.skipped_unsubscribed} ·
            Duplicates: {previewStats.skipped_duplicate}
          </div>
        )}
        <div style={{ display: 'flex', justifyContent: 'center', background: '#E2E8F0', padding: 12, borderRadius: 10 }}>
          <iframe
            title="Email Preview"
            sandbox=""
            srcDoc={previewHtml}
            style={{
              width: previewDevice === 'mobile' ? 375 : '100%',
              maxWidth: 680,
              height: 540,
              border: '1px solid #CBD5E1',
              borderRadius: 8,
              background: '#FFFFFF',
            }}
          />
        </div>
      </Modal>

      {/* Test Send Modal */}
      <Modal open={Boolean(testTarget)} title={`Send Test Email — ${testTarget?.name || ''}`} onClose={() => setTestTarget(null)}>
        <form onSubmit={submitTestSend}>
          <div className="field">
            <label>Test Recipient Email *</label>
            <input className="input" type="email" required value={testEmail} onChange={(e) => setTestEmail(e.target.value)} />
          </div>
          <div className="field">
            <label>Sample FIRST_NAME</label>
            <input className="input" value={testFirstName} onChange={(e) => setTestFirstName(e.target.value)} />
          </div>
          <div className="flex gap-3 justify-end">
            <button type="button" className="btn btn-outlined" onClick={() => setTestTarget(null)}>Cancel</button>
            <button type="submit" className="btn btn-filled" style={{ background: '#173B72' }} disabled={busyAction}>
              {busyAction ? 'Sending...' : 'Send Test'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Schedule Modal */}
      <Modal open={Boolean(scheduleTarget)} title={`Schedule Campaign — ${scheduleTarget?.name || ''}`} onClose={() => setScheduleTarget(null)}>
        <form onSubmit={submitSchedule}>
          <div className="field">
            <label>Send Date &amp; Time (local timezone) *</label>
            <input className="input" type="datetime-local" required value={scheduleAt} onChange={(e) => setScheduleAt(e.target.value)} />
          </div>
          <div className="field">
            <label>Type <strong>SEND</strong> to confirm scheduling this bulk campaign *</label>
            <input className="input" required value={schedulePhrase} onChange={(e) => setSchedulePhrase(e.target.value)} placeholder="SEND" />
          </div>
          <div className="flex gap-3 justify-end">
            <button type="button" className="btn btn-outlined" onClick={() => setScheduleTarget(null)}>Cancel</button>
            <button type="submit" className="btn btn-filled" style={{ background: '#173B72' }} disabled={busyAction || schedulePhrase.trim().toUpperCase() !== 'SEND'}>
              {busyAction ? 'Scheduling...' : 'Confirm & Schedule'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Send Now Confirmation Modal */}
      <Modal open={Boolean(sendTarget)} title="Confirm Bulk Campaign Send" onClose={() => setSendTarget(null)}>
        <div className="alert-banner warning mb-4 text-sm">
          <Icon name="warning" />
          <span>
            You are about to send <strong>{sendTarget?.name}</strong> ({sendTarget?.template_name}) to audience{' '}
            <strong>{sendTarget ? humanizeStatus(sendTarget.recipient_mode) : ''}</strong>. Suppressed and non-consented contacts are automatically skipped.
          </span>
        </div>
        <label className="flex items-start gap-2 mb-3 text-sm" style={{ cursor: 'pointer' }}>
          <input type="checkbox" checked={sendChecked} onChange={(e) => setSendChecked(e.target.checked)} style={{ marginTop: 3 }} />
          <span>I confirm the content, subject line, banner, destination URL, and recipient consent rules have been reviewed.</span>
        </label>
        <div className="field">
          <label>Type <strong>SEND</strong> to authorize dispatch</label>
          <input className="input" value={sendPhrase} onChange={(e) => setSendPhrase(e.target.value)} placeholder="SEND" />
        </div>
        <div className="flex gap-3 justify-end">
          <button type="button" className="btn btn-outlined" onClick={() => setSendTarget(null)}>Cancel</button>
          <button
            type="button"
            className="btn btn-filled"
            style={{ background: '#101C35' }}
            disabled={busyAction || !sendChecked || sendPhrase.trim().toUpperCase() !== 'SEND'}
            onClick={() => void submitSendNow()}
          >
            {busyAction ? 'Sending Campaign...' : 'Send Campaign Now'}
          </button>
        </div>
      </Modal>

      {/* Log Events Detail Modal */}
      <Modal open={Boolean(selectedLog)} title={`Email Delivery Events — ${selectedLog?.email || ''}`} onClose={() => setSelectedLog(null)}>
        {selectedLog && (
          <div className="text-sm flex-col gap-3">
            <div><strong>Template:</strong> {selectedLog.template_name}</div>
            <div><strong>Resend Email ID:</strong> {selectedLog.resend_email_id || '—'}</div>
            <div><strong>Status:</strong> {selectedLog.status} / {selectedLog.delivery_status}</div>
            {selectedLog.error_message && <div style={{ color: '#B3261E' }}><strong>Error:</strong> {selectedLog.error_message}</div>}
            <hr style={{ border: 'none', borderTop: '1px solid var(--md-outline-variant)' }} />
            {(selectedLog.events || []).length === 0 ? (
              <p className="text-muted mb-0">No webhook delivery events recorded yet.</p>
            ) : (
              (selectedLog.events || []).map((ev, i) => (
                <div key={i} className="flex justify-between text-xs">
                  <span className="chip">{ev.type}</span>
                  <span>{formatDateTime(ev.at)}</span>
                </div>
              ))
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}
