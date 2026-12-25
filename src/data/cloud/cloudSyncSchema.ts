/**
 * Separate IndexedDB database for optional cloud-sync & share-link metadata.
 *
 * CRITICAL SAFEGUARD:
 * This database (`smart-split-bills-cloud-sync-db` v1) is STRICTLY separate from:
 * - Production Dexie database (`smart-split-bills-db` v2, exact 7 stores)
 * - Recovery Database (`smart-split-bills-recovery-db` v1)
 * - Backup Format v2 JSON exports & checksums
 */

import Dexie, { type Table } from 'dexie';

export const CLOUD_SYNC_DATABASE_NAME = 'smart-split-bills-cloud-sync-db';
export const CLOUD_SYNC_SCHEMA_VERSION = 1;

export interface CloudTripLinkRecord {
  readonly tripId: string;
  readonly managerUid: string;
  readonly activeShareToken: string | null;
  readonly includePaymentHandles: boolean;
  readonly shareExpiresAtIso: string | null;
  readonly syncRevision: number;
  readonly lastSyncedAt: string;
  readonly syncPausedReason: string | null;
}

export class CloudSyncDatabase extends Dexie {
  links!: Table<CloudTripLinkRecord, string>;

  constructor(databaseName: string = CLOUD_SYNC_DATABASE_NAME) {
    super(databaseName);
    this.version(CLOUD_SYNC_SCHEMA_VERSION).stores({
      links: 'tripId, managerUid, activeShareToken',
    });
  }
}

let defaultCloudSyncDb: CloudSyncDatabase | null = null;

export function getDefaultCloudSyncDb(): CloudSyncDatabase {
  if (!defaultCloudSyncDb) {
    defaultCloudSyncDb = new CloudSyncDatabase();
  }
  return defaultCloudSyncDb;
}

export async function getCloudTripLink(
  tripId: string,
  syncDb: CloudSyncDatabase = getDefaultCloudSyncDb(),
): Promise<CloudTripLinkRecord | undefined> {
  return syncDb.links.get(tripId);
}

export async function listCloudTripLinks(
  managerUid?: string,
  syncDb: CloudSyncDatabase = getDefaultCloudSyncDb(),
): Promise<readonly CloudTripLinkRecord[]> {
  if (managerUid) {
    return syncDb.links.where('managerUid').equals(managerUid).toArray();
  }
  return syncDb.links.toArray();
}

export async function saveCloudTripLink(
  record: CloudTripLinkRecord,
  syncDb: CloudSyncDatabase = getDefaultCloudSyncDb(),
): Promise<void> {
  await syncDb.links.put(record);
}

export async function deleteCloudTripLink(
  tripId: string,
  syncDb: CloudSyncDatabase = getDefaultCloudSyncDb(),
): Promise<void> {
  await syncDb.links.delete(tripId);
}

export async function pauseAllCloudSyncLinks(
  reason: string,
  syncDb: CloudSyncDatabase = getDefaultCloudSyncDb(),
): Promise<void> {
  const existing = await syncDb.links.toArray();
  if (existing.length === 0) return;
  for (const record of existing) {
    await syncDb.links.put({
      ...record,
      syncPausedReason: reason,
    });
  }
}
