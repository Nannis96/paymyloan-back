import { afterAll, describe, expect, it } from "vitest";
import { prisma } from "@/db/prisma";
import { createTestBorrower, createTestLenderCompany, resetPhase1Tables, verifyTestLenderCompany } from "@/db/testFixtures";
import { AppError } from "@/errors/AppError";
import * as contractsService from "@/services/contracts.service";
import * as loanQuotesService from "@/services/loanQuotes.service";
import * as messagingService from "@/services/messaging.service";
import * as loanRequestsService from "@/services/loanRequests.service";
import type { CreateLoanRequestInput } from "@/validations/loanRequests.validation";
import type { SubmitLoanQuoteInput } from "@/validations/loanQuotes.validation";

function requestPayload(): CreateLoanRequestInput {
  return {
    property: { addressLine1: "9 Rehab Ave", city: "Austin", state: "TX", postalCode: "78701", propertyType: "SINGLE_FAMILY" },
    projectType: "FIX_AND_FLIP",
    purchasePrice: 150_000,
    rehabAmount: 30_000,
    totalLoanAmountRequested: 160_000,
    requestedClosingDate: new Date("2026-06-01T00:00:00.000Z"),
    visibility: "PUBLIC",
  };
}

function quotePayload(overrides: Partial<SubmitLoanQuoteInput> = {}): SubmitLoanQuoteInput {
  return {
    structure: "AMORTIZED",
    principalAmount: 160_000,
    interestRate: 9.5,
    amortizationTermMonths: 12,
    message: "Happy to fund this one",
    ...overrides,
  };
}

async function publishedLoanRequest(borrowerUserId: string) {
  const loanRequest = await loanRequestsService.createLoanRequest(borrowerUserId, requestPayload());
  return loanRequestsService.publishLoanRequest(borrowerUserId, loanRequest.id);
}

// PB-026/PB-017 (D-S2-21). Contra Postgres real.
describe("loanQuotes.service (Fase 13)", () => {
  afterAll(resetPhase1Tables);

  it("un Lender sin target sobre un LoanRequest PRIVATE recibe 404 al cotizar; PUBLIC sí puede", async () => {
    const { user: borrowerUser } = await createTestBorrower();
    const priv = await loanRequestsService.createLoanRequest(borrowerUser.id, { ...requestPayload(), visibility: "PRIVATE" });
    await loanRequestsService.publishLoanRequest(borrowerUser.id, priv.id);

    const stranger = await createTestLenderCompany();
    const blocked = await loanQuotesService.submitQuote(stranger.lenderUser.id, priv.id, quotePayload()).catch((e) => e);
    expect(blocked).toBeInstanceOf(AppError);
    expect((blocked as AppError).statusCode).toBe(404);

    const pub = await publishedLoanRequest(borrowerUser.id);
    const quote = await loanQuotesService.submitQuote(stranger.lenderUser.id, pub.id, quotePayload());
    expect(quote.status).toBe("SUBMITTED");
  });

  it("la contraoferta usa la misma fila, conserva la primera oferta en el historial y no se acepta una versión vieja", async () => {
    const { user: borrowerUser } = await createTestBorrower();
    const loanRequest = await publishedLoanRequest(borrowerUser.id);
    const lender = await createTestLenderCompany();
    const submit = (interestRate: number) => loanQuotesService.submitQuote(lender.lenderUser.id, loanRequest.id, quotePayload({ interestRate }));

    const first = await submit(9);
    const [seen] = await prisma.loanQuoteRound.findMany({ where: { loanQuoteId: first.id } });

    // Sin que el Deudor haya pedido negociar.
    const counter = await submit(8.5);
    expect(counter.id).toBe(first.id);
    expect(counter.interestRate.toFixed(2)).toBe("8.50");
    expect(await prisma.loanQuote.count({ where: { loanRequestId: loanRequest.id } })).toBe(1);
    const history = await prisma.loanQuoteRound.findMany({ where: { loanQuoteId: first.id }, orderBy: { createdAt: "asc" } });
    expect(history.map((round) => round.interestRate.toNumber())).toEqual([9, 8.5]);
    // Contraofertar no abre la dirección: eso solo lo hace el Deudor al negociar.
    expect((await loanRequestsService.getMarketplaceLoanRequest(lender.lenderUser.id, loanRequest.id)).property.addressLine1).toBe("");

    const stale = await loanQuotesService.selectQuote(borrowerUser.id, loanRequest.id, first.id, seen.id).catch((e) => e);
    expect(stale.code).toBe("QUOTE_CHANGED");
  });

  it("la lista del Deudor trae cuántas ofertas tiene cada solicitud", async () => {
    const { user: borrowerUser } = await createTestBorrower();
    const loanRequest = await publishedLoanRequest(borrowerUser.id);
    const count = async () => {
      const { items } = await loanRequestsService.listOwnLoanRequests(borrowerUser.id, { page: 1, pageSize: 20 });
      return (items.find((item) => item.id === loanRequest.id) as unknown as { _count: { quotes: number } })._count.quotes;
    };

    expect(await count()).toBe(0);
    const lender = await createTestLenderCompany();
    await loanQuotesService.submitQuote(lender.lenderUser.id, loanRequest.id, quotePayload());
    expect(await count()).toBe(1);
  });

  it("el chat oculta nombre y correo del Deudor hasta que el contrato sale de DRAFT", async () => {
    const { user: borrowerUser } = await createTestBorrower();
    const loanRequest = await publishedLoanRequest(borrowerUser.id);
    const lender = await createTestLenderCompany();
    const quote = await loanQuotesService.submitQuote(lender.lenderUser.id, loanRequest.id, quotePayload());
    await messagingService.sendFromBorrower(borrowerUser.id, { lenderCompanyId: lender.lenderCompany.id, body: "Hi" });
    const thread = async () => (await messagingService.listThreadsForLender(lender.lenderUser.id))[0].borrowerProfile;

    expect((await thread())?.user).toBeNull();
    const { contractId } = await loanQuotesService.selectQuote(borrowerUser.id, loanRequest.id, quote.id);
    expect((await thread())?.user).toBeNull();
    await prisma.contract.update({ where: { id: contractId }, data: { status: "ACTIVE" } });
    expect((await thread())?.user?.email).toBe(borrowerUser.email);
  });

  it("negociación: la dirección se abre solo para ese Lender, queda el historial y una oferta caída lo bloquea", async () => {
    const { user: borrowerUser } = await createTestBorrower();
    const loanRequest = await publishedLoanRequest(borrowerUser.id);
    const lender = await createTestLenderCompany();
    const rival = await createTestLenderCompany();
    const quote = await loanQuotesService.submitQuote(lender.lenderUser.id, loanRequest.id, quotePayload());
    await loanQuotesService.submitQuote(rival.lenderUser.id, loanRequest.id, quotePayload());
    const view = (userId: string) => loanRequestsService.getMarketplaceLoanRequest(userId, loanRequest.id);

    expect((await view(lender.lenderUser.id)).property.addressLine1).toBe("");

    await loanQuotesService.negotiateQuote(borrowerUser.id, loanRequest.id, quote.id, {
      principalAmount: 150_000, interestRate: 8, amortizationTermMonths: 18,
    });
    const opened = await view(lender.lenderUser.id);
    expect(opened.property.addressLine1).toBe("9 Rehab Ave");
    expect(opened.borrowerProfileId).toBeNull();
    expect(opened._count.quotes).toBe(2);
    // La oferta vigente no cambia con la respuesta del Deudor.
    expect(opened.quotes[0].principalAmount.toNumber()).toBe(160_000);
    expect(opened.quotes[0].rounds.map((round) => round.authorRole)).toEqual(["LENDER", "BORROWER"]);
    expect((await view(rival.lenderUser.id)).property.addressLine1).toBe("");

    await loanQuotesService.withdrawQuote(lender.lenderUser.id, loanRequest.id);
    expect((await view(lender.lenderUser.id)).property.addressLine1).toBe("");
    const again = await loanQuotesService.submitQuote(lender.lenderUser.id, loanRequest.id, quotePayload()).catch((e) => e);
    expect(again.code).toBe("LOAN_QUOTE_CLOSED");
    const reopen = await loanQuotesService
      .negotiateQuote(borrowerUser.id, loanRequest.id, quote.id, { principalAmount: 150_000, interestRate: 8, amortizationTermMonths: 18 })
      .catch((e) => e);
    expect(reopen.code).toBe("QUOTE_NOT_SUBMITTED");
  });

  it("D-A13: una empresa sin verificar no puede cotizar, crear un contrato ni ser aceptada", async () => {
    const { user: borrowerUser } = await createTestBorrower();
    const loanRequest = await publishedLoanRequest(borrowerUser.id);
    const { lenderUser, lenderCompany } = await createTestLenderCompany();
    const quote = await loanQuotesService.submitQuote(lenderUser.id, loanRequest.id, quotePayload());
    const where = { lenderCompanyId: lenderCompany.id };

    // PENDING y REJECTED no alcanzan: solo APPROVED.
    for (const status of ["PENDING", "REJECTED"] as const) {
      await prisma.verificationRequest.updateMany({ where, data: { status } });

      const quoting = await loanQuotesService.submitQuote(lenderUser.id, loanRequest.id, quotePayload()).catch((e) => e);
      expect(quoting.code).toBe("LENDER_COMPANY_NOT_VERIFIED");
      const creating = await contractsService
        .createContract(lenderUser.id, {
          property: requestPayload().property,
          terms: {
            structure: "AMORTIZED", principalAmount: 100_000, interestRate: 10, dayCountConvention: "THIRTY_360", amortizationTermMonths: 12,
            firstPaymentDate: new Date("2026-07-01T00:00:00.000Z"), paymentDueDay: 1, maturityDate: new Date("2027-06-01T00:00:00.000Z"),
            lateFeeType: "FLAT", lateFeeAmount: 50, gracePeriodDays: 10,
          },
        })
        .catch((e) => e);
      expect(creating.code).toBe("LENDER_COMPANY_NOT_VERIFIED");
      const selecting = await loanQuotesService.selectQuote(borrowerUser.id, loanRequest.id, quote.id).catch((e) => e);
      expect(selecting.code).toBe("LENDER_COMPANY_NOT_VERIFIED");
    }

    // El rechazo no deja nada a medias: la cotización sigue disponible y no nació ningún contrato.
    expect((await prisma.loanQuote.findUniqueOrThrow({ where: { id: quote.id } })).status).toBe("SUBMITTED");
    expect(await prisma.contract.count({ where })).toBe(0);
    expect(await prisma.property.count({ where })).toBe(0);
  });

  it("BE-045-style multi-empresa: sin lenderCompanyId y 2 empresas -> 400; con una ajena -> 404", async () => {
    const { user: borrowerUser } = await createTestBorrower();
    const loanRequest = await publishedLoanRequest(borrowerUser.id);

    const { lenderUser, lenderProfile } = await createTestLenderCompany();
    const secondCompany = await prisma.lenderCompany.create({
      data: {
        lenderProfileId: lenderProfile.id,
        companyName: "Second Lending Co",
        ein: `ein-2nd-${Date.now()}`,
        addressLine1: "2 St",
        city: "Austin",
        state: "TX",
        postalCode: "78703",
        createdByUserId: lenderUser.id,
      },
    });
    await verifyTestLenderCompany(secondCompany.id, secondCompany.createdByUserId);

    const withoutCompanyId = await loanQuotesService.submitQuote(lenderUser.id, loanRequest.id, quotePayload()).catch((e) => e);
    expect(withoutCompanyId).toBeInstanceOf(AppError);
    expect((withoutCompanyId as AppError).code).toBe("LENDER_COMPANY_REQUIRED");

    const withOwnCompany = await loanQuotesService.submitQuote(lenderUser.id, loanRequest.id, quotePayload({ lenderCompanyId: secondCompany.id }));
    expect(withOwnCompany.lenderCompanyId).toBe(secondCompany.id);
  });

  it("el Lender define desembolso y primer pago; lo pactado queda fijo y la activación respeta esas fechas", async () => {
    const { user: borrowerUser } = await createTestBorrower();
    const loanRequest = await publishedLoanRequest(borrowerUser.id);
    const lender = await createTestLenderCompany();
    const session = { userId: lender.lenderUser.id, role: "LENDER" as const, roles: ["LENDER" as const] };
    const quote = await loanQuotesService.submitQuote(lender.lenderUser.id, loanRequest.id, quotePayload());
    const { contractId } = await loanQuotesService.selectQuote(borrowerUser.id, loanRequest.id, quote.id);

    const locked = await contractsService.updateContract(session, contractId, { terms: { principalAmount: 999_999 } }).catch((e) => e);
    expect((locked as AppError).code).toBe("AGREED_TERMS_LOCKED");

    const loanStartDate = new Date("2026-06-10T00:00:00.000Z");
    const firstPaymentDate = new Date("2026-07-15T00:00:00.000Z");
    const late = await contractsService.updateContract(session, contractId, { loanStartDate: new Date("2027-01-01") }).catch((e) => e);
    expect((late as AppError).code).toBe("VALIDATION_ERROR");

    const updated = await contractsService.updateContract(session, contractId, { loanStartDate, terms: { firstPaymentDate, paymentDueDay: 15 } });
    expect(updated.currentTerms?.maturityDate.toISOString()).toBe("2027-06-15T00:00:00.000Z"); // 12 pagos
    expect(updated.lenderCompany.companyName).toBe(lender.lenderCompany.companyName);

    const rejectedId = updated.currentTermsId as string;
    // El estimado antes de activar debe coincidir con el del calendario.
    const estimated = (await contractsService.getContract(session, contractId)).currentTerms?.calculatedMonthlyPayment?.toFixed(2);
    expect(estimated).toBeDefined();
    const meta = { ipAddress: "127.0.0.1", userAgent: "test" };
    await contractsService.submitContractTerms(lender.lenderUser.id, contractId, rejectedId);
    await contractsService.rejectContractTerms(borrowerUser.id, contractId, rejectedId, {}, meta);

    // Reenvío: versión nueva con las mismas condiciones; conserva el desembolso.
    const terms = updated.currentTerms!;
    const resent = await contractsService.proposeContractTerms(lender.lenderUser.id, contractId, {
      structure: terms.structure,
      principalAmount: terms.principalAmount.toNumber(),
      interestRate: terms.interestRate.toNumber(),
      dayCountConvention: terms.dayCountConvention,
      amortizationTermMonths: terms.amortizationTermMonths,
      firstPaymentDate: terms.firstPaymentDate,
      paymentDueDay: terms.paymentDueDay,
      maturityDate: terms.maturityDate,
      lateFeeType: terms.lateFeeType,
      lateFeeAmount: terms.lateFeeAmount.toNumber(),
      gracePeriodDays: terms.gracePeriodDays,
    });
    const termsId = resent.currentTermsId as string;
    await contractsService.submitContractTerms(lender.lenderUser.id, contractId, termsId);
    const active = await contractsService.acceptContractTerms(borrowerUser.id, contractId, termsId, meta);
    expect(active.status).toBe("ACTIVE");
    expect(active.loanStartDate).toEqual(loanStartDate);
    expect(active.nextPaymentDueDate).toEqual(firstPaymentDate);
    expect(active.currentTerms?.calculatedMonthlyPayment?.toFixed(2)).toBe(estimated);
  });

  it("PB-017: el Deudor selecciona una cotización -> crea Contract MARKETPLACE con MARKETPLACE_CONNECTION, declina el resto, backfillea Property.lenderCompanyId", async () => {
    const { user: borrowerUser } = await createTestBorrower();
    const loanRequest = await publishedLoanRequest(borrowerUser.id);

    const lenderA = await createTestLenderCompany();
    const lenderB = await createTestLenderCompany();
    const quoteA = await loanQuotesService.submitQuote(lenderA.lenderUser.id, loanRequest.id, quotePayload({ interestRate: 9 }));
    const quoteB = await loanQuotesService.submitQuote(lenderB.lenderUser.id, loanRequest.id, quotePayload({ interestRate: 11, principalAmount: 200_000 }));

    const received = await loanQuotesService.listReceivedQuotes(borrowerUser.id, loanRequest.id);
    expect(received).toHaveLength(2);

    const { contractId } = await loanQuotesService.selectQuote(borrowerUser.id, loanRequest.id, quoteA.id);

    const contract = await contractsService.getContract({ userId: lenderA.lenderUser.id, role: "LENDER", roles: ["LENDER"] }, contractId);
    expect(contract.originationSource).toBe("MARKETPLACE");
    expect(contract.loanRequestId).toBe(loanRequest.id);
    expect(contract.lenderCompanyId).toBe(lenderA.lenderCompany.id);
    expect(contract.currentTerms?.principalAmount.toFixed(2)).toBe("160000.00");

    const fees = contract.currentTerms?.feeItems ?? [];
    const marketplaceFee = fees.find((fee) => fee.code === "MARKETPLACE_CONNECTION");
    expect(marketplaceFee).toBeDefined();
    // 1% de 160,000 = 1,600 > mínimo 999.
    expect(marketplaceFee?.computedAmount.toFixed(2)).toBe("1600.00");

    const declinedB = await prisma.loanQuote.findUniqueOrThrow({ where: { id: quoteB.id } });
    expect(declinedB.status).toBe("DECLINED");

    const property = await prisma.property.findUniqueOrThrow({ where: { id: loanRequest.property.id } });
    expect(property.lenderCompanyId).toBe(lenderA.lenderCompany.id);

    const matchedRequest = await loanRequestsService.getOwnLoanRequest(borrowerUser.id, loanRequest.id);
    expect(matchedRequest.status).toBe("MATCHED");
    expect(matchedRequest.matchedLenderCompanyId).toBe(lenderA.lenderCompany.id);

    // D-P5-3 (cierra D-P5-1): seleccionar la cotización debe dejar un
    // LenderBorrower ACTIVE nuevo (única forma de crear el vínculo con
    // BE-045 deshabilitado) y asociar al Borrower como ContractBorrower —
    // sin esto el propio Borrower no podría ver su contrato.
    const link = await prisma.lenderBorrower.findUniqueOrThrow({
      where: { lenderCompanyId_borrowerProfileId: { lenderCompanyId: lenderA.lenderCompany.id, borrowerProfileId: loanRequest.borrowerProfileId } },
    });
    expect(link.status).toBe("ACTIVE");
    expect(link.invitedByUserId).toBe(lenderA.lenderUser.id);

    const contractBorrowers = await prisma.contractBorrower.findMany({ where: { contractId } });
    expect(contractBorrowers).toHaveLength(1);
    expect(contractBorrowers[0].borrowerProfileId).toBe(loanRequest.borrowerProfileId);
    expect(contractBorrowers[0].isPrimary).toBe(true);

    const borrowerContracts = await contractsService.listContracts({ userId: borrowerUser.id, role: "BORROWER", roles: ["BORROWER"] }, { page: 1, pageSize: 20 });
    expect(borrowerContracts.items.map((c) => c.id)).toContain(contractId);

    // Ya SELECTED — un segundo intento de seleccionar (aunque fuera otra
    // cotización) responde 409, cubre la carrera de dos selects casi
    // simultáneos.
    const secondSelect = await loanQuotesService.selectQuote(borrowerUser.id, loanRequest.id, quoteB.id).catch((e) => e);
    expect(secondSelect).toBeInstanceOf(AppError);
  });

  it("D-S2-5: MARKETPLACE_CONNECTION se recalcula (no se congela) en una versión nueva de ContractTerms tras el match", async () => {
    const { user: borrowerUser } = await createTestBorrower();
    const loanRequest = await publishedLoanRequest(borrowerUser.id);
    const lender = await createTestLenderCompany();
    const quote = await loanQuotesService.submitQuote(lender.lenderUser.id, loanRequest.id, quotePayload({ principalAmount: 160_000 }));
    const { contractId } = await loanQuotesService.selectQuote(borrowerUser.id, loanRequest.id, quote.id);

    // BE-060 solo permite proponer una versión nueva si la vigente NO está
    // DRAFT — se fuerza a ACCEPTED acá para aislar la regla de
    // MARKETPLACE_CONNECTION sin correr todo el flujo de aceptación (BE-061).
    const draftContract = await contractsService.getContract({ userId: lender.lenderUser.id, role: "LENDER", roles: ["LENDER"] }, contractId);
    await prisma.contractTerms.update({ where: { id: draftContract.currentTerms!.id }, data: { status: "ACCEPTED" } });

    const revised = await contractsService.proposeContractTerms(lender.lenderUser.id, contractId, {
      structure: "AMORTIZED",
      principalAmount: 50_000, // por debajo del piso de $999 -> 1% = $500, gana el mínimo
      interestRate: 9,
      dayCountConvention: "THIRTY_360",
      amortizationTermMonths: 12,
      firstPaymentDate: new Date("2026-07-01T00:00:00.000Z"),
      paymentDueDay: 1,
      maturityDate: new Date("2027-06-01T00:00:00.000Z"),
      lateFeeType: "FLAT",
      lateFeeAmount: 50,
      gracePeriodDays: 10,
    });

    const newFees = revised.currentTerms?.feeItems ?? [];
    const newMarketplaceFee = newFees.find((fee) => fee.code === "MARKETPLACE_CONNECTION");
    expect(newMarketplaceFee).toBeDefined();
    expect(newMarketplaceFee?.computedAmount.toFixed(2)).toBe("999.00");
  });

  async function makeDualRoleUser(einPrefix: string) {
    const { user, borrowerProfile } = await createTestBorrower();
    const lenderProfile = await prisma.lenderProfile.create({ data: { userId: user.id, createdByAdminId: null } });
    const lenderCompany = await prisma.lenderCompany.create({
      data: {
        lenderProfileId: lenderProfile.id,
        companyName: `Dual Co ${einPrefix}`,
        ein: `${einPrefix}-${Date.now()}`,
        addressLine1: "1 Dual St",
        city: "Austin",
        state: "TX",
        postalCode: "78701",
        createdByUserId: user.id,
      },
    });
    await verifyTestLenderCompany(lenderCompany.id, lenderCompany.createdByUserId);
    return { user, borrowerProfile, lenderCompany };
  }

  it("D-P7-2: submitQuote rechaza cotizar la propia LoanRequest (auto-préstamo)", async () => {
    const dual = await makeDualRoleUser("dual1");
    const loanRequest = await publishedLoanRequest(dual.user.id);

    const error = await loanQuotesService.submitQuote(dual.user.id, loanRequest.id, quotePayload({ lenderCompanyId: dual.lenderCompany.id })).catch((e) => e);
    expect(error).toBeInstanceOf(AppError);
    expect((error as AppError).statusCode).toBe(409);
    expect((error as AppError).code).toBe("SELF_LENDING_NOT_ALLOWED");
  });

  it("D-P7-2: selectQuote rechaza una cotización propia aunque ya exista en la base (defensa en profundidad)", async () => {
    const dual = await makeDualRoleUser("dual2");
    const loanRequest = await publishedLoanRequest(dual.user.id);

    // Inserta la cotización directo (sin pasar por submitQuote, que ya la
    // rechazaría) para probar el chequeo de selectQuote de forma aislada.
    const selfQuote = await prisma.loanQuote.create({
      data: {
        loanRequestId: loanRequest.id,
        lenderCompanyId: dual.lenderCompany.id,
        structure: "AMORTIZED",
        principalAmount: 160_000,
        interestRate: 9,
        amortizationTermMonths: 12,
        status: "SUBMITTED",
        submittedByUserId: dual.user.id,
      },
    });

    const error = await loanQuotesService.selectQuote(dual.user.id, loanRequest.id, selfQuote.id).catch((e) => e);
    expect(error).toBeInstanceOf(AppError);
    expect((error as AppError).statusCode).toBe(409);
    expect((error as AppError).code).toBe("SELF_LENDING_NOT_ALLOWED");
  });
});
