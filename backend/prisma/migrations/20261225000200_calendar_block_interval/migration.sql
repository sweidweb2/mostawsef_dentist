-- Calendar blocks: "every N days / weeks / months / years". Additive: existing rows repeat every 1.
-- AlterTable
ALTER TABLE "calendar_blocks" ADD COLUMN     "interval" INTEGER NOT NULL DEFAULT 1;

