-- Performance: indexes for patient search and the appointments "past = completed" sweep.
-- Additive only. pg_trgm is a trusted contrib extension (bundled with the desktop Postgres).
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- CreateIndex
CREATE INDEX "patients_dateOfBirth_idx" ON "patients"("dateOfBirth");

-- CreateIndex
CREATE INDEX "patients_createdAt_idx" ON "patients"("createdAt");

-- CreateIndex
CREATE INDEX "patients_fullName_trgm_idx" ON "patients" USING GIN ("fullName" gin_trgm_ops);

-- CreateIndex
CREATE INDEX "patients_motherName_trgm_idx" ON "patients" USING GIN ("motherName" gin_trgm_ops);

-- CreateIndex
CREATE INDEX "patients_phone_trgm_idx" ON "patients" USING GIN ("phone" gin_trgm_ops);

-- CreateIndex
CREATE INDEX "patients_fileNumber_trgm_idx" ON "patients" USING GIN ("fileNumber" gin_trgm_ops);

-- CreateIndex
CREATE INDEX "appointments_status_date_endTime_idx" ON "appointments"("status", "date", "endTime");
