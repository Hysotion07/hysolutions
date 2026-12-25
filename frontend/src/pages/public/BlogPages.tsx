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

  useEffect(() => {
    let active = true;
    setLoading(true);
    apiRequest<{ items: BlogPost[] }>(`/api/v1/blogs${query ? `?q=${encodeURIComponent(query)}` : ''}`, { auth: false })
      .then((res) => { if (active) setPosts(res.items); })
      .catch((err: any) => { if (active) setError(err.message); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [query]);

  return (
    <div className="container section animate-in">
      <SeoHead title="Blog & Insights" description="Engineering notes, design system guides, security practices, and product strategy articles from HY Solution." />
      <div className="section-header flex items-end justify-between wrap gap-4" style={{ maxWidth: '100%' }}>
        <div>
          <div className="eyebrow">Blog</div>
          <h1>Engineering &amp; Digital Product Insights</h1>
          <p className="mb-0">Published articles authored by the HY Solution team.</p>
        </div>
        <input
          className="input"
          style={{ maxWidth: 300 }}
          type="search"
          placeholder="Search articles..."
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          aria-label="Search blog articles"
        />
      </div>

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
                <img src={resolveMediaUrl(post.cover_image_url)} alt={post.title} className="cover-thumb" loading="lazy" />
              )}
              <div className="flex items-center justify-between mb-2">
                <span className="chip chip-primary">{post.category}</span>
                <span className="text-xs text-muted">{post.read_time_minutes} min read</span>
              </div>
              <h3 style={{ fontSize: '1.15rem' }}>{post.title}</h3>
              <p className="text-sm" style={{ flex: 1 }}>{post.excerpt}</p>
              <div className="text-xs text-muted">
                {post.author_name} · {formatDate(post.published_at || post.created_at)}
              </div>
            </Link>
          ))}
        </div>
      )}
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
    apiRequest<BlogPost>(`/api/v1/blogs/${slug}`, { auth: false })
      .then((res) => { if (active) setPost(res); })
      .catch((err: any) => { if (active) setError(err.message); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [slug]);

  if (loading) return <div className="container section"><LoadingState /></div>;
  if (error || !post) return <div className="container section"><ErrorState message={error || 'Article not found.'} /></div>;

  return (
    <article className="container section animate-in" style={{ maxWidth: 820 }}>
      <SeoHead
        title={post.seo_title || post.title}
        description={post.seo_description || post.excerpt}
        image={resolveMediaUrl(post.cover_image_url)}
        type="article"
      />
      <Link to="/blog" className="btn btn-text btn-sm mb-4">
        <Icon name="arrow_back" size={18} />
        Back to Blog
      </Link>
      <div className="flex items-center gap-3 mb-3">
        <span className="chip chip-primary">{post.category}</span>
        <span className="text-xs text-muted">{post.read_time_minutes} min read</span>
      </div>
      <h1>{post.title}</h1>
      <p className="text-sm text-muted">
        By {post.author_name} · Published {formatDate(post.published_at || post.created_at)}
      </p>
      {post.cover_image_url && (
        <img src={resolveMediaUrl(post.cover_image_url)} alt={post.title} className="cover-thumb mt-4" />
      )}
      <div className="card mt-6">
        <div style={{ whiteSpace: 'pre-line', lineHeight: 1.8 }}>{post.content}</div>
      </div>
      {post.tags?.length > 0 && (
        <div className="flex wrap gap-2 mt-6">
          {post.tags.map((t) => <span key={t} className="chip">#{t}</span>)}
        </div>
      )}
    </article>
  );
}
