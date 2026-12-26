import React from 'react';
import { Link } from 'react-router-dom';
import { Icon } from '../../components/ui/Icon';
import { SeoHead } from '../../components/ui/SeoHead';
import { useSite } from '../../context/SiteContext';

function initialsOf(name: string): string {
  return (name || 'HY')
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() || '')
    .join('') || 'HY';
}

export function AboutPage() {
  const { bundle } = useSite();

  const about = bundle?.site_content?.about_content || {};
  const business = bundle?.site_content?.business_settings || {};
  const values: Array<any> = about.values || [];
  const leadership: Array<any> = about.leadership || [];

  return (
    <div className="animate-in">
      <SeoHead title="About Us" description="Learn about HY Solution — our mission, engineering standards, and approach as a Digital Solutions and Technology Partner." />
      <section className="page-hero">
        <div className="container" style={{ maxWidth: 920 }}>
          <div className="eyebrow">About {business.company_name || 'HY Solution'}</div>
          <h1>{about.headline || 'Digital Solutions and Technology Partner.'}</h1>
          <p style={{ fontSize: '1.12rem', maxWidth: 680 }} className="mb-0">
            {about.story ||
              'HY Solution partners with founders, SMEs, and growing enterprises to plan, design, build, and operate dependable software platforms.'}
          </p>
        </div>
      </section>

      <section className="section">
        <div className="container grid grid-2">
          <div className="card card-hover">
            <div className="icon-badge"><Icon name="flag" size={22} /></div>
            <h3>Our Mission</h3>
            <p className="mb-0" style={{ lineHeight: 1.75 }}>
              {about.mission || 'Transform business ideas into reliable, scalable, and measurable digital solutions.'}
            </p>
          </div>
          <div className="card card-hover">
            <div className="icon-badge violet"><Icon name="visibility" size={22} /></div>
            <h3>Our Vision</h3>
            <p className="mb-0" style={{ lineHeight: 1.75 }}>
              {about.vision || 'Be the trusted long-term technology partner behind modern digital businesses.'}
            </p>
          </div>
        </div>
      </section>

      {values.length > 0 && (
        <section className="section section-muted">
          <div className="container">
            <div className="section-header center">
              <div className="eyebrow">Core Principles</div>
              <h2>How We Work With Partners</h2>
            </div>
            <div className="grid grid-3">
              {values.map((v, i) => (
                <div key={i} className="card card-hover" style={{ position: 'relative', overflow: 'hidden' }}>
                  <span className="card-step-num" aria-hidden="true">0{i + 1}</span>
                  <div className={`icon-badge ${i % 3 === 1 ? 'violet' : i % 3 === 2 ? 'blue' : ''}`}>
                    <Icon name={v.icon || 'verified'} size={22} />
                  </div>
                  <h3 style={{ fontSize: '1.12rem' }}>{v.title}</h3>
                  <p className="text-sm mb-0">{v.description}</p>
                </div>
              ))}
            </div>
          </div>
        </section>
      )}

      {leadership.length > 0 && (
        <section className="section">
          <div className="container">
            <div className="section-header center">
              <div className="eyebrow">People</div>
              <h2>Leadership Team</h2>
            </div>
            <div className="grid grid-3">
              {leadership.map((person, i) => (
                <div key={i} className="card card-hover">
                  <div className="leader-avatar" aria-hidden="true">{initialsOf(person.name)}</div>
                  <h3 style={{ fontSize: '1.12rem' }}>{person.name}</h3>
                  <div className="chip chip-primary mb-3">{person.role}</div>
                  <p className="text-sm mb-0">{person.bio}</p>
                </div>
              ))}
            </div>
          </div>
        </section>
      )}

      <section className="section">
        <div className="container">
          <div className="cta-band">
            <div>
              <h2>Let's build something dependable together.</h2>
              <p>Reach out to discuss your roadmap, technical architecture, or platform upgrade.</p>
            </div>
            <Link to="/contact" className="btn btn-white btn-lg">
              Contact Our Team
              <Icon name="arrow_forward" size={18} />
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
}
