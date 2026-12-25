import type { ReactNode } from 'react';
import { getDefaultLedgerCoordinator } from '../data/coordination/ledgerCoordinator';
import { createDatabase } from '../data/database/schema';
import {
  DexieCategoryRepository,
  DexieDatabaseHealthRepository,
  DexieExpenseRepository,
  DexieFriendRepository,
  DexieSettlementRepository,
  DexieTripRepository,
} from '../data/repositories/dexieRepositories';
import { AppShell } from './AppShell';
import { ErrorBoundary } from './ErrorBoundary';

const defaultDb = createDatabase();
const defaultCoordinator = getDefaultLedgerCoordinator();
// Bind mounted restore generation on startup when available; writes always re-verify authoritatively.
void defaultCoordinator.initializeMountedGeneration().catch(() => {
  // Handled fail-closed on every coordinated write attempt.
});
const defaultHealthRepo = new DexieDatabaseHealthRepository(defaultDb, defaultCoordinator);
const defaultTripRepo = new DexieTripRepository(defaultDb, defaultCoordinator);
const defaultFriendRepo = new DexieFriendRepository(defaultDb, defaultCoordinator);
const defaultCategoryRepo = new DexieCategoryRepository(defaultDb);
const defaultExpenseRepo = new DexieExpenseRepository(defaultDb, defaultCoordinator);
const defaultSettlementRepo = new DexieSettlementRepository(defaultDb, defaultCoordinator);
const loadTripSettlements = (tripId: string) => defaultSettlementRepo.listByTrip(tripId, true);

export function App(): ReactNode {
  return (
    <ErrorBoundary>
      <AppShell
        loadHealthSnapshot={() => defaultHealthRepo.getHealthSnapshot()}
        tripRepository={defaultTripRepo}
        friendRepository={defaultFriendRepo}
        categoryRepository={defaultCategoryRepo}
        expenseRepository={defaultExpenseRepo}
        settlementRepository={defaultSettlementRepo}
        loadTripSettlements={loadTripSettlements}
      />
    </ErrorBoundary>
  );
}
