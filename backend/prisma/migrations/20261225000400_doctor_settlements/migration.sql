-- Doctor settlements: one doctor's day closed out (total − lab, split doctor / center), with a
-- frozen snapshot of the day's works and payments. Additive only.
-- CreateTable
CREATE TABLE "doctor_settlements" (
    "id" TEXT NOT NULL,
    "doctorId" TEXT NOT NULL,
    "day" DATE NOT NULL,
    "total" DECIMAL(12,2) NOT NULL,
    "lab" DECIMAL(12,2) NOT NULL,
    "doctorPercent" DECIMAL(5,2) NOT NULL,
    "centerPercent" DECIMAL(5,2) NOT NULL,
    "doctorAmount" DECIMAL(12,2) NOT NULL,
    "centerAmount" DECIMAL(12,2) NOT NULL,
    "snapshot" JSONB NOT NULL,
    "paymentsKey" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "voidedAt" TIMESTAMP(3),
    "voidReason" TEXT,

    CONSTRAINT "doctor_settlements_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "doctor_settlements_day_idx" ON "doctor_settlements"("day");

-- CreateIndex
CREATE INDEX "doctor_settlements_doctorId_day_idx" ON "doctor_settlements"("doctorId", "day");

-- AddForeignKey
ALTER TABLE "doctor_settlements" ADD CONSTRAINT "doctor_settlements_doctorId_fkey" FOREIGN KEY ("doctorId") REFERENCES "doctors"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- At most one active (not voided) settlement per doctor and day; voided ones stay as history.
CREATE UNIQUE INDEX "doctor_settlements_active_doctor_day_key" ON "doctor_settlements"("doctorId", "day") WHERE "voidedAt" IS NULL;

-- Money and split invariants (the service checks them first; these are the last line).
ALTER TABLE "doctor_settlements" ADD CONSTRAINT "doctor_settlements_amounts_check" CHECK (
    "total" > 0
    AND "lab" >= 0
    AND "lab" <= "total"
    AND "doctorPercent" >= 0
    AND "doctorPercent" <= 100
    AND "doctorPercent" + "centerPercent" = 100
    AND "doctorAmount" + "centerAmount" = "total" - "lab"
);
