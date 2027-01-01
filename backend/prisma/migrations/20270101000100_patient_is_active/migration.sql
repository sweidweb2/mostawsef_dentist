-- Patients can be deactivated: kept with their history, hidden from lookups and new appointments.

-- AlterTable
ALTER TABLE "patients" ADD COLUMN "isActive" BOOLEAN NOT NULL DEFAULT true;
