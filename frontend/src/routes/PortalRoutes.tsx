import React from 'react';
import { Route, Routes } from 'react-router-dom';
import { DashboardLayout, type NavGroup } from '../components/layout/DashboardLayout';
import { NotificationsView } from '../components/shared/NotificationsView';
import { ProtectedRoute } from '../components/ui/States';
import { SeoHead } from '../components/ui/SeoHead';
import { NotFoundPage } from '../components/ui/NotFoundPage';
import {
  PortalInvoicesPage,
  PortalPaymentsPage,
  PortalQuotationsPage,
  PortalSupportPage,
} from '../pages/portal/PortalFinanceSupportPages';
import { PortalAvatarPage, PortalSettingsPage } from '../pages/portal/AccountPages';
import {
  PortalDashboardPage,
  PortalDocumentsPage,
  PortalProfilePage,
  PortalProjectDetailPage,
  PortalProjectsPage,
} from '../pages/portal/PortalPages';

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

export default function PortalRoutes() {
  return <>
    <SeoHead title="Private workspace" noIndex />
    <Routes>
      <Route element={<DashboardLayout title="Customer Portal" groups={PORTAL_NAV_GROUPS} notificationsPath="/portal/notifications" />}>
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
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  </>;
}
