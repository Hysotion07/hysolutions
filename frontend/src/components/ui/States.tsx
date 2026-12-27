import React from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { humanizeStatus, statusTone } from '../../lib/format';
import type { PaginationMeta } from '../../types';
import { Icon } from './Icon';

export function StatusChip({ status }: { status: string }) {
  const tone = statusTone(status);
  return <span className={`chip ${tone !== 'default' ? `chip-${tone}` : ''}`}>{humanizeStatus(status)}</span>;
}

export function LoadingState({ label = 'Loading data...' }: { label?: string }) {
  return (
    <div className="state-panel" role="status" aria-live="polite">
      <div className="skeleton" style={{ height: 18, width: '36%', margin: '0 auto 12px', borderRadius: 999 }} />
      <div className="skeleton" style={{ height: 13, width: '58%', margin: '0 auto 10px', borderRadius: 999 }} />
      <div className="skeleton" style={{ height: 13, width: '44%', margin: '0 auto', borderRadius: 999 }} />
      <p className="text-sm text-muted mt-4 mb-0">{label}</p>
    </div>
  );
}

export function EmptyState({
  icon = 'inbox',
  title,
  description,
  action,
}: {
  icon?: string;
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="state-panel">
      <div className="state-icon-halo">
        <Icon name={icon} size={30} />
      </div>
      <h3 style={{ fontSize: '1.15rem' }}>{title}</h3>
      <p className="text-sm" style={{ maxWidth: 460, margin: '0 auto 16px' }}>
        {description}
      </p>
      {action}
    </div>
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="state-panel" role="alert">
      <div className="state-icon-halo error">
        <Icon name="error_outline" size={30} />
      </div>
      <h3 style={{ fontSize: '1.1rem' }}>Something went wrong</h3>
      <p className="text-sm">{message}</p>
      {onRetry && (
        <button type="button" className="btn btn-tonal btn-sm" onClick={onRetry}>
          <Icon name="refresh" size={18} />
          Try again
        </button>
      )}
    </div>
  );
}

export function PaginationBar({
  meta,
  onPageChange,
}: {
  meta?: PaginationMeta | null;
  onPageChange: (page: number) => void;
}) {
  if (!meta || meta.total_pages <= 1) return null;
  return (
    <div className="flex items-center justify-between wrap gap-3 mt-4">
      <span className="text-sm text-muted">
        Page {meta.page} of {meta.total_pages} ({meta.total} total)
      </span>
      <div className="flex gap-2">
        <button
          type="button"
          className="btn btn-outlined btn-sm"
          disabled={meta.page <= 1}
          onClick={() => onPageChange(meta.page - 1)}
        >
          Previous
        </button>
        <button
          type="button"
          className="btn btn-outlined btn-sm"
          disabled={meta.page >= meta.total_pages}
          onClick={() => onPageChange(meta.page + 1)}
        >
          Next
        </button>
      </div>
    </div>
  );
}

export function ProtectedRoute({
  children,
  requireStaff = false,
  permission,
  anyPermission,
}: {
  children: React.ReactNode;
  requireStaff?: boolean;
  permission?: string;
  anyPermission?: string[];
}) {
  const { user, loading, can } = useAuth();
  const location = useLocation();

  if (loading) {
    return (
      <div className="container section">
        <LoadingState label="Verifying your session..." />
      </div>
    );
  }
  if (!user) {
    return <Navigate to="/login" state={{ from: location.pathname }} replace />;
  }
  if (requireStaff && !user.is_staff) {
    return <Navigate to="/portal" replace />;
  }
  if (permission && !can(permission)) {
    return (
      <div className="app-content">
        <EmptyState
          icon="lock"
          title="Permission Required"
          description={`Your role (${humanizeStatus(user.role)}) does not have access to this module (${permission}).`}
        />
      </div>
    );
  }
  if (anyPermission && anyPermission.length > 0 && !anyPermission.some((p) => can(p))) {
    return (
      <div className="app-content">
        <EmptyState
          icon="lock"
          title="Permission Required"
          description={`Your role (${humanizeStatus(user.role)}) does not have access to this module.`}
        />
      </div>
    );
  }
  return <>{children}</>;
}
