-- CreateEnum
CREATE TYPE "BackupFormat" AS ENUM ('JSON', 'SQL', 'DUMP');

-- CreateEnum
CREATE TYPE "BackupStatus" AS ENUM ('RUNNING', 'SUCCEEDED', 'FAILED');

-- CreateTable
CREATE TABLE "backups" (
    "id" TEXT NOT NULL,
    "format" "BackupFormat" NOT NULL,
    "status" "BackupStatus" NOT NULL DEFAULT 'RUNNING',
    "fileName" TEXT NOT NULL,
    "sizeBytes" BIGINT,
    "checksum" TEXT,
    "tableCount" INTEGER,
    "rowCount" INTEGER,
    "schemaVersion" TEXT,
    "error" TEXT,
    "createdById" TEXT,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),

    CONSTRAINT "backups_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "backups_fileName_key" ON "backups"("fileName");

-- CreateIndex
CREATE INDEX "backups_startedAt_idx" ON "backups"("startedAt");

-- CreateIndex
CREATE INDEX "backups_status_startedAt_idx" ON "backups"("status", "startedAt");

-- AddForeignKey
ALTER TABLE "backups" ADD CONSTRAINT "backups_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
