-- AlterTable
ALTER TABLE "loan_quotes" ADD COLUMN "negotiationStartedAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "loan_quote_rounds" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "loanQuoteId" UUID NOT NULL,
    "authorRole" "MessageSenderRole" NOT NULL,
    "principalAmount" DECIMAL(14,2) NOT NULL,
    "interestRate" DECIMAL(6,3) NOT NULL,
    "amortizationTermMonths" INTEGER NOT NULL,
    "message" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "loan_quote_rounds_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "loan_quote_rounds_loanQuoteId_createdAt_idx" ON "loan_quote_rounds"("loanQuoteId", "createdAt");

-- AddForeignKey
ALTER TABLE "loan_quote_rounds" ADD CONSTRAINT "loan_quote_rounds_loanQuoteId_fkey" FOREIGN KEY ("loanQuoteId") REFERENCES "loan_quotes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Las cotizaciones ya existentes arrancan su historial con la oferta vigente.
INSERT INTO "loan_quote_rounds" ("loanQuoteId", "authorRole", "principalAmount", "interestRate", "amortizationTermMonths", "message", "createdAt")
SELECT "id", 'LENDER', "principalAmount", "interestRate", "amortizationTermMonths", "message", "updatedAt" FROM "loan_quotes";
