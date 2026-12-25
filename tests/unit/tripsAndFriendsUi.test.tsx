import Dexie from 'dexie';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { AppShell } from '../../src/app/AppShell';
import { createLedgerCoordinator } from '../../src/data/coordination/ledgerCoordinator';
import { createRecoveryDatabase } from '../../src/data/database/recoverySchema';
import { createDatabase } from '../../src/data/database/schema';
import {
  DexieDatabaseHealthRepository,
  DexieFriendRepository,
  DexieTripRepository,
} from '../../src/data/repositories/dexieRepositories';

const createdDbs: Array<{ name: string; close: () => void }> = [];

function createIsolatedHarness() {
  const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const dbName = `ssb-ui-test-${suffix}`;
  const recDbName = `ssb-ui-rec-${suffix}`;
  const db = createDatabase(dbName);
  const recDb = createRecoveryDatabase(recDbName);
  createdDbs.push(db, recDb);
  const coordinator = createLedgerCoordinator({ recoveryDb: recDb });
  const healthRepo = new DexieDatabaseHealthRepository(db, coordinator);
  const tripRepo = new DexieTripRepository(db, coordinator);
  const friendRepo = new DexieFriendRepository(db, coordinator);
  return { db, recDb, coordinator, healthRepo, tripRepo, friendRepo };
}

function setupHarness(initialHash = '#/trips') {
  const { db, recDb, coordinator, healthRepo, tripRepo, friendRepo } = createIsolatedHarness();

  const view = render(
    <AppShell
      loadHealthSnapshot={() => healthRepo.getHealthSnapshot()}
      tripRepository={tripRepo}
      friendRepository={friendRepo}
      initialHash={initialHash}
    />,
  );

  return { db, recDb, coordinator, tripRepo, friendRepo, ...view };
}

afterEach(async () => {
  window.location.hash = '';
  while (createdDbs.length > 0) {
    const handle = createdDbs.pop();
    if (handle) {
      const name = handle.name;
      handle.close();
      await Dexie.delete(name);
    }
  }
});

describe('M2 Trips & Friends UI workflows', () => {
  it('shows empty states and validates trip form (required name, date range, currency)', async () => {
    const { db } = setupHarness('#/trips');

    expect(await screen.findByText(/no trips yet/i)).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: /new trip/i }));

    // Submit empty name
    fireEvent.click(screen.getByRole('button', { name: /^create trip$/i }));
    expect(await screen.findByText(/trip name is required/i)).toBeVisible();

    // Fill name + invalid date range + invalid currency
    fireEvent.change(screen.getByLabelText(/trip name/i), { target: { value: 'Ooty Escape' } });
    fireEvent.change(screen.getByLabelText(/start date/i), { target: { value: '2026-12-15' } });
    fireEvent.change(screen.getByLabelText(/end date/i), { target: { value: '2026-12-10' } });
    fireEvent.change(screen.getByLabelText(/currency code/i), { target: { value: 'IN' } });
    fireEvent.click(screen.getByRole('button', { name: /^create trip$/i }));

    expect(await screen.findByText(/cannot be earlier/i)).toBeVisible();
    expect(screen.getByText(/valid 3-letter iso 4217/i)).toBeVisible();

    db.close();
  });

  it('creates and edits a trip with custom currency', async () => {
    const { db } = setupHarness('#/trips');

    await screen.findByText(/no trips yet/i);
    fireEvent.click(screen.getByRole('button', { name: /new trip/i }));

    fireEvent.change(screen.getByLabelText(/trip name/i), { target: { value: 'Kyoto Autumn' } });
    fireEvent.change(screen.getByLabelText(/description/i), {
      target: { value: 'Temples & rail' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'JPY' }));
    fireEvent.click(screen.getByRole('button', { name: /^create trip$/i }));

    expect(await screen.findByText('Kyoto Autumn')).toBeVisible();
    expect(screen.getByText(/JPY · 0 dec/i)).toBeVisible();

    // Open trip detail and edit
    fireEvent.click(screen.getByText('Kyoto Autumn'));
    expect(await screen.findByRole('button', { name: /edit trip/i })).toBeVisible();

    fireEvent.click(screen.getByRole('button', { name: /edit trip/i }));
    fireEvent.change(screen.getByLabelText(/trip name/i), { target: { value: 'Kyoto & Osaka' } });
    fireEvent.click(screen.getByRole('button', { name: /save changes/i }));

    expect(await screen.findByRole('heading', { name: 'Kyoto & Osaka' })).toBeVisible();
    expect(screen.getByText(/JPY · 0 decimals/i)).toBeVisible();

    db.close();
  });

  it('creates friends with duplicate warning, privacy notice, and archive/restore confirmations', async () => {
    const { db } = setupHarness('#/friends');

    expect(await screen.findByText(/no active friends yet/i)).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: /add friend/i }));

    expect(screen.getByText(/never enter a upi pin/i)).toBeVisible();

    // Reject credential-like input
    fireEvent.change(screen.getByLabelText(/display name/i), { target: { value: 'Arjun' } });
    fireEvent.change(screen.getByLabelText(/payment handle/i), {
      target: { value: 'UPI PIN 1234' },
    });
    fireEvent.click(screen.getByRole('button', { name: /save friend/i }));
    expect(await screen.findByText(/do not enter pins/i)).toBeVisible();

    // Save valid friend
    fireEvent.change(screen.getByLabelText(/payment handle/i), {
      target: { value: 'arjun1@upi' },
    });
    fireEvent.click(screen.getByRole('button', { name: /save friend/i }));
    expect(await screen.findByText('Arjun')).toBeVisible();

    // Add second friend with same name — warns without blocking/merging
    fireEvent.click(screen.getByRole('button', { name: /add friend/i }));
    fireEvent.change(screen.getByLabelText(/display name/i), { target: { value: 'Arjun' } });
    expect(await screen.findByText(/never merged automatically/i)).toBeVisible();
    fireEvent.change(screen.getByLabelText(/payment handle/i), {
      target: { value: 'arjun2@upi' },
    });
    fireEvent.click(screen.getByRole('button', { name: /save friend/i }));

    await waitFor(() => {
      expect(screen.getByRole('tab', { name: /active \(2\)/i })).toBeVisible();
    });

    // Archive first Arjun via confirmation dialog
    const archiveButtons = screen.getAllByRole('button', { name: /^archive$/i });
    fireEvent.click(archiveButtons[0]!);
    const dialog = screen.getByRole('alertdialog');
    fireEvent.click(within(dialog).getByRole('button', { name: /archive friend/i }));

    await waitFor(() => {
      expect(screen.getByRole('tab', { name: /active \(1\)/i })).toBeVisible();
      expect(screen.getByRole('tab', { name: /archived \(1\)/i })).toBeVisible();
    });

    // Restore from Archived tab
    fireEvent.click(screen.getByRole('tab', { name: /archived \(1\)/i }));
    fireEvent.click(await screen.findByRole('button', { name: /^restore$/i }));
    const restoreDialog = screen.getByRole('alertdialog');
    fireEvent.click(within(restoreDialog).getByRole('button', { name: /restore friend/i }));

    await waitFor(() => {
      expect(screen.getByRole('tab', { name: /active \(2\)/i })).toBeVisible();
      expect(screen.getByRole('tab', { name: /archived \(0\)/i })).toBeVisible();
    });

    db.close();
  });

  it('links one active friend across trips and excludes archived friends from new trip selection', async () => {
    const { db, recDb, healthRepo, tripRepo, friendRepo } = createIsolatedHarness();

    const trip1 = await tripRepo.create({ name: 'Goa' });
    const trip2 = await tripRepo.create({ name: 'Manali' });
    const active = await friendRepo.create({ displayName: 'Diya' });
    const archived = await friendRepo.create({ displayName: 'Old Member' });
    await friendRepo.archive(archived.id);
    await friendRepo.addToTrip(trip1.id, active.id);

    render(
      <AppShell
        loadHealthSnapshot={() => healthRepo.getHealthSnapshot()}
        tripRepository={tripRepo}
        friendRepository={friendRepo}
        initialHash="#/trips"
      />,
    );

    // Open trip 2 detail via trip card click
    const manaliBtn = await screen.findByText('Manali');
    fireEvent.click(manaliBtn);

    fireEvent.click(await screen.findByRole('button', { name: /add existing/i }));
    const select = screen.getByLabelText(/select active friend/i);
    expect(within(select).getByRole('option', { name: 'Diya' })).toBeInTheDocument();
    expect(within(select).queryByRole('option', { name: 'Old Member' })).toBeNull();

    fireEvent.change(select, { target: { value: active.id } });
    fireEvent.click(screen.getByRole('button', { name: /add to trip/i }));

    await waitFor(async () => {
      expect(await friendRepo.listTripsForFriend(active.id)).toHaveLength(2);
    });
    expect(await screen.findByText('Diya')).toBeVisible();
    expect(await friendRepo.listAll()).toHaveLength(2);
    // Keep TS happy referencing trip2
    expect(trip2.name).toBe('Manali');

    db.close();
    recDb.close();
  });
});
