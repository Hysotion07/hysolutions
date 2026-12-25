import React, { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Icon } from '../../components/ui/Icon';
import { SeoHead } from '../../components/ui/SeoHead';
import { apiRequest } from '../../lib/api';

export function UnsubscribePage() {
  const [params] = useSearchParams();
  const token = params.get('token') || '';

  const [checking, setChecking] = useState(true);
  const [emailMasked, setEmailMasked] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState(false);
  const [cancelledCount, setCancelledCount] = useState(0);

  useEffect(() => {
    if (!token) {
      setError('Missing unsubscribe token. Please use the link from your HY Solutions email.');
      setChecking(false);
      return;
    }
    let active = true;
    apiRequest<{ valid: boolean; email_masked: string }>(`/api/v1/emails/unsubscribe?token=${encodeURIComponent(token)}`, { auth: false })
      .then((res) => {
        if (!active) return;
        setEmailMasked(res.email_masked || '');
      })
      .catch((err: any) => {
        if (!active) return;
        setError(err.message || 'This unsubscribe link is invalid or has expired.');
      })
      .finally(() => {
        if (active) setChecking(false);
      });
    return () => {
      active = false;
    };
  }, [token]);

  const confirmUnsubscribe = async () => {
    setSubmitting(true);
    setError('');
    try {
      const res = await apiRequest<{ ok: boolean; cancelled_followups?: number; message: string }>(
        '/api/v1/emails/unsubscribe',
        {
          method: 'POST',
          auth: false,
          body: JSON.stringify({ token }),
        }
      );
      setCancelledCount(res.cancelled_followups || 0);
      setDone(true);
    } catch (err: any) {
      setError(err.message || 'Unable to process unsubscribe request.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="auth-page">
      <SeoHead title="Email Preferences — Unsubscribe" noIndex />
      <div className="auth-card animate-in" style={{ maxWidth: 500, textAlign: 'center' }}>
        <div
          style={{
            display: 'inline-flex',
            background: '#101C35',
            borderRadius: 12,
            padding: '12px 22px',
            marginBottom: 20,
          }}
        >
          <span style={{ background: '#FFFFFF', borderRadius: 8, padding: '6px 12px', display: 'inline-flex' }}>
            <img src="/hy-solutions-logo.webp" alt="HY Solutions" style={{ height: 28, width: 'auto', display: 'block' }} />
          </span>
        </div>

        <h1 style={{ fontSize: '1.55rem', marginBottom: 8 }}>Email Preferences</h1>

        {checking ? (
          <p className="text-muted">Validating your unsubscribe link...</p>
        ) : done ? (
          <div>
            <div className="alert-banner success mb-4" style={{ textAlign: 'left' }}>
              <Icon name="check_circle" />
              <span>
                You have been unsubscribed from HY Solutions promotional emails and follow-ups.
                {cancelledCount > 0 ? ` (${cancelledCount} pending follow-up email${cancelledCount === 1 ? '' : 's'} cancelled.)` : ''}
              </span>
            </div>
            <p className="text-sm text-muted">
              Essential security and billing emails (such as password changes and invoices) will continue to be sent for account protection.
            </p>
            <div className="flex gap-3 justify-center wrap mt-4">
              <Link to="/portal/settings?tab=notifications" className="btn btn-tonal btn-sm">
                Manage Preferences in Portal
              </Link>
              <Link to="/" className="btn btn-outlined btn-sm">
                Return to HY Solutions
              </Link>
            </div>
          </div>
        ) : error ? (
          <div>
            <div className="alert-banner error mb-4" style={{ textAlign: 'left' }}>
              <Icon name="error" />
              <span>{error}</span>
            </div>
            <Link to="/" className="btn btn-outlined btn-sm">Return Home</Link>
          </div>
        ) : (
          <div>
            <p className="text-sm text-muted mb-4">
              Stop receiving promotional campaigns, service announcements, and automated follow-up emails
              {emailMasked ? (
                <>
                  {' '}for <strong>{emailMasked}</strong>
                </>
              ) : null}
              .
            </p>
            <button
              type="button"
              className="btn btn-filled w-full"
              style={{ background: '#173B72' }}
              disabled={submitting}
              onClick={() => void confirmUnsubscribe()}
            >
              {submitting ? 'Unsubscribing...' : 'Confirm Unsubscribe'}
            </button>
            <p className="text-xs text-muted mt-4 mb-0">
              Changed your mind? You can update your preferences anytime inside{' '}
              <Link to="/portal/settings?tab=notifications">Account Settings</Link>.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
