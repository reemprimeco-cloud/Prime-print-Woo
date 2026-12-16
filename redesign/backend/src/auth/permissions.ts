/** Mirrors the admin preview: an employee can see orders and move them forward; the owner can do everything. Enforced here, on the server. */
export type Role = 'owner' | 'employee';
export type Perm = 'orders.update' | 'orders.cancel' | 'orders.override' | 'payments.update' | 'products.edit' | 'customers' | 'offers' | 'reports' | 'revenue' | 'settings';
const PERMS: Record<Role, Perm[]> = {
  owner: ['orders.update', 'orders.cancel', 'orders.override', 'payments.update', 'products.edit', 'customers', 'offers', 'reports', 'revenue', 'settings'],
  employee: ['orders.update'],
};
export const can = (role: Role, perm: Perm) => PERMS[role].includes(perm);
