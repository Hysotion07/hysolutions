import React from 'react';
import { Link } from 'react-router-dom';
import { Icon } from '../../components/ui/Icon';
import { SeoHead } from '../../components/ui/SeoHead';
import { EmptyState, ErrorState, LoadingState } from '../../components/ui/States';
import { useSite } from '../../context/SiteContext';
import { formatCurrency, humanizeStatus } from '../../lib/format';

export function PricingPage() {
  const { bundle, loading, error, reloadSite } = useSite();
  const packages = bundle?.packages || [];

  return (
    <div className="animate-in">
      <SeoHead title="Pricing & Packages" description="Transparent project packages and custom quotation billing with Cashfree advance and milestone payments." />
      <section className="page-hero">
        <div className="container" style={{ textAlign: 'center', maxWidth: 780 }}>
          <div className="eyebrow">Pricing</div>
          <h1 style={{ marginLeft: 'auto', marginRight: 'auto' }}>Transparent Packages. Custom Flexibility.</h1>
          <p className="mb-0" style={{ fontSize: '1.08rem' }}>
            Start with a structured package or request a tailored quotation with itemized line items, taxes, and milestone schedules.
          </p>
        </div>
      </section>

      <div className="container section">
        {loading && packages.length === 0 ? (
          <LoadingState />
        ) : error && packages.length === 0 ? (
          <ErrorState message={error} onRetry={reloadSite} />
        ) : packages.length === 0 ? (
          <EmptyState icon="sell" title="Pricing packages are being configured" description="Contact our team for a tailored quotation." />
        ) : (
          <div className="grid grid-3" style={{ alignItems: 'stretch' }}>
            {packages.map((pkg) => (
              <div
                key={pkg.id}
                className={`card flex-col ${pkg.is_popular ? 'card-featured' : 'card-hover'}`}
              >
                <div className="flex items-center justify-between mb-3">
                  <h3 className="mb-0" style={{ fontSize: '1.25rem' }}>{pkg.name}</h3>
                  {pkg.is_popular && (
                    <span className="chip chip-primary">
                      <Icon name="star" size={13} filled />
                      Popular
                    </span>
                  )}
                </div>
                <p className="text-sm">{pkg.tagline}</p>
                <div className="mb-4 pb-2 tabular-nums" style={{ borderBottom: '1px solid var(--md-outline-variant)', paddingBottom: 16 }}>
                  <span style={{ fontSize: '2.15rem', fontWeight: 800, color: 'var(--md-on-surface)', letterSpacing: '-0.035em' }}>
                    {pkg.billing_cycle === 'custom' ? 'Custom' : formatCurrency(pkg.price, pkg.currency)}
                  </span>
                  {pkg.billing_cycle !== 'custom' && (
                    <span className="text-xs text-muted font-medium"> / {humanizeStatus(pkg.billing_cycle)}</span>
                  )}
                  {pkg.delivery_time && (
                    <div className="text-xs text-muted mt-2 flex items-center gap-1">
                      <Icon name="schedule" size={14} />
                      <span>Typical delivery: {pkg.delivery_time}</span>
                    </div>
                  )}
                </div>
                <ul style={{ listStyle: 'none', padding: 0, margin: '0 0 24px', flex: 1 }} className="flex-col gap-2">
                  {(pkg.features || []).map((f, i) => (
                    <li key={i} className="flex items-start gap-2 text-sm">
                      <span style={{ color: 'var(--md-success)', display: 'inline-flex', marginTop: 2 }}>
                        <Icon name="check_circle" size={17} />
                      </span>
                      <span>{f}</span>
                    </li>
                  ))}
                </ul>
                <Link
                  to={`/contact?package=${encodeURIComponent(pkg.id)}&subject=${encodeURIComponent(`Package Enquiry: ${pkg.name}`)}`}
                  className={`btn w-full ${pkg.is_popular ? 'btn-gradient' : 'btn-tonal'}`}
                >
                  Request Quotation
                  <Icon name="arrow_forward" size={17} />
                </Link>
              </div>
            ))}
          </div>
        )}

        <div className="cta-band mt-8">
          <div>
            <h2 style={{ fontSize: '1.55rem' }}>Need a custom architecture or milestone schedule?</h2>
            <p className="mb-0">We support custom line-item quotations, advance percentages, and milestone-linked Cashfree payments.</p>
          </div>
          <Link to="/contact" className="btn btn-white btn-lg">
            Talk to Engineering
            <Icon name="arrow_forward" size={18} />
          </Link>
        </div>
      </div>
    </div>
  );
}
