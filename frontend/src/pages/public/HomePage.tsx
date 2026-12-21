import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { Icon } from '../../components/ui/Icon';
import { SeoHead } from '../../components/ui/SeoHead';
import { EmptyState, ErrorState, LoadingState } from '../../components/ui/States';
import { useSite } from '../../context/SiteContext';
import { resolveMediaUrl } from '../../lib/api';
import { formatCurrency } from '../../lib/format';

export function HomePage() {
  const { bundle, loading, error, reloadSite } = useSite();
  const [openFaq, setOpenFaq] = useState<number | null>(0);

  if (loading) {
    return (
      <div className="container section">
        <LoadingState label="Loading HY Solution platform..." />
      </div>
    );
  }
  if (error) {
    return (
      <div className="container section">
        <ErrorState message={error} onRetry={reloadSite} />
      </div>
    );
  }

  const home = bundle?.site_content?.home_content || {};
  const hero = home.hero || {};
  const services = bundle?.services || [];
  const featuredPortfolio = (bundle?.portfolio || []).slice(0, 3);
  const whyUs: Array<any> = home.why_choose_us || [];
  const processSteps: Array<any> = home.process_steps || [];
  const testimonials = bundle?.testimonials || [];
  const faqs: Array<any> = home.faqs || [];
  const cta = home.cta_band || {};
  const metrics: Array<any> = hero.metrics || [];

  return (
    <div className="animate-in">
      <SeoHead />

      {/* HERO */}
      <section className="hero">
        <div className="container hero-grid">
          <div>
            <div className="eyebrow">
              <Icon name="bolt" size={16} />
              {hero.eyebrow || 'Digital Solutions & Technology Partner'}
            </div>
            <h1>
              {hero.title ? (
                hero.title
              ) : (
                <>
                  Building Ideas. <span className="gradient-text">Creating Digital Solutions.</span>
                </>
              )}
            </h1>
            <p style={{ fontSize: '1.1rem', maxWidth: 600 }}>
              {hero.subtitle ||
                'We design, engineer, and scale modern web platforms, mobile apps, cloud backends, and integrated business portals.'}
            </p>
            <div className="flex gap-3 wrap mt-6">
              <Link to={hero.primary_cta_href || '/contact'} className="btn btn-gradient btn-lg">
                {hero.primary_cta_label || 'Start a Project'}
                <Icon name="arrow_forward" size={18} />
              </Link>
              <Link to={hero.secondary_cta_href || '/services'} className="btn btn-outlined btn-lg">
                {hero.secondary_cta_label || 'Explore Services'}
              </Link>
            </div>
            {metrics.length > 0 && (
              <div className="grid grid-4 mt-8" style={{ gap: 12 }}>
                {metrics.map((m, idx) => (
                  <div key={idx} className="card card-tonal card-compact" style={{ padding: '12px 14px' }}>
                    <div className="font-bold" style={{ fontSize: '1rem', color: 'var(--md-primary)' }}>{m.value}</div>
                    <div className="text-xs text-muted">{m.label}</div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="hero-visual-card" aria-label="Platform delivery lifecycle">
            <div className="flex items-center justify-between mb-4">
              <span className="font-bold">Unified Delivery Workflow</span>
              <span className="chip chip-primary">HY 2.0</span>
            </div>
            {[
              { icon: 'forum', title: 'Enquiry & Scope Review', sub: 'Structured intake & engineering review' },
              { icon: 'request_quote', title: 'Quotation & Approval', sub: 'Itemized scope, taxes & milestones' },
              { icon: 'payments', title: 'Secure Cashfree Payments', sub: 'Server-verified orders & webhooks' },
              { icon: 'rocket_launch', title: 'Portal Delivery & Support', sub: 'Tasks, documents, invoices & tickets' },
            ].map((stage, i) => (
              <div key={i} className="hero-stage-row">
                <span className="icon-badge mb-0" style={{ width: 40, height: 40, marginBottom: 0 }}>
                  <Icon name={stage.icon} size={20} />
                </span>
                <div>
                  <div className="font-semibold text-sm">{stage.title}</div>
                  <div className="text-xs text-muted">{stage.sub}</div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* SERVICES */}
      <section className="section">
        <div className="container">
          <div className="section-header flex justify-between items-center wrap gap-4" style={{ maxWidth: '100%' }}>
            <div>
              <div className="eyebrow">Capabilities</div>
              <h2>Digital Services Engineered to Scale</h2>
              <p className="mb-0">Manageable dynamically from the Admin Dashboard and linked directly to quotations and project delivery.</p>
            </div>
            <Link to="/services" className="btn btn-tonal">
              All Services
              <Icon name="arrow_forward" size={18} />
            </Link>
          </div>

          {services.length === 0 ? (
            <EmptyState
              icon="apps"
              title="Services catalog is being configured"
              description="Administrators can publish services from Admin Dashboard → Services, or run the starter content seed script."
            />
          ) : (
            <div className="grid grid-3">
              {services.slice(0, 6).map((svc, idx) => (
                <Link key={svc.id} to={`/services/${svc.slug}`} className="card card-hover flex-col">
                  <div className={`icon-badge ${idx % 3 === 1 ? 'violet' : idx % 3 === 2 ? 'blue' : ''}`}>
                    <Icon name={svc.icon || 'code'} size={24} />
                  </div>
                  <h3 style={{ fontSize: '1.15rem' }}>{svc.title}</h3>
                  <p className="text-sm" style={{ flex: 1 }}>{svc.short_description}</p>
                  <div className="flex items-center justify-between pt-2 mt-2" style={{ borderTop: '1px solid var(--md-outline-variant)' }}>
                    <span className="text-xs font-semibold text-muted">
                      {svc.starting_price != null ? `From ${formatCurrency(svc.starting_price, svc.currency)}` : svc.category}
                    </span>
                    <span className="text-sm font-medium" style={{ color: 'var(--md-primary)' }}>Details →</span>
                  </div>
                </Link>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* WHY CHOOSE US */}
      {whyUs.length > 0 && (
        <section className="section section-muted">
          <div className="container">
            <div className="section-header center">
              <div className="eyebrow">Why HY Solution</div>
              <h2>Built for Reliability, Security &amp; Speed</h2>
              <p className="mb-0">Clear architecture, transparent billing, and direct portal visibility at every milestone.</p>
            </div>
            <div className="grid grid-4">
              {whyUs.map((item, idx) => (
                <div key={idx} className="card">
                  <div className={`icon-badge ${idx % 2 === 1 ? 'violet' : ''}`}>
                    <Icon name={item.icon || 'verified'} size={22} />
                  </div>
                  <h3 style={{ fontSize: '1.05rem' }}>{item.title}</h3>
                  <p className="text-sm mb-0">{item.description}</p>
                </div>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* FEATURED PORTFOLIO */}
      {featuredPortfolio.length > 0 && (
        <section className="section">
          <div className="container">
            <div className="section-header flex justify-between items-center wrap gap-4" style={{ maxWidth: '100%' }}>
              <div>
                <div className="eyebrow">Selected Work</div>
                <h2>Featured Projects</h2>
                <p className="mb-0">Real case studies published by our engineering team.</p>
              </div>
              <Link to="/portfolio" className="btn btn-tonal">
                View Portfolio
                <Icon name="arrow_forward" size={18} />
              </Link>
            </div>
            <div className="grid grid-3">
              {featuredPortfolio.map((item) => (
                <Link key={item.id} to={`/portfolio/${item.slug}`} className="card card-hover">
                  {item.cover_image_url ? (
                    <img src={resolveMediaUrl(item.cover_image_url)} alt={item.title} className="cover-thumb" loading="lazy" />
                  ) : (
                    <div className="cover-thumb flex items-center justify-center" style={{ color: '#fff' }}>
                      <Icon name="devices" size={38} />
                    </div>
                  )}
                  <div className="flex items-center justify-between mb-2">
                    <span className="chip chip-secondary">{item.category}</span>
                    {item.completion_year && <span className="text-xs text-muted">{item.completion_year}</span>}
                  </div>
                  <h3 style={{ fontSize: '1.15rem' }}>{item.title}</h3>
                  <p className="text-sm mb-0">{item.summary}</p>
                </Link>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* WORKING PROCESS */}
      {processSteps.length > 0 && (
        <section className="section section-muted">
          <div className="container">
            <div className="section-header center">
              <div className="eyebrow">Working Process</div>
              <h2>From Idea to Production Delivery</h2>
            </div>
            <div className="grid grid-4">
              {processSteps.map((st, idx) => (
                <div key={idx} className="card">
                  <div className="chip chip-primary mb-4">Step {st.step || `0${idx + 1}`}</div>
                  <h3 style={{ fontSize: '1.08rem' }}>{st.title}</h3>
                  <p className="text-sm mb-0">{st.description}</p>
                </div>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* TESTIMONIALS */}
      {testimonials.length > 0 && (
        <section className="section">
          <div className="container">
            <div className="section-header center">
              <div className="eyebrow">Client Voices</div>
              <h2>Trusted by Growing Businesses</h2>
            </div>
            <div className="grid grid-3">
              {testimonials.slice(0, 6).map((t) => (
                <div key={t.id} className="card flex-col">
                  <div className="flex gap-1 mb-3" aria-label={`${t.rating} out of 5 stars`}>
                    {Array.from({ length: t.rating || 5 }).map((_, i) => (
                      <Icon key={i} name="star" size={18} filled />
                    ))}
                  </div>
                  <p className="text-sm" style={{ flex: 1 }}>"{t.quote}"</p>
                  <div style={{ borderTop: '1px solid var(--md-outline-variant)', paddingTop: 12 }}>
                    <div className="font-semibold text-sm">{t.author_name}</div>
                    <div className="text-xs text-muted">
                      {[t.role_title, t.company_name].filter(Boolean).join(' · ')}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* FAQ */}
      {faqs.length > 0 && (
        <section className="section section-muted">
          <div className="container" style={{ maxWidth: 880 }}>
            <div className="section-header center">
              <div className="eyebrow">FAQ</div>
              <h2>Frequently Asked Questions</h2>
            </div>
            <div className="flex-col gap-3">
              {faqs.map((faq, idx) => (
                <div key={idx} className="faq-item">
                  <button
                    type="button"
                    className="faq-trigger"
                    aria-expanded={openFaq === idx}
                    onClick={() => setOpenFaq(openFaq === idx ? null : idx)}
                  >
                    <span>{faq.question}</span>
                    <Icon name={openFaq === idx ? 'expand_less' : 'expand_more'} />
                  </button>
                  {openFaq === idx && <div className="faq-body text-sm">{faq.answer}</div>}
                </div>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* CTA BAND */}
      <section className="section">
        <div className="container">
          <div className="cta-band">
            <div>
              <h2>{cta.title || 'Ready to build your next digital platform?'}</h2>
              <p>{cta.subtitle || 'Tell us about your project goals and receive a structured quotation, milestone plan, and timeline.'}</p>
            </div>
            <div className="flex gap-3 wrap">
              <Link to={cta.button_href || '/contact'} className="btn btn-lg" style={{ background: '#ffffff', color: '#101C35' }}>
                {cta.button_label || 'Request a Quotation'}
              </Link>
              <Link to="/register" className="btn btn-lg" style={{ borderColor: 'rgba(255,255,255,0.55)', color: '#ffffff' }}>
                Open Customer Portal
              </Link>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
