import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Icon } from '../../components/ui/Icon';
import { SeoHead } from '../../components/ui/SeoHead';
import { EmptyState, ErrorState, LoadingState } from '../../components/ui/States';
import { useSite } from '../../context/SiteContext';
import { apiRequest, resolveMediaUrl } from '../../lib/api';
import type { PortfolioItem } from '../../types';

function safeExternalUrl(raw?: string): string {
  const value = (raw || '').trim();
  if (!value) return '';
  try {
    const parsed = new URL(value);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') return parsed.href;
  } catch {
    return '';
  }
  return '';
}

export function PortfolioPage() {
  const { bundle, loading, error, reloadSite } = useSite();
  const [category, setCategory] = useState('All');

  const items = bundle?.portfolio || [];
  const categories = ['All', ...Array.from(new Set(items.map((p) => p.category)))];
  const filtered = category === 'All' ? items : items.filter((p) => p.category === category);

  return (
    <div className="animate-in">
      <SeoHead title="Portfolio" description="Explore digital products, web platforms, mobile apps, and business automation case studies delivered by HY Solution." />
      <section className="page-hero">
        <div className="container">
          <div className="eyebrow">Portfolio</div>
          <h1>Case Studies &amp; Delivered Platforms</h1>
          <p className="mb-0" style={{ maxWidth: 660, fontSize: '1.08rem' }}>
            Explore how we approach practical technology challenges and deliver dependable digital products.
          </p>
        </div>
      </section>

      <div className="container section">
        {loading && items.length === 0 ? (
          <LoadingState />
        ) : error && items.length === 0 ? (
          <ErrorState message={error} onRetry={reloadSite} />
        ) : (
          <>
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
              <EmptyState icon="work_outline" title="No portfolio case studies published yet" description="We are preparing selected case studies. Contact us to discuss work relevant to your business." />
            ) : (
              <div className="grid grid-3">
                {filtered.map((item) => (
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
                    <h3 style={{ fontSize: '1.16rem' }}>{item.title}</h3>
                    <p className="text-sm" style={{ flex: 1 }}>{item.summary}</p>
                    <div className="flex wrap gap-1 mt-2">
                      {(item.tech_stack || []).slice(0, 4).map((t) => <span key={t} className="chip">{t}</span>)}
                    </div>
                  </Link>
                ))}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}

export function PortfolioDetailPage() {
  const { slug } = useParams();
  const [item, setItem] = useState<PortfolioItem | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    setItem(null);
    apiRequest<PortfolioItem>(`/api/v1/portfolio/${slug}`, { auth: false })
      .then((res) => { if (active) setItem(res); })
      .catch((err: any) => { if (active) setError(err.message); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [slug]);

  if (loading) return <div className="container section"><LoadingState /></div>;
  if (error || !item) return <div className="container section"><ErrorState message={error || 'Case study not found.'} /></div>;

  const liveHref = safeExternalUrl(item.live_url);
  const gallery = (item.gallery_urls || []).filter(Boolean);

  return (
    <div className="animate-in">
      <SeoHead title={item.title} description={item.summary} image={resolveMediaUrl(item.cover_image_url)} />
      <section className="page-hero">
        <div className="container" style={{ maxWidth: 980 }}>
          <Link to="/portfolio" className="btn btn-text btn-sm mb-4" style={{ paddingLeft: 0 }}>
            <Icon name="arrow_back" size={18} />
            Back to Portfolio
          </Link>
          <div className="flex items-center gap-2 wrap mb-3">
            <span className="chip chip-secondary">{item.category}</span>
            {item.completion_year && <span className="chip tabular-nums">{item.completion_year}</span>}
            {item.client_name && <span className="text-sm text-muted">Client: {item.client_name}</span>}
          </div>
          <h1>{item.title}</h1>
          <p className="mb-0" style={{ fontSize: '1.1rem', maxWidth: 720 }}>{item.summary}</p>
        </div>
      </section>

      <div className="container section" style={{ maxWidth: 980 }}>
        {item.cover_image_url && (
          <div className="cover-thumb-wrap mb-6" style={{ borderRadius: 20, boxShadow: 'var(--md-elevation-2)' }}>
            <img src={resolveMediaUrl(item.cover_image_url)} alt={item.title} className="cover-thumb" />
          </div>
        )}
        <div className="grid grid-2">
          {item.challenge && (
            <div className="card">
              <div className="icon-badge warning"><Icon name="flag" size={20} /></div>
              <h2 style={{ fontSize: '1.25rem' }}>The Challenge</h2>
              <p className="mb-0" style={{ whiteSpace: 'pre-line', lineHeight: 1.75 }}>{item.challenge}</p>
            </div>
          )}
          {item.solution && (
            <div className="card">
              <div className="icon-badge blue"><Icon name="rocket_launch" size={20} /></div>
              <h2 style={{ fontSize: '1.25rem' }}>The Solution</h2>
              <p className="mb-0" style={{ whiteSpace: 'pre-line', lineHeight: 1.75 }}>{item.solution}</p>
            </div>
          )}
        </div>
        {item.outcomes?.length > 0 && (
          <div className="card card-featured mt-6">
            <h2 style={{ fontSize: '1.25rem' }}>Key Outcomes</h2>
            <div className="grid grid-2 mt-3" style={{ gap: 12 }}>
              {item.outcomes.map((o, i) => (
                <div key={i} className="flex items-center gap-3 text-sm font-medium">
                  <span className="icon-badge success mb-0" style={{ width: 32, height: 32, marginBottom: 0, flexShrink: 0, borderRadius: 10 }}>
                    <Icon name="trending_up" size={17} />
                  </span>
                  <span>{o}</span>
                </div>
              ))}
            </div>
          </div>
        )}
        {gallery.length > 0 && (
          <div className="mt-8">
            <h2 style={{ fontSize: '1.25rem' }}>Project Gallery</h2>
            <div className="gallery-grid mt-4">
              {gallery.map((url, idx) => (
                <img key={idx} src={resolveMediaUrl(url)} alt={`${item.title} screenshot ${idx + 1}`} loading="lazy" />
              ))}
            </div>
          </div>
        )}
        <div className="card card-tonal mt-8 flex items-center justify-between wrap gap-4">
          <div className="flex wrap gap-2">
            {(item.tech_stack || []).map((t) => <span key={t} className="chip">{t}</span>)}
          </div>
          <div className="flex gap-2 wrap">
            {liveHref && (
              <a href={liveHref} target="_blank" rel="noopener noreferrer" className="btn btn-outlined">
                Visit Live Site <Icon name="open_in_new" size={18} />
              </a>
            )}
            <Link to="/contact" className="btn btn-gradient">
              Build Something Similar
              <Icon name="arrow_forward" size={18} />
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
