-- CreateEnum
CREATE TYPE "PaymentType" AS ENUM ('PAYMENT', 'REFUND');

-- AlterTable: every existing row is money received.
ALTER TABLE "payments" ADD COLUMN "type" "PaymentType" NOT NULL DEFAULT 'PAYMENT';
