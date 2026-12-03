import type { Prisma } from "@prisma/client";
import { prisma } from "@/db/prisma";

// BE-020. `AuditLog.action` es `String` a nivel de Postgres (nunca un enum
// de BD — ver Docs/plan/04-base-de-datos.md §4.3, motivo: un enum obligaría
// a una migración de schema por cada evento nuevo). El control de qué
// valores son válidos vive acá, en un union type de TypeScript — mismo
// balance de trade-offs que ya documentó PAYMYLOAN_DATABASE_DESIGN.md §5.12.
export type AuditAction =
  // Identidad
  | "USER_LOGIN_SUCCESS"
  | "USER_LOGIN_FAILED"
  | "USER_2FA_ENABLED"
  | "USER_2FA_DISABLED"
  | "USER_PASSWORD_CHANGED"
  | "USER_EMAIL_CHANGED"
  | "USER_ACTIVATED"
  | "USER_DEACTIVATED"
  // Prestamistas / empresas
  | "LENDER_CREATED"
  | "LENDER_UPDATED"
  | "LENDER_DELETED"
  | "LENDER_ALERT_SENT"
  | "LENDER_COMPANY_CREATED"
  | "LENDER_COMPANY_UPDATED"
  | "LENDER_COMPANY_SUSPENDED"
  | "LENDER_COMPANY_DELETED"
  // Deudores
  | "BORROWER_CREATED"
  | "BORROWER_UPDATED"
  | "BORROWER_DELETED"
  | "BORROWER_LINKED_TO_LENDER"
  | "BORROWER_UNLINKED_FROM_LENDER"
  // Bookkeeper
  | "BOOKKEEPER_CREATED"
  | "BOOKKEEPER_LINKED_TO_LENDER"
  | "BOOKKEEPER_UNLINKED_FROM_LENDER"
  // Insurance Company
  | "INSURANCE_COMPANY_CREATED"
  | "INSURANCE_COMPANY_LINKED_TO_CONTRACT"
  // Propiedad
  | "PROPERTY_CREATED"
  | "PROPERTY_UPDATED"
  // Contratos (Fase 6)
  | "CONTRACT_CREATED"
  | "CONTRACT_IMPORTED"
  | "CONTRACT_UPDATED"
  | "CONTRACT_DELETED"
  | "CONTRACT_BORROWER_ADDED"
  | "CONTRACT_BORROWER_REMOVED"
  | "CONTRACT_TERMS_PROPOSED"
  | "CONTRACT_TERMS_SUBMITTED"
  | "CONTRACT_TERMS_ACCEPTED"
  | "CONTRACT_TERMS_REJECTED"
  | "CONTRACT_FEE_ITEM_ADDED"
  | "CONTRACT_FEE_ITEM_REMOVED"
  | "CONTRACT_ACTIVATED"
  | "CONTRACT_CANCELLED"
  | "CONTRACT_MARKED_DELINQUENT"
  | "CONTRACT_DELINQUENCY_RESOLVED"
  | "LATE_FEE_ASSESSED"
  // Marketplace (Fase 13)
  | "LOAN_REQUEST_CREATED"
  | "LOAN_REQUEST_UPDATED"
  | "LOAN_REQUEST_PUBLISHED"
  | "LOAN_REQUEST_WITHDRAWN"
  | "LOAN_REQUEST_TARGET_ADDED"
  | "LOAN_REQUEST_TARGET_REMOVED"
  | "LOAN_QUOTE_SUBMITTED"
  | "LOAN_QUOTE_WITHDRAWN"
  | "LOAN_QUOTE_NEGOTIATED"
  | "LOAN_QUOTE_SELECTED"
  // Verificación de entidades (Fase 16, AD-003)
  | "VERIFICATION_SUBMITTED"
  | "VERIFICATION_APPROVED"
  | "VERIFICATION_REJECTED"
  // Pagos
  | "TRANSACTION_CREATED"
  | "TRANSACTION_SUCCEEDED"
  | "TRANSACTION_RETURNED"
  | "PAYMENT_METHOD_ADDED"
  | "PAYMENT_METHOD_REMOVED"
  // Documentos (PB-002)
  | "DOCUMENT_UPLOADED"
  | "DOCUMENT_DELETED"
  | "DOCUMENT_REPLACED"
  | "DOCUMENT_SIGNED_CONFIRMED"
  // Suscripciones (Fase 20)
  | "SUBSCRIPTION_STARTED"
  | "SUBSCRIPTION_PAID"
  | "SUBSCRIPTION_CANCELLED"
  | "SUBSCRIPTION_GRANTED"
  // Afiliados (Fase 21)
  | "AFFILIATE_REQUESTED"
  | "AFFILIATE_APPROVED"
  | "AFFILIATE_REJECTED"
  | "AFFILIATE_SUSPENDED"
  | "AFFILIATE_DEACTIVATED"
  | "AFFILIATE_TERMS_UPDATED"
  | "AFFILIATE_COMMISSION_EARNED"
  | "AFFILIATE_COMMISSION_PAID"
  | "AFFILIATE_COMMISSION_VOIDED"
  // Acceso
  | "ACCESS_DENIED";

export interface LogAuditEventInput {
  action: AuditAction;
  entityType: string;
  entityId?: string;
  /** Nulo si el actor es del sistema (job, webhook) — en ese caso pasar `systemActorLabel`. */
  actorUserId?: string;
  systemActorLabel?: string;
  lenderCompanyId?: string;
  contractId?: string;
  metadata?: Prisma.InputJsonValue;
  ipAddress?: string;
  userAgent?: string;
}

// Único punto de escritura de AuditLog (BE-020): la tabla es de solo
// inserción, así que este helper nunca actualiza ni borra, solo crea.
export async function logAuditEvent(input: LogAuditEventInput): Promise<void> {
  await prisma.auditLog.create({
    data: {
      action: input.action,
      entityType: input.entityType,
      entityId: input.entityId,
      actorUserId: input.actorUserId,
      isSystemActor: input.actorUserId === undefined,
      systemActorLabel: input.systemActorLabel,
      lenderCompanyId: input.lenderCompanyId,
      contractId: input.contractId,
      metadata: input.metadata,
      ipAddress: input.ipAddress,
      userAgent: input.userAgent,
    },
  });
}
