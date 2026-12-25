-- Calendar blocks: free / unavailable time on the calendar, once or repeating. Additive only.
-- CreateEnum
CREATE TYPE "CalendarBlockKind" AS ENUM ('FREE', 'UNAVAILABLE');

-- CreateEnum
CREATE TYPE "CalendarBlockRepeat" AS ENUM ('NONE', 'DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY');

-- CreateTable
CREATE TABLE "calendar_blocks" (
    "id" TEXT NOT NULL,
    "kind" "CalendarBlockKind" NOT NULL DEFAULT 'FREE',
    "title" TEXT,
    "doctorId" TEXT,
    "date" DATE NOT NULL,
    "startTime" TIME(0) NOT NULL,
    "endTime" TIME(0) NOT NULL,
    "repeat" "CalendarBlockRepeat" NOT NULL DEFAULT 'NONE',
    "weekDays" INTEGER[] DEFAULT ARRAY[]::INTEGER[],
    "repeatUntil" DATE,
    "skipDates" DATE[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "calendar_blocks_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "calendar_blocks_date_idx" ON "calendar_blocks"("date");

-- CreateIndex
CREATE INDEX "calendar_blocks_doctorId_idx" ON "calendar_blocks"("doctorId");

-- AddForeignKey
ALTER TABLE "calendar_blocks" ADD CONSTRAINT "calendar_blocks_doctorId_fkey" FOREIGN KEY ("doctorId") REFERENCES "doctors"("id") ON DELETE CASCADE ON UPDATE CASCADE;

