-- Drop the ADMIN role: the app has one elevated role, SUPER (the clinic owner).
-- Any existing ADMIN account is demoted to USER (least privilege) before the value is removed.
-- PostgreSQL cannot drop an enum value, so the type is recreated (all of this runs in a transaction).

UPDATE "users" SET "role" = 'USER' WHERE "role" = 'ADMIN';

ALTER TYPE "Role" RENAME TO "Role_old";
CREATE TYPE "Role" AS ENUM ('SUPER', 'USER');

ALTER TABLE "users" ALTER COLUMN "role" DROP DEFAULT;
ALTER TABLE "users" ALTER COLUMN "role" TYPE "Role" USING ("role"::text::"Role");
ALTER TABLE "users" ALTER COLUMN "role" SET DEFAULT 'USER';

DROP TYPE "Role_old";
