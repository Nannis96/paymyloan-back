import { prisma } from "@/db/prisma";
import { einColumns, encryptEin } from "@/lib/einCrypto";

// Cifra los EIN guardados en texto plano. Idempotente: solo toca filas sin cifrar.
export async function encryptLegacyEins() {
  const where = { NOT: { ein: { startsWith: "v1." } } };
  const select = { id: true, ein: true };

  const companies = await prisma.lenderCompany.findMany({ where, select });
  for (const row of companies) {
    await prisma.lenderCompany.update({ where: { id: row.id }, data: einColumns(row.ein) });
  }

  const requests = await prisma.verificationRequest.findMany({ where, select });
  for (const row of requests) {
    await prisma.verificationRequest.update({ where: { id: row.id }, data: { ein: encryptEin(row.ein) } });
  }

  return { companies: companies.length, verificationRequests: requests.length };
}
