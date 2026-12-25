import Dexie from 'dexie';
import { afterEach, describe, expect, it } from 'vitest';
import { createDatabase } from '../../src/data/database/schema';
import {
  DexieFriendRepository,
  DexieTripRepository,
} from '../../src/data/repositories/dexieRepositories';
import { RepositoryValidationError } from '../../src/data/repositories/interfaces';

const createdDbNames: string[] = [];

function nextDbName(): string {
  const name = `ssb-m2-int-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  createdDbNames.push(name);
  return name;
}

afterEach(async () => {
  while (createdDbNames.length > 0) {
    const name = createdDbNames.pop();
    if (name) {
      await Dexie.delete(name);
    }
  }
});

describe('M2 Trip & Friend Dexie repositories', () => {
  it('creates, edits, persists multiple independent trips with default and custom currencies', async () => {
    const dbName = nextDbName();
    const db = createDatabase(dbName);
    const trips = new DexieTripRepository(db);

    const goa = await trips.create({ name: 'Goa Weekend', description: 'Beach stay' });
    expect(goa.currencyCode).toBe('INR');
    expect(goa.currencyExponent).toBe(2);
    expect(goa.startDate).toBeNull();
    expect(goa.endDate).toBeNull();

    const tokyo = await trips.create({
      name: 'Tokyo Spring',
      currencyCode: 'JPY',
      currencyExponent: 0,
      startDate: '2026-04-01',
      endDate: '2026-04-10',
    });
    expect(tokyo.currencyCode).toBe('JPY');
    expect(tokyo.currencyExponent).toBe(0);

    const edited = await trips.update(goa.id, {
      name: 'Goa New Year',
      description: 'Updated plan',
      currencyCode: 'USD',
      currencyExponent: 2,
      startDate: '2026-12-29',
      endDate: '2027-01-02',
    });
    expect(edited.name).toBe('Goa New Year');
    expect(edited.createdAt).toBe(goa.createdAt);
    expect(edited.currencyCode).toBe('USD');

    await expect(
      trips.create({ name: 'Invalid Dates', startDate: '2026-12-10', endDate: '2026-12-01' }),
    ).rejects.toBeInstanceOf(RepositoryValidationError);

    db.close();

    // Verify full persistence after closing and reopening IndexedDB.
    const reopened = createDatabase(dbName);
    const reopenedTrips = new DexieTripRepository(reopened);
    const all = await reopenedTrips.listAll();
    expect(all).toHaveLength(2);
    expect((await reopenedTrips.getById(goa.id))?.name).toBe('Goa New Year');
    expect((await reopenedTrips.getById(tokyo.id))?.currencyExponent).toBe(0);
    reopened.close();
  });

  it('supports one friend participating in multiple trips without duplicating friend or link records', async () => {
    const db = createDatabase(nextDbName());
    const trips = new DexieTripRepository(db);
    const friends = new DexieFriendRepository(db);

    const tripA = await trips.create({ name: 'Coorg' });
    const tripB = await trips.create({ name: 'Munnar' });

    const { friend: karthik } = await friends.createAndAddToTrip(tripA.id, {
      displayName: 'Karthik',
      paymentHandle: 'karthik@upi',
    });
    await friends.addToTrip(tripB.id, karthik.id);

    // Same friend ID linked to both trips.
    expect(await friends.listAll()).toHaveLength(1);
    const karthikTrips = await friends.listTripsForFriend(karthik.id);
    expect(karthikTrips.map((t) => t.id).sort()).toEqual([tripA.id, tripB.id].sort());

    // Duplicate trip-friend association is rejected.
    await expect(friends.addToTrip(tripB.id, karthik.id)).rejects.toBeInstanceOf(
      RepositoryValidationError,
    );
    expect(await friends.listAllTripLinks()).toHaveLength(2);

    db.close();
  });

  it('allows duplicate friend names without auto-merging identities', async () => {
    const db = createDatabase(nextDbName());
    const friends = new DexieFriendRepository(db);

    const f1 = await friends.create({ displayName: 'Arjun', paymentHandle: 'arjun.a@upi' });
    const f2 = await friends.create({ displayName: 'Arjun', paymentHandle: 'arjun.b@upi' });

    expect(f1.id).not.toBe(f2.id);
    const all = await friends.listAll();
    expect(all).toHaveLength(2);
    expect(all.map((f) => f.paymentHandle).sort()).toEqual(['arjun.a@upi', 'arjun.b@upi']);

    db.close();
  });

  it('archives and restores friends while retaining historical trip links and blocking new trip additions', async () => {
    const db = createDatabase(nextDbName());
    const trips = new DexieTripRepository(db);
    const friends = new DexieFriendRepository(db);

    const oldTrip = await trips.create({ name: 'Old Trip' });
    const newTrip = await trips.create({ name: 'New Trip' });

    const { friend: meera } = await friends.createAndAddToTrip(oldTrip.id, {
      displayName: 'Meera',
      paymentHandle: 'meera@upi',
    });

    const archived = await friends.archive(meera.id);
    expect(archived.archivedAt).not.toBeNull();

    // Still present in active+archived global list and in old trip history.
    expect(await friends.listAll({ includeArchived: false })).toHaveLength(0);
    expect(await friends.listAll({ includeArchived: true })).toHaveLength(1);
    expect(await friends.listByTrip(oldTrip.id, { includeArchived: true })).toHaveLength(1);
    expect(await friends.listByTrip(oldTrip.id, { includeArchived: false })).toHaveLength(0);

    // Blocked from being added to a new trip while archived.
    await expect(friends.addToTrip(newTrip.id, meera.id)).rejects.toMatchObject({
      name: 'RepositoryValidationError',
    });

    // Restoring makes friend active and eligible again.
    const restored = await friends.restore(meera.id);
    expect(restored.archivedAt).toBeNull();
    await friends.addToTrip(newTrip.id, meera.id);
    expect(await friends.listByTrip(newTrip.id)).toHaveLength(1);

    db.close();
  });

  it('rolls back createAndAddToTrip transaction when target trip does not exist', async () => {
    const db = createDatabase(nextDbName());
    const friends = new DexieFriendRepository(db);

    await expect(
      friends.createAndAddToTrip('missing-trip-id', {
        displayName: 'Ghost Friend',
        paymentHandle: null,
      }),
    ).rejects.toBeInstanceOf(RepositoryValidationError);

    expect(await friends.listAll()).toHaveLength(0);
    expect(await friends.listAllTripLinks()).toHaveLength(0);

    db.close();
  });
});
