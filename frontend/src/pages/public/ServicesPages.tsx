import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Icon } from '../../components/ui/Icon';
import { SeoHead } from '../../components/ui/SeoHead';
import { EmptyState, ErrorState, LoadingState } from '../../components/ui/States';
import { useSite } from '../../context/SiteContext';
import { apiRequest, resolveMediaUrl } from '../../lib/api';
import { formatCurrency } from '../../lib/format';
import type { ServiceItem } from '../../types';

export function ServicesPage() {
  const { bundle, loading, error, reloadSite } = useSite();
  const [category, setCategory] = useState('All');

  if (loading) return <div className="container section"><LoadingState /></div>;
  if (error) return <div className="container section"><ErrorState message={error} onRetry={reloadSite} /></div>;

  const services = bundle?.services || [];
  const categories = ['All', ...Array.from(new Set(services.map((s) => s.category)))];
  const filtered = category === 'All' ? services : services.filter((s) => s.category === category);

  return (
    <div className="container section animate-in">
      <SeoHead title="Services" description="Explore HY Solution's digital engineering services: web applications, mobile apps, UI/UX design systems, cloud APIs, payments, and business automation." />
      <div className="section-header">
        <div className="eyebrow">Services</div>
        <h1>Technology Capabilities for Every Stage</h1>
        <p>Every service connects seamlessly to custom quotations, milestones, online payments, and dedicated portal tracking.</p>
      </div>

      {categories.length > 1 && (
        <div className="tabs-bar">
          {categories.map((cat) => (
            <button key={cat} type="button" className={`tab-pill ${category === cat ? 'active' : ''}`} onClick={() => setCategory(cat)}>
              {cat}
            </button>
          ))}
        </div>
      )}

      {filtered.length === 0 ? (
        <EmptyState icon="apps" title="No services published yet" description="Services configured in Admin Dashboard will appear here automatically." />
      ) : (
        <div className="grid grid-3">
          {filtered.map((svc, idx) => (
            <Link key={svc.id} to={`/services/${svc.slug}`} className="card card-hover flex-col">
              <div className={`icon-badge ${idx % 3 === 1 ? 'violet' : idx % 3 === 2 ? 'blue' : ''}`}>
                <Icon name={svc.icon || 'code'} size={24} />
              </div>
              <span className="chip mb-2" style={{ alignSelf: 'flex-start' }}>{svc.category}</span>
              <h3 style={{ fontSize: '1.2rem' }}>{svc.title}</h3>
              <p className="text-sm" style={{ flex: 1 }}>{svc.short_description}</p>
              <div className="flex items-center justify-between mt-2" style={{ paddingTop: 12, borderTop: '1px solid var(--md-outline-variant)' }}>
                <span className="text-xs font-semibold text-muted">
                  {svc.starting_price != null ? `From ${formatCurrency(svc.starting_price, svc.currency)}` : svc.timeline_estimate || 'Custom quote'}
                </span>
                <span className="text-sm font-semibold" style={{ color: 'var(--md-primary)' }}>Explore →</span>
              </div>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}

export function ServiceDetailPage() {
  const { slug } = useParams();
  const [service, setService] = useState<ServiceItem | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    setLoading(true);
    apiRequest<ServiceItem>(`/api/v1/services/${slug}`, { auth: false })
      .then((res) => { if (active) setService(res); })
      .catch((err: any) => { if (active) setError(err.message); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [slug]);

  if (loading) return <div className="container section"><LoadingState /></div>;
  if (error || !service) return <div className="container section"><ErrorState message={error || 'Service not found.'} /></div>;

  return (
    <div className="container section animate-in">
      <SeoHead
        title={service.seo_title || service.title}
        description={service.seo_description || service.short_description}
        image={resolveMediaUrl(service.cover_image_url)}
      />
      <Link to="/services" className="btn btn-text btn-sm mb-4">
        <Icon name="arrow_back" size={18} />
        Back to Services
      </Link>

      <div className="grid grid-2" style={{ alignItems: 'start' }}>
        <div>
          <span className="chip chip-primary mb-3">{service.category}</span>
          <h1>{service.title}</h1>
          <p style={{ fontSize: '1.08rem' }}>{service.short_description}</p>
          {service.full_description && (
            <div className="card card-tonal mt-6">
              <p className="mb-0" style={{ whiteSpace: 'pre-line' }}>{service.full_description}</p>
            </div>
          )}

          {service.features?.length > 0 && (
            <div className="mt-8">
              <h3>Key Capabilities</h3>
              <div className="grid grid-2 mt-3" style={{ gap: 12 }}>
                {service.features.map((feat, i) => (
                  <div key={i} className="card card-compact flex items-center gap-3">
                    <Icon name="check_circle" size={20} />
                    <span className="text-sm font-medium">{feat}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="flex-col gap-4">
          {service.cover_image_url && (
            <img src={resolveMediaUrl(service.cover_image_url)} alt={service.title} className="cover-thumb" style={{ marginBottom: 0 }} />
          )}
          <div className="card">
            <h3 style={{ fontSize: '1.15rem' }}>Engagement Snapshot</h3>
            {service.starting_price != null && (
              <div className="mb-3">
                <div className="text-xs text-muted">Starting Investment</div>
                <div style={{ fontSize: '1.65rem', fontWeight: 700, color: 'var(--md-primary)' }}>
                  {formatCurrency(service.starting_price, service.currency)}
                </div>
              </div>
            )}
            {service.timeline_estimate && (
              <div className="mb-4 text-sm">
                <strong>Typical Timeline:</strong> {service.timeline_estimate}
              </div>
            )}
            {service.deliverables?.length > 0 && (
              <div className="mb-4">
                <div className="font-semibold text-sm mb-2">Deliverables</div>
                <ul style={{ paddingLeft: 18, margin: 0 }} className="text-sm text-muted">
                  {service.deliverables.map((d, i) => <li key={i}>{d}</li>)}
                </ul>
              </div>
            )}
            {service.tech_stack?.length > 0 && (
              <div className="flex wrap gap-2 mb-5">
                {service.tech_stack.map((tech) => <span key={tech} className="chip">{tech}</span>)}
              </div>
            )}
            <Link to={`/contact?service=${encodeURIComponent(service.id)}&subject=${encodeURIComponent(`Enquiry: ${service.title}`)}`} className="btn btn-gradient w-full">
              Request Quotation for This Service
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
