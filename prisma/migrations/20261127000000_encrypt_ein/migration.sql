-- El EIN pasa a guardarse cifrado; la unicidad se mueve a un HMAC. Las filas
-- existentes las cifra scripts/encrypt-eins.ts (SQL no tiene la clave).
DROP INDEX "lender_companies_ein_key";
ALTER TABLE "lender_companies" ADD COLUMN "einHash" TEXT;
CREATE UNIQUE INDEX "lender_companies_einHash_key" ON "lender_companies"("einHash");
