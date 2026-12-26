import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { Icon } from '../../components/ui/Icon';
import { SeoHead } from '../../components/ui/SeoHead';
import { EmptyState } from '../../components/ui/States';
import { useSite } from '../../context/SiteContext';
import { resolveMediaUrl } from '../../lib/api';
import { formatCurrency, formatDate } from '../../lib/format';

function publicCta(value: unknown, fallback: string): string {
  if (typeof value !== 'string' || !value.startsWith('/') || value.startsWith('//')) return fallback;
  if (/^\/(admin|portal)(?:[/?#]|$)/i.test(value) || value.includes('\\')) return fallback;
  return value;
}

export function HomePage() {
  const { bundle } = useSite();
  const [openFaq, setOpenFaq] = useState<number | null>(0);

  const home = bundle?.site_content?.home_content || {};
  const hero = home.hero || {};
  const services = bundle?.services || [];
  const featuredPortfolio = (bundle?.portfolio || []).slice(0, 3);
  const latestBlogs = (bundle?.blogs || []).slice(0, 3);
  const packagesPreview = (bundle?.packages || []).slice(0, 3);
  const whyUs: Array<any> = home.why_choose_us || [];
  const processSteps: Array<any> = home.process_steps || [];
  const testimonials = bundle?.testimonials || [];
  const faqs: Array<any> = home.faqs || [];
  const cta = home.cta_band || {};
  const metrics: Array<any> = hero.metrics || [];

  return (
    <div className="home-page">
      <SeoHead />

      {/* HERO */}
      <section className="hero">
        <div className="container hero-grid">
          <div className="animate-in">
            <div className="eyebrow">
              <Icon name="bolt" size={15} />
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
            <p style={{ fontSize: '1.12rem', maxWidth: 590, lineHeight: 1.65 }}>
              {hero.subtitle ||
                'We design, engineer, and scale modern web platforms, mobile apps, cloud backends, and integrated business portals.'}
            </p>
            <div className="flex gap-3 wrap mt-6">
              <Link to={publicCta(hero.primary_cta_href, '/contact')} className="btn btn-gradient btn-lg">
                {hero.primary_cta_label || 'Start a Project'}
                <Icon name="arrow_forward" size={18} />
              </Link>
              <Link to={publicCta(hero.secondary_cta_href, '/services')} className="btn btn-outlined btn-lg">
                {hero.secondary_cta_label || 'Explore Services'}
              </Link>
            </div>
            {metrics.length > 0 && (
              <div className="hero-metrics-grid">
                {metrics.map((m, idx) => (
                  <div key={idx} className="hero-metric-card">
                    <div className="hero-metric-value">{m.value}</div>
                    <div className="text-xs text-muted">{m.label}</div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="hero-visual-card animate-in" aria-label="Platform delivery lifecycle">
            <div className="flex items-center justify-between mb-5">
              <div>
                <div className="text-xs font-semibold text-muted" style={{ letterSpacing: '0.05em', textTransform: 'uppercase' }}>
                  How we deliver
                </div>
                <div className="font-bold" style={{ fontSize: '1.08rem' }}>Unified Delivery Workflow</div>
              </div>
              <span className="chip chip-primary">
                <Icon name="verified" size={13} />
                Tracked
              </span>
            </div>
            <div className="hero-stage-list">
              {[
                { icon: 'forum', title: 'Enquiry & Scope Review', sub: 'Structured intake & engineering review', tone: '' },
                { icon: 'request_quote', title: 'Quotation & Approval', sub: 'Itemized scope, taxes & milestones', tone: 'violet' },
                { icon: 'payments', title: 'Secure Cashfree Payments', sub: 'Verified online payments & instant receipts', tone: 'blue' },
                { icon: 'rocket_launch', title: 'Portal Delivery & Support', sub: 'Tasks, documents, invoices & tickets', tone: 'success' },
              ].map((stage, i) => (
                <div key={i} className="hero-stage-row">
                  <span className={`icon-badge ${stage.tone}`}>
                    <Icon name={stage.icon} size={20} />
                  </span>
                  <div style={{ minWidth: 0 }}>
                    <div className="font-semibold text-sm">{stage.title}</div>
                    <div className="text-xs text-muted">{stage.sub}</div>
                  </div>
                  <span className="hero-stage-step">0{i + 1}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* SERVICES */}
      <section className="section">
        <div className="container">
          <div className="section-header flex justify-between items-end wrap gap-4" style={{ maxWidth: '100%' }}>
            <div>
              <div className="eyebrow">Capabilities</div>
              <h2>Digital Services Engineered to Scale</h2>
              <p className="mb-0" style={{ maxWidth: 620 }}>
                From first concept to launch, our engineering services connect design, development, and dependable ongoing support.
              </p>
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
              description="Talk to our team to discuss the right approach for your project."
            />
          ) : (
            <div className="grid grid-3">
              {services.slice(0, 6).map((svc, idx) => (
                <Link key={svc.id} to={`/services/${svc.slug}`} className="card card-hover flex-col">
                  <div className="flex items-center justify-between mb-4">
                    <div className={`icon-badge mb-0 ${idx % 3 === 1 ? 'violet' : idx % 3 === 2 ? 'blue' : ''}`} style={{ marginBottom: 0 }}>
                      <Icon name={svc.icon || 'code'} size={24} />
                    </div>
                    <span className="chip">{svc.category}</span>
                  </div>
                  <h3 style={{ fontSize: '1.15rem' }}>{svc.title}</h3>
                  <p className="text-sm" style={{ flex: 1 }}>{svc.short_description}</p>
                  <div className="flex items-center justify-between pt-2 mt-2" style={{ borderTop: '1px solid var(--md-outline-variant)' }}>
                    <span className="text-xs font-semibold text-muted tabular-nums">
                      {svc.starting_price != null ? `From ${formatCurrency(svc.starting_price, svc.currency)}` : svc.timeline_estimate || 'Custom scope'}
                    </span>
                    <span className="text-sm font-semibold flex items-center gap-1" style={{ color: 'var(--md-tertiary)' }}>
                      Details <Icon name="arrow_forward" size={15} />
                    </span>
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
                <div key={idx} className="card card-hover">
                  <div className={`icon-badge ${idx % 3 === 1 ? 'violet' : idx % 3 === 2 ? 'blue' : ''}`}>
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
            <div className="section-header flex justify-between items-end wrap gap-4" style={{ maxWidth: '100%' }}>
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
                <Link key={item.id} to={`/portfolio/${item.slug}`} className="card card-hover flex-col">
                  <div className="cover-thumb-wrap">
                    {item.cover_image_url ? (
                      <img src={resolveMediaUrl(item.cover_image_url)} alt={item.title} className="cover-thumb" loading="lazy" />
                    ) : (
                      <div className="cover-thumb flex items-center justify-center" style={{ color: '#fff' }}>
                        <Icon name="devices" size={38} />
                      </div>
                    )}
                  </div>
                  <div className="flex items-center justify-between mb-2">
                    <span className="chip chip-secondary">{item.category}</span>
                    {item.completion_year && <span className="text-xs text-muted tabular-nums">{item.completion_year}</span>}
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
                <div key={idx} className="card" style={{ position: 'relative', overflow: 'hidden' }}>
                  <span className="card-step-num" aria-hidden="true">{st.step || `0${idx + 1}`}</span>
                  <div className="chip chip-primary mb-4">Step {st.step || `0${idx + 1}`}</div>
                  <h3 style={{ fontSize: '1.08rem' }}>{st.title}</h3>
                  <p className="text-sm mb-0">{st.description}</p>
                </div>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* PRICING PREVIEW */}
      {packagesPreview.length > 0 && (
        <section className="section">
          <div className="container">
            <div className="section-header flex justify-between items-end wrap gap-4" style={{ maxWidth: '100%' }}>
              <div>
                <div className="eyebrow">Packages</div>
                <h2>Transparent Starting Plans</h2>
                <p className="mb-0">Choose a structured package or request a custom quotation built around your roadmap.</p>
              </div>
              <Link to="/pricing" className="btn btn-tonal">
                Compare Packages
                <Icon name="arrow_forward" size={18} />
              </Link>
            </div>
            <div className="grid grid-3">
              {packagesPreview.map((pkg) => (
                <div key={pkg.id} className={`card flex-col ${pkg.is_popular ? 'card-featured' : 'card-hover'}`}>
                  <div className="flex items-center justify-between mb-2">
                    <h3 className="mb-0" style={{ fontSize: '1.15rem' }}>{pkg.name}</h3>
                    {pkg.is_popular && <span className="chip chip-primary">Popular</span>}
                  </div>
                  <p className="text-sm" style={{ flex: 1 }}>{pkg.tagline}</p>
                  <div className="mb-4 tabular-nums">
                    <span style={{ fontSize: '1.75rem', fontWeight: 800, color: 'var(--md-on-surface)', letterSpacing: '-0.03em' }}>
                      {pkg.billing_cycle === 'custom' ? 'Custom' : formatCurrency(pkg.price, pkg.currency)}
                    </span>
                  </div>
                  <Link
                    to={`/contact?package=${encodeURIComponent(pkg.id)}&subject=${encodeURIComponent(`Package Enquiry: ${pkg.name}`)}`}
                    className={`btn w-full btn-sm ${pkg.is_popular ? 'btn-gradient' : 'btn-outlined'}`}
                  >
                    Request Quotation
                  </Link>
                </div>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* TESTIMONIALS */}
      {testimonials.length > 0 && (
        <section className={`section ${packagesPreview.length > 0 ? 'section-muted' : ''}`}>
          <div className="container">
            <div className="section-header center">
              <div className="eyebrow">Client Voices</div>
              <h2>Trusted by Growing Businesses</h2>
            </div>
            <div className="grid grid-3">
              {testimonials.slice(0, 6).map((t) => (
                <div key={t.id} className="card flex-col">
                  <div
                    className="flex gap-1 mb-3"
                    role="img"
                    aria-label={`${t.rating || 5} out of 5 stars`}
                    style={{ color: '#d97706' }}
                  >
                    {Array.from({ length: t.rating || 5 }).map((_, i) => (
                      <Icon key={i} name="star" size={18} filled />
                    ))}
                  </div>
                  <p className="text-sm" style={{ flex: 1, lineHeight: 1.7 }}>"{t.quote}"</p>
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

      {/* LATEST INSIGHTS */}
      {latestBlogs.length > 0 && (
        <section className="section">
          <div className="container">
            <div className="section-header flex justify-between items-end wrap gap-4" style={{ maxWidth: '100%' }}>
              <div>
                <div className="eyebrow">Insights</div>
                <h2>Latest From Our Engineering Blog</h2>
                <p className="mb-0">Guides, architectural notes, and practical digital strategy from our team.</p>
              </div>
              <Link to="/blog" className="btn btn-tonal">
                All Articles
                <Icon name="arrow_forward" size={18} />
              </Link>
            </div>
            <div className="grid grid-3">
              {latestBlogs.map((post) => (
                <Link key={post.id} to={`/blog/${post.slug}`} className="card card-hover flex-col">
                  {post.cover_image_url && (
                    <div className="cover-thumb-wrap">
                      <img src={resolveMediaUrl(post.cover_image_url)} alt={post.title} className="cover-thumb" loading="lazy" />
                    </div>
                  )}
                  <div className="flex items-center justify-between mb-2">
                    <span className="chip chip-primary">{post.category}</span>
                    <span className="text-xs text-muted">{post.read_time_minutes} min read</span>
                  </div>
                  <h3 style={{ fontSize: '1.1rem' }}>{post.title}</h3>
                  <p className="text-sm" style={{ flex: 1 }}>{post.excerpt}</p>
                  <div className="text-xs text-muted">{formatDate(post.published_at || post.created_at)}</div>
                </Link>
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
              {faqs.map((faq, idx) => {
                const isOpen = openFaq === idx;
                return (
                  <div key={idx} className={`faq-item ${isOpen ? 'open' : ''}`}>
                    <button
                      type="button"
                      className="faq-trigger"
                      aria-expanded={isOpen}
                      aria-controls={`faq-panel-${idx}`}
                      onClick={() => setOpenFaq(isOpen ? null : idx)}
                    >
                      <span>{faq.question}</span>
                      <Icon name="expand_more" className="faq-chevron" />
                    </button>
                    {isOpen && (
                      <div id={`faq-panel-${idx}`} role="region" className="faq-body text-sm">
                        {faq.answer}
                      </div>
                    )}
                  </div>
                );
              })}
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
              <Link to={publicCta(cta.button_href, '/contact')} className="btn btn-white btn-lg">
                {cta.button_label || 'Request a Quotation'}
                <Icon name="arrow_forward" size={18} />
              </Link>
              <Link to="/register" className="btn btn-glass btn-lg">
                Open Customer Portal
              </Link>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
