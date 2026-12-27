import { apiRequest } from './api';
import type { HistorySubject, User } from '../types';

export interface CustomerOption {
  id: string;
  full_name: string;
  email: string;
}

function normalizeOption(item: {
  id?: string | null;
  full_name?: string | null;
  email?: string | null;
}): CustomerOption | null {
  const id = String(item.id || '').trim();
  if (!id) return null;
  return {
    id,
    full_name: String(item.full_name || '').trim(),
    email: String(item.email || '').trim(),
  };
}

export function formatCustomerLabel(c: CustomerOption): string {
  if (c.full_name && c.email) return `${c.full_name} (${c.email})`;
  return c.full_name || c.email || c.id;
}

export function mergeCustomerOptions(
  existing: CustomerOption[],
  rows: Array<{
    customer_id?: string | null;
    customer_name?: string | null;
    customer_email?: string | null;
    name?: string | null;
    email?: string | null;
  }> = []
): CustomerOption[] {
  const byId = new Map<string, CustomerOption>();
  for (const c of existing) {
    const norm = normalizeOption(c);
    if (norm) byId.set(norm.id, norm);
  }
  for (const r of rows) {
    const id = String(r.customer_id || '').trim();
    if (!id || byId.has(id)) continue;
    const norm = normalizeOption({
      id,
      full_name: r.customer_name || r.name || '',
      email: r.customer_email || r.email || '',
    });
    if (norm) byId.set(norm.id, norm);
  }
  return Array.from(byId.values()).sort((a, b) =>
    (a.full_name || a.email || a.id).localeCompare(b.full_name || b.email || b.id)
  );
}

/**
 * Loads customer choices reliably for both filter dropdowns and create modals:
 * 1) Staff with `users:read` hit `/api/v1/users?type=customers&page_size=100` first (lists every registered customer).
 * 2) Falls back to `/api/v1/history/subjects?type=customers&limit=100` for roles without `users:read`
 *    (e.g. finance_admin, support_staff) or if the primary request fails/returns empty.
 */
export async function fetchCustomerOptions(canReadUsers: boolean): Promise<CustomerOption[]> {
  if (canReadUsers) {
    try {
      const res = await apiRequest<{ items: User[] }>('/api/v1/users?type=customers&page_size=100');
      const items = (res.items || [])
        .map((u) => normalizeOption({ id: u.id, full_name: u.full_name, email: u.email }))
        .filter((x): x is CustomerOption => x !== null);
      if (items.length > 0) {
        return items.sort((a, b) => (a.full_name || a.email).localeCompare(b.full_name || b.email));
      }
    } catch {
      // Fall through to module-scoped customer list
    }
  }
  try {
    const res = await apiRequest<{ items: HistorySubject[] }>('/api/v1/history/subjects?type=customers&limit=100');
    return (res.items || [])
      .map((s) => normalizeOption({ id: s.id, full_name: s.full_name, email: s.email }))
      .filter((x): x is CustomerOption => x !== null)
      .sort((a, b) => (a.full_name || a.email).localeCompare(b.full_name || b.email));
  } catch {
    return [];
  }
}
