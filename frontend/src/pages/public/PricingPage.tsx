import React from 'react';
import { Link } from 'react-router-dom';
import { Icon } from '../../components/ui/Icon';
import { SeoHead } from '../../components/ui/SeoHead';
import { EmptyState, ErrorState, LoadingState } from '../../components/ui/States';
import { useSite } from '../../context/SiteContext';
import { formatCurrency, humanizeStatus } from '../../lib/format';

export function PricingPage() {
  const { bundle, loading, error, reloadSite } = useSite();

  if (loading) return <div className="container section"><LoadingState /></div>;
  if (error) return <div className="container section"><ErrorState message={error} onRetry={reloadSite} /></div>;

  const packages = bundle?.packages || [];

  return (
    <div className="container section animate-in">
      <SeoHead title="Pricing & Packages" description="Transparent project packages and custom quotation billing with Cashfree advance and milestone payments." />
      <div className="section-header center">
        <div className="eyebrow">Pricing</div>
        <h1>Transparent Packages. Custom Flexibility.</h1>
        <p>Start with a structured package or request a tailored quotation with itemized line items, taxes, and milestone schedules.</p>
      </div>

      {packages.length === 0 ? (
        <EmptyState icon="sell" title="Pricing packages are being configured" description="Administrators can add packages from Admin Dashboard → Pricing & Packages." />
      ) : (
        <div className="grid grid-3">
          {packages.map((pkg) => (
            <div
              key={pkg.id}
              className="card flex-col"
              style={{
                borderColor: pkg.is_popular ? 'var(--md-primary)' : undefined,
                borderWidth: pkg.is_popular ? 2 : 1,
              }}
            >
              <div className="flex items-center justify-between mb-3">
                <h3 className="mb-0" style={{ fontSize: '1.25rem' }}>{pkg.name}</h3>
                {pkg.is_popular && <span className="chip chip-primary">Popular</span>}
              </div>
              <p className="text-sm">{pkg.tagline}</p>
              <div className="mb-4">
                <span style={{ fontSize: '2rem', fontWeight: 700, color: 'var(--md-on-surface)' }}>
                  {pkg.billing_cycle === 'custom' ? 'Custom' : formatCurrency(pkg.price, pkg.currency)}
                </span>
                {pkg.billing_cycle !== 'custom' && (
                  <span className="text-xs text-muted"> / {humanizeStatus(pkg.billing_cycle)}</span>
                )}
              </div>
              {pkg.delivery_time && (
                <div className="text-xs text-muted mb-4">Typical delivery: {pkg.delivery_time}</div>
              )}
              <ul style={{ listStyle: 'none', padding: 0, margin: '0 0 24px', flex: 1 }} className="flex-col gap-2">
                {(pkg.features || []).map((f, i) => (
                  <li key={i} className="flex items-center gap-2 text-sm">
                    <Icon name="check" size={18} />
                    <span>{f}</span>
                  </li>
                ))}
              </ul>
              <Link
                to={`/contact?package=${encodeURIComponent(pkg.id)}&subject=${encodeURIComponent(`Package Enquiry: ${pkg.name}`)}`}
                className={`btn w-full ${pkg.is_popular ? 'btn-gradient' : 'btn-tonal'}`}
              >
                Request Quotation
              </Link>
            </div>
          ))}
        </div>
      )}

      <div className="card card-tonal mt-8 flex items-center justify-between wrap gap-4">
        <div>
          <h3 style={{ fontSize: '1.2rem' }}>Need a custom architecture or milestone schedule?</h3>
          <p className="text-sm mb-0">We support custom line-item quotations, advance percentages, and milestone-linked Cashfree payments.</p>
        </div>
        <Link to="/contact" className="btn btn-outlined">Talk to Engineering</Link>
      </div>
    </div>
  );
}
