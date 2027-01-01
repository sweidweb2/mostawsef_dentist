-- A restore inserts only the columns a backup has; a column added since gets its default. The
-- items' and teeth's "addedOn" (20270101145512) has no default, so a backup taken before it
-- couldn't be restored. These triggers give a row written without a day the same day the upgrade
-- gave existing rows: an item its work's creation day (the clinic's local day), a tooth its item's
-- day. The app always sends the day, so they only act on restores.

CREATE FUNCTION "work_items_added_on_default"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."addedOn" IS NULL THEN
    SELECT (w."createdAt" AT TIME ZONE 'UTC')::date INTO NEW."addedOn"
    FROM "works" AS w WHERE w."id" = NEW."workId";
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER "work_items_added_on_default"
BEFORE INSERT ON "work_items"
FOR EACH ROW EXECUTE FUNCTION "work_items_added_on_default"();

CREATE FUNCTION "work_item_teeth_added_on_default"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."addedOn" IS NULL THEN
    SELECT i."addedOn" INTO NEW."addedOn"
    FROM "work_items" AS i WHERE i."id" = NEW."workItemId";
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER "work_item_teeth_added_on_default"
BEFORE INSERT ON "work_item_teeth"
FOR EACH ROW EXECUTE FUNCTION "work_item_teeth_added_on_default"();
