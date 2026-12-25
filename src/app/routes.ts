export type RouteKey = 'trips' | 'expenses' | 'balances' | 'settlements' | 'reports' | 'backup';

export interface RouteDefinition {
  readonly key: RouteKey;
  readonly hash: `#/${RouteKey}`;
  readonly label: string;
  readonly shortLabel: string;
  readonly milestone: string;
  readonly description: string;
}

export const APP_ROUTES: readonly RouteDefinition[] = [
  {
    key: 'trips',
    hash: '#/trips',
    label: 'Trips & Friends',
    shortLabel: 'Trips',
    milestone: 'M2',
    description:
      'Create independent trips with per-trip currency settings and manage shared friends without accounts.',
  },
  {
    key: 'expenses',
    hash: '#/expenses',
    label: 'Expenses',
    shortLabel: 'Expenses',
    milestone: 'M3',
    description:
      'Record expenses fast with independent payer, participants, local historical dates, and equal or custom splits.',
  },
  {
    key: 'balances',
    hash: '#/balances',
    label: 'Balances',
    shortLabel: 'Balances',
    milestone: 'M4',
    description: 'Ledger-derived net balances in integer minor units summing to zero.',
  },
  {
    key: 'settlements',
    hash: '#/settlements',
    label: 'Settlements',
    shortLabel: 'Settle',
    milestone: 'M5',
    description:
      'Record explicit payments between friends. Opening UPI links never auto-confirms a payment.',
  },
  {
    key: 'reports',
    hash: '#/reports',
    label: 'Reports & Charts',
    shortLabel: 'Reports',
    milestone: 'M5',
    description: 'Category and friend spending summaries derived strictly from the ledger.',
  },
  {
    key: 'backup',
    hash: '#/backup',
    label: 'Backup & Restore',
    shortLabel: 'Backup',
    milestone: 'M6',
    description:
      'Versioned JSON export, preview, validation, and atomic restore between Web and Android.',
  },
] as const;

export type TripsSubView =
  | { readonly kind: 'trips' }
  | { readonly kind: 'trip_detail'; readonly tripId: string }
  | { readonly kind: 'friends' };

export type ExpensesSubView =
  | { readonly kind: 'list' }
  | { readonly kind: 'trip'; readonly tripId: string }
  | { readonly kind: 'expense_detail'; readonly expenseId: string };

export type ResolvedRoute =
  | {
      readonly kind: 'matched';
      readonly route: RouteDefinition;
      readonly subView?: TripsSubView;
      readonly expensesSubView?: ExpensesSubView;
    }
  | { readonly kind: 'not_found'; readonly rawHash: string };

export function resolveHashRoute(rawHash: string): ResolvedRoute {
  const normalized = rawHash.trim();
  const defaultRoute = APP_ROUTES[0];
  const expensesRoute = APP_ROUTES[1];

  if (normalized === '' || normalized === '#' || normalized === '#/') {
    if (defaultRoute) {
      return { kind: 'matched', route: defaultRoute, subView: { kind: 'trips' } };
    }
  }

  if (normalized === '#/trips' && defaultRoute) {
    return { kind: 'matched', route: defaultRoute, subView: { kind: 'trips' } };
  }

  if (normalized === '#/friends' && defaultRoute) {
    return { kind: 'matched', route: defaultRoute, subView: { kind: 'friends' } };
  }

  if (normalized.startsWith('#/trips/') && defaultRoute) {
    const tripId = decodeURIComponent(normalized.slice('#/trips/'.length)).trim();
    if (tripId.length > 0 && !tripId.includes('/')) {
      return {
        kind: 'matched',
        route: defaultRoute,
        subView: { kind: 'trip_detail', tripId },
      };
    }
  }

  if (normalized === '#/expenses' && expensesRoute) {
    return { kind: 'matched', route: expensesRoute, expensesSubView: { kind: 'list' } };
  }

  if (normalized.startsWith('#/expenses/trip/') && expensesRoute) {
    const tripId = decodeURIComponent(normalized.slice('#/expenses/trip/'.length)).trim();
    if (tripId.length > 0 && !tripId.includes('/')) {
      return {
        kind: 'matched',
        route: expensesRoute,
        expensesSubView: { kind: 'trip', tripId },
      };
    }
  }

  if (normalized.startsWith('#/expenses/') && expensesRoute) {
    const expenseId = decodeURIComponent(normalized.slice('#/expenses/'.length)).trim();
    if (expenseId.length > 0 && !expenseId.includes('/')) {
      return {
        kind: 'matched',
        route: expensesRoute,
        expensesSubView: { kind: 'expense_detail', expenseId },
      };
    }
  }

  const matched = APP_ROUTES.find((route) => route.hash === normalized);
  if (matched) {
    return { kind: 'matched', route: matched };
  }
  return { kind: 'not_found', rawHash: normalized };
}
