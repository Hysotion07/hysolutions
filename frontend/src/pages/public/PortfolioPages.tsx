import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Icon } from '../../components/ui/Icon';
import { SeoHead } from '../../components/ui/SeoHead';
import { EmptyState, ErrorState, LoadingState } from '../../components/ui/States';
import { useSite } from '../../context/SiteContext';
import { apiRequest, resolveMediaUrl } from '../../lib/api';
import type { PortfolioItem } from '../../types';

export function PortfolioPage() {
  const { bundle, loading, error, reloadSite } = useSite();
  const [category, setCategory] = useState('All');

  if (loading) return <div className="container section"><LoadingState /></div>;
  if (error) return <div className="container section"><ErrorState message={error} onRetry={reloadSite} /></div>;

  const items = bundle?.portfolio || [];
  const categories = ['All', ...Array.from(new Set(items.map((p) => p.category)))];
  const filtered = category === 'All' ? items : items.filter((p) => p.category === category);

  return (
    <div className="container section animate-in">
      <SeoHead title="Portfolio" description="Explore digital products, web platforms, mobile apps, and business automation case studies delivered by HY Solution." />
      <div className="section-header">
        <div className="eyebrow">Portfolio</div>
        <h1>Case Studies &amp; Delivered Platforms</h1>
        <p>Explore how we approach practical technology challenges and deliver dependable digital products.</p>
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
        <EmptyState icon="work_outline" title="No portfolio case studies published yet" description="We are preparing selected case studies. Contact us to discuss work relevant to your business." />
      ) : (
        <div className="grid grid-3">
          {filtered.map((item) => (
            <Link key={item.id} to={`/portfolio/${item.slug}`} className="card card-hover flex-col">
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
              <h3 style={{ fontSize: '1.18rem' }}>{item.title}</h3>
              <p className="text-sm" style={{ flex: 1 }}>{item.summary}</p>
              <div className="flex wrap gap-1 mt-2">
                {(item.tech_stack || []).slice(0, 4).map((t) => <span key={t} className="chip">{t}</span>)}
              </div>
            </Link>
          ))}
        </div>
      )}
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
    apiRequest<PortfolioItem>(`/api/v1/portfolio/${slug}`, { auth: false })
      .then((res) => { if (active) setItem(res); })
      .catch((err: any) => { if (active) setError(err.message); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [slug]);

  if (loading) return <div className="container section"><LoadingState /></div>;
  if (error || !item) return <div className="container section"><ErrorState message={error || 'Case study not found.'} /></div>;

  return (
    <div className="container section animate-in" style={{ maxWidth: 960 }}>
      <SeoHead title={item.title} description={item.summary} image={resolveMediaUrl(item.cover_image_url)} />
      <Link to="/portfolio" className="btn btn-text btn-sm mb-4">
        <Icon name="arrow_back" size={18} />
        Back to Portfolio
      </Link>
      <span className="chip chip-secondary mb-3">{item.category}</span>
      <h1>{item.title}</h1>
      <p style={{ fontSize: '1.1rem' }}>{item.summary}</p>
      {item.cover_image_url && (
        <img src={resolveMediaUrl(item.cover_image_url)} alt={item.title} className="cover-thumb mt-6" />
      )}
      <div className="grid grid-2 mt-6">
        {item.challenge && (
          <div className="card">
            <h3>The Challenge</h3>
            <p className="mb-0" style={{ whiteSpace: 'pre-line' }}>{item.challenge}</p>
          </div>
        )}
        {item.solution && (
          <div className="card">
            <h3>The Solution</h3>
            <p className="mb-0" style={{ whiteSpace: 'pre-line' }}>{item.solution}</p>
          </div>
        )}
      </div>
      {item.outcomes?.length > 0 && (
        <div className="card card-tonal mt-6">
          <h3>Key Outcomes</h3>
          <ul className="mb-0" style={{ paddingLeft: 20 }}>
            {item.outcomes.map((o, i) => <li key={i} className="mb-1">{o}</li>)}
          </ul>
        </div>
      )}
      <div className="flex items-center justify-between wrap gap-4 mt-8">
        <div className="flex wrap gap-2">
          {(item.tech_stack || []).map((t) => <span key={t} className="chip">{t}</span>)}
        </div>
        <div className="flex gap-2">
          {item.live_url && (
            <a href={item.live_url} target="_blank" rel="noreferrer" className="btn btn-outlined">
              Visit Live Site <Icon name="open_in_new" size={18} />
            </a>
          )}
          <Link to="/contact" className="btn btn-gradient">Build Something Similar</Link>
        </div>
      </div>
    </div>
  );
}
