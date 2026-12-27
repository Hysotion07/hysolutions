import React, { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Icon } from '../../components/ui/Icon';
import { ReorderControls, reorderArray } from '../../components/ui/ReorderControls';
import { SeoHead } from '../../components/ui/SeoHead';
import { EmptyState, LoadingState, PaginationBar } from '../../components/ui/States';
import { useSite } from '../../context/SiteContext';
import { useToast } from '../../context/ToastContext';
import { apiRequest } from '../../lib/api';
import { formatDateTime } from '../../lib/format';
import type { AuditLogItem, PaginationMeta } from '../../types';

type ContentListSpec = {
  path: string[];
  label: string;
  description: string;
  getPrimary: (item: any, idx: number) => string;
  getSecondary?: (item: any) => string;
  renumberStep?: boolean;
};

const CONTENT_LIST_SPECS: Record<'home_content' | 'about_content' | 'footer_content', ContentListSpec[]> = {
  home_content: [
    {
      path: ['hero', 'metrics'],
      label: 'Hero Metrics',
      description: 'Reorder metric highlights displayed under the hero buttons.',
      getPrimary: (m, i) => String(m?.value || m?.label || `Metric ${i + 1}`),
      getSecondary: (m) => String(m?.label || ''),
    },
    {
      path: ['why_choose_us'],
      label: 'Why Choose Us Cards',
      description: 'Reorder value-proposition cards on the homepage.',
      getPrimary: (x, i) => String(x?.title || `Card ${i + 1}`),
      getSecondary: (x) => String(x?.description || ''),
    },
    {
      path: ['process_steps'],
      label: 'Process Steps',
      description: 'Reorder delivery steps — step numbers (01, 02, ...) update automatically.',
      getPrimary: (x, i) => String(x?.title || `Step ${i + 1}`),
      getSecondary: (x) => String(x?.description || ''),
      renumberStep: true,
    },
    {
      path: ['faqs'],
      label: 'FAQ Items',
      description: 'Reorder questions shown in the homepage FAQ section.',
      getPrimary: (x, i) => String(x?.question || `FAQ ${i + 1}`),
      getSecondary: (x) => String(x?.answer || ''),
    },
  ],
  about_content: [
    {
      path: ['values'],
      label: 'Core Values',
      description: 'Reorder value cards displayed on the About page.',
      getPrimary: (x, i) => String(x?.title || `Value ${i + 1}`),
      getSecondary: (x) => String(x?.description || ''),
    },
    {
      path: ['leadership'],
      label: 'Leadership Team',
      description: 'Reorder leadership profiles displayed on the About page.',
      getPrimary: (x, i) => String(x?.name || x?.title || `Member ${i + 1}`),
      getSecondary: (x) => String(x?.role || x?.title || ''),
    },
  ],
  footer_content: [
    {
      path: ['quick_links'],
      label: 'Footer Quick Links',
      description: 'Reorder Company links shown in the website footer.',
      getPrimary: (x, i) => String(x?.label || `Link ${i + 1}`),
      getSecondary: (x) => String(x?.href || ''),
    },
  ],
};

function getNestedArray(obj: Record<string, any>, path: string[]): any[] {
  let cur: any = obj;
  for (const key of path) {
    if (!cur || typeof cur !== 'object') return [];
    cur = cur[key];
  }
  return Array.isArray(cur) ? cur : [];
}

function setNestedArray(obj: Record<string, any>, path: string[], nextArr: any[]): Record<string, any> {
  const clone: Record<string, any> = structuredClone ? structuredClone(obj) : JSON.parse(JSON.stringify(obj));
  let cur: any = clone;
  for (let i = 0; i < path.length - 1; i++) {
    const key = path[i];
    if (!cur[key] || typeof cur[key] !== 'object') cur[key] = {};
    cur = cur[key];
  }
  cur[path[path.length - 1]] = nextArr;
  return clone;
}

export function AdminContentPage() {
  const { showToast } = useToast();
  const { reloadSite } = useSite();
  const [tab, setTab] = useState<'home_content' | 'about_content' | 'footer_content'>('home_content');
  const [viewMode, setViewMode] = useState<'arrange' | 'json'>('arrange');
  const [jsonText, setJsonText] = useState('{}');
  const [dragState, setDragState] = useState<{ listKey: string; fromIndex: number; overIndex: number } | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async (key: string) => {
    setLoading(true);
    try {
      const res = await apiRequest<{ data: Record<string, any> }>(`/api/v1/site-content/${key}`);
      setJsonText(JSON.stringify(res.data || {}, null, 2));
    } finally { setLoading(false); }
  }, []);

  useEffect(() => { void load(tab); }, [tab, load]);

  const parsedContent = React.useMemo<Record<string, any> | null>(() => {
    try {
      const p = JSON.parse(jsonText);
      return p && typeof p === 'object' && !Array.isArray(p) ? p : null;
    } catch {
      return null;
    }
  }, [jsonText]);

  const moveContentItem = (spec: ContentListSpec, fromIndex: number, toIndex: number) => {
    if (!parsedContent) {
      showToast('Fix JSON syntax errors before rearranging sections.', 'error');
      return;
    }
    const list = getNestedArray(parsedContent, spec.path);
    if (fromIndex === toIndex || toIndex < 0 || toIndex >= list.length) return;
    let reordered = reorderArray(list, fromIndex, toIndex);
    if (spec.renumberStep) {
      reordered = reordered.map((entry, idx) =>
        entry && typeof entry === 'object' ? { ...entry, step: String(idx + 1).padStart(2, '0') } : entry
      );
    }
    const nextDoc = setNestedArray(parsedContent, spec.path, reordered);
    setJsonText(JSON.stringify(nextDoc, null, 2));
  };

  const save = async () => {
    let parsed: Record<string, any>;
    try { parsed = JSON.parse(jsonText); }
    catch { showToast('Invalid JSON format. Please check brackets and quotes.', 'error'); return; }
    setSaving(true);
    try {
      await apiRequest(`/api/v1/site-content/${tab}`, { method: 'PUT', body: JSON.stringify({ data: parsed }) });
      showToast('Website content updated live!', 'success');
      void reloadSite();
    } catch (err: any) { showToast(err.message, 'error'); }
    finally { setSaving(false); }
  };

  const listSpecs = CONTENT_LIST_SPECS[tab];

  return (
    <div>
      <SeoHead title="Website Content CMS" noIndex />
      <div className="page-title-row">
        <div><h1>Website Content</h1><p className="text-muted mb-0">Arrange homepage, About, and Footer sections with drag-and-drop or edit raw JSON.</p></div>
        <button type="button" className="btn btn-filled" disabled={saving} onClick={save}>{saving ? 'Saving...' : 'Publish Changes'}</button>
      </div>
      <div className="flex justify-between items-center wrap gap-3 mb-4">
        <div className="tabs-bar" style={{ marginBottom: 0 }}>
          <button type="button" className={`tab-pill ${tab === 'home_content' ? 'active' : ''}`} onClick={() => setTab('home_content')}>Home Sections</button>
          <button type="button" className={`tab-pill ${tab === 'about_content' ? 'active' : ''}`} onClick={() => setTab('about_content')}>About Page</button>
          <button type="button" className={`tab-pill ${tab === 'footer_content' ? 'active' : ''}`} onClick={() => setTab('footer_content')}>Footer</button>
        </div>
        <div className="tabs-bar" style={{ marginBottom: 0 }}>
          <button type="button" className={`tab-pill ${viewMode === 'arrange' ? 'active' : ''}`} onClick={() => setViewMode('arrange')}>Arrange (Drag &amp; Drop)</button>
          <button type="button" className={`tab-pill ${viewMode === 'json' ? 'active' : ''}`} onClick={() => setViewMode('json')}>JSON Editor</button>
        </div>
      </div>
      {loading ? <LoadingState /> : viewMode === 'arrange' ? (
        !parsedContent ? (
          <div className="alert-banner error">
            <Icon name="error" />
            <span>Current JSON is invalid. Switch to <strong>JSON Editor</strong> to fix syntax before dragging sections.</span>
          </div>
        ) : (
          <div className="flex-col gap-5">
            {listSpecs.map((spec) => {
              const listKey = spec.path.join('.');
              const rows = getNestedArray(parsedContent, spec.path);
              return (
                <div key={listKey} className="card">
                  <div className="mb-3">
                    <h3 className="mb-1" style={{ fontSize: '1.1rem' }}>{spec.label}</h3>
                    <p className="text-xs text-muted mb-0">{spec.description} Remember to click <strong>Publish Changes</strong> to save live.</p>
                  </div>
                  {rows.length === 0 ? (
                    <p className="text-sm text-muted mb-0">No items configured in this section yet.</p>
                  ) : (
                    <div className="arrange-list">
                      {rows.map((row, idx) => {
                        const isDragging = dragState?.listKey === listKey && dragState.fromIndex === idx;
                        const isOver = dragState?.listKey === listKey && dragState.overIndex === idx && dragState.fromIndex !== idx;
                        return (
                          <div
                            key={`${listKey}-${idx}`}
                            draggable={rows.length > 1}
                            onDragStart={(e) => {
                              setDragState({ listKey, fromIndex: idx, overIndex: idx });
                              e.dataTransfer.effectAllowed = 'move';
                              e.dataTransfer.setData('text/plain', String(idx));
                            }}
                            onDragOver={(e) => {
                              if (!dragState || dragState.listKey !== listKey || dragState.fromIndex === idx) return;
                              e.preventDefault();
                              e.dataTransfer.dropEffect = 'move';
                              if (dragState.overIndex !== idx) {
                                setDragState({ ...dragState, overIndex: idx });
                              }
                            }}
                            onDrop={(e) => {
                              e.preventDefault();
                              if (dragState && dragState.listKey === listKey) {
                                moveContentItem(spec, dragState.fromIndex, idx);
                              }
                              setDragState(null);
                            }}
                            onDragEnd={() => setDragState(null)}
                            className={`arrange-row drag-item${isDragging ? ' is-dragging' : ''}${isOver ? ' is-drag-over' : ''}`}
                          >
                            <ReorderControls
                              label={spec.getPrimary(row, idx)}
                              index={idx}
                              total={rows.length}
                              onMove={(d) => moveContentItem(spec, idx, idx + d)}
                            />
                            <div style={{ minWidth: 0, flex: 1 }}>
                              <div className="font-semibold text-sm">{spec.getPrimary(row, idx)}</div>
                              {spec.getSecondary && spec.getSecondary(row) && (
                                <div className="text-xs text-muted" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                  {spec.getSecondary(row)}
                                </div>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )
      ) : (
        <div className="card">
          <textarea
            className="textarea"
            style={{ minHeight: 420, fontFamily: 'ui-monospace, SFMono-Regular, Consolas, monospace', fontSize: 13 }}
            value={jsonText}
            onChange={(e) => setJsonText(e.target.value)}
          />
          <p className="text-xs text-muted mt-2 mb-0">Edit structured content blocks (hero, metrics, why_choose_us, process_steps, faqs, cta_band). Changes apply immediately across public pages.</p>
        </div>
      )}
    </div>
  );
}

export function AdminSeoPage() {
  const { showToast } = useToast();
  const { reloadSite } = useSite();
  const [form, setForm] = useState<any>({});
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    apiRequest<{ data: any }>('/api/v1/site-content/seo_settings')
      .then((r) => setForm(r.data || {}))
      .finally(() => setLoading(false));
  }, []);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/api/v1/settings/seo', { method: 'PUT', body: JSON.stringify({ data: form }) });
      showToast('SEO settings updated.', 'success');
      void reloadSite();
    } catch (err: any) { showToast(err.message, 'error'); }
  };

  if (loading) return <LoadingState />;
  return (
    <div>
      <SeoHead title="SEO Settings" noIndex />
      <div className="page-title-row"><div><h1>SEO Settings</h1><p className="text-muted mb-0">Configure global meta tags, canonical base URL, Open Graph image, and indexing.</p></div></div>
      <form onSubmit={save} className="card" style={{ maxWidth: 760 }}>
        <div className="field"><label>Default Site Title</label><input className="input" value={form.site_title || ''} onChange={(e) => setForm({ ...form, site_title: e.target.value })} /></div>
        <div className="field"><label>Title Template (use %s)</label><input className="input" value={form.title_template || '%s | HY Solution'} onChange={(e) => setForm({ ...form, title_template: e.target.value })} /></div>
        <div className="field"><label>Meta Description</label><textarea className="textarea" value={form.meta_description || ''} onChange={(e) => setForm({ ...form, meta_description: e.target.value })} /></div>
        <div className="form-row">
          <div className="field"><label>Canonical Base URL</label><input className="input" value={form.canonical_base_url || ''} onChange={(e) => setForm({ ...form, canonical_base_url: e.target.value })} /></div>
          <div className="field"><label>Default OG Image URL</label><input className="input" value={form.og_image_url || ''} onChange={(e) => setForm({ ...form, og_image_url: e.target.value })} /></div>
        </div>
        <label className="flex items-center gap-2 mb-6 text-sm">
          <input type="checkbox" checked={form.robots_allow_indexing !== false} onChange={(e) => setForm({ ...form, robots_allow_indexing: e.target.checked })} />
          Allow search engines to index public pages (controls /robots.txt)
        </label>
        <button type="submit" className="btn btn-filled">Save SEO Settings</button>
      </form>
    </div>
  );
}

export function AdminBusinessSettingsPage() {
  const { showToast } = useToast();
  const { reloadSite } = useSite();
  const [form, setForm] = useState<any>({});
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    apiRequest<{ data: any }>('/api/v1/site-content/business_settings')
      .then((r) => setForm(r.data || {}))
      .finally(() => setLoading(false));
  }, []);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/api/v1/settings/business', { method: 'PUT', body: JSON.stringify({ data: form }) });
      showToast('Business settings saved.', 'success');
      void reloadSite();
    } catch (err: any) { showToast(err.message, 'error'); }
  };

  if (loading) return <LoadingState />;
  return (
    <div>
      <SeoHead title="Business Settings" noIndex />
      <div className="page-title-row"><div><h1>Business Settings</h1><p className="text-muted mb-0">Company identity, invoice details, tax defaults, and contact information.</p></div></div>
      <form onSubmit={save} className="card" style={{ maxWidth: 760 }}>
        <div className="form-row">
          <div className="field"><label>Company Name</label><input className="input" value={form.company_name || ''} onChange={(e) => setForm({ ...form, company_name: e.target.value })} /></div>
          <div className="field"><label>Tagline</label><input className="input" value={form.tagline || ''} onChange={(e) => setForm({ ...form, tagline: e.target.value })} /></div>
        </div>
        <div className="form-row">
          <div className="field"><label>Contact Email</label><input className="input" value={form.email || ''} onChange={(e) => setForm({ ...form, email: e.target.value })} /></div>
          <div className="field"><label>Contact Phone</label><input className="input" value={form.phone || ''} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></div>
        </div>
        <div className="form-row">
          <div className="field"><label>GSTIN / Tax ID</label><input className="input" value={form.gstin || ''} onChange={(e) => setForm({ ...form, gstin: e.target.value })} /></div>
          <div className="field"><label>Default Tax Rate (%)</label><input type="number" min="0" max="50" className="input" value={form.tax_rate_percent ?? 18} onChange={(e) => setForm({ ...form, tax_rate_percent: Number(e.target.value) })} /></div>
        </div>
        <div className="field"><label>Business Address</label><input className="input" value={form.address || ''} onChange={(e) => setForm({ ...form, address: e.target.value })} /></div>
        <div className="field"><label>Support Hours</label><input className="input" value={form.support_hours || ''} onChange={(e) => setForm({ ...form, support_hours: e.target.value })} /></div>
        <button type="submit" className="btn btn-filled">Save Business Settings</button>
      </form>
    </div>
  );
}

export function AdminAuditLogsPage() {
  const [params, setParams] = useSearchParams();
  const [items, setItems] = useState<AuditLogItem[]>([]);
  const [meta, setMeta] = useState<PaginationMeta | null>(null);
  const [page, setPage] = useState(1);
  const [q, setQ] = useState(params.get('q') || '');
  const [resourceType, setResourceType] = useState(params.get('resource_type') || '');
  const [actorId, setActorId] = useState(params.get('actor_id') || '');
  const [actorEmail, setActorEmail] = useState(params.get('actor_email') || '');
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const p = new URLSearchParams({ page: String(page), page_size: '30' });
      if (q.trim()) p.set('q', q.trim());
      if (resourceType) p.set('resource_type', resourceType);
      if (actorId) p.set('actor_id', actorId);
      if (actorEmail.trim()) p.set('actor_email', actorEmail.trim());
      const r = await apiRequest<{ items: AuditLogItem[]; meta: PaginationMeta }>(`/api/v1/audit-logs?${p}`);
      setItems(r.items);
      setMeta(r.meta);
    } finally { setLoading(false); }
  }, [page, q, resourceType, actorId, actorEmail]);
  useEffect(() => { void load(); }, [load]);

  const hasFilters = Boolean(q.trim() || resourceType || actorId || actorEmail.trim());
  const clearFilters = () => {
    setQ('');
    setResourceType('');
    setActorId('');
    setActorEmail('');
    setPage(1);
    setParams({}, { replace: true });
  };

  return (
    <div>
      <SeoHead title="Audit Logs" noIndex />
      <div className="page-title-row"><div><h1>Audit Logs</h1><p className="text-muted mb-0">Immutable trail of security, auth, billing, RBAC, and administrative mutations.</p></div></div>
      <div className="toolbar" role="search" aria-label="Search and filter audit logs">
        <input type="search" className="input" aria-label="Search audit logs" placeholder="Search action, actor, summary..." value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
        <select className="select" aria-label="Filter by resource type" value={resourceType} onChange={(e) => { setResourceType(e.target.value); setPage(1); }}>
          <option value="">All Resources</option>
          {['user', 'role', 'enquiry', 'quotation', 'project', 'milestone', 'task', 'payment', 'refund', 'invoice', 'ticket', 'document', 'settings', 'email_campaign'].map((rt) => (
            <option key={rt} value={rt}>{rt.replace(/_/g, ' ')}</option>
          ))}
        </select>
        <input type="search" className="input" aria-label="Filter by actor email" placeholder="Filter by actor email..." value={actorEmail} onChange={(e) => { setActorEmail(e.target.value); setPage(1); }} />
        {actorId && (
          <button
            type="button"
            className="chip chip-primary"
            style={{ cursor: 'pointer', border: 'none' }}
            onClick={() => {
              setActorId('');
              const next = new URLSearchParams(params);
              next.delete('actor_id');
              setParams(next, { replace: true });
              setPage(1);
            }}
          >
            User ID filter ×
          </button>
        )}
        {hasFilters && (
          <button type="button" className="btn btn-text btn-sm" onClick={clearFilters}>
            <Icon name="close" size={16} />
            Clear
          </button>
        )}
      </div>
      {loading ? <LoadingState /> : items.length === 0 ? (
        <EmptyState
          icon="history"
          title="No logs found"
          description={hasFilters ? 'Try adjusting your search or filter selections.' : 'System activity will appear here as actions occur.'}
          action={hasFilters ? <button type="button" className="btn btn-outlined btn-sm" onClick={clearFilters}>Clear Filters</button> : undefined}
        />
      ) : (
        <>
          <div className="table-wrap">
            <table className="data-table">
              <thead><tr><th>Timestamp</th><th>Action</th><th>Actor</th><th>Summary</th><th>IP</th></tr></thead>
              <tbody>
                {items.map((l) => (
                  <tr key={l.id}>
                    <td className="text-xs">{formatDateTime(l.created_at)}</td>
                    <td><span className="chip">{l.action}</span></td>
                    <td>
                      <div>{l.actor_email}</div>
                      <div className="text-xs text-muted">{l.actor_role}</div>
                    </td>
                    <td>{l.summary}</td>
                    <td className="text-xs">{l.ip_address || '—'}</td>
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
