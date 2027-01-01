-- The safety copy taken before the admin resets the clinic data (portal → Backups → Reset data).
-- Allowed inside the migration's transaction (PostgreSQL 12+); the value is only used later.
ALTER TYPE "BackupTrigger" ADD VALUE 'BEFORE_RESET';
