import React, { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Icon } from '../../components/ui/Icon';
import { SeoHead } from '../../components/ui/SeoHead';
import { useAuth } from '../../context/AuthContext';
import { useSite } from '../../context/SiteContext';
import { useToast } from '../../context/ToastContext';
import { apiRequest } from '../../lib/api';

export function ContactPage() {
  const { bundle } = useSite();
  const { user } = useAuth();
  const { showToast } = useToast();
  const [searchParams] = useSearchParams();

  const business = bundle?.site_content?.business_settings || {};
  const services = bundle?.services || [];

  const [form, setForm] = useState({
    name: user?.full_name || '',
    email: user?.email || '',
    phone: user?.phone || '',
    company_name: user?.company_name || '',
    service_id: searchParams.get('service') || '',
    package_id: searchParams.get('package') || '',
    budget_range: '',
    timeline: '',
    subject: searchParams.get('subject') || '',
    message: '',
  });
  const [submitting, setSubmitting] = useState(false);
  const [submittedRef, setSubmittedRef] = useState<string>('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (!user) return;
    setForm((prev) => ({
      ...prev,
      name: prev.name || user.full_name || '',
      email: prev.email || user.email || '',
      phone: prev.phone || user.phone || '',
      company_name: prev.company_name || user.company_name || '',
    }));
  }, [user]);

  const contactPhone = typeof business.phone === 'string' ? business.phone.trim() : '';
  const phoneHref = contactPhone ? `tel:${contactPhone.replace(/[^+\d]/g, '')}` : '';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError('');
    try {
      const res = await apiRequest<{ reference_no: string }>('/api/v1/enquiries', {
        method: 'POST',
        body: JSON.stringify({
          ...form,
          service_id: form.service_id || null,
          package_id: form.package_id || null,
        }),
      });
      setSubmittedRef(res.reference_no);
      showToast(`Enquiry ${res.reference_no} submitted!`, 'success');
    } catch (err: any) {
      setError(err.message);
      showToast(err.message, 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="animate-in">
      <SeoHead title="Contact & Project Enquiry" description="Start a project with HY Solution. Submit your requirements and receive an itemized quotation and milestone plan." />
      <section className="page-hero">
        <div className="container">
          <div className="eyebrow">Contact Us</div>
          <h1>Start Your Next Digital Project</h1>
          <p className="mb-0" style={{ fontSize: '1.08rem', maxWidth: 660 }}>
            Share your idea, scope, or platform upgrade requirements. Every submission generates a tracked enquiry reference and flows straight into our engineering review queue.
          </p>
        </div>
      </section>

      <div className="container section">
        <div className="split-contact">
          <div className="flex-col gap-3 sticky-aside">
            {business.email && (
              <div className="card card-compact flex items-center gap-3">
                <span className="icon-badge mb-0" style={{ width: 44, height: 44, marginBottom: 0 }}>
                  <Icon name="mail" size={20} />
                </span>
                <div>
                  <div className="text-xs text-muted font-semibold">Email</div>
                  <a href={`mailto:${business.email}`} className="font-semibold">{business.email}</a>
                </div>
              </div>
            )}
            {contactPhone && phoneHref && (
              <div className="card card-compact flex items-center gap-3">
                <span className="icon-badge violet mb-0" style={{ width: 44, height: 44, marginBottom: 0 }}>
                  <Icon name="call" size={20} />
                </span>
                <div>
                  <div className="text-xs text-muted font-semibold">Phone</div>
                  <a href={phoneHref} className="font-semibold">{contactPhone}</a>
                </div>
              </div>
            )}
            {business.address && (
              <div className="card card-compact flex items-center gap-3">
                <span className="icon-badge blue mb-0" style={{ width: 44, height: 44, marginBottom: 0 }}>
                  <Icon name="location_on" size={20} />
                </span>
                <div>
                  <div className="text-xs text-muted font-semibold">Location</div>
                  <div className="font-semibold">{business.address}</div>
                </div>
              </div>
            )}
            {business.support_hours && (
              <div className="card card-tonal card-compact flex items-center gap-3">
                <span className="icon-badge success mb-0" style={{ width: 44, height: 44, marginBottom: 0 }}>
                  <Icon name="schedule" size={20} />
                </span>
                <div>
                  <div className="text-xs text-muted font-semibold">Business Hours</div>
                  <div className="font-semibold text-sm">{business.support_hours}</div>
                </div>
              </div>
            )}
          </div>

          <div className="card" style={{ padding: 'clamp(24px, 3.5vw, 36px)' }}>
            {submittedRef ? (
              <div style={{ textAlign: 'center', padding: '28px 0' }}>
                <div className="icon-badge success" style={{ margin: '0 auto 16px', width: 60, height: 60, borderRadius: 18 }}>
                  <Icon name="check_circle" size={32} />
                </div>
                <h2>Enquiry Received</h2>
                <p>
                  Reference Number: <span className="chip chip-primary mono">{submittedRef}</span>
                </p>
                <p className="text-sm" style={{ maxWidth: 440, margin: '0 auto' }}>
                  Our team will review your requirements and prepare a tailored quotation shortly.
                </p>
                <div className="flex gap-3 justify-center wrap mt-6">
                  {user ? (
                    <Link to={user.is_staff ? '/admin' : '/portal'} className="btn btn-gradient">
                      {user.is_staff ? 'Go to Admin Console' : 'Go to Customer Portal'}
                    </Link>
                  ) : (
                    <Link to="/register" className="btn btn-gradient">Create Portal Account</Link>
                  )}
                  <button type="button" className="btn btn-outlined" onClick={() => setSubmittedRef('')}>
                    Submit Another
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleSubmit}>
                <h2 style={{ fontSize: '1.35rem', marginBottom: 20 }}>Project Enquiry Form</h2>
                {error && <div className="alert-banner error mb-4">{error}</div>}
                <div className="form-row">
                  <div className="field">
                    <label htmlFor="c-name">Full Name *</label>
                    <input id="c-name" autoComplete="name" className="input" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
                  </div>
                  <div className="field">
                    <label htmlFor="c-email">Email Address *</label>
                    <input id="c-email" type="email" autoComplete="email" className="input" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
                  </div>
                </div>
                <div className="form-row">
                  <div className="field">
                    <label htmlFor="c-phone">Phone Number</label>
                    <input id="c-phone" type="tel" autoComplete="tel" className="input" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
                  </div>
                  <div className="field">
                    <label htmlFor="c-company">Company / Organization</label>
                    <input id="c-company" autoComplete="organization" className="input" value={form.company_name} onChange={(e) => setForm({ ...form, company_name: e.target.value })} />
                  </div>
                </div>
                <div className="form-row">
                  <div className="field">
                    <label htmlFor="c-service">Service Category</label>
                    <select id="c-service" className="select" value={form.service_id} onChange={(e) => setForm({ ...form, service_id: e.target.value })}>
                      <option value="">Select a service (optional)</option>
                      {services.map((s) => <option key={s.id} value={s.id}>{s.title}</option>)}
                    </select>
                  </div>
                  <div className="field">
                    <label htmlFor="c-budget">Estimated Budget</label>
                    <select id="c-budget" className="select" value={form.budget_range} onChange={(e) => setForm({ ...form, budget_range: e.target.value })}>
                      <option value="">Prefer to discuss</option>
                      <option value="Under ₹30,000">Under ₹30,000</option>
                      <option value="₹30,000 – ₹75,000">₹30,000 – ₹75,000</option>
                      <option value="₹75,000 – ₹2,00,000">₹75,000 – ₹2,00,000</option>
                      <option value="₹2,00,000+">₹2,00,000+</option>
                    </select>
                  </div>
                </div>
                <div className="form-row">
                  <div className="field">
                    <label htmlFor="c-subject">Project Title / Subject *</label>
                    <input id="c-subject" className="input" required value={form.subject} onChange={(e) => setForm({ ...form, subject: e.target.value })} />
                  </div>
                  <div className="field">
                    <label htmlFor="c-timeline">Target Timeline</label>
                    <input id="c-timeline" className="input" placeholder="e.g., 6 weeks, Q2 launch" value={form.timeline} onChange={(e) => setForm({ ...form, timeline: e.target.value })} />
                  </div>
                </div>
                <div className="field">
                  <label htmlFor="c-msg">Requirements &amp; Goals *</label>
                  <textarea id="c-msg" className="textarea" required minLength={10} placeholder="Briefly describe what you'd like to build, key features, or goals..." value={form.message} onChange={(e) => setForm({ ...form, message: e.target.value })} />
                </div>
                <button type="submit" className="btn btn-gradient w-full btn-lg" disabled={submitting}>
                  {submitting ? 'Submitting Enquiry...' : 'Submit Project Enquiry'}
                  <Icon name="arrow_forward" size={18} />
                </button>
              </form>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
