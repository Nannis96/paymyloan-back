import { describe, expect, it } from "vitest";
import { encryptLegacyEins } from "@/db/encryptLegacyEins";
import { prisma } from "@/db/prisma";
import { createTestLenderCompany } from "@/db/testFixtures";
import { decryptEin, hashEin } from "@/lib/einCrypto";

describe("encryptLegacyEins", () => {
  it("cifra las filas en texto plano de ambas tablas y repetirlo no las toca", async () => {
    const { lenderCompany } = await createTestLenderCompany();
    // Fila como las que había antes del cifrado.
    const plain = `legacy-${lenderCompany.id}`;
    await prisma.lenderCompany.update({ where: { id: lenderCompany.id }, data: { ein: plain, einHash: null } });

    await encryptLegacyEins();

    const company = await prisma.lenderCompany.findUniqueOrThrow({ where: { id: lenderCompany.id } });
    expect(company.ein).toMatch(/^v1\./);
    expect(decryptEin(company.ein)).toBe(plain);
    expect(company.einHash).toBe(hashEin(plain));
    const request = await prisma.verificationRequest.findFirstOrThrow({ where: { lenderCompanyId: lenderCompany.id } });
    expect(request.ein).toMatch(/^v1\./);
    expect(await encryptLegacyEins()).toEqual({ companies: 0, verificationRequests: 0 });
  });
});
