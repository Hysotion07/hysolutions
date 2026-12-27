import React from 'react';
import { Route, Routes } from 'react-router-dom';
import { DashboardLayout, type NavGroup } from '../components/layout/DashboardLayout';
import { NotificationsView } from '../components/shared/NotificationsView';
import { ProtectedRoute } from '../components/ui/States';
import { SeoHead } from '../components/ui/SeoHead';
import { NotFoundPage } from '../components/ui/NotFoundPage';
import { AdminDashboardPage } from '../pages/admin/AdminDashboardPage';
import {
  AdminBlogsPage,
  AdminPackagesPage,
  AdminPortfolioPage,
  AdminServicesPage,
  AdminTestimonialsPage,
} from '../pages/admin/AdminCatalogPages';
import { AdminEnquiriesPage, AdminQuotationsPage } from '../pages/admin/AdminEnquiriesQuotations';
import { AdminEmailCampaignsPage } from '../pages/admin/AdminEmailCampaignsPage';
import { AdminInvoicesPage, AdminPaymentsPage, AdminRefundsPage } from '../pages/admin/AdminFinancePages';
import {
  AdminDocumentsPage,
  AdminProjectDetailPage,
  AdminProjectsPage,
  AdminTasksPage,
} from '../pages/admin/AdminProjectsPages';
import {
  AdminAuditLogsPage,
  AdminBusinessSettingsPage,
  AdminContentPage,
  AdminSeoPage,
} from '../pages/admin/AdminSettingsPages';
import { AdminSupportPage } from '../pages/admin/AdminSupportPage';
import { AdminHistoryPage } from '../pages/admin/AdminHistoryPage';
import { AdminRolesPage, AdminUsersPage } from '../pages/admin/AdminUsersRolesPage';
import { PortalAvatarPage, PortalSettingsPage } from '../pages/portal/AccountPages';
import { PortalProfilePage } from '../pages/portal/PortalPages';

const HISTORY_READ_PERMS = [
  'users:read',
  'audit:read',
  'enquiries:read',
  'quotations:read',
  'projects:read',
  'payments:read',
  'invoices:read',
  'tickets:read',
  'documents:read',
];

const ADMIN_NAV_GROUPS: NavGroup[] = [
  {
    label: 'Overview',
    items: [
      { to: '/admin', label: 'Analytics', icon: 'analytics', end: true, permission: 'dashboard:read' },
      { to: '/admin/history', label: 'Check History', icon: 'history', anyPermission: HISTORY_READ_PERMS },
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
  {
    label: 'My Account',
    items: [
      { to: '/admin/profile', label: 'My Profile', icon: 'person' },
      { to: '/admin/avatar', label: 'Create Avatar', icon: 'face' },
      { to: '/admin/account-settings', label: 'Account Settings', icon: 'settings' },
    ],
  },
];

export default function AdminRoutes() {
  return <>
    <SeoHead title="Private workspace" noIndex />
    <Routes>
      <Route element={<DashboardLayout title="Admin Console" groups={ADMIN_NAV_GROUPS} notificationsPath="/admin/notifications" />}>
        <Route index element={<ProtectedRoute requireStaff permission="dashboard:read"><AdminDashboardPage /></ProtectedRoute>} />
        <Route path="users" element={<ProtectedRoute requireStaff permission="users:read"><AdminUsersPage /></ProtectedRoute>} />
        <Route path="history" element={<ProtectedRoute requireStaff anyPermission={HISTORY_READ_PERMS}><AdminHistoryPage /></ProtectedRoute>} />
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
        <Route path="profile" element={<PortalProfilePage basePath="/admin" />} />
        <Route path="avatar" element={<PortalAvatarPage basePath="/admin" />} />
        <Route path="account-settings" element={<PortalSettingsPage basePath="/admin" />} />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  </>;
}
