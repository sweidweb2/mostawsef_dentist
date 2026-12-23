-- Doctors and work categories can be deactivated: kept with their history, hidden from new choices.

-- AlterTable
ALTER TABLE "doctors" ADD COLUMN "isActive" BOOLEAN NOT NULL DEFAULT true;

-- AlterTable
ALTER TABLE "work_categories" ADD COLUMN "isActive" BOOLEAN NOT NULL DEFAULT true;
