-- Teeth on work items (tooth chart). Additive only: no price, quantity, total or payment changes.
-- Existing categories get NONE / MANUAL / no colour; existing items simply have no teeth.

-- CreateEnum
CREATE TYPE "ToothSelection" AS ENUM ('NONE', 'OPTIONAL', 'REQUIRED');

-- CreateEnum
CREATE TYPE "QuantityMode" AS ENUM ('MANUAL', 'PER_TOOTH');

-- CreateEnum
CREATE TYPE "ChartType" AS ENUM ('ADULT', 'CHILD', 'MIXED');

-- AlterTable
ALTER TABLE "work_categories" ADD COLUMN "toothSelection" "ToothSelection" NOT NULL DEFAULT 'NONE',
ADD COLUMN "quantityMode" "QuantityMode" NOT NULL DEFAULT 'MANUAL',
ADD COLUMN "chartColor" TEXT;

-- AlterTable
ALTER TABLE "work_items" ADD COLUMN "chartType" "ChartType";

-- CreateTable
CREATE TABLE "work_item_teeth" (
    "id" TEXT NOT NULL,
    "workItemId" TEXT NOT NULL,
    "toothCode" TEXT NOT NULL,

    CONSTRAINT "work_item_teeth_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "work_item_teeth_toothCode_idx" ON "work_item_teeth"("toothCode");

-- CreateIndex
CREATE UNIQUE INDEX "work_item_teeth_workItemId_toothCode_key" ON "work_item_teeth"("workItemId", "toothCode");

-- AddForeignKey
ALTER TABLE "work_item_teeth" ADD CONSTRAINT "work_item_teeth_workItemId_fkey" FOREIGN KEY ("workItemId") REFERENCES "work_items"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Integrity checks (Prisma has no syntax for them; the API validates too)
ALTER TABLE "work_categories" ADD CONSTRAINT "work_categories_quantity_mode_check"
  CHECK ("quantityMode" = 'MANUAL' OR "toothSelection" = 'REQUIRED');
ALTER TABLE "work_categories" ADD CONSTRAINT "work_categories_chart_color_check"
  CHECK ("chartColor" IS NULL OR "chartColor" ~ '^#[0-9a-fA-F]{6}$');
ALTER TABLE "work_item_teeth" ADD CONSTRAINT "work_item_teeth_code_check"
  CHECK ("toothCode" ~ '^([1-4][1-8]|[5-8][1-5])$');
