import React, { useEffect } from 'react';
import { Link, Route, Routes, useLocation } from 'react-router-dom';
import { trackPageView } from './lib/firebase';
import { DashboardLayout, type NavGroup } from './components/layout/DashboardLayout';
import { PublicLayout } from './components/layout/PublicLayout';
import { NotificationsView } from './components/shared/NotificationsView';
import { ProtectedRoute } from './components/ui/States';
import { ForgotPasswordPage, LoginPage, RegisterPage, ResetPasswordPage, VerifyEmailPage } from './pages/auth/AuthPages';
import { AdminDashboardPage } from './pages/admin/AdminDashboardPage';
import {
  AdminBlogsPage,
  AdminPackagesPage,
  AdminPortfolioPage,
  AdminServicesPage,
  AdminTestimonialsPage,
} from './pages/admin/AdminCatalogPages';
import { AdminEnquiriesPage, AdminQuotationsPage } from './pages/admin/AdminEnquiriesQuotations';
import { AdminEmailCampaignsPage } from './pages/admin/AdminEmailCampaignsPage';
import { AdminInvoicesPage, AdminPaymentsPage, AdminRefundsPage } from './pages/admin/AdminFinancePages';
import {
  AdminDocumentsPage,
  AdminProjectDetailPage,
  AdminProjectsPage,
  AdminTasksPage,
} from './pages/admin/AdminProjectsPages';
import {
  AdminAuditLogsPage,
  AdminBusinessSettingsPage,
  AdminContentPage,
  AdminSeoPage,
} from './pages/admin/AdminSettingsPages';
import { AdminSupportPage } from './pages/admin/AdminSupportPage';
import { AdminRolesPage, AdminUsersPage } from './pages/admin/AdminUsersRolesPage';
import {
  PortalInvoicesPage,
  PortalPaymentsPage,
  PortalQuotationsPage,
  PortalSupportPage,
} from './pages/portal/PortalFinanceSupportPages';
import { PortalAvatarPage, PortalSettingsPage } from './pages/portal/AccountPages';
import {
  PortalDashboardPage,
  PortalDocumentsPage,
  PortalProfilePage,
  PortalProjectDetailPage,
  PortalProjectsPage,
} from './pages/portal/PortalPages';
import { AboutPage } from './pages/public/AboutPage';
import { BlogDetailPage, BlogPage } from './pages/public/BlogPages';
import { ContactPage } from './pages/public/ContactPage';
import { HomePage } from './pages/public/HomePage';
import { PrivacyPolicyPage, RefundPolicyPage, TermsPage } from './pages/public/LegalPages';
import { PortfolioDetailPage, PortfolioPage } from './pages/public/PortfolioPages';
import { PricingPage } from './pages/public/PricingPage';
import { ServiceDetailPage, ServicesPage } from './pages/public/ServicesPages';
import { UnsubscribePage } from './pages/public/UnsubscribePage';

const ADMIN_NAV_GROUPS: NavGroup[] = [
  {
    label: 'Overview',
    items: [
      { to: '/admin', label: 'Analytics', icon: 'analytics', end: true, permission: 'dashboard:read' },
      { to: '/admin/notifications', label: 'Notifications', icon: 'notifications' },
    ],
  },
  {
    label: 'Sales & Delivery',
    items: [
      { to: '/admin/enquiries', label: 'Enquiries', icon: 'forum', permission: 'enquiries:read' },
      { to: '/admin/quotations', label: 'Quotations', icon: 'request_quote', permission: 'quotations:read' },
      { to: '/admin/projects', label: 'Projects', icon: 'workspaces', permission: 'projects:read' },
      { to: '/admin/tasks', label: 'Tasks', icon: 'task_alt', permission: 'projects:read' },
      { to: '/admin/documents', label: 'Documents', icon: 'folder', permission: 'documents:read' },
      { to: '/admin/tickets', label: 'Support Tickets', icon: 'support_agent', permission: 'tickets:read' },
    ],
  },
  {
    label: 'Finance',
    items: [
      { to: '/admin/payments', label: 'Payments', icon: 'payments', permission: 'payments:read' },
      { to: '/admin/invoices', label: 'Invoices', icon: 'receipt_long', permission: 'invoices:read' },
      { to: '/admin/refunds', label: 'Refunds', icon: 'currency_exchange', permission: 'payments:read' },
    ],
  },
  {
    label: 'Website & Content',
    items: [
      { to: '/admin/services', label: 'Services', icon: 'apps', permission: 'services:write' },
      { to: '/admin/packages', label: 'Pricing & Packages', icon: 'sell', permission: 'packages:write' },
      { to: '/admin/portfolio', label: 'Portfolio', icon: 'work', permission: 'portfolio:write' },
      { to: '/admin/blog', label: 'Blog', icon: 'article', permission: 'blogs:write' },
      { to: '/admin/testimonials', label: 'Testimonials', icon: 'reviews', permission: 'testimonials:write' },
      { to: '/admin/content', label: 'Site Content', icon: 'web', permission: 'content:write' },
      { to: '/admin/seo', label: 'SEO Settings', icon: 'search_insights', permission: 'seo:write' },
    ],
  },
  {
    label: 'Administration',
    items: [
      { to: '/admin/users', label: 'Users & Staff', icon: 'group', permission: 'users:read' },
      { to: '/admin/roles', label: 'Roles & Permissions', icon: 'admin_panel_settings', permission: 'roles:read' },
      { to: '/admin/settings', label: 'Business Settings', icon: 'settings', permission: 'settings:write' },
      { to: '/admin/audit-logs', label: 'Audit Logs', icon: 'history', permission: 'audit:read' },
    ],
  },
  {
    label: 'Marketing & Email',
    items: [
      { to: '/admin/email-campaigns', label: 'Email Campaigns', icon: 'mail', permission: 'emails:read' },
    ],
  },
];

const PORTAL_NAV_GROUPS: NavGroup[] = [
  {
    label: 'Workspace',
    items: [
      { to: '/portal', label: 'Overview', icon: 'dashboard', end: true },
      { to: '/portal/projects', label: 'Projects', icon: 'workspaces' },
      { to: '/portal/documents', label: 'Documents', icon: 'folder' },
    ],
  },
  {
    label: 'Billing',
    items: [
      { to: '/portal/quotations', label: 'Quotations', icon: 'request_quote' },
      { to: '/portal/payments', label: 'Payments', icon: 'payments' },
      { to: '/portal/invoices', label: 'Invoices', icon: 'receipt_long' },
    ],
  },
  {
    label: 'Account',
    items: [
      { to: '/portal/support', label: 'Support Tickets', icon: 'support_agent' },
      { to: '/portal/notifications', label: 'Notifications', icon: 'notifications' },
      { to: '/portal/profile', label: 'My Profile', icon: 'person' },
      { to: '/portal/avatar', label: 'Create Avatar', icon: 'face' },
      { to: '/portal/settings', label: 'Account Settings', icon: 'settings' },
    ],
  },
];

function NotFoundPage() {
  return (
    <div className="container section" style={{ textAlign: 'center' }}>
      <div className="eyebrow">404</div>
      <h1>Page not found</h1>
      <p>The page you requested does not exist or has been moved.</p>
      <Link to="/" className="btn btn-filled">Return Home</Link>
    </div>
  );
}

export function App() {
  const { pathname, hash } = useLocation();

  useEffect(() => {
    if (hash) {
      const target = document.getElementById(hash.slice(1));
      if (target) {
        target.scrollIntoView({ behavior: 'smooth' });
        return;
      }
    }
    window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
  }, [pathname, hash]);

  useEffect(() => {
    if (!pathname.startsWith('/admin') && !pathname.startsWith('/portal')) {
      trackPageView(pathname);
    }
  }, [pathname]);

  return (
    <Routes>
      {/* Public Website & Auth */}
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

      {/* Admin Dashboard */}
      <Route
        path="/admin"
        element={
          <ProtectedRoute requireStaff>
            <DashboardLayout title="Admin Console" groups={ADMIN_NAV_GROUPS} notificationsPath="/admin/notifications" />
          </ProtectedRoute>
        }
      >
        <Route index element={<ProtectedRoute requireStaff permission="dashboard:read"><AdminDashboardPage /></ProtectedRoute>} />
        <Route path="users" element={<ProtectedRoute requireStaff permission="users:read"><AdminUsersPage /></ProtectedRoute>} />
        <Route path="roles" element={<ProtectedRoute requireStaff permission="roles:read"><AdminRolesPage /></ProtectedRoute>} />
        <Route path="services" element={<ProtectedRoute requireStaff permission="services:write"><AdminServicesPage /></ProtectedRoute>} />
        <Route path="packages" element={<ProtectedRoute requireStaff permission="packages:write"><AdminPackagesPage /></ProtectedRoute>} />
        <Route path="portfolio" element={<ProtectedRoute requireStaff permission="portfolio:write"><AdminPortfolioPage /></ProtectedRoute>} />
        <Route path="blog" element={<ProtectedRoute requireStaff permission="blogs:write"><AdminBlogsPage /></ProtectedRoute>} />
        <Route path="testimonials" element={<ProtectedRoute requireStaff permission="testimonials:write"><AdminTestimonialsPage /></ProtectedRoute>} />
        <Route path="enquiries" element={<ProtectedRoute requireStaff permission="enquiries:read"><AdminEnquiriesPage /></ProtectedRoute>} />
        <Route path="quotations" element={<ProtectedRoute requireStaff permission="quotations:read"><AdminQuotationsPage /></ProtectedRoute>} />
        <Route path="projects" element={<ProtectedRoute requireStaff permission="projects:read"><AdminProjectsPage /></ProtectedRoute>} />
        <Route path="projects/:projectId" element={<ProtectedRoute requireStaff permission="projects:read"><AdminProjectDetailPage /></ProtectedRoute>} />
        <Route path="tasks" element={<ProtectedRoute requireStaff permission="projects:read"><AdminTasksPage /></ProtectedRoute>} />
        <Route path="documents" element={<ProtectedRoute requireStaff permission="documents:read"><AdminDocumentsPage /></ProtectedRoute>} />
        <Route path="payments" element={<ProtectedRoute requireStaff permission="payments:read"><AdminPaymentsPage /></ProtectedRoute>} />
        <Route path="invoices" element={<ProtectedRoute requireStaff permission="invoices:read"><AdminInvoicesPage /></ProtectedRoute>} />
        <Route path="refunds" element={<ProtectedRoute requireStaff permission="payments:read"><AdminRefundsPage /></ProtectedRoute>} />
        <Route path="tickets" element={<ProtectedRoute requireStaff permission="tickets:read"><AdminSupportPage /></ProtectedRoute>} />
        <Route path="email-campaigns" element={<ProtectedRoute requireStaff permission="emails:read"><AdminEmailCampaignsPage /></ProtectedRoute>} />
        <Route path="notifications" element={<NotificationsView allowBroadcast />} />
        <Route path="content" element={<ProtectedRoute requireStaff permission="content:write"><AdminContentPage /></ProtectedRoute>} />
        <Route path="seo" element={<ProtectedRoute requireStaff permission="seo:write"><AdminSeoPage /></ProtectedRoute>} />
        <Route path="settings" element={<ProtectedRoute requireStaff permission="settings:write"><AdminBusinessSettingsPage /></ProtectedRoute>} />
        <Route path="audit-logs" element={<ProtectedRoute requireStaff permission="audit:read"><AdminAuditLogsPage /></ProtectedRoute>} />
      </Route>

      {/* Customer Portal */}
      <Route
        path="/portal"
        element={
          <ProtectedRoute>
            <DashboardLayout title="Customer Portal" groups={PORTAL_NAV_GROUPS} notificationsPath="/portal/notifications" />
          </ProtectedRoute>
        }
      >
        <Route index element={<PortalDashboardPage />} />
        <Route path="projects" element={<PortalProjectsPage />} />
        <Route path="projects/:projectId" element={<PortalProjectDetailPage />} />
        <Route path="documents" element={<PortalDocumentsPage />} />
        <Route path="quotations" element={<PortalQuotationsPage />} />
        <Route path="payments" element={<PortalPaymentsPage />} />
        <Route path="invoices" element={<PortalInvoicesPage />} />
        <Route path="support" element={<PortalSupportPage />} />
        <Route path="notifications" element={<NotificationsView />} />
        <Route path="profile" element={<PortalProfilePage />} />
        <Route path="avatar" element={<PortalAvatarPage />} />
        <Route path="settings" element={<PortalSettingsPage />} />
      </Route>

      <Route element={<PublicLayout />}>
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}
