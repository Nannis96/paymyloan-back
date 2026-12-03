ALTER TABLE "documents"
  ADD COLUMN "category" TEXT,
  ADD COLUMN "requiresSignature" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "signedAt" TIMESTAMP(3),
  ADD COLUMN "signedByUserId" UUID,
  ADD COLUMN "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

CREATE UNIQUE INDEX "documents_contractId_category_key" ON "documents"("contractId", "category");
