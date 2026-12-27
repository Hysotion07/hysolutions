import React, { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { Icon } from '../../components/ui/Icon';
import { PasswordInput } from '../../components/ui/PasswordInput';
import { SeoHead } from '../../components/ui/SeoHead';
import { useAuth } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';
import { useToast } from '../../context/ToastContext';
import { apiRequest } from '../../lib/api';

function AuthBrandHeader() {
  return (
    <Link to="/" className="mb-6" style={{ display: 'inline-block', textDecoration: 'none' }} aria-label="HY Solutions Home">
      <span className="brand-logo-full-wrap">
        <img src="/hy-solutions-logo.webp" alt="HY Solutions" className="brand-logo-full" style={{ height: 56 }} />
      </span>
    </Link>
  );
}

export function LoginPage() {
  const { login } = useAuth();
  const { setThemeMode } = useTheme();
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
      if (user.theme_preference) {
        setThemeMode(user.theme_preference);
      }
      showToast(`Welcome back, ${user.first_name || user.full_name}!`, 'success');
      if (from && typeof from === 'string' && from.startsWith('/') && !from.startsWith('//')) {
        let target = from;
        if (user.is_staff && from.startsWith('/portal')) {
          const sub = from.replace(/^\/portal\/?/, '');
          if (sub.startsWith('profile')) target = '/admin/profile';
          else if (sub.startsWith('avatar')) target = '/admin/avatar';
          else if (sub.startsWith('settings')) target = `/admin/account-settings${sub.slice('settings'.length)}`;
          else if (sub.startsWith('notifications')) target = '/admin/notifications';
          else if (sub.startsWith('support')) target = '/admin/tickets';
          else target = '/admin';
        } else if (!user.is_staff && from.startsWith('/admin')) {
          target = '/portal';
        }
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
      <SeoHead noIndex title="Sign In" description="Sign in securely to your HY Solutions account." />
      <div className="auth-card animate-in">
        <AuthBrandHeader />
        <h1 style={{ fontSize: '1.65rem' }}>Sign In</h1>
        <p className="text-sm">Access your projects, quotations, invoices, avatar, and account settings.</p>
        {error && <div className="alert-banner error mb-4">{error}</div>}
        <form onSubmit={handleSubmit}>
          <div className="field">
            <label htmlFor="login-email">Email Address</label>
            <input id="login-email" type="email" autoComplete="email" className="input" required value={email} onChange={(e) => setEmail(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="login-pw">Password</label>
            <PasswordInput id="login-pw" autoComplete="current-password" required value={password} onChange={setPassword} />
          </div>
          <div className="flex justify-between items-center mb-4 text-sm">
            <Link to="/forgot-password">Forgot password?</Link>
          </div>
          <button type="submit" className="btn btn-gradient w-full btn-lg" disabled={loading}>
            {loading ? 'Signing in...' : 'Sign In'}
            <Icon name="arrow_forward" size={18} />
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

  const [form, setForm] = useState({ full_name: '', email: '', password: '', phone: '', company_name: '', marketing_consent: false });
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      await register(form);
      showToast('Account created! Please verify your email to unlock your welcome guide.', 'success');
      navigate('/portal', { replace: true });
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="auth-page">
      <SeoHead noIndex title="Customer Registration" description="Create your HY Solutions customer portal account." />
      <div className="auth-card animate-in" style={{ maxWidth: 520 }}>
        <AuthBrandHeader />
        <h1 style={{ fontSize: '1.65rem' }}>Create Account</h1>
        <p className="text-sm">Track projects, approve quotations, customize your avatar, and manage billing securely.</p>
        {error && <div className="alert-banner error mb-4">{error}</div>}
        <form onSubmit={handleSubmit}>
          <div className="field">
            <label htmlFor="reg-name">Full Name *</label>
            <input id="reg-name" autoComplete="name" className="input" required value={form.full_name} onChange={(e) => setForm({ ...form, full_name: e.target.value })} />
          </div>
          <div className="form-row">
            <div className="field">
              <label htmlFor="reg-email">Email *</label>
              <input id="reg-email" type="email" autoComplete="email" className="input" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
            </div>
            <div className="field">
              <label htmlFor="reg-phone">Phone</label>
              <input id="reg-phone" type="tel" autoComplete="tel" className="input" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
            </div>
          </div>
          <div className="field">
            <label htmlFor="reg-company">Company Name</label>
            <input id="reg-company" autoComplete="organization" className="input" value={form.company_name} onChange={(e) => setForm({ ...form, company_name: e.target.value })} />
          </div>
          <div className="field">
            <label htmlFor="reg-pw">Password *</label>
            <PasswordInput
              id="reg-pw"
              autoComplete="new-password"
              minLength={8}
              required
              showStrength
              value={form.password}
              onChange={(val) => setForm({ ...form, password: val })}
            />
            <span className="field-hint">Minimum 8 characters with at least one letter and one number.</span>
          </div>
          <label className="flex items-start gap-2 mb-4 text-xs text-muted" style={{ cursor: 'pointer', lineHeight: 1.5 }}>
            <input
              type="checkbox"
              checked={form.marketing_consent}
              onChange={(e) => setForm({ ...form, marketing_consent: e.target.checked })}
              style={{ marginTop: 2 }}
            />
            <span>I would like to receive occasional service announcements, offers, and updates from HY Solutions. You can unsubscribe anytime.</span>
          </label>
          <button type="submit" className="btn btn-gradient w-full btn-lg" disabled={loading}>
            {loading ? 'Creating Account...' : 'Create Account'}
            <Icon name="arrow_forward" size={18} />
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
        <AuthBrandHeader />
        <h1 style={{ fontSize: '1.5rem' }}>Reset Password</h1>
        {error && <div className="alert-banner error mb-4">{error}</div>}
        {done ? (
          <div>
            <div className="alert-banner success mb-4">
              <Icon name="mark_email_read" />
              <span>If an active account matches <strong>{email}</strong>, a password reset link valid for 30 minutes has been sent. Check your inbox and spam folder.</span>
            </div>
            <button type="button" className="btn btn-outlined w-full" onClick={() => setDone(false)}>
              Try a different email
            </button>
          </div>
        ) : (
          <form onSubmit={submit}>
            <p className="text-sm">Enter your registered email address and we'll send a secure single-use link to reset your password.</p>
            <div className="field">
              <label htmlFor="fp-email">Email Address</label>
              <input id="fp-email" type="email" autoComplete="email" className="input" required value={email} onChange={(e) => setEmail(e.target.value)} />
            </div>
            <button type="submit" className="btn btn-filled w-full btn-lg" disabled={loading}>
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
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [done, setDone] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (password.length < 8 || !/[a-zA-Z]/.test(password) || !/\d/.test(password)) {
      setError('Password must be at least 8 characters and include a letter and a number.');
      return;
    }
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
      setDone(true);
    } catch (err: any) {
      setError(err.message || 'This reset link is invalid or has expired.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="auth-page">
      <SeoHead title="Set New Password" noIndex />
      <div className="auth-card animate-in">
        <AuthBrandHeader />
        <h1 style={{ fontSize: '1.5rem' }}>Set New Password</h1>
        {done ? (
          <div>
            <div className="alert-banner success mb-6">
              <Icon name="check_circle" />
              <span>Your password has been updated successfully and all previous sessions have been signed out for security.</span>
            </div>
            <Link to="/login" className="btn btn-filled w-full btn-lg">Return to Login</Link>
          </div>
        ) : (
          <>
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
                <PasswordInput
                  id="rp-pw"
                  autoComplete="new-password"
                  minLength={8}
                  required
                  disabled={!token}
                  showStrength
                  value={password}
                  onChange={setPassword}
                />
                <span className="field-hint">Minimum 8 characters with at least one letter and one number.</span>
              </div>
              <div className="field">
                <label htmlFor="rp-pw2">Confirm New Password</label>
                <PasswordInput
                  id="rp-pw2"
                  autoComplete="new-password"
                  minLength={8}
                  required
                  disabled={!token}
                  value={confirmPassword}
                  onChange={setConfirmPassword}
                />
              </div>
              <button type="submit" className="btn btn-filled w-full btn-lg" disabled={loading || !token}>
                {loading ? 'Updating Password...' : 'Update Password'}
              </button>
            </form>
            <p className="text-sm mt-6 mb-0">
              {!token ? <Link to="/forgot-password">Request a new reset link</Link> : <Link to="/login">← Return to Login</Link>}
            </p>
          </>
        )}
      </div>
    </div>
  );
}

export function VerifyEmailPage() {
  const [params] = useSearchParams();
  const token = params.get('token') || '';
  const { user, refreshUser } = useAuth();
  const [status, setStatus] = useState<'loading' | 'success' | 'error'>(token ? 'loading' : 'error');
  const [message, setMessage] = useState(
    token ? 'Verifying your email address...' : 'Verification link is missing or incomplete.'
  );

  const attemptedRef = useRef<string>('');

  useEffect(() => {
    if (!token || attemptedRef.current === token) return;
    attemptedRef.current = token;
    let active = true;
    apiRequest<{ message: string }>('/api/v1/auth/verify-email', {
      method: 'POST',
      auth: false,
      body: JSON.stringify({ token }),
    })
      .then(async (res) => {
        if (!active) return;
        setStatus('success');
        setMessage(res.message || 'Your email address has been verified successfully.');
        if (user) {
          await refreshUser();
        }
      })
      .catch((err: any) => {
        if (!active) return;
        setStatus('error');
        setMessage(err.message || 'This verification link is invalid or has expired.');
      });
    return () => {
      active = false;
    };
  }, [token]);

  return (
    <div className="auth-page">
      <SeoHead title="Verify Email" noIndex />
      <div className="auth-card animate-in">
        <AuthBrandHeader />
        <h1 style={{ fontSize: '1.5rem' }}>Email Verification</h1>
        {status === 'loading' && (
          <div className="alert-banner mb-4">
            <Icon name="hourglass_top" />
            <span>{message}</span>
          </div>
        )}
        {status === 'success' && (
          <>
            <div className="alert-banner success mb-6">
              <Icon name="verified" />
              <span>{message}</span>
            </div>
            <Link to={user ? (user.is_staff ? '/admin' : '/portal') : '/login'} className="btn btn-filled w-full btn-lg">
              {user ? (user.is_staff ? 'Go to Admin Console' : 'Go to Dashboard') : 'Return to Login'}
            </Link>
          </>
        )}
        {status === 'error' && (
          <>
            <div className="alert-banner error mb-6">
              <Icon name="error" />
              <span>{message}</span>
            </div>
            <Link to={user ? (user.is_staff ? '/admin/account-settings?tab=security' : '/portal/settings?tab=security') : '/login'} className="btn btn-filled w-full btn-lg">
              {user ? 'Request New Verification Link' : 'Sign In to Request Link'}
            </Link>
          </>
        )}
      </div>
    </div>
  );
}
