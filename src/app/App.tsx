import type { ReactNode } from 'react';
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
const defaultHealthRepo = new DexieDatabaseHealthRepository(defaultDb);
const defaultTripRepo = new DexieTripRepository(defaultDb);
const defaultFriendRepo = new DexieFriendRepository(defaultDb);
const defaultCategoryRepo = new DexieCategoryRepository(defaultDb);
const defaultExpenseRepo = new DexieExpenseRepository(defaultDb);
const defaultSettlementRepo = new DexieSettlementRepository(defaultDb);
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
