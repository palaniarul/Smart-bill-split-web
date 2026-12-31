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
  | { readonly kind: 'cash_pool'; readonly tripId: string }
  | { readonly kind: 'cash_pool_create'; readonly tripId: string }
  | { readonly kind: 'cash_pool_edit'; readonly tripId: string; readonly contributionId: string }
  | { readonly kind: 'friends' };

export type ExpensesSubView =
  | { readonly kind: 'list' }
  | { readonly kind: 'trip'; readonly tripId: string }
  | { readonly kind: 'expense_create'; readonly tripId: string }
  | { readonly kind: 'expense_detail'; readonly expenseId: string }
  | { readonly kind: 'expense_edit'; readonly expenseId: string };

export type BalancesSubView =
  | { readonly kind: 'list' }
  | { readonly kind: 'trip'; readonly tripId: string };

export type SettlementsSubView =
  | { readonly kind: 'list' }
  | { readonly kind: 'trip'; readonly tripId: string };

export type ReportsSubView =
  | { readonly kind: 'list' }
  | { readonly kind: 'trip'; readonly tripId: string };

export type ResolvedRoute =
  | {
      readonly kind: 'matched';
      readonly route: RouteDefinition;
      readonly subView?: TripsSubView;
      readonly expensesSubView?: ExpensesSubView;
      readonly balancesSubView?: BalancesSubView;
      readonly settlementsSubView?: SettlementsSubView;
      readonly reportsSubView?: ReportsSubView;
    }
  | { readonly kind: 'shared_trip'; readonly shareToken: string }
  | { readonly kind: 'not_found'; readonly rawHash: string };

function safeDecodeParam(value: string): string | null {
  try {
    const decoded = decodeURIComponent(value).trim();
    if (decoded.length === 0 || decoded.includes('/')) {
      return null;
    }
    return decoded;
  } catch {
    return null;
  }
}

export function resolveHashRoute(rawHash: string): ResolvedRoute {
  const normalized = rawHash.trim();
  const defaultRoute = APP_ROUTES[0];
  const expensesRoute = APP_ROUTES[1];
  const balancesRoute = APP_ROUTES[2];
  const settlementsRoute = APP_ROUTES[3];
  const reportsRoute = APP_ROUTES[4];

  if (normalized.startsWith('#/share/')) {
    const shareToken = safeDecodeParam(normalized.slice('#/share/'.length));
    if (shareToken) {
      return { kind: 'shared_trip', shareToken };
    }
    return { kind: 'not_found', rawHash: normalized };
  }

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
    const rest = normalized.slice('#/trips/'.length);
    const cashPoolSuffix = '/cash-pool';
    const cashPoolIdx = rest.indexOf(cashPoolSuffix);
    if (cashPoolIdx > 0) {
      const tripId = safeDecodeParam(rest.slice(0, cashPoolIdx));
      const afterCashPool = rest.slice(cashPoolIdx + cashPoolSuffix.length);
      if (tripId) {
        if (afterCashPool === '') {
          return {
            kind: 'matched',
            route: defaultRoute,
            subView: { kind: 'cash_pool', tripId },
          };
        }
        if (afterCashPool === '/new') {
          return {
            kind: 'matched',
            route: defaultRoute,
            subView: { kind: 'cash_pool_create', tripId },
          };
        }
        if (afterCashPool.startsWith('/') && afterCashPool.endsWith('/edit')) {
          const contributionId = safeDecodeParam(afterCashPool.slice(1, -'/edit'.length));
          if (contributionId) {
            return {
              kind: 'matched',
              route: defaultRoute,
              subView: { kind: 'cash_pool_edit', tripId, contributionId },
            };
          }
        }
        return { kind: 'not_found', rawHash: normalized };
      }
      return { kind: 'not_found', rawHash: normalized };
    }
    const tripId = safeDecodeParam(rest);
    if (tripId) {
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
    const rest = normalized.slice('#/expenses/trip/'.length);
    if (rest.endsWith('/new')) {
      const tripId = safeDecodeParam(rest.slice(0, -'/new'.length));
      if (tripId) {
        return {
          kind: 'matched',
          route: expensesRoute,
          expensesSubView: { kind: 'expense_create', tripId },
        };
      }
    }
    const tripId = safeDecodeParam(rest);
    if (tripId) {
      return {
        kind: 'matched',
        route: expensesRoute,
        expensesSubView: { kind: 'trip', tripId },
      };
    }
  }

  if (normalized.startsWith('#/expenses/') && expensesRoute) {
    const rest = normalized.slice('#/expenses/'.length);
    if (rest.endsWith('/edit')) {
      const expenseId = safeDecodeParam(rest.slice(0, -'/edit'.length));
      if (expenseId) {
        return {
          kind: 'matched',
          route: expensesRoute,
          expensesSubView: { kind: 'expense_edit', expenseId },
        };
      }
    }
    const expenseId = safeDecodeParam(rest);
    if (expenseId) {
      return {
        kind: 'matched',
        route: expensesRoute,
        expensesSubView: { kind: 'expense_detail', expenseId },
      };
    }
  }

  if (normalized === '#/balances' && balancesRoute) {
    return { kind: 'matched', route: balancesRoute, balancesSubView: { kind: 'list' } };
  }

  if (normalized.startsWith('#/balances/trip/') && balancesRoute) {
    const tripId = safeDecodeParam(normalized.slice('#/balances/trip/'.length));
    if (tripId) {
      return {
        kind: 'matched',
        route: balancesRoute,
        balancesSubView: { kind: 'trip', tripId },
      };
    }
  }

  if (normalized === '#/settlements' && settlementsRoute) {
    return { kind: 'matched', route: settlementsRoute, settlementsSubView: { kind: 'list' } };
  }

  if (normalized.startsWith('#/settlements/trip/') && settlementsRoute) {
    const tripId = safeDecodeParam(normalized.slice('#/settlements/trip/'.length));
    if (tripId) {
      return {
        kind: 'matched',
        route: settlementsRoute,
        settlementsSubView: { kind: 'trip', tripId },
      };
    }
  }

  if (normalized === '#/reports' && reportsRoute) {
    return { kind: 'matched', route: reportsRoute, reportsSubView: { kind: 'list' } };
  }

  if (normalized.startsWith('#/reports/trip/') && reportsRoute) {
    const tripId = safeDecodeParam(normalized.slice('#/reports/trip/'.length));
    if (tripId) {
      return {
        kind: 'matched',
        route: reportsRoute,
        reportsSubView: { kind: 'trip', tripId },
      };
    }
  }

  const matched = APP_ROUTES.find((route) => route.hash === normalized);
  if (matched) {
    return { kind: 'matched', route: matched };
  }
  return { kind: 'not_found', rawHash: normalized };
}
