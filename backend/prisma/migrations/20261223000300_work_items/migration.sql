-- A work now has one or more categories (work items), each with its own unit price and quantity.
-- `works.total` becomes the sum of price × quantity of its items (kept by the works service).

-- CreateTable
CREATE TABLE "work_items" (
    "id" TEXT NOT NULL,
    "workId" TEXT NOT NULL,
    "workCategoryId" TEXT NOT NULL,
    "price" DECIMAL(12,2) NOT NULL,
    "quantity" INTEGER NOT NULL,

    CONSTRAINT "work_items_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "work_items_workCategoryId_idx" ON "work_items"("workCategoryId");

-- CreateIndex
CREATE UNIQUE INDEX "work_items_workId_workCategoryId_key" ON "work_items"("workId", "workCategoryId");

-- AddForeignKey
ALTER TABLE "work_items" ADD CONSTRAINT "work_items_workId_fkey" FOREIGN KEY ("workId") REFERENCES "works"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "work_items" ADD CONSTRAINT "work_items_workCategoryId_fkey" FOREIGN KEY ("workCategoryId") REFERENCES "work_categories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Integrity checks (Prisma has no syntax for them; the API validates too)
ALTER TABLE "work_items" ADD CONSTRAINT "work_items_price_check" CHECK ("price" >= 0);
ALTER TABLE "work_items" ADD CONSTRAINT "work_items_quantity_check" CHECK ("quantity" >= 1);

-- Backfill: every existing work becomes one item — its category, at its agreed total, quantity 1 —
-- so every total stays exactly what it was.
INSERT INTO "work_items" ("id", "workId", "workCategoryId", "price", "quantity")
SELECT 'legacy-' || "id", "id", "workCategoryId", "total", 1
FROM "works";

-- DropForeignKey
ALTER TABLE "works" DROP CONSTRAINT "works_workCategoryId_fkey";

-- DropIndex
DROP INDEX "works_workCategoryId_idx";

-- AlterTable
ALTER TABLE "works" DROP COLUMN "workCategoryId";
