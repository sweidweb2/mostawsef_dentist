-- CreateEnum
CREATE TYPE "BackupTrigger" AS ENUM ('MANUAL', 'ON_START', 'DAILY', 'ON_CLOSE', 'BEFORE_RESTORE');

-- AlterTable
ALTER TABLE "backups" ADD COLUMN     "directory" TEXT,
ADD COLUMN     "trigger" "BackupTrigger" NOT NULL DEFAULT 'MANUAL',
ADD COLUMN     "usedFallback" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "app_settings" (
    "key" TEXT NOT NULL,
    "value" JSONB NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "app_settings_pkey" PRIMARY KEY ("key")
);

-- CreateIndex
CREATE INDEX "backups_trigger_startedAt_idx" ON "backups"("trigger", "startedAt");
