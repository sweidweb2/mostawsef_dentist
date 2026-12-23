-- Accounting reads every payment of a day, month or year by date.

-- CreateIndex
CREATE INDEX "payments_paidAt_idx" ON "payments"("paidAt");
