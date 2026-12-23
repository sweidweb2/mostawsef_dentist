-- CreateTable
CREATE TABLE "visits" (
    "appointmentId" TEXT NOT NULL,
    "workId" TEXT NOT NULL,

    CONSTRAINT "visits_pkey" PRIMARY KEY ("appointmentId","workId")
);

-- CreateIndex
CREATE INDEX "visits_workId_idx" ON "visits"("workId");

-- AddForeignKey
ALTER TABLE "visits" ADD CONSTRAINT "visits_appointmentId_fkey" FOREIGN KEY ("appointmentId") REFERENCES "appointments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "visits" ADD CONSTRAINT "visits_workId_fkey" FOREIGN KEY ("workId") REFERENCES "works"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
