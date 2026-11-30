-- Remboursement rattaché (facultativement) à un cadeau
ALTER TABLE "Repayment" ADD COLUMN "giftId" TEXT;

CREATE INDEX "Repayment_giftId_idx" ON "Repayment"("giftId");

ALTER TABLE "Repayment" ADD CONSTRAINT "Repayment_giftId_fkey" FOREIGN KEY ("giftId") REFERENCES "Gift"("id") ON DELETE SET NULL ON UPDATE CASCADE;
