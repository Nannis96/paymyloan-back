import { z } from "zod";
import { paginationQuerySchema } from "@/validations/pagination";

const money = z.coerce.number().positive("Amount must be positive");

// BE-067. Sin Stripe (A-3 sigue bloqueado) — solo canales que el Lender
// concilia a mano; ACH/CARD quedan para BE-065/066 cuando Stripe se
// desbloquee (09-pagos.md §9.5: "Registrar pago manual (wire/cheque)": solo
// LENDER, en sus propios contratos).
export const createManualPaymentSchema = z.object({
  amount: money,
  method: z.enum(["WIRE", "CHECK", "MANUAL"]).default("MANUAL"),
  occurredAt: z.coerce.date().optional(),
  notes: z.string().trim().max(1000).optional(),
  // Solo ADMIN: condona la mora pendiente (el Lender tardó en registrar el pago).
  waiveLateFee: z.boolean().optional(),
});
export type CreateManualPaymentInput = z.infer<typeof createManualPaymentSchema>;

// BE-071. `reason` obligatorio y auditado — mismo patrón que
// cancelContractSchema (BE-056).
export const reverseTransactionSchema = z.object({
  reason: z.string().trim().min(1, "reason is required").max(1000),
});
export type ReverseTransactionInput = z.infer<typeof reverseTransactionSchema>;

// Abono a capital / liquidación anticipada. El Lender las ejecuta; el
// Borrower las solicita (el Lender confirma o rechaza).
export const createPrepaymentSchema = createManualPaymentSchema.omit({ waiveLateFee: true });
export type CreatePrepaymentInput = z.infer<typeof createPrepaymentSchema>;

export const createPayoffSchema = createManualPaymentSchema.omit({ amount: true, waiveLateFee: true });
export type CreatePayoffInput = z.infer<typeof createPayoffSchema>;

export const payoffQuoteQuerySchema = z.object({ asOf: z.coerce.date().optional() });
export type PayoffQuoteQuery = z.infer<typeof payoffQuoteQuerySchema>;

export const rejectPaymentRequestSchema = z.object({ reason: z.string().trim().min(1).max(1000).optional() });
export type RejectPaymentRequestInput = z.infer<typeof rejectPaymentRequestSchema>;

// BE-069.
export const listTransactionsQuerySchema = paginationQuerySchema;
export type ListTransactionsQuery = z.infer<typeof listTransactionsQuerySchema>;

// BE-072. `contractId`/`action`/`entityType` opcionales — sin filtro
// aplican todos los que el rol pueda ver.
export const listAuditLogsQuerySchema = paginationQuerySchema.extend({
  contractId: z.string().trim().min(1).optional(),
  action: z.string().trim().min(1).optional(),
  entityType: z.string().trim().min(1).optional(),
  // AB-14: rango por createdAt (ISO 8601; `to` inclusivo) y actor.
  actorId: z.string().uuid().optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
});
export type ListAuditLogsQuery = z.infer<typeof listAuditLogsQuerySchema>;
