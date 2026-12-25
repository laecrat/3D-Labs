import type { PracticalTab } from '../types/practical';
import type {
  ObservationRow,
  PracticalProgress,
  ProgressStoreV1,
  UserPrefsV1,
} from '../types/progress';

const PROGRESS_KEY = 'cbse-lab:v1:progress';
const PREFS_KEY = 'cbse-lab:v1:prefs';

function createEmptyStore(): ProgressStoreV1 {
  return {
    schemaVersion: 1,
    updatedAt: new Date().toISOString(),
    practicals: {},
  };
}

export function createEmptyPracticalProgress(defaultTab: PracticalTab = 'aim'): PracticalProgress {
  return {
    status: 'not-started',
    lastTab: defaultTab,
    tabsCompleted: {
      aim: false,
      theory: false,
      lab: false,
      observations: false,
      viva: false,
    },
    timeSpentSeconds: 0,
  };
}

let memoryProgressFallback: ProgressStoreV1 | null = null;
let storageAvailable = true;
let writeTimer: number | null = null;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function migrateProgress(raw: unknown): ProgressStoreV1 {
  if (!isRecord(raw)) return createEmptyStore();
  if (raw['schemaVersion'] === 1 && isRecord(raw['practicals'])) {
    return {
      schemaVersion: 1,
      updatedAt: typeof raw['updatedAt'] === 'string' ? raw['updatedAt'] : new Date().toISOString(),
      practicals: raw['practicals'] as Record<string, PracticalProgress>,
    };
  }
  // Future migrations go here when bumping schemaVersion.
  return createEmptyStore();
}

export function isStorageAvailable(): boolean {
  return storageAvailable;
}

export function loadProgressStore(): ProgressStoreV1 {
  if (memoryProgressFallback) return memoryProgressFallback;
  try {
    const raw = window.localStorage.getItem(PROGRESS_KEY);
    if (!raw) {
      memoryProgressFallback = createEmptyStore();
      return memoryProgressFallback;
    }
    const parsed: unknown = JSON.parse(raw);
    memoryProgressFallback = migrateProgress(parsed);
    return memoryProgressFallback;
  } catch {
    storageAvailable = false;
    memoryProgressFallback = createEmptyStore();
    return memoryProgressFallback;
  }
}

function persistNow(store: ProgressStoreV1): void {
  store.updatedAt = new Date().toISOString();
  try {
    window.localStorage.setItem(PROGRESS_KEY, JSON.stringify(store));
    storageAvailable = true;
  } catch {
    storageAvailable = false;
  }
}

export function saveProgressStore(store: ProgressStoreV1, immediate = false): void {
  memoryProgressFallback = store;
  if (writeTimer !== null) {
    window.clearTimeout(writeTimer);
    writeTimer = null;
  }
  if (immediate) {
    persistNow(store);
    return;
  }
  writeTimer = window.setTimeout(() => {
    persistNow(store);
    writeTimer = null;
  }, 300);
}

export function getPracticalProgress(practicalId: string): PracticalProgress {
  const store = loadProgressStore();
  return store.practicals[practicalId] ?? createEmptyPracticalProgress();
}

function recomputeStatus(p: PracticalProgress): PracticalProgress['status'] {
  const values = Object.values(p.tabsCompleted);
  if (values.every(Boolean)) return 'completed';
  if (values.some(Boolean) || (p.viva && p.viva.attempts > 0) || p.observations) {
    return 'in-progress';
  }
  return 'not-started';
}

export function updatePracticalProgress(
  practicalId: string,
  updater: (current: PracticalProgress) => PracticalProgress,
  immediate = false
): PracticalProgress {
  const store = loadProgressStore();
  const base = store.practicals[practicalId] ?? createEmptyPracticalProgress();
  const next = updater({
    ...base,
    tabsCompleted: { ...base.tabsCompleted },
  });
  next.status = recomputeStatus(next);
  store.practicals[practicalId] = next;
  saveProgressStore(store, immediate);
  return next;
}

export function saveObservationRows(
  practicalId: string,
  tableId: string,
  rows: ObservationRow[]
): PracticalProgress {
  return updatePracticalProgress(practicalId, (current) => ({
    ...current,
    observations: {
      tables: {
        ...(current.observations?.tables ?? {}),
        [tableId]: rows,
      },
      submittedResult: current.observations?.submittedResult,
      withinTolerance: current.observations?.withinTolerance,
    },
  }));
}

export function resetPracticalProgress(practicalId: string): void {
  const store = loadProgressStore();
  delete store.practicals[practicalId];
  saveProgressStore(store, true);
}

export function resetAllProgress(): void {
  const empty = createEmptyStore();
  saveProgressStore(empty, true);
}

export function exportProgressJson(): string {
  const store = loadProgressStore();
  persistNow(store);
  return JSON.stringify(store, null, 2);
}

export function importProgressJson(jsonText: string): { ok: boolean; message: string } {
  try {
    const parsed: unknown = JSON.parse(jsonText);
    if (!isRecord(parsed) || parsed['schemaVersion'] !== 1 || !isRecord(parsed['practicals'])) {
      return { ok: false, message: 'Invalid backup file format (expected schemaVersion: 1).' };
    }
    const migrated = migrateProgress(parsed);
    saveProgressStore(migrated, true);
    const count = Object.keys(migrated.practicals).length;
    return { ok: true, message: `Imported progress for ${count} practical(s).` };
  } catch {
    return { ok: false, message: 'Could not parse JSON backup file.' };
  }
}

export function loadPrefs(): UserPrefsV1 {
  try {
    const raw = window.localStorage.getItem(PREFS_KEY);
    if (!raw) return { schemaVersion: 1, theme: 'system', reducedMotion: false };
    const parsed: unknown = JSON.parse(raw);
    if (isRecord(parsed) && parsed['schemaVersion'] === 1) {
      const theme = parsed['theme'];
      return {
        schemaVersion: 1,
        theme: theme === 'light' || theme === 'dark' || theme === 'system' ? theme : 'system',
        reducedMotion: Boolean(parsed['reducedMotion']),
      };
    }
  } catch {
    // ignore storage errors
  }
  return { schemaVersion: 1, theme: 'system', reducedMotion: false };
}

export function savePrefs(prefs: UserPrefsV1): void {
  try {
    window.localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // ignore storage errors
  }
}
