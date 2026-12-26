import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Icon } from '../../components/ui/Icon';
import { SeoHead } from '../../components/ui/SeoHead';
import { EmptyState, ErrorState, LoadingState } from '../../components/ui/States';
import { apiRequest, resolveMediaUrl } from '../../lib/api';
import { formatDate } from '../../lib/format';
import type { BlogPost } from '../../types';

export function BlogPage() {
  const [posts, setPosts] = useState<BlogPost[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQuery(query.trim()), 250);
    return () => window.clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    apiRequest<{ items: BlogPost[] }>(`/api/v1/blogs${debouncedQuery ? `?q=${encodeURIComponent(debouncedQuery)}` : ''}`, { auth: false })
      .then((res) => { if (active) setPosts(res.items); })
      .catch((err: any) => { if (active) setError(err.message); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [debouncedQuery]);

  return (
    <div className="animate-in">
      <SeoHead title="Blog & Insights" description="Engineering notes, design system guides, security practices, and product strategy articles from HY Solution." />
      <section className="page-hero">
        <div className="container flex items-end justify-between wrap gap-5">
          <div>
            <div className="eyebrow">Blog</div>
            <h1>Engineering &amp; Product Insights</h1>
            <p className="mb-0" style={{ fontSize: '1.08rem', maxWidth: 600 }}>
              Published articles authored by the HY Solution team.
            </p>
          </div>
          <div className="search-field">
            <Icon name="search" size={18} />
            <input
              className="input"
              type="search"
              placeholder="Search articles..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              aria-label="Search blog articles"
            />
          </div>
        </div>
      </section>

      <div className="container section">
        {loading ? (
          <LoadingState />
        ) : error ? (
          <ErrorState message={error} />
        ) : posts.length === 0 ? (
          <EmptyState icon="article" title="No published articles yet" description="New engineering insights are on the way. Explore our services in the meantime." />
        ) : (
          <div className="grid grid-3">
            {posts.map((post) => (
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
                <h3 style={{ fontSize: '1.15rem' }}>{post.title}</h3>
                <p className="text-sm" style={{ flex: 1 }}>{post.excerpt}</p>
                <div className="text-xs text-muted pt-2" style={{ borderTop: '1px solid var(--md-outline-variant)' }}>
                  {post.author_name} · {formatDate(post.published_at || post.created_at)}
                </div>
              </Link>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

export function BlogDetailPage() {
  const { slug } = useParams();
  const [post, setPost] = useState<BlogPost | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    setPost(null);
    apiRequest<BlogPost>(`/api/v1/blogs/${slug}`, { auth: false })
      .then((res) => { if (active) setPost(res); })
      .catch((err: any) => { if (active) setError(err.message); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [slug]);

  if (loading) return <div className="container section"><LoadingState /></div>;
  if (error || !post) return <div className="container section"><ErrorState message={error || 'Article not found.'} /></div>;

  return (
    <article className="animate-in">
      <SeoHead
        title={post.seo_title || post.title}
        description={post.seo_description || post.excerpt}
        image={resolveMediaUrl(post.cover_image_url)}
        type="article"
      />
      <section className="page-hero">
        <div className="container" style={{ maxWidth: 860 }}>
          <Link to="/blog" className="btn btn-text btn-sm mb-4" style={{ paddingLeft: 0 }}>
            <Icon name="arrow_back" size={18} />
            Back to Blog
          </Link>
          <div className="flex items-center gap-3 mb-3 wrap">
            <span className="chip chip-primary">{post.category}</span>
            <span className="text-xs text-muted">{post.read_time_minutes} min read</span>
          </div>
          <h1>{post.title}</h1>
          <p className="text-sm text-muted mb-0">
            By <strong>{post.author_name}</strong> · Published {formatDate(post.published_at || post.created_at)}
          </p>
        </div>
      </section>

      <div className="container section" style={{ maxWidth: 860 }}>
        {post.cover_image_url && (
          <div className="cover-thumb-wrap mb-6" style={{ borderRadius: 20, boxShadow: 'var(--md-elevation-2)' }}>
            <img src={resolveMediaUrl(post.cover_image_url)} alt={post.title} className="cover-thumb" />
          </div>
        )}
        <div className="card" style={{ padding: 'clamp(24px, 4vw, 44px)' }}>
          <div className="article-prose">{post.content}</div>
        </div>
        {post.tags?.length > 0 && (
          <div className="flex wrap gap-2 mt-6">
            {post.tags.map((t) => <span key={t} className="chip">#{t}</span>)}
          </div>
        )}
      </div>
    </article>
  );
}
