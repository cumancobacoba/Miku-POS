import { isOpfsSynced } from './authStorage';
import {
  hasPendingOfflineChanges,
  scheduleBackgroundPull,
  syncOfflineDatabase,
} from './offlineDb';

export function isOpfsSyncedSafe(): boolean {
  return isOpfsSynced();
}

export { hasPendingOfflineChanges, scheduleBackgroundPull, syncOfflineDatabase };
