import type { PracticalTab } from './practical';

export type CompletionStatus = 'not-started' | 'in-progress' | 'completed';

export type ObservationCellValue = number | string | null;
export type ObservationRow = Record<string, ObservationCellValue>;

export interface PracticalProgress {
  status: CompletionStatus;
  lastTab: PracticalTab;
  tabsCompleted: Record<PracticalTab, boolean>;
  labState?: {
    seed: number;
    completedStepIds: string[];
    triggeredMistakeIds: string[];
    bestRunSummary?: Record<string, string | number>;
    completedAt?: string;
  };
  observations?: {
    tables: Record<string, ObservationRow[]>;
    submittedResult?: string;
    withinTolerance?: boolean;
  };
  viva?: {
    attempts: number;
    bestScore: number;
    totalQuestions: number;
    answeredIds: string[];
    missedIds: string[];
    lastAttemptAt?: string;
  };
  notes?: string;
  timeSpentSeconds: number;
}

export interface ProgressStoreV1 {
  schemaVersion: 1;
  updatedAt: string;
  practicals: Record<string, PracticalProgress>;
}

export interface UserPrefsV1 {
  schemaVersion: 1;
  theme: 'light' | 'dark' | 'system';
  reducedMotion: boolean;
}
