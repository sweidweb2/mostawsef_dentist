-- A patient may have no file number. The unique index still holds for the ones given
-- (PostgreSQL never counts NULLs as duplicates).
ALTER TABLE "patients" ALTER COLUMN "fileNumber" DROP NOT NULL;
