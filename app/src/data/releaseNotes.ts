import type { MigrationRecord, ReleaseNote } from '@/core/releases';
import data from './releaseNotes.json';

/**
 * What the Update Center shows, kept as DATA in releaseNotes.json (facts only: each line states something built and tested, with limits where they matter).
 * Full history: docs/CHANGELOG.md. Migrations are never applied from the app; production has not had any of them applied by this project.
 * A test checks every file in supabase/migrations has one record and that the rollback flags match the files on disk.
 */
export const RELEASE_NOTES = data.notes as ReleaseNote[];
export const MIGRATIONS = data.migrations as MigrationRecord[];
