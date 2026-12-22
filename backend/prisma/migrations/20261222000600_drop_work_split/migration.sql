-- Drop the per-work money split (doctor / lab / clinic shares).
-- The old amounts check references these columns, so replace it first.
ALTER TABLE "works" DROP CONSTRAINT "works_amounts_check";

ALTER TABLE "works" DROP COLUMN "doctorAmount",
DROP COLUMN "labAmount",
DROP COLUMN "clinicAmount";

ALTER TABLE "works" ADD CONSTRAINT "works_amounts_check" CHECK ("total" >= 0 AND "paid" >= 0);
