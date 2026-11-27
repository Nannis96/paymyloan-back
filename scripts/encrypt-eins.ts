import { encryptLegacyEins } from "@/db/encryptLegacyEins";
import { prisma } from "@/db/prisma";

encryptLegacyEins()
  .then((counts) => console.log("EIN cifrados:", counts))
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
