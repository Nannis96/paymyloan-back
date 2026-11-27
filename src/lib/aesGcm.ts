import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

// AES-256-GCM compartido por documentCrypto y einCrypto.

const ALGORITHM = "aes-256-gcm";
const IV_BYTES = 12;

export function parseKey(base64: string, name: string): Buffer {
  const key = Buffer.from(base64, "base64");
  if (key.length !== 32) {
    throw new Error(`${name} must be 32 bytes encoded in base64`);
  }
  return key;
}

export function seal(key: Buffer, plaintext: Buffer) {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv(ALGORITHM, key, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  return { iv, ciphertext, authTag: cipher.getAuthTag() };
}

/** Lanza si la clave no coincide o el dato fue alterado. */
export function open(key: Buffer, iv: Buffer, ciphertext: Buffer, authTag: Buffer): Buffer {
  const decipher = createDecipheriv(ALGORITHM, key, iv, { authTagLength: 16 });
  decipher.setAuthTag(authTag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
}
