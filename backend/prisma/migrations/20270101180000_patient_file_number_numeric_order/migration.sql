-- Performance: the patients list sorted by file number ("paper order": `9` before `10`, `F-9`
-- before `F-10`) is ordered by PostgreSQL with an index instead of loading every patient's file
-- number into the API to sort them there.
--
-- An ICU collation with numeric ordering (`kn`) on the column does it; the unique index is
-- rebuilt with it, so `ORDER BY "fileNumber" LIMIT …` reads it in order. It stays deterministic,
-- so equality, the unique index, ILIKE and the trigram index behave as before.
--
-- The bundled Windows PostgreSQL and the postgres:16 images ship ICU. A server built without it
-- keeps the plain text order (a NOTICE says so) rather than failing the migration and the start.
DO $migration$
BEGIN
  CREATE COLLATION IF NOT EXISTS "numeric_text" (provider = icu, locale = 'en-u-kn-true');
  ALTER TABLE "patients" ALTER COLUMN "fileNumber" TYPE TEXT COLLATE "numeric_text";
EXCEPTION
  WHEN feature_not_supported THEN
    RAISE NOTICE 'ICU collations unavailable: patients keep the plain text file-number order';
END
$migration$;
