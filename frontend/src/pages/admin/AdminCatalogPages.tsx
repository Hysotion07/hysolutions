import React, { useCallback, useEffect, useState } from 'react';
import { Icon } from '../../components/ui/Icon';
import { Modal } from '../../components/ui/Modal';
import { ReorderControls, useDragReorder } from '../../components/ui/ReorderControls';
import { SeoHead } from '../../components/ui/SeoHead';
import { EmptyState, ErrorState, LoadingState, StatusChip } from '../../components/ui/States';
import { useSite } from '../../context/SiteContext';
import { useToast } from '../../context/ToastContext';
import { apiRequest } from '../../lib/api';
import { formatCurrency } from '../../lib/format';
import type { BlogPost, PackageItem, PortfolioItem, ServiceItem, TestimonialItem } from '../../types';

function splitLines(raw: string): string[] {
  return raw.split('\n').map((s) => s.trim()).filter(Boolean);
}

async function uploadPublicImage(file: File): Promise<string> {
  const fd = new FormData();
  fd.append('file', file);
  const res = await apiRequest<{ url: string }>('/api/v1/media/upload', { method: 'POST', body: fd });
  return res.url;
}

export function AdminServicesPage() {
  const { showToast } = useToast();
  const { reloadSite } = useSite();
  const [items, setItems] = useState<ServiceItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [open, setOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState({
    title: '', slug: '', category: 'Web Engineering', icon: 'code', short_description: '',
    full_description: '', features: '', deliverables: '', tech_stack: '',
    starting_price: '', timeline_estimate: '', cover_image_url: '', is_featured: false, is_active: true, order: 0,
  });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<{ items: ServiceItem[] }>('/api/v1/services?include_inactive=true');
      setItems(res.items);
    } catch (err: any) { setError(err.message); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const persistOrder = useCallback(async (ordered: ServiceItem[]) => {
    try {
      await apiRequest('/api/v1/services/reorder', {
        method: 'POST',
        body: JSON.stringify({ ordered_ids: ordered.map((x) => x.id) }),
      });
      showToast('Services order saved.', 'success');
      void reloadSite();
    } catch (err: any) {
      showToast(err.message || 'Failed to save order.', 'error');
      throw err;
    }
  }, [showToast, reloadSite]);
  const drag = useDragReorder(items, setItems, persistOrder);

  const openEdit = (s?: ServiceItem) => {
    setEditingId(s?.id || null);
    setForm({
      title: s?.title || '', slug: s?.slug || '', category: s?.category || 'Web Engineering',
      icon: s?.icon || 'code', short_description: s?.short_description || '', full_description: s?.full_description || '',
      features: (s?.features || []).join('\n'), deliverables: (s?.deliverables || []).join('\n'),
      tech_stack: (s?.tech_stack || []).join(', '), starting_price: s?.starting_price != null ? String(s.starting_price) : '',
      timeline_estimate: s?.timeline_estimate || '', cover_image_url: s?.cover_image_url || '',
      is_featured: s?.is_featured ?? false, is_active: s?.is_active ?? true, order: s?.order ?? 0,
    });
    setOpen(true);
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const payload = {
      title: form.title, slug: form.slug || null, category: form.category, icon: form.icon,
      short_description: form.short_description, full_description: form.full_description,
      features: splitLines(form.features), deliverables: splitLines(form.deliverables),
      tech_stack: form.tech_stack.split(',').map((s) => s.trim()).filter(Boolean),
      starting_price: form.starting_price ? Number(form.starting_price) : null,
      timeline_estimate: form.timeline_estimate, cover_image_url: form.cover_image_url,
      is_featured: form.is_featured, is_active: form.is_active, order: Number(form.order || 0),
    };
    try {
      await apiRequest(editingId ? `/api/v1/services/${editingId}` : '/api/v1/services', {
        method: editingId ? 'PATCH' : 'POST',
        body: JSON.stringify(payload),
      });
      showToast(editingId ? 'Service updated.' : 'Service created.', 'success');
      setOpen(false);
      void load();
      void reloadSite();
    } catch (err: any) { showToast(err.message, 'error'); }
  };

  const remove = async (id: string) => {
    if (!window.confirm('Delete this service?')) return;
    try {
      await apiRequest(`/api/v1/services/${id}`, { method: 'DELETE' });
      showToast('Service deleted.', 'success');
      void load();
      void reloadSite();
    } catch (err: any) { showToast(err.message, 'error'); }
  };

  return (
    <div>
      <SeoHead title="Services Management" noIndex />
      <div className="page-title-row">
        <div><h1>Services</h1><p className="text-muted mb-0">Manage published capabilities shown on the public website. Drag rows (or use arrows) to reorder.</p></div>
        <button type="button" className="btn btn-filled" onClick={() => openEdit()}><Icon name="add" size={18} />Add Service</button>
      </div>
      {loading ? <LoadingState /> : error ? <ErrorState message={error} onRetry={load} /> : items.length === 0 ? (
        <EmptyState icon="apps" title="No services yet" description="Create your first digital service offering." />
      ) : (
        <div className="table-wrap">
          <table className="data-table">
            <thead><tr><th style={{ width: 92 }}>Order</th><th>Service</th><th>Category</th><th>Starting Price</th><th>Status</th><th>Actions</th></tr></thead>
            <tbody>
              {items.map((s, idx) => (
                <tr key={s.id} {...drag.getDragProps(s, idx)} className={drag.getDragClassName(s.id)}>
                  <td>
                    <ReorderControls label={s.title} index={idx} total={items.length} disabled={drag.savingOrder} onMove={(d) => drag.moveItem(idx, d)} />
                  </td>
                  <td><div className="font-semibold">{s.title}</div><div className="text-xs text-muted">/{s.slug}</div></td>
                  <td><span className="chip">{s.category}</span></td>
                  <td>{s.starting_price != null ? formatCurrency(s.starting_price, s.currency) : 'Custom'}</td>
                  <td><StatusChip status={s.is_active ? 'active' : 'inactive'} /></td>
                  <td className="flex gap-2">
                    <button type="button" className="btn btn-outlined btn-sm" onClick={() => openEdit(s)}>Edit</button>
                    <button type="button" className="btn btn-danger btn-sm" onClick={() => remove(s.id)}>Delete</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Modal open={open} title={editingId ? 'Edit Service' : 'New Service'} onClose={() => setOpen(false)} wide>
        <form onSubmit={save}>
          <div className="form-row">
            <div className="field"><label>Title *</label><input className="input" required value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} /></div>
            <div className="field"><label>Category</label><input className="input" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} /></div>
          </div>
          <div className="form-row">
            <div className="field"><label>Material Icon Name</label><input className="input" value={form.icon} onChange={(e) => setForm({ ...form, icon: e.target.value })} /></div>
            <div className="field"><label>Starting Price (INR)</label><input type="number" min="0" className="input" value={form.starting_price} onChange={(e) => setForm({ ...form, starting_price: e.target.value })} /></div>
          </div>
          <div className="field"><label>Short Description *</label><input className="input" required value={form.short_description} onChange={(e) => setForm({ ...form, short_description: e.target.value })} /></div>
          <div className="field"><label>Full Description</label><textarea className="textarea" value={form.full_description} onChange={(e) => setForm({ ...form, full_description: e.target.value })} /></div>
          <div className="form-row">
            <div className="field"><label>Features (one per line)</label><textarea className="textarea" value={form.features} onChange={(e) => setForm({ ...form, features: e.target.value })} /></div>
            <div className="field"><label>Deliverables (one per line)</label><textarea className="textarea" value={form.deliverables} onChange={(e) => setForm({ ...form, deliverables: e.target.value })} /></div>
          </div>
          <div className="form-row">
            <div className="field"><label>Tech Stack (comma separated)</label><input className="input" value={form.tech_stack} onChange={(e) => setForm({ ...form, tech_stack: e.target.value })} /></div>
            <div className="field"><label>Timeline Estimate</label><input className="input" value={form.timeline_estimate} onChange={(e) => setForm({ ...form, timeline_estimate: e.target.value })} /></div>
          </div>
          <div className="field">
            <label>Cover Image (upload or URL)</label>
            <div className="flex gap-2">
              <input className="input" value={form.cover_image_url} onChange={(e) => setForm({ ...form, cover_image_url: e.target.value })} placeholder="/api/v1/media/..." />
              <input type="file" accept="image/png,image/jpeg,image/webp" onChange={async (e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                try {
                  const url = await uploadPublicImage(file);
                  setForm((p) => ({ ...p, cover_image_url: url }));
                  showToast('Image uploaded.', 'success');
                } catch (err: any) { showToast(err.message, 'error'); }
              }} />
            </div>
          </div>
          <div className="flex gap-4 mb-4 text-sm">
            <label className="flex items-center gap-2"><input type="checkbox" checked={form.is_active} onChange={(e) => setForm({ ...form, is_active: e.target.checked })} /> Active</label>
            <label className="flex items-center gap-2"><input type="checkbox" checked={form.is_featured} onChange={(e) => setForm({ ...form, is_featured: e.target.checked })} /> Featured</label>
          </div>
          <div className="flex gap-2 justify-end">
            <button type="button" className="btn btn-outlined" onClick={() => setOpen(false)}>Cancel</button>
            <button type="submit" className="btn btn-filled">Save Service</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

export function AdminPackagesPage() {
  const { showToast } = useToast();
  const { reloadSite } = useSite();
  const [items, setItems] = useState<PackageItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState({
    name: '', tagline: '', price: '', billing_cycle: 'one_time', delivery_time: '', features: '', is_popular: false, is_active: true, order: 0,
  });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<{ items: PackageItem[] }>('/api/v1/packages?include_inactive=true');
      setItems(res.items);
    } finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const persistOrder = useCallback(async (ordered: PackageItem[]) => {
    try {
      await apiRequest('/api/v1/packages/reorder', {
        method: 'POST',
        body: JSON.stringify({ ordered_ids: ordered.map((x) => x.id) }),
      });
      showToast('Packages order saved.', 'success');
      void reloadSite();
    } catch (err: any) {
      showToast(err.message || 'Failed to save order.', 'error');
      throw err;
    }
  }, [showToast, reloadSite]);
  const drag = useDragReorder(items, setItems, persistOrder);

  const openEdit = (p?: PackageItem) => {
    setEditingId(p?.id || null);
    setForm({
      name: p?.name || '', tagline: p?.tagline || '', price: p ? String(p.price) : '',
      billing_cycle: p?.billing_cycle || 'one_time', delivery_time: p?.delivery_time || '',
      features: (p?.features || []).join('\n'), is_popular: p?.is_popular ?? false, is_active: p?.is_active ?? true, order: p?.order ?? 0,
    });
    setOpen(true);
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest(editingId ? `/api/v1/packages/${editingId}` : '/api/v1/packages', {
        method: editingId ? 'PATCH' : 'POST',
        body: JSON.stringify({ ...form, price: Number(form.price || 0), features: splitLines(form.features), order: Number(form.order || 0) }),
      });
      showToast('Package saved.', 'success');
      setOpen(false);
      void load();
      void reloadSite();
    } catch (err: any) { showToast(err.message, 'error'); }
  };

  const remove = async (id: string) => {
    if (!window.confirm('Delete this package?')) return;
    await apiRequest(`/api/v1/packages/${id}`, { method: 'DELETE' });
    showToast('Package deleted.', 'success');
    void load();
    void reloadSite();
  };

  return (
    <div>
      <SeoHead title="Pricing & Packages" noIndex />
      <div className="page-title-row">
        <div><h1>Pricing &amp; Packages</h1><p className="text-muted mb-0">Configure public packages displayed on /pricing. Drag cards (or use arrows) to reorder.</p></div>
        <button type="button" className="btn btn-filled" onClick={() => openEdit()}><Icon name="add" size={18} />Add Package</button>
      </div>
      {loading ? <LoadingState /> : items.length === 0 ? (
        <EmptyState icon="sell" title="No packages yet" description="Create your first pricing package." />
      ) : (
        <div className="grid grid-3">
          {items.map((p, idx) => (
            <div
              key={p.id}
              {...drag.getDragProps(p, idx)}
              className={`card flex-col ${p.is_popular ? 'card-featured' : 'card-hover'} ${drag.getDragClassName(p.id)}`}
            >
              <div className="flex justify-between items-center gap-2 mb-2">
                <ReorderControls label={p.name} index={idx} total={items.length} disabled={drag.savingOrder} onMove={(d) => drag.moveItem(idx, d)} />
                {p.is_popular && <span className="chip chip-primary"><Icon name="star" size={13} filled />Popular</span>}
              </div>
              <h3 className="mb-1" style={{ fontSize: '1.15rem' }}>{p.name}</h3>
              <div className="font-bold mb-2 tabular-nums" style={{ fontSize: '1.55rem', letterSpacing: '-0.025em' }}>{formatCurrency(p.price, p.currency)}</div>
              <p className="text-sm" style={{ flex: 1 }}>{p.tagline}</p>
              <div className="flex items-center justify-between gap-2 pt-2" style={{ borderTop: '1px solid var(--md-outline-variant)' }}>
                <StatusChip status={p.is_active ? 'active' : 'inactive'} />
                <div className="flex gap-2">
                  <button type="button" className="btn btn-outlined btn-sm" onClick={() => openEdit(p)}>Edit</button>
                  <button type="button" className="btn btn-danger btn-sm" onClick={() => remove(p.id)}>Delete</button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
      <Modal open={open} title={editingId ? 'Edit Package' : 'New Package'} onClose={() => setOpen(false)}>
        <form onSubmit={save}>
          <div className="form-row">
            <div className="field"><label>Name *</label><input className="input" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></div>
            <div className="field"><label>Price (INR) *</label><input type="number" min="0" className="input" required value={form.price} onChange={(e) => setForm({ ...form, price: e.target.value })} /></div>
          </div>
          <div className="form-row">
            <div className="field"><label>Billing Cycle</label>
              <select className="select" value={form.billing_cycle} onChange={(e) => setForm({ ...form, billing_cycle: e.target.value })}>
                <option value="one_time">One Time</option><option value="monthly">Monthly</option><option value="quarterly">Quarterly</option><option value="yearly">Yearly</option><option value="custom">Custom</option>
              </select>
            </div>
            <div className="field"><label>Delivery Time</label><input className="input" value={form.delivery_time} onChange={(e) => setForm({ ...form, delivery_time: e.target.value })} /></div>
          </div>
          <div className="field"><label>Tagline</label><input className="input" value={form.tagline} onChange={(e) => setForm({ ...form, tagline: e.target.value })} /></div>
          <div className="field"><label>Included Features (one per line)</label><textarea className="textarea" value={form.features} onChange={(e) => setForm({ ...form, features: e.target.value })} /></div>
          <div className="flex gap-4 mb-4 text-sm">
            <label className="flex items-center gap-2"><input type="checkbox" checked={form.is_popular} onChange={(e) => setForm({ ...form, is_popular: e.target.checked })} /> Popular</label>
            <label className="flex items-center gap-2"><input type="checkbox" checked={form.is_active} onChange={(e) => setForm({ ...form, is_active: e.target.checked })} /> Active</label>
          </div>
          <div className="flex gap-2 justify-end">
            <button type="button" className="btn btn-outlined" onClick={() => setOpen(false)}>Cancel</button>
            <button type="submit" className="btn btn-filled">Save Package</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

export function AdminPortfolioPage() {
  const { showToast } = useToast();
  const { reloadSite } = useSite();
  const [items, setItems] = useState<PortfolioItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState({
    title: '', client_name: '', category: 'Web Platform', summary: '', challenge: '', solution: '',
    outcomes: '', tech_stack: '', cover_image_url: '', live_url: '', completion_year: String(new Date().getFullYear()), featured: false, is_published: true, order: 0,
  });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<{ items: PortfolioItem[] }>('/api/v1/portfolio?include_unpublished=true');
      setItems(res.items);
    } finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const persistOrder = useCallback(async (ordered: PortfolioItem[]) => {
    try {
      await apiRequest('/api/v1/portfolio/reorder', {
        method: 'POST',
        body: JSON.stringify({ ordered_ids: ordered.map((x) => x.id) }),
      });
      showToast('Portfolio order saved.', 'success');
      void reloadSite();
    } catch (err: any) {
      showToast(err.message || 'Failed to save order.', 'error');
      throw err;
    }
  }, [showToast, reloadSite]);
  const drag = useDragReorder(items, setItems, persistOrder);

  const openEdit = (p?: PortfolioItem) => {
    setEditingId(p?.id || null);
    setForm({
      title: p?.title || '', client_name: p?.client_name || '', category: p?.category || 'Web Platform',
      summary: p?.summary || '', challenge: p?.challenge || '', solution: p?.solution || '',
      outcomes: (p?.outcomes || []).join('\n'), tech_stack: (p?.tech_stack || []).join(', '),
      cover_image_url: p?.cover_image_url || '', live_url: p?.live_url || '',
      completion_year: p?.completion_year || String(new Date().getFullYear()),
      featured: p?.featured ?? false, is_published: p?.is_published ?? true, order: p?.order ?? 0,
    });
    setOpen(true);
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest(editingId ? `/api/v1/portfolio/${editingId}` : '/api/v1/portfolio', {
        method: editingId ? 'PATCH' : 'POST',
        body: JSON.stringify({
          ...form,
          outcomes: splitLines(form.outcomes),
          tech_stack: form.tech_stack.split(',').map((s) => s.trim()).filter(Boolean),
        }),
      });
      showToast('Portfolio project saved.', 'success');
      setOpen(false);
      void load();
      void reloadSite();
    } catch (err: any) { showToast(err.message, 'error'); }
  };

  const remove = async (id: string) => {
    if (!window.confirm('Delete this portfolio item?')) return;
    await apiRequest(`/api/v1/portfolio/${id}`, { method: 'DELETE' });
    showToast('Deleted.', 'success');
    void load();
    void reloadSite();
  };

  return (
    <div>
      <SeoHead title="Portfolio Management" noIndex />
      <div className="page-title-row">
        <div><h1>Portfolio</h1><p className="text-muted mb-0">Publish case studies and project showcases. Drag rows (or use arrows) to reorder — featured items appear first.</p></div>
        <button type="button" className="btn btn-filled" onClick={() => openEdit()}><Icon name="add" size={18} />Add Case Study</button>
      </div>
      {loading ? <LoadingState /> : items.length === 0 ? (
        <EmptyState icon="work_outline" title="No case studies yet" description="Publish completed client platforms to showcase your capabilities." />
      ) : (
        <div className="table-wrap">
          <table className="data-table">
            <thead><tr><th style={{ width: 92 }}>Order</th><th>Title</th><th>Category</th><th>Year</th><th>Status</th><th>Actions</th></tr></thead>
            <tbody>
              {items.map((p, idx) => (
                <tr key={p.id} {...drag.getDragProps(p, idx)} className={drag.getDragClassName(p.id)}>
                  <td>
                    <ReorderControls label={p.title} index={idx} total={items.length} disabled={drag.savingOrder} onMove={(d) => drag.moveItem(idx, d)} />
                  </td>
                  <td>
                    <div className="flex items-center gap-2 wrap">
                      <span className="font-semibold">{p.title}</span>
                      {p.featured && <span className="chip chip-primary"><Icon name="star" size={12} filled />Featured</span>}
                    </div>
                    <div className="text-xs text-muted">{p.client_name}</div>
                  </td>
                  <td><span className="chip chip-secondary">{p.category}</span></td>
                  <td>{p.completion_year}</td>
                  <td><StatusChip status={p.is_published ? 'published' : 'draft'} /></td>
                  <td className="flex gap-2">
                    <button type="button" className="btn btn-outlined btn-sm" onClick={() => openEdit(p)}>Edit</button>
                    <button type="button" className="btn btn-danger btn-sm" onClick={() => remove(p.id)}>Delete</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Modal open={open} title={editingId ? 'Edit Case Study' : 'New Case Study'} onClose={() => setOpen(false)} wide>
        <form onSubmit={save}>
          <div className="form-row">
            <div className="field"><label>Title *</label><input className="input" required value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} /></div>
            <div className="field"><label>Category</label><input className="input" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} /></div>
          </div>
          <div className="form-row">
            <div className="field"><label>Client Name</label><input className="input" value={form.client_name} onChange={(e) => setForm({ ...form, client_name: e.target.value })} /></div>
            <div className="field"><label>Completion Year</label><input className="input" value={form.completion_year} onChange={(e) => setForm({ ...form, completion_year: e.target.value })} /></div>
          </div>
          <div className="field"><label>Summary *</label><input className="input" required value={form.summary} onChange={(e) => setForm({ ...form, summary: e.target.value })} /></div>
          <div className="form-row">
            <div className="field"><label>Challenge</label><textarea className="textarea" value={form.challenge} onChange={(e) => setForm({ ...form, challenge: e.target.value })} /></div>
            <div className="field"><label>Solution</label><textarea className="textarea" value={form.solution} onChange={(e) => setForm({ ...form, solution: e.target.value })} /></div>
          </div>
          <div className="field"><label>Outcomes (one per line)</label><textarea className="textarea" value={form.outcomes} onChange={(e) => setForm({ ...form, outcomes: e.target.value })} /></div>
          <div className="form-row">
            <div className="field"><label>Tech Stack (comma separated)</label><input className="input" value={form.tech_stack} onChange={(e) => setForm({ ...form, tech_stack: e.target.value })} /></div>
            <div className="field"><label>Live URL</label><input className="input" value={form.live_url} onChange={(e) => setForm({ ...form, live_url: e.target.value })} /></div>
          </div>
          <div className="field">
            <label>Cover Image</label>
            <div className="flex gap-2">
              <input className="input" value={form.cover_image_url} onChange={(e) => setForm({ ...form, cover_image_url: e.target.value })} />
              <input type="file" accept="image/png,image/jpeg,image/webp" onChange={async (e) => {
                const f = e.target.files?.[0];
                if (!f) return;
                try { setForm((p) => ({ ...p, cover_image_url: '' })); const u = await uploadPublicImage(f); setForm((p) => ({ ...p, cover_image_url: u })); showToast('Uploaded.', 'success'); }
                catch (err: any) { showToast(err.message, 'error'); }
              }} />
            </div>
          </div>
          <div className="flex gap-4 mb-4 text-sm">
            <label className="flex items-center gap-2"><input type="checkbox" checked={form.is_published} onChange={(e) => setForm({ ...form, is_published: e.target.checked })} /> Published</label>
            <label className="flex items-center gap-2"><input type="checkbox" checked={form.featured} onChange={(e) => setForm({ ...form, featured: e.target.checked })} /> Featured on Home</label>
          </div>
          <div className="flex gap-2 justify-end">
            <button type="button" className="btn btn-outlined" onClick={() => setOpen(false)}>Cancel</button>
            <button type="submit" className="btn btn-filled">Save Case Study</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

export function AdminBlogsPage() {
  const { showToast } = useToast();
  const { reloadSite } = useSite();
  const [items, setItems] = useState<BlogPost[]>([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState({
    title: '', category: 'Engineering', excerpt: '', content: '', cover_image_url: '', tags: '', author_name: 'HY Solution Team', read_time_minutes: 5, status: 'published' as 'draft' | 'published', order: 0,
  });

  const load = useCallback(async () => {
    setLoading(true);
    try { const res = await apiRequest<{ items: BlogPost[] }>('/api/v1/blogs?include_drafts=true'); setItems(res.items); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const persistOrder = useCallback(async (ordered: BlogPost[]) => {
    try {
      await apiRequest('/api/v1/blogs/reorder', {
        method: 'POST',
        body: JSON.stringify({ ordered_ids: ordered.map((x) => x.id) }),
      });
      showToast('Blog order saved.', 'success');
      void reloadSite();
    } catch (err: any) {
      showToast(err.message || 'Failed to save order.', 'error');
      throw err;
    }
  }, [showToast, reloadSite]);
  const drag = useDragReorder(items, setItems, persistOrder);

  const openEdit = (b?: BlogPost) => {
    setEditingId(b?.id || null);
    setForm({
      title: b?.title || '', category: b?.category || 'Engineering', excerpt: b?.excerpt || '',
      content: b?.content || '', cover_image_url: b?.cover_image_url || '', tags: (b?.tags || []).join(', '),
      author_name: b?.author_name || 'HY Solution Team', read_time_minutes: b?.read_time_minutes || 5, status: b?.status || 'published', order: b?.order ?? 0,
    });
    setOpen(true);
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest(editingId ? `/api/v1/blogs/${editingId}` : '/api/v1/blogs', {
        method: editingId ? 'PATCH' : 'POST',
        body: JSON.stringify({ ...form, read_time_minutes: Number(form.read_time_minutes || 5), tags: form.tags.split(',').map((s) => s.trim()).filter(Boolean), order: Number(form.order || 0) }),
      });
      showToast('Article saved.', 'success');
      setOpen(false);
      void load();
      void reloadSite();
    } catch (err: any) { showToast(err.message, 'error'); }
  };

  const remove = async (id: string) => {
    if (!window.confirm('Delete this article?')) return;
    await apiRequest(`/api/v1/blogs/${id}`, { method: 'DELETE' });
    showToast('Deleted.', 'success');
    void load();
    void reloadSite();
  };

  return (
    <div>
      <SeoHead title="Blog Management" noIndex />
      <div className="page-title-row">
        <div><h1>Blog</h1><p className="text-muted mb-0">Write and publish SEO-friendly articles included in sitemap.xml. Drag rows (or use arrows) to reorder.</p></div>
        <button type="button" className="btn btn-filled" onClick={() => openEdit()}><Icon name="edit_note" size={18} />New Article</button>
      </div>
      {loading ? <LoadingState /> : items.length === 0 ? (
        <EmptyState icon="article" title="No articles yet" description="Publish your first engineering or business insight." />
      ) : (
        <div className="table-wrap">
          <table className="data-table">
            <thead><tr><th style={{ width: 92 }}>Order</th><th>Title</th><th>Category</th><th>Author</th><th>Status</th><th>Actions</th></tr></thead>
            <tbody>
              {items.map((b, idx) => (
                <tr key={b.id} {...drag.getDragProps(b, idx)} className={drag.getDragClassName(b.id)}>
                  <td>
                    <ReorderControls label={b.title} index={idx} total={items.length} disabled={drag.savingOrder} onMove={(d) => drag.moveItem(idx, d)} />
                  </td>
                  <td><div className="font-semibold">{b.title}</div><div className="text-xs text-muted">/{b.slug}</div></td>
                  <td><span className="chip">{b.category}</span></td>
                  <td>{b.author_name}</td>
                  <td><StatusChip status={b.status} /></td>
                  <td className="flex gap-2">
                    <button type="button" className="btn btn-outlined btn-sm" onClick={() => openEdit(b)}>Edit</button>
                    <button type="button" className="btn btn-danger btn-sm" onClick={() => remove(b.id)}>Delete</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Modal open={open} title={editingId ? 'Edit Article' : 'New Article'} onClose={() => setOpen(false)} wide>
        <form onSubmit={save}>
          <div className="form-row">
            <div className="field"><label>Title *</label><input className="input" required value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} /></div>
            <div className="field"><label>Category</label><input className="input" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} /></div>
          </div>
          <div className="field"><label>Excerpt *</label><input className="input" required minLength={10} value={form.excerpt} onChange={(e) => setForm({ ...form, excerpt: e.target.value })} /></div>
          <div className="field"><label>Content *</label><textarea className="textarea" style={{ minHeight: 190 }} required minLength={20} value={form.content} onChange={(e) => setForm({ ...form, content: e.target.value })} /></div>
          <div className="form-row">
            <div className="field"><label>Author</label><input className="input" value={form.author_name} onChange={(e) => setForm({ ...form, author_name: e.target.value })} /></div>
            <div className="field"><label>Status</label>
              <select className="select" value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value as any })}>
                <option value="draft">Draft</option><option value="published">Published</option>
              </select>
            </div>
          </div>
          <div className="field">
            <label>Cover Image</label>
            <div className="flex gap-2">
              <input className="input" value={form.cover_image_url} onChange={(e) => setForm({ ...form, cover_image_url: e.target.value })} />
              <input type="file" accept="image/png,image/jpeg,image/webp" onChange={async (e) => {
                const f = e.target.files?.[0];
                if (!f) return;
                try { const u = await uploadPublicImage(f); setForm((p) => ({ ...p, cover_image_url: u })); showToast('Uploaded.', 'success'); }
                catch (err: any) { showToast(err.message, 'error'); }
              }} />
            </div>
          </div>
          <div className="flex gap-2 justify-end">
            <button type="button" className="btn btn-outlined" onClick={() => setOpen(false)}>Cancel</button>
            <button type="submit" className="btn btn-filled">Save Article</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

export function AdminTestimonialsPage() {
  const { showToast } = useToast();
  const { reloadSite } = useSite();
  const [items, setItems] = useState<TestimonialItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState({ author_name: '', role_title: '', company_name: '', quote: '', rating: 5, is_published: true, order: 0 });

  const load = useCallback(async () => {
    setLoading(true);
    try { const res = await apiRequest<{ items: TestimonialItem[] }>('/api/v1/testimonials?include_unpublished=true'); setItems(res.items); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const persistOrder = useCallback(async (ordered: TestimonialItem[]) => {
    try {
      await apiRequest('/api/v1/testimonials/reorder', {
        method: 'POST',
        body: JSON.stringify({ ordered_ids: ordered.map((x) => x.id) }),
      });
      showToast('Testimonials order saved.', 'success');
      void reloadSite();
    } catch (err: any) {
      showToast(err.message || 'Failed to save order.', 'error');
      throw err;
    }
  }, [showToast, reloadSite]);
  const drag = useDragReorder(items, setItems, persistOrder);

  const openEdit = (t?: TestimonialItem) => {
    setEditingId(t?.id || null);
    setForm({ author_name: t?.author_name || '', role_title: t?.role_title || '', company_name: t?.company_name || '', quote: t?.quote || '', rating: t?.rating || 5, is_published: t?.is_published ?? true, order: t?.order ?? 0 });
    setOpen(true);
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest(editingId ? `/api/v1/testimonials/${editingId}` : '/api/v1/testimonials', {
        method: editingId ? 'PATCH' : 'POST',
        body: JSON.stringify({ ...form, rating: Number(form.rating) }),
      });
      showToast('Testimonial saved.', 'success');
      setOpen(false);
      void load();
      void reloadSite();
    } catch (err: any) { showToast(err.message, 'error'); }
  };

  const remove = async (id: string) => {
    if (!window.confirm('Delete this testimonial?')) return;
    await apiRequest(`/api/v1/testimonials/${id}`, { method: 'DELETE' });
    void load();
    void reloadSite();
  };

  return (
    <div>
      <SeoHead title="Testimonials" noIndex />
      <div className="page-title-row">
        <div><h1>Testimonials</h1><p className="text-muted mb-0">Publish authentic customer endorsements for the homepage. Drag cards (or use arrows) to reorder.</p></div>
        <button type="button" className="btn btn-filled" onClick={() => openEdit()}><Icon name="add" size={18} />Add Testimonial</button>
      </div>
      {loading ? <LoadingState /> : items.length === 0 ? (
        <EmptyState icon="reviews" title="No testimonials yet" description="Add verified client feedback to display on your homepage." />
      ) : (
        <div className="grid grid-3">
          {items.map((t, idx) => (
            <div key={t.id} {...drag.getDragProps(t, idx)} className={`card flex-col ${drag.getDragClassName(t.id)}`}>
              <div className="flex justify-between items-center gap-2 mb-2">
                <ReorderControls label={t.author_name} index={idx} total={items.length} disabled={drag.savingOrder} onMove={(d) => drag.moveItem(idx, d)} />
                <StatusChip status={t.is_published ? 'published' : 'draft'} />
              </div>
              <div className="text-xs font-semibold mb-2">{t.rating}/5 ★</div>
              <p className="text-sm" style={{ flex: 1 }}>"{t.quote}"</p>
              <div className="font-semibold text-sm">{t.author_name}</div>
              <div className="text-xs text-muted mb-3">{[t.role_title, t.company_name].filter(Boolean).join(' · ')}</div>
              <div className="flex gap-2">
                <button type="button" className="btn btn-outlined btn-sm" onClick={() => openEdit(t)}>Edit</button>
                <button type="button" className="btn btn-danger btn-sm" onClick={() => remove(t.id)}>Delete</button>
              </div>
            </div>
          ))}
        </div>
      )}
      <Modal open={open} title={editingId ? 'Edit Testimonial' : 'New Testimonial'} onClose={() => setOpen(false)}>
        <form onSubmit={save}>
          <div className="form-row">
            <div className="field"><label>Author Name *</label><input className="input" required value={form.author_name} onChange={(e) => setForm({ ...form, author_name: e.target.value })} /></div>
            <div className="field"><label>Rating</label><select className="select" value={form.rating} onChange={(e) => setForm({ ...form, rating: Number(e.target.value) })}>{[5,4,3,2,1].map((n) => <option key={n} value={n}>{n} Stars</option>)}</select></div>
          </div>
          <div className="form-row">
            <div className="field"><label>Role / Title</label><input className="input" value={form.role_title} onChange={(e) => setForm({ ...form, role_title: e.target.value })} /></div>
            <div className="field"><label>Company</label><input className="input" value={form.company_name} onChange={(e) => setForm({ ...form, company_name: e.target.value })} /></div>
          </div>
          <div className="field"><label>Quote *</label><textarea className="textarea" required minLength={10} value={form.quote} onChange={(e) => setForm({ ...form, quote: e.target.value })} /></div>
          <label className="flex items-center gap-2 mb-4 text-sm"><input type="checkbox" checked={form.is_published} onChange={(e) => setForm({ ...form, is_published: e.target.checked })} /> Published</label>
          <div className="flex gap-2 justify-end">
            <button type="button" className="btn btn-outlined" onClick={() => setOpen(false)}>Cancel</button>
            <button type="submit" className="btn btn-filled">Save</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
