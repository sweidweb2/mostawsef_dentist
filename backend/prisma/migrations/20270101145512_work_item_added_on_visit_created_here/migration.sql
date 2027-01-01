-- Works in the appointment panel (Docs/5-appointment-works-plan.md).

-- A link records whether the work was created in that appointment. Existing links count as
-- linked (not created there).
ALTER TABLE "visits" ADD COLUMN "createdHere" BOOLEAN NOT NULL DEFAULT false;

-- The day each item / tooth was done. Added nullable, backfilled from the work's creation day
-- (not the upgrade day), then made required.
ALTER TABLE "work_items" ADD COLUMN "addedOn" DATE;
UPDATE "work_items" AS i SET "addedOn" = w."createdAt"::date FROM "works" AS w WHERE w."id" = i."workId";
ALTER TABLE "work_items" ALTER COLUMN "addedOn" SET NOT NULL;

ALTER TABLE "work_item_teeth" ADD COLUMN "addedOn" DATE;
UPDATE "work_item_teeth" AS t SET "addedOn" = i."addedOn" FROM "work_items" AS i WHERE i."id" = t."workItemId";
ALTER TABLE "work_item_teeth" ALTER COLUMN "addedOn" SET NOT NULL;
