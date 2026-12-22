-- Logging engines: activity outcome/user agent + error source/severity/resolution.
-- Additive only: new enums, nullable or defaulted columns, indexes, one FK on a new column.
CREATE TYPE "ActivityOutcome" AS ENUM ('SUCCESS', 'FAILURE');

-- CreateEnum
CREATE TYPE "ErrorSource" AS ENUM ('API', 'CLIENT', 'JOB', 'PROCESS');

-- CreateEnum
CREATE TYPE "ErrorSeverity" AS ENUM ('WARNING', 'ERROR', 'CRITICAL');

-- AlterTable
ALTER TABLE "activity_logs" ADD COLUMN     "outcome" "ActivityOutcome" NOT NULL DEFAULT 'SUCCESS',
ADD COLUMN     "userAgent" TEXT;

-- AlterTable
ALTER TABLE "error_logs" ADD COLUMN     "meta" JSONB,
ADD COLUMN     "name" TEXT,
ADD COLUMN     "resolvedAt" TIMESTAMP(3),
ADD COLUMN     "resolvedById" TEXT,
ADD COLUMN     "severity" "ErrorSeverity" NOT NULL DEFAULT 'ERROR',
ADD COLUMN     "source" "ErrorSource" NOT NULL DEFAULT 'API';

-- CreateIndex
CREATE INDEX "activity_logs_action_createdAt_idx" ON "activity_logs"("action", "createdAt");

-- CreateIndex
CREATE INDEX "activity_logs_outcome_createdAt_idx" ON "activity_logs"("outcome", "createdAt");

-- CreateIndex
CREATE INDEX "activity_logs_entity_entityId_idx" ON "activity_logs"("entity", "entityId");

-- CreateIndex
CREATE INDEX "error_logs_source_createdAt_idx" ON "error_logs"("source", "createdAt");

-- CreateIndex
CREATE INDEX "error_logs_severity_createdAt_idx" ON "error_logs"("severity", "createdAt");

-- CreateIndex
CREATE INDEX "error_logs_resolvedAt_idx" ON "error_logs"("resolvedAt");

-- AddForeignKey
ALTER TABLE "error_logs" ADD CONSTRAINT "error_logs_resolvedById_fkey" FOREIGN KEY ("resolvedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

