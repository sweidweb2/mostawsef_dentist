-- Corrects the backfill of 20270101145512_work_item_added_on_visit_created_here, which dated the
-- existing items / teeth by the UTC day of their work's creation ("createdAt"::date). The clinic's
-- day is its local day (the local PostgreSQL runs on the computer's time zone), so a work created
-- after local midnight but before UTC midnight got the day before.
--
-- Only rows that backfill wrote are touched: items of works created before it finished (all of
-- them when it ran in this same upgrade and isn't stamped yet) that still carry exactly the UTC
-- day. Items added since carry the day the app gave them and are left as they are. Where the
-- local day is the UTC day (e.g. a UTC server) nothing changes.

UPDATE "work_item_teeth" AS t
SET "addedOn" = (w."createdAt" AT TIME ZONE 'UTC')::date
FROM "work_items" AS i, "works" AS w
WHERE i."id" = t."workItemId"
  AND w."id" = i."workId"
  AND (w."createdAt" AT TIME ZONE 'UTC') < (
    SELECT COALESCE(MAX("finished_at"), now()) FROM "_prisma_migrations"
    WHERE "migration_name" = '20270101145512_work_item_added_on_visit_created_here'
  )
  AND t."addedOn" = w."createdAt"::date
  AND t."addedOn" <> (w."createdAt" AT TIME ZONE 'UTC')::date;

UPDATE "work_items" AS i
SET "addedOn" = (w."createdAt" AT TIME ZONE 'UTC')::date
FROM "works" AS w
WHERE w."id" = i."workId"
  AND (w."createdAt" AT TIME ZONE 'UTC') < (
    SELECT COALESCE(MAX("finished_at"), now()) FROM "_prisma_migrations"
    WHERE "migration_name" = '20270101145512_work_item_added_on_visit_created_here'
  )
  AND i."addedOn" = w."createdAt"::date
  AND i."addedOn" <> (w."createdAt" AT TIME ZONE 'UTC')::date;
