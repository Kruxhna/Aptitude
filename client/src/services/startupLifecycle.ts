export interface StartupLifecycleParams {
  userId: string;
  storedTimezone?: string | null;
  detectedTimezone?: string | null;
  syncedForUserRef: { current: string | null };
  updateProfile: (patch: { timezone: string }) => Promise<unknown>;
  registerNotifications: () => Promise<unknown>;
  initCache: () => Promise<unknown>;
}

export function detectDeviceTimezone(): string | null {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return typeof tz === 'string' && tz.trim().length > 0 ? tz.trim() : null;
  } catch {
    return null;
  }
}

/**
 * Runs non-blocking authenticated startup plumbing:
 * 1. Initializes versioned SQLite question cache (best effort).
 * 2. Syncs the device IANA timezone once per user session when different from stored value.
 * 3. Requests notification permission gracefully (denial never blocks startup).
 */
export async function runStartupLifecycle(params: StartupLifecycleParams): Promise<{
  timezoneSynced: boolean;
  notificationsAttempted: boolean;
  cacheInitialized: boolean;
}> {
  const {
    userId,
    storedTimezone,
    detectedTimezone,
    syncedForUserRef,
    updateProfile,
    registerNotifications,
    initCache,
  } = params;

  let cacheInitialized = false;
  try {
    await initCache();
    cacheInitialized = true;
  } catch {
    // Cache init failure must never block startup
  }

  let timezoneSynced = false;
  if (
    userId &&
    syncedForUserRef.current !== userId &&
    detectedTimezone &&
    detectedTimezone !== storedTimezone
  ) {
    syncedForUserRef.current = userId;
    try {
      await updateProfile({ timezone: detectedTimezone });
      timezoneSynced = true;
    } catch {
      // Allow retry on next launch if transient error occurred
      syncedForUserRef.current = null;
    }
  } else if (userId && detectedTimezone && detectedTimezone === storedTimezone) {
    syncedForUserRef.current = userId;
  }

  try {
    await registerNotifications();
  } catch {
    // Push denial / simulator errors must never block startup
  }

  return {
    timezoneSynced,
    notificationsAttempted: true,
    cacheInitialized,
  };
}
