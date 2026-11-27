import { describe, expect, it } from "vitest";
import { decryptEin, einColumns, encryptEin, hashEin } from "@/lib/einCrypto";

describe("einCrypto", () => {
  it("cifra sin dejar el EIN a la vista y descifra al original", () => {
    const a = encryptEin("12-3456789");
    expect(a).not.toContain("3456789");
    expect(a).not.toBe(encryptEin("12-3456789"));
    expect(decryptEin(a)).toBe("12-3456789");
  });

  it("el hash es determinista y distingue EIN distintos", () => {
    expect(einColumns("12-3456789").einHash).toBe(hashEin("12-3456789"));
    expect(hashEin("12-3456780")).not.toBe(hashEin("12-3456789"));
  });

  it("rechaza un cifrado alterado y deja pasar filas aún sin cifrar", () => {
    const data = Buffer.from(encryptEin("12-3456789").slice(3), "base64");
    data[14] ^= 1;
    expect(() => decryptEin(`v1.${data.toString("base64")}`)).toThrow();
    expect(decryptEin("12-3456789")).toBe("12-3456789");
  });
});
