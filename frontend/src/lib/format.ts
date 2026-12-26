export function formatCurrency(amount: number, currency = 'INR'): string {
  try {
    return new Intl.NumberFormat(currency.toUpperCase() === 'INR' ? 'en-IN' : 'en-US', {
      style: 'currency',
      currency: currency.toUpperCase(),
      maximumFractionDigits: 2,
    }).format(Number(amount || 0));
  } catch {
    return `${currency.toUpperCase()} ${Number(amount || 0).toFixed(2)}`;
  }
}

export function formatDate(value?: string | null): string {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  return d.toLocaleDateString('en-IN', { year: 'numeric', month: 'short', day: 'numeric' });
}

export function formatDateTime(value?: string | null): string {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  return d.toLocaleString('en-IN', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  let idx = 0;
  let val = bytes;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx += 1;
  }
  return `${val.toFixed(val < 10 && idx > 0 ? 1 : 0)} ${units[idx]}`;
}

export function humanizeStatus(status: string): string {
  return (status || '').replace(/_/g, ' ').replace(/\b\w/g, (m) => m.toUpperCase());
}

export function statusTone(status: string): 'primary' | 'secondary' | 'success' | 'warning' | 'error' | 'default' {
  const s = (status || '').toLowerCase();
  if (['paid', 'fully_paid', 'completed', 'done', 'approved', 'resolved', 'published', 'processed', 'active'].includes(s)) {
    return 'success';
  }
  if (['in_progress', 'sent', 'advance_paid', 'qualified', 'review', 'waiting_customer', 'issued', 'partially_paid'].includes(s)) {
    return 'primary';
  }
  if (['new', 'pending', 'open', 'planning', 'revision_requested', 'on_hold', 'draft', 'partially_refunded'].includes(s)) {
    return 'warning';
  }
  if (['failed', 'rejected', 'cancelled', 'void', 'refunded', 'urgent', 'expired', 'deleted'].includes(s)) {
    return 'error';
  }
  if (['superseded'].includes(s)) {
    return 'secondary';
  }
  return 'default';
}

export function hasPermission(permissions: string[] | undefined, required: string): boolean {
  if (!permissions) return false;
  if (permissions.includes('*')) return true;
  if (permissions.includes(required)) return true;
  if (required.endsWith(':read')) {
    const mod = required.split(':')[0];
    if (permissions.includes(`${mod}:write`)) return true;
  }
  return false;
}
