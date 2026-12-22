-- CreateTable
CREATE TABLE "payments" (
    "id" TEXT NOT NULL,
    "workId" TEXT NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "paidAt" DATE NOT NULL,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "payments_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "payments_workId_paidAt_idx" ON "payments"("workId", "paidAt");

-- CreateIndex
CREATE INDEX "works_createdAt_idx" ON "works"("createdAt");

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_workId_fkey" FOREIGN KEY ("workId") REFERENCES "works"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Integrity check (Prisma has no syntax for it; the API validates too)
ALTER TABLE "payments" ADD CONSTRAINT "payments_amount_check" CHECK ("amount" > 0);

-- Backfill: `works.paid` is now the sum of the work's payments. A work that already had a paid
-- amount gets one payment for it, dated the day the work was recorded, so the cache stays true.
INSERT INTO "payments" ("id", "workId", "amount", "paidAt", "notes", "createdAt", "updatedAt")
SELECT 'legacy-' || "id", "id", "paid", "createdAt"::date, NULL, "createdAt", CURRENT_TIMESTAMP
FROM "works"
WHERE "paid" > 0;
