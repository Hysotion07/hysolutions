import React, { useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { Icon } from '../../components/ui/Icon';
import { SeoHead } from '../../components/ui/SeoHead';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { apiRequest } from '../../lib/api';

export function LoginPage() {
  const { login } = useAuth();
  const { showToast } = useToast();
  const navigate = useNavigate();
  const location = useLocation();
  const from = (location.state as any)?.from;

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const user = await login(email, password);
      showToast(`Welcome back, ${user.full_name}!`, 'success');
      if (from && typeof from === 'string') {
        const target =
          user.is_staff && from.startsWith('/portal')
            ? '/admin'
            : !user.is_staff && from.startsWith('/admin')
              ? '/portal'
              : from;
        navigate(target, { replace: true });
      } else {
        navigate(user.is_staff ? '/admin' : '/portal', { replace: true });
      }
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="auth-page">
      <SeoHead title="Sign In" description="Sign in to your HY Solution customer portal or admin dashboard." />
      <div className="auth-card animate-in">
        <div className="brand-mark mb-6">
          <span className="brand-logo-box">HY</span>
          <span>HY Solution 2.0</span>
        </div>
        <h1 style={{ fontSize: '1.65rem' }}>Sign In</h1>
        <p className="text-sm">Access your projects, quotations, invoices, or admin console.</p>
        {error && <div className="alert-banner error mb-4">{error}</div>}
        <form onSubmit={handleSubmit}>
          <div className="field">
            <label htmlFor="login-email">Email Address</label>
            <input id="login-email" type="email" autoComplete="email" className="input" required value={email} onChange={(e) => setEmail(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="login-pw">Password</label>
            <input id="login-pw" type="password" autoComplete="current-password" className="input" required value={password} onChange={(e) => setPassword(e.target.value)} />
          </div>
          <div className="flex justify-between items-center mb-4 text-sm">
            <Link to="/forgot-password">Forgot password?</Link>
          </div>
          <button type="submit" className="btn btn-gradient w-full btn-lg" disabled={loading}>
            {loading ? 'Signing in...' : 'Sign In'}
          </button>
        </form>
        <p className="text-sm text-muted mt-6 mb-0" style={{ textAlign: 'center' }}>
          New customer? <Link to="/register" className="font-semibold">Create an account</Link>
        </p>
      </div>
    </div>
  );
}

export function RegisterPage() {
  const { register } = useAuth();
  const { showToast } = useToast();
  const navigate = useNavigate();

  const [form, setForm] = useState({ full_name: '', email: '', password: '', phone: '', company_name: '' });
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      await register(form);
      showToast('Account created! Welcome to HY Solution 2.0.', 'success');
      navigate('/portal', { replace: true });
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="auth-page">
      <SeoHead title="Customer Registration" description="Create your HY Solution customer portal account." />
      <div className="auth-card animate-in" style={{ maxWidth: 520 }}>
        <div className="brand-mark mb-6">
          <span className="brand-logo-box">HY</span>
          <span>HY Solution 2.0</span>
        </div>
        <h1 style={{ fontSize: '1.65rem' }}>Create Customer Account</h1>
        <p className="text-sm">Track projects, approve quotations, pay securely via Cashfree, and download invoices.</p>
        {error && <div className="alert-banner error mb-4">{error}</div>}
        <form onSubmit={handleSubmit}>
          <div className="field">
            <label htmlFor="reg-name">Full Name *</label>
            <input id="reg-name" className="input" required value={form.full_name} onChange={(e) => setForm({ ...form, full_name: e.target.value })} />
          </div>
          <div className="form-row">
            <div className="field">
              <label htmlFor="reg-email">Email *</label>
              <input id="reg-email" type="email" className="input" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
            </div>
            <div className="field">
              <label htmlFor="reg-phone">Phone</label>
              <input id="reg-phone" className="input" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
            </div>
          </div>
          <div className="field">
            <label htmlFor="reg-company">Company Name</label>
            <input id="reg-company" className="input" value={form.company_name} onChange={(e) => setForm({ ...form, company_name: e.target.value })} />
          </div>
          <div className="field">
            <label htmlFor="reg-pw">Password *</label>
            <input id="reg-pw" type="password" className="input" minLength={8} required value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
            <span className="field-hint">Minimum 8 characters with at least one letter and one number.</span>
          </div>
          <button type="submit" className="btn btn-gradient w-full btn-lg" disabled={loading}>
            {loading ? 'Creating Account...' : 'Create Account'}
          </button>
          <p className="text-xs text-muted mt-3 mb-0" style={{ textAlign: 'center' }}>
            By creating an account, you agree to our{' '}
            <Link to="/terms-and-conditions">Terms &amp; Conditions</Link>,{' '}
            <Link to="/privacy-policy">Privacy Policy</Link>, and{' '}
            <Link to="/refund-policy">Refund Policy</Link>.
          </p>
        </form>
        <p className="text-sm text-muted mt-6 mb-0" style={{ textAlign: 'center' }}>
          Already registered? <Link to="/login" className="font-semibold">Sign in</Link>
        </p>
      </div>
    </div>
  );
}

export function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [done, setDone] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      await apiRequest('/api/v1/auth/forgot-password', {
        method: 'POST',
        auth: false,
        body: JSON.stringify({ email }),
      });
      setDone(true);
    } catch (err: any) {
      setError(err.message || 'Unable to process password reset request.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="auth-page">
      <SeoHead title="Forgot Password" noIndex />
      <div className="auth-card animate-in">
        <div className="brand-mark mb-6">
          <span className="brand-logo-box">HY</span>
          <span>HY Solution 2.0</span>
        </div>
        <h1 style={{ fontSize: '1.5rem' }}>Reset Password</h1>
        {error && <div className="alert-banner error mb-4">{error}</div>}
        {done ? (
          <div>
            <div className="alert-banner success mb-4">
              <Icon name="mark_email_read" />
              <span>If an active account matches <strong>{email}</strong>, a password reset link valid for 30 minutes has been sent. Check your inbox and spam folder.</span>
            </div>
            <button type="button" className="btn btn-outlined w-full" onClick={() => setDone(false)}>
              Send to a different email
            </button>
          </div>
        ) : (
          <form onSubmit={submit}>
            <p className="text-sm">Enter your registered email address and we'll send a secure link to reset your password.</p>
            <div className="field">
              <label htmlFor="fp-email">Email Address</label>
              <input id="fp-email" type="email" autoComplete="email" className="input" required value={email} onChange={(e) => setEmail(e.target.value)} />
            </div>
            <button type="submit" className="btn btn-gradient w-full btn-lg" disabled={loading}>
              {loading ? 'Sending Reset Link...' : 'Send Reset Link'}
            </button>
          </form>
        )}
        <p className="text-sm mt-6 mb-0"><Link to="/login">← Back to Sign In</Link></p>
      </div>
    </div>
  );
}

export function ResetPasswordPage() {
  const [params] = useSearchParams();
  const token = params.get('token') || '';
  const navigate = useNavigate();
  const { showToast } = useToast();
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    setLoading(true);
    try {
      await apiRequest('/api/v1/auth/reset-password', {
        method: 'POST',
        auth: false,
        body: JSON.stringify({ token, new_password: password }),
      });
      showToast('Password reset successfully. Please sign in.', 'success');
      navigate('/login', { replace: true });
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="auth-page">
      <SeoHead title="Set New Password" noIndex />
      <div className="auth-card animate-in">
        <div className="brand-mark mb-6">
          <span className="brand-logo-box">HY</span>
          <span>HY Solution 2.0</span>
        </div>
        <h1 style={{ fontSize: '1.5rem' }}>Set New Password</h1>
        {!token && (
          <div className="alert-banner warning mb-4">
            <Icon name="warning" />
            <span>Reset token is missing or invalid. Please request a fresh password reset link.</span>
          </div>
        )}
        {error && <div className="alert-banner error mb-4">{error}</div>}
        <form onSubmit={submit}>
          <div className="field">
            <label htmlFor="rp-pw">New Password</label>
            <input
              id="rp-pw"
              type={showPw ? 'text' : 'password'}
              autoComplete="new-password"
              minLength={8}
              className="input"
              required
              disabled={!token}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
            <span className="field-hint">Minimum 8 characters with at least one letter and one number.</span>
          </div>
          <div className="field">
            <label htmlFor="rp-pw2">Confirm New Password</label>
            <input
              id="rp-pw2"
              type={showPw ? 'text' : 'password'}
              autoComplete="new-password"
              minLength={8}
              className="input"
              required
              disabled={!token}
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
            />
          </div>
          <label className="flex items-center gap-2 mb-4 text-xs text-muted">
            <input type="checkbox" checked={showPw} onChange={(e) => setShowPw(e.target.checked)} />
            Show password
          </label>
          <button type="submit" className="btn btn-gradient w-full btn-lg" disabled={loading || !token}>
            {loading ? 'Updating Password...' : 'Update Password'}
          </button>
        </form>
        <p className="text-sm mt-6 mb-0">
          {!token ? <Link to="/forgot-password">Request a new reset link</Link> : <Link to="/login">← Back to Sign In</Link>}
        </p>
      </div>
    </div>
  );
}
