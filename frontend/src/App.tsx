import React, { lazy, Suspense, useEffect } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { PublicLayout } from './components/layout/PublicLayout';
import { LoadingState } from './components/ui/States';
import { NotFoundPage } from './components/ui/NotFoundPage';
import { useAuth } from './context/AuthContext';
import { HomePage } from './pages/public/HomePage';

const AdminRoutes = lazy(() => import('./routes/AdminRoutes'));
const PortalRoutes = lazy(() => import('./routes/PortalRoutes'));
const ForgotPasswordPage = lazy(() => import('./pages/auth/AuthPages').then(m => ({ default: m.ForgotPasswordPage })));
const LoginPage = lazy(() => import('./pages/auth/AuthPages').then(m => ({ default: m.LoginPage })));
const RegisterPage = lazy(() => import('./pages/auth/AuthPages').then(m => ({ default: m.RegisterPage })));
const ResetPasswordPage = lazy(() => import('./pages/auth/AuthPages').then(m => ({ default: m.ResetPasswordPage })));
const VerifyEmailPage = lazy(() => import('./pages/auth/AuthPages').then(m => ({ default: m.VerifyEmailPage })));
const AboutPage = lazy(() => import('./pages/public/AboutPage').then(m => ({ default: m.AboutPage })));
const BlogDetailPage = lazy(() => import('./pages/public/BlogPages').then(m => ({ default: m.BlogDetailPage })));
const BlogPage = lazy(() => import('./pages/public/BlogPages').then(m => ({ default: m.BlogPage })));
const ContactPage = lazy(() => import('./pages/public/ContactPage').then(m => ({ default: m.ContactPage })));
const PrivacyPolicyPage = lazy(() => import('./pages/public/LegalPages').then(m => ({ default: m.PrivacyPolicyPage })));
const RefundPolicyPage = lazy(() => import('./pages/public/LegalPages').then(m => ({ default: m.RefundPolicyPage })));
const TermsPage = lazy(() => import('./pages/public/LegalPages').then(m => ({ default: m.TermsPage })));
const PortfolioDetailPage = lazy(() => import('./pages/public/PortfolioPages').then(m => ({ default: m.PortfolioDetailPage })));
const PortfolioPage = lazy(() => import('./pages/public/PortfolioPages').then(m => ({ default: m.PortfolioPage })));
const PricingPage = lazy(() => import('./pages/public/PricingPage').then(m => ({ default: m.PricingPage })));
const ServiceDetailPage = lazy(() => import('./pages/public/ServicesPages').then(m => ({ default: m.ServiceDetailPage })));
const ServicesPage = lazy(() => import('./pages/public/ServicesPages').then(m => ({ default: m.ServicesPage })));
const UnsubscribePage = lazy(() => import('./pages/public/UnsubscribePage').then(m => ({ default: m.UnsubscribePage })));

function RouteLoading() {
  return <div className="container section"><LoadingState label="Opening page…" /></div>;
}

// Do not download or mount administrative modules until the server-validated session is staff.
function AdminGate() {
  const { user, loading } = useAuth();
  if (loading) return <RouteLoading />;
  if (!user?.is_staff) return <NotFoundPage />;
  return <Suspense fallback={<RouteLoading />}><AdminRoutes /></Suspense>;
}

// Staff/admin accounts use only the Admin Console; map any /portal path to its /admin equivalent.
function CustomerPortalGate() {
  const { user, loading } = useAuth();
  const location = useLocation();
  if (loading) return <RouteLoading />;
  if (!user) return <Navigate to="/login" state={{ from: location.pathname + location.search }} replace />;
  if (user.is_staff) {
    const sub = location.pathname.replace(/^\/portal\/?/, '');
    if (sub.startsWith('profile')) return <Navigate to="/admin/profile" replace />;
    if (sub.startsWith('avatar')) return <Navigate to="/admin/avatar" replace />;
    if (sub.startsWith('settings')) return <Navigate to={`/admin/account-settings${location.search}`} replace />;
    if (sub.startsWith('notifications')) return <Navigate to="/admin/notifications" replace />;
    if (sub.startsWith('support')) return <Navigate to="/admin/tickets" replace />;
    return <Navigate to="/admin" replace />;
  }
  return <Suspense fallback={<RouteLoading />}><PortalRoutes /></Suspense>;
}

export function App() {
  const { pathname, hash } = useLocation();
  useEffect(() => {
    if (hash) {
      const target = document.getElementById(hash.slice(1));
      if (target) { target.scrollIntoView({ behavior: 'smooth' }); return; }
    }
    window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
  }, [pathname, hash]);
  useEffect(() => {
    if (pathname.startsWith('/admin') || pathname.startsWith('/portal')) return;
    // Analytics is optional and does not belong on the critical rendering path.
    if (!import.meta.env.VITE_FIREBASE_API_KEY || !import.meta.env.VITE_FIREBASE_MEASUREMENT_ID) return;
    const timer = window.setTimeout(() => { void import('./lib/firebase').then(m => m.trackPageView(pathname)).catch(() => {}); }, 1200);
    return () => window.clearTimeout(timer);
  }, [pathname]);

  return (
    <Routes>
      <Route element={<PublicLayout />}>
        <Route path="/" element={<HomePage />} />
        <Route path="/about" element={<AboutPage />} />
        <Route path="/services" element={<ServicesPage />} />
        <Route path="/services/:slug" element={<ServiceDetailPage />} />
        <Route path="/portfolio" element={<PortfolioPage />} />
        <Route path="/portfolio/:slug" element={<PortfolioDetailPage />} />
        <Route path="/pricing" element={<PricingPage />} />
        <Route path="/blog" element={<BlogPage />} />
        <Route path="/blog/:slug" element={<BlogDetailPage />} />
        <Route path="/contact" element={<ContactPage />} />
        <Route path="/privacy-policy" element={<PrivacyPolicyPage />} />
        <Route path="/terms-and-conditions" element={<TermsPage />} />
        <Route path="/refund-policy" element={<RefundPolicyPage />} />
        <Route path="/login" element={<LoginPage />} />
        <Route path="/register" element={<RegisterPage />} />
        <Route path="/forgot-password" element={<ForgotPasswordPage />} />
        <Route path="/reset-password" element={<ResetPasswordPage />} />
        <Route path="/verify-email" element={<VerifyEmailPage />} />
        <Route path="/unsubscribe" element={<UnsubscribePage />} />
      </Route>

      <Route path="/admin/*" element={<AdminGate />} />
      <Route path="/portal/*" element={<CustomerPortalGate />} />
      <Route element={<PublicLayout />}>
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}
