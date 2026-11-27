import { createHmac, hkdfSync } from "node:crypto";
import { env } from "@/config/env";
import { open, parseKey, seal } from "@/lib/aesGcm";

// El EIN se guarda cifrado (AES-256-GCM, IV aleatorio) en la columna `ein`.
// Como el mismo EIN da un cifrado distinto cada vez, la unicidad y la
// búsqueda van por `einHash` (HMAC, determinista). De EIN_ENCRYPTION_KEY
// salen dos subclaves independientes (HKDF), una para cada uso.
// ponytail: sin rotación de clave; el prefijo "v1." deja lugar para una "v2".

const PREFIX = "v1.";
const IV_BYTES = 12;
const TAG_BYTES = 16;

function subKey(purpose: "encrypt" | "hash"): Buffer {
  const master = parseKey(env.einEncryptionKey, "EIN_ENCRYPTION_KEY");
  return Buffer.from(hkdfSync("sha256", master, "", `ein:${purpose}`, 32));
}

export function encryptEin(ein: string): string {
  const { iv, ciphertext, authTag } = seal(subKey("encrypt"), Buffer.from(ein, "utf8"));
  return PREFIX + Buffer.concat([iv, ciphertext, authTag]).toString("base64");
}

// Un valor sin prefijo es una fila anterior al cifrado: se devuelve tal cual
// hasta que corra scripts/encrypt-eins.ts.
export function decryptEin(stored: string): string {
  if (!stored.startsWith(PREFIX)) return stored;
  const data = Buffer.from(stored.slice(PREFIX.length), "base64");
  return open(subKey("encrypt"), data.subarray(0, IV_BYTES), data.subarray(IV_BYTES, -TAG_BYTES), data.subarray(-TAG_BYTES)).toString("utf8");
}

export function hashEin(ein: string): string {
  return createHmac("sha256", subKey("hash")).update(ein).digest("hex");
}

/** Las dos columnas de LenderCompany: se escriben siempre juntas. */
export const einColumns = (ein: string) => ({ ein: encryptEin(ein), einHash: hashEin(ein) });
