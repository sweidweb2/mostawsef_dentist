-- Doctor settlements: a day whose refunds are more than what was received is settled too, with a
-- negative total (the doctor gives back their share of the refunded money). Such a day has no lab.
-- Existing rows all have total > 0, so they pass the new check unchanged.
ALTER TABLE "doctor_settlements" DROP CONSTRAINT "doctor_settlements_amounts_check";

ALTER TABLE "doctor_settlements" ADD CONSTRAINT "doctor_settlements_amounts_check" CHECK (
    "total" <> 0
    AND "lab" >= 0
    AND ("lab" = 0 OR "lab" <= "total")
    AND "doctorPercent" >= 0
    AND "doctorPercent" <= 100
    AND "doctorPercent" + "centerPercent" = 100
    AND "doctorAmount" + "centerAmount" = "total" - "lab"
);
