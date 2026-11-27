import { PHASE_PRODUCTION_BUILD } from "next/constants";

// Punto único de lectura de variables de entorno. El resto del código
// importa `env`, nunca `process.env` directamente, para que agregar una
// variable nueva sea un cambio en un solo lugar y con tipos.
//
// Fail-fast (BE-002): en NODE_ENV=production, si falta alguna de las
// variables realmente obligatorias, el proceso lanza al importar este
// módulo — antes de que Prisma o cualquier otra pieza fallen más adelante
// con un error menos claro. En desarrollo/test se usan placeholders
// inseguros para no bloquear el flujo local (nunca llegan a producción,
// justamente porque ahí sí se exige el valor real).

export const REQUIRED_IN_PRODUCTION = ["JWT_ACCESS_SECRET", "JWT_REFRESH_SECRET", "DATABASE_URL", "DOCUMENTS_MASTER_KEY", "EIN_ENCRYPTION_KEY"] as const;

export function assertRequiredInProduction(source: NodeJS.ProcessEnv): void {
  if (source.NODE_ENV !== "production") return;
  const missing = REQUIRED_IN_PRODUCTION.filter((name) => !source[name]);
  if (missing.length > 0) {
    throw new Error(`Faltan variables de entorno obligatorias en producción: ${missing.join(", ")}`);
  }
}

// `next build` fuerza NODE_ENV=production para bundlear en modo optimizado
// (fase PHASE_PRODUCTION_BUILD), sin que el contenedor "builder" del
// Dockerfile tenga (ni deba tener) los secretos reales todavía — esos
// llegan recién al arrancar el contenedor "runner" en runtime, vía
// docker-compose. Sin este chequeo de fase, cualquier `pnpm run build`
// fallaría por secretos que legítimamente no existen todavía en esa etapa.
if (process.env.NEXT_PHASE !== PHASE_PRODUCTION_BUILD) {
  try {
    assertRequiredInProduction(process.env);
  } catch (error) {
    // El runtime de Next (Turbopack) atrapa un throw en la evaluación de
    // este módulo y sigue respondiendo requests degradado en vez de
    // terminar el proceso — verificado con el contenedor "runner": queda
    // "Up" y sirviendo 500s en bucle, no falla visiblemente. process.exit
    // fuerza el corte real que pide BE-002 (fail-fast, no zombie).
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  }
}

const nodeEnv = process.env.NODE_ENV ?? "development";
const isProduction = nodeEnv === "production";

// Placeholder evidente, nunca usado en producción (assertRequiredInProduction
// ya lanzó arriba si faltara ahí): evita que falte JWT_ACCESS_SECRET en dev
// rompa cada request en vez de solo advertir en el arranque.
function readSecret(name: string, devFallback: string): string {
  return process.env[name] ?? (isProduction ? "" : devFallback);
}

export const env = {
  nodeEnv,
  isProduction,
  isTest: nodeEnv === "test",

  // Auth (Fase 2)
  jwtAccessSecret: readSecret("JWT_ACCESS_SECRET", "dev-insecure-access-secret"),
  jwtAccessTtl: process.env.JWT_ACCESS_TTL ?? "15m",
  jwtRefreshTtl: process.env.JWT_REFRESH_TTL ?? "30d",
  bcryptCost: Number(process.env.BCRYPT_COST ?? 12),

  // CORS (BE-003)
  corsOrigin: process.env.CORS_ORIGIN ?? "http://localhost:3000",

  // 2FA (Fase 2)
  totpIssuer: process.env.TOTP_ISSUER ?? "PayMyLoan",
  // D-P4-4: interruptor temporal para probar el resto de la API sin tener
  // que activar 2FA en cada usuario de prueba. Seguro por default —
  // exigido (`true`) salvo que se ponga explícitamente en "false". Nunca se
  // toca en producción; se saca del todo cuando se retome la Fase 6+ con
  // 2FA obligatorio de verdad en el flujo de pruebas.
  requireTwoFactorForWrites: process.env.REQUIRE_TWO_FACTOR !== "false",

  // Correo transaccional (BE-006) — Resend, único proveedor implementado.
  emailApiKey: process.env.EMAIL_API_KEY ?? "",
  emailFrom: process.env.EMAIL_FROM ?? "servicing@paymyloan.ai",

  // Rate limiting (BE-005)
  rateLimitLoginMax: Number(process.env.RATE_LIMIT_LOGIN_MAX ?? 5),
  rateLimitLoginWindowMs: Number(process.env.RATE_LIMIT_LOGIN_WINDOW_MS ?? 900_000),

  // Documentos cifrados en S3 (PB-002). Credenciales de AWS: cadena estándar
  // del SDK (AWS_ACCESS_KEY_ID/AWS_SECRET_ACCESS_KEY o rol IAM), no pasan por acá.
  awsRegion: process.env.AWS_REGION ?? "us-east-2",
  s3Bucket: process.env.S3_BUCKET ?? "paymyloan-bucket",
  // 32 bytes en base64. Placeholder de dev = "dev-insecure-documents-key-32byt".
  documentsMasterKey: readSecret("DOCUMENTS_MASTER_KEY", "ZGV2LWluc2VjdXJlLWRvY3VtZW50cy1rZXktMzJieXQ="),

  // Cifrado del EIN (src/lib/einCrypto.ts). 32 bytes en base64. Placeholder
  // de dev = "dev-insecure-ein-key-32-bytes!!!".
  einEncryptionKey: readSecret("EIN_ENCRYPTION_KEY", "ZGV2LWluc2VjdXJlLWVpbi1rZXktMzItYnl0ZXMhISE="),

  // RentCast (autollenado de Property en Submit Deal). Opcional: sin key el lookup responde 503.
  rentcastApiKey: process.env.RENTCAST_API_KEY ?? "",

  // Suscripciones (Fase 20, Docs/plan/18-suscripciones.md §18.2).
  subscriptionPriceCents: Number(process.env.SUBSCRIPTION_PRICE_CENTS ?? 900),
  subscriptionTrialDays: Number(process.env.SUBSCRIPTION_TRIAL_DAYS ?? 7),
  subscriptionCurrency: process.env.SUBSCRIPTION_CURRENCY ?? "usd",
  // Tarifa única de verificación del Deudor (BorrowerApplication, D-S2-6): va a la plataforma.
  verificationFeeCents: Number(process.env.VERIFICATION_FEE_CENTS ?? 9900),
  billingMode: process.env.BILLING_MODE === "stripe" ? "stripe" : "simulated",
  // Freno (D-SU-8): en producción el cobro simulado queda apagado salvo opt-in explícito.
  allowSimulatedBilling: process.env.ALLOW_SIMULATED_BILLING === "true",

  // Afiliados (Fase 21, Docs/plan/19-afiliados.md §19.2).
  affiliateApprovalMode: process.env.AFFILIATE_APPROVAL_MODE === "self" ? "self" : "admin",
  affiliateDefaultCommissionType: process.env.AFFILIATE_DEFAULT_COMMISSION_TYPE === "FIXED" ? "FIXED" : "PERCENT",
  affiliateDefaultCommissionValue: Number(process.env.AFFILIATE_DEFAULT_COMMISSION_VALUE ?? 0),
  affiliateDefaultPayoutDelayDays: process.env.AFFILIATE_DEFAULT_PAYOUT_DELAY_DAYS ? Number(process.env.AFFILIATE_DEFAULT_PAYOUT_DELAY_DAYS) : null,
} as const;
