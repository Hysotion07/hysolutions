import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Icon } from '../../components/ui/Icon';
import { SeoHead } from '../../components/ui/SeoHead';
import { EmptyState, ErrorState, LoadingState } from '../../components/ui/States';
import { useSite } from '../../context/SiteContext';
import { apiRequest, resolveMediaUrl } from '../../lib/api';
import { formatCurrency, humanizeStatus } from '../../lib/format';
import type { PackageItem, ServiceItem } from '../../types';

type ServiceWithPackages = ServiceItem & { packages?: PackageItem[] };

export function ServicesPage() {
  const { bundle } = useSite();
  const [category, setCategory] = useState('All');

  const services = bundle?.services || [];
  const categories = ['All', ...Array.from(new Set(services.map((s) => s.category)))];
  const filtered = category === 'All' ? services : services.filter((s) => s.category === category);

  return (
    <div className="animate-in">
      <SeoHead title="Services" description="Explore HY Solution's digital engineering services: web applications, mobile apps, UI/UX design systems, cloud APIs, payments, and business automation." />
      <section className="page-hero">
        <div className="container">
          <div className="eyebrow">Services</div>
          <h1>Technology Capabilities for Every Stage</h1>
          <p className="mb-0" style={{ maxWidth: 660, fontSize: '1.08rem' }}>
            Every service connects seamlessly to custom quotations, milestones, online payments, and dedicated portal tracking.
          </p>
        </div>
      </section>

      <div className="container section">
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
          <EmptyState icon="apps" title="No services published yet" description="Contact our team to discuss engineering capabilities and project requirements." />
        ) : (
          <div className="grid grid-3">
            {filtered.map((svc, idx) => (
              <Link key={svc.id} to={`/services/${svc.slug}`} className="card card-hover flex-col">
                <div className="flex items-center justify-between mb-4">
                  <div className={`icon-badge mb-0 ${idx % 3 === 1 ? 'violet' : idx % 3 === 2 ? 'blue' : ''}`} style={{ marginBottom: 0 }}>
                    <Icon name={svc.icon || 'code'} size={24} />
                  </div>
                  <span className="chip">{svc.category}</span>
                </div>
                <h3 style={{ fontSize: '1.18rem' }}>{svc.title}</h3>
                <p className="text-sm" style={{ flex: 1 }}>{svc.short_description}</p>
                <div className="flex items-center justify-between mt-2" style={{ paddingTop: 12, borderTop: '1px solid var(--md-outline-variant)' }}>
                  <span className="text-xs font-semibold text-muted tabular-nums">
                    {svc.starting_price != null ? `From ${formatCurrency(svc.starting_price, svc.currency)}` : svc.timeline_estimate || 'Custom quote'}
                  </span>
                  <span className="text-sm font-semibold flex items-center gap-1" style={{ color: 'var(--md-tertiary)' }}>
                    Explore <Icon name="arrow_forward" size={15} />
                  </span>
                </div>
              </Link>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

export function ServiceDetailPage() {
  const { slug } = useParams();
  const [service, setService] = useState<ServiceWithPackages | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    setService(null);
    apiRequest<ServiceWithPackages>(`/api/v1/services/${slug}`, { auth: false })
      .then((res) => { if (active) setService(res); })
      .catch((err: any) => { if (active) setError(err.message); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [slug]);

  if (loading) return <div className="container section"><LoadingState /></div>;
  if (error || !service) return <div className="container section"><ErrorState message={error || 'Service not found.'} /></div>;

  const linkedPackages = service.packages || [];

  return (
    <div className="animate-in">
      <SeoHead
        title={service.seo_title || service.title}
        description={service.seo_description || service.short_description}
        image={resolveMediaUrl(service.cover_image_url)}
      />
      <section className="page-hero">
        <div className="container">
          <Link to="/services" className="btn btn-text btn-sm mb-4" style={{ paddingLeft: 0 }}>
            <Icon name="arrow_back" size={18} />
            Back to Services
          </Link>
          <div className="mb-3"><span className="chip chip-primary">{service.category}</span></div>
          <h1>{service.title}</h1>
          <p className="mb-0" style={{ fontSize: '1.1rem', maxWidth: 680 }}>{service.short_description}</p>
        </div>
      </section>

      <div className="container section">
        <div className="split-service">
          <div>
            {service.full_description && (
              <div className="card">
                <h2 style={{ fontSize: '1.3rem' }}>Overview</h2>
                <p className="mb-0" style={{ whiteSpace: 'pre-line', lineHeight: 1.75 }}>{service.full_description}</p>
              </div>
            )}

            {service.features?.length > 0 && (
              <div className="mt-8">
                <h2 style={{ fontSize: '1.3rem' }}>Key Capabilities</h2>
                <div className="grid grid-2 mt-4" style={{ gap: 14 }}>
                  {service.features.map((feat, i) => (
                    <div key={i} className="card card-compact flex items-center gap-3">
                      <span className="icon-badge success mb-0" style={{ width: 34, height: 34, marginBottom: 0, flexShrink: 0, borderRadius: 10 }}>
                        <Icon name="check_circle" size={18} />
                      </span>
                      <span className="text-sm font-semibold">{feat}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {linkedPackages.length > 0 && (
              <div className="mt-8">
                <h2 style={{ fontSize: '1.3rem' }}>Related Packages</h2>
                <div className="grid grid-2 mt-4" style={{ gap: 14 }}>
                  {linkedPackages.map((pkg) => (
                    <div key={pkg.id} className={`card card-compact flex-col ${pkg.is_popular ? 'card-featured' : ''}`}>
                      <div className="flex items-center justify-between mb-1">
                        <span className="font-bold">{pkg.name}</span>
                        {pkg.is_popular && <span className="chip chip-primary">Popular</span>}
                      </div>
                      <div className="font-bold tabular-nums mb-2" style={{ fontSize: '1.25rem', color: 'var(--md-tertiary)' }}>
                        {pkg.billing_cycle === 'custom' ? 'Custom' : formatCurrency(pkg.price, pkg.currency)}
                        {pkg.billing_cycle !== 'custom' && (
                          <span className="text-xs text-muted font-medium"> / {humanizeStatus(pkg.billing_cycle)}</span>
                        )}
                      </div>
                      <p className="text-xs mb-3" style={{ flex: 1 }}>{pkg.tagline}</p>
                      <Link
                        to={`/contact?service=${encodeURIComponent(service.id)}&package=${encodeURIComponent(pkg.id)}&subject=${encodeURIComponent(`Package Enquiry: ${pkg.name}`)}`}
                        className="btn btn-tonal btn-sm w-full"
                      >
                        Request Quotation
                      </Link>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div className="flex-col gap-4 sticky-aside">
            {service.cover_image_url && (
              <div className="cover-thumb-wrap" style={{ marginBottom: 0 }}>
                <img src={resolveMediaUrl(service.cover_image_url)} alt={service.title} className="cover-thumb" />
              </div>
            )}
            <div className="card card-featured">
              <div className="eyebrow mb-3">Engagement Snapshot</div>
              {service.starting_price != null && (
                <div className="mb-4">
                  <div className="text-xs text-muted font-semibold" style={{ textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                    Starting Investment
                  </div>
                  <div className="tabular-nums" style={{ fontSize: '2rem', fontWeight: 800, color: 'var(--md-primary)', letterSpacing: '-0.03em' }}>
                    {formatCurrency(service.starting_price, service.currency)}
                  </div>
                </div>
              )}
              {service.timeline_estimate && (
                <div className="mb-4 text-sm flex items-center gap-2">
                  <Icon name="schedule" size={18} />
                  <span><strong>Typical Timeline:</strong> {service.timeline_estimate}</span>
                </div>
              )}
              {service.deliverables?.length > 0 && (
                <div className="mb-4 pt-2" style={{ borderTop: '1px solid var(--md-outline-variant)' }}>
                  <div className="font-semibold text-sm mb-2">Deliverables</div>
                  <ul style={{ paddingLeft: 18, margin: 0, lineHeight: 1.7 }} className="text-sm text-muted">
                    {service.deliverables.map((d, i) => <li key={i}>{d}</li>)}
                  </ul>
                </div>
              )}
              {service.tech_stack?.length > 0 && (
                <div className="flex wrap gap-2 mb-5">
                  {service.tech_stack.map((tech) => <span key={tech} className="chip">{tech}</span>)}
                </div>
              )}
              <Link to={`/contact?service=${encodeURIComponent(service.id)}&subject=${encodeURIComponent(`Enquiry: ${service.title}`)}`} className="btn btn-gradient w-full btn-lg">
                Request Quotation
                <Icon name="arrow_forward" size={18} />
              </Link>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
