[← Índice del plan](README.md)  ·  [Anterior: 5. Qué NO debemos copiar de Owner](05-que-no-copiar-de-owner.md)  ·  [Siguiente: 7. Autenticación y autorización](07-autenticacion-y-autorizacion.md)

---

# 6. API — Endpoints por módulo

Convención: toda ruta requiere `Authorization: Bearer <access_token>` salvo que se indique "Público". "Rol" indica el/los roles permitidos; "Tenant" indica cómo se resuelve el aislamiento. Los detalles de request/response/validaciones/errores de cada endpoint viven en el ítem de backlog correspondiente (sección [13](13-backlog.md)) para no duplicar contenido — aquí se listan todos para tener el mapa completo del módulo.

## 6.1 Auth

| Método | Ruta | Rol | Notas |
|---|---|---|---|
| POST | `/api/auth/register` | Público | `D-P2-1`, nuevo — auto-registro de LENDER/BORROWER (`D-P1-10`); pide contraseña propia (`D-P2-6`); siempre 202 con el mismo mensaje, ver [§7.7](07-autenticacion-y-autorizacion.md#77-auto-registro-y-activación-d-p2-1-nuevo-2026-09-06) |
| POST | `/api/auth/login` | Público | paso 1: credenciales; si `isTwoFactorEnabled`, responde `2FA_REQUIRED` sin emitir tokens |
| POST | `/api/auth/login/2fa` | Público (con token temporal de paso 1) | paso 2: código TOTP |
| POST | `/api/auth/refresh` | Público (con refresh token) | rota el refresh token |
| POST | `/api/auth/logout` | Autenticado | revoca el refresh token actual |
| POST | `/api/auth/logout-all` | Autenticado | revoca todos los refresh tokens del usuario |
| GET | `/api/auth/me` | Autenticado | perfil propio + perfil de rol (`LenderProfile`/`BorrowerProfile`) |
| PATCH | `/api/auth/me` | Autenticado | `BE-099`, nuevo (`D-P2-4`) — autoservicio, `name`/`phone`/`email`; cambiar `email` exige `currentPassword` (`D-P2-7`) |
| POST | `/api/auth/password/forgot` | Público | siempre responde 200 (no filtra si el email existe) |
| POST | `/api/auth/password/reset` | Público (con token) | |
| POST | `/api/auth/2fa/setup` | ADMIN, LENDER | genera secreto + QR, no activa todavía |
| POST | `/api/auth/2fa/verify` | ADMIN, LENDER | activa 2FA, genera recovery codes |
| POST | `/api/auth/2fa/disable` | ADMIN, LENDER | requiere contraseña + código vigente |
| POST | `/api/auth/2fa/recovery-codes` | ADMIN, LENDER | regenera el set de códigos |

## 6.2 Admin / Lenders

> **Rescopeado 2026-09-08 (`D-P4-5`)**: `POST /api/admin/lenders` (creaba `User`+`LenderProfile`+`LenderCompany` de una) se elimina — la persona ya nace por auto-registro (`POST /api/auth/register`, `D-P2-1`); asociarle una empresa es ahora `POST .../:id/companies`, abajo. Ver `D-P4-5` en [00](00-contradicciones-y-decisiones.md#decisión-2026-09-08-rescopeo-post-fase-4-d-p4-5).
>
> **`:id` acepta `LenderProfile.id` o `User.id` (`D-P4-7`)**: `GET /api/users` — el único lugar donde un Admin ve el id de un Lender sin pasar por `GET /api/admin/lenders` — solo expone `User.id`; exigir `LenderProfile.id` ahí lo hacía inutilizable para las rutas de abajo con `:id`. Ver `D-P4-7` en [00](00-contradicciones-y-decisiones.md#decisión-2026-09-08-id-de-apiadminlenders-acepta-también-userid-d-p4-7).
>
> **Sin `PATCH /api/admin/lenders/:id` (`D-P4-8`)**: `LenderProfile.contactPhone` — su único campo propio editable — se eliminó por redundante con `User.phone` (`D-P2-4`). Editar los datos de una empresa puntual es ahora `PATCH .../:id/companies/:companyId`, abajo. Ver `D-P4-8` en [00](00-contradicciones-y-decisiones.md#decisión-2026-09-08-lenderprofilecontactphone-eliminado--patchdelete-de-lendercompany-puntual-d-p4-8).

| Método | Ruta | Rol | Tenant |
|---|---|---|---|
| GET | `/api/admin/lenders` | ADMIN | N/A (ve todos) |
| GET | `/api/admin/lenders/:id` | ADMIN | N/A |
| POST | `/api/admin/lenders/:id/companies` | ADMIN | `D-P4-5`, nuevo — asocia una `LenderCompany` nueva a un Lender que ya existe (`:id`=`LenderProfile.id` o `User.id`, `D-P4-7`); solo campos de empresa, sin `name`/`email` |
| PATCH | `/api/admin/lenders/:id/companies/:companyId` | ADMIN | `D-P4-8`, nuevo — edita cualquier campo de una empresa puntual (incluido `status`/`isOpenToDeals`); `:companyId` validado contra `:id` |
| DELETE | `/api/admin/lenders/:id/companies/:companyId` | ADMIN | `D-P4-8`, nuevo — soft-delete de una sola empresa, bloqueado con contratos `ACTIVE`/`DELINQUENT` |
| DELETE | `/api/admin/lenders/:id` | ADMIN | N/A — soft delete de `User`+`LenderProfile`+todas sus `LenderCompany`, bloqueado si alguna tiene contratos `ACTIVE`/`DELINQUENT` |
| POST | `/api/admin/users/:id/activate` | ADMIN | `BE-097`, nuevo (`D-P2-1`) — genera y envía contraseña temporal solo si la cuenta nació sin contraseña propia (creada por Admin/Lender); un auto-registrado (`D-P2-6`) o una reactivación solo reabren acceso |
| POST | `/api/admin/users/:id/deactivate` | ADMIN | `BE-097`, nuevo — además revoca los refresh tokens vigentes del usuario |

## 6.3 Lenders (perfil propio y borrowers)

> **Corregido 2026-09-08 (`D-P4-1`)**: escrito antes de `D-P1-3`/`D-P1-4` — hablaba de `BorrowerProfile.lenderId` y "el tenant" como si fuera uno solo. Hoy el tenant es `LenderCompany` (N por `LenderProfile`) y el vínculo es `LenderBorrower` (N:M). La columna "Tenant" de abajo ya refleja cómo se resuelve de verdad — ver `D-P4-1` en [00](00-contradicciones-y-decisiones.md#decisiones-2026-09-08-ronda-fase-45) para el razonamiento completo.

| Método | Ruta | Rol | Tenant |
|---|---|---|---|
| GET | `/api/lenders/me` | LENDER | `BE-100`, nuevo — propio `LenderProfile` + todas sus `LenderCompany`. Sin `PATCH` (`D-P4-8`) — `LenderProfile` no tiene campo propio editable; `name`/`phone` de `User` van por `PATCH /api/auth/me`, `BE-099` |
| POST | `/api/lenders/me/companies` | LENDER | `BE-101`, nuevo (`D-P4-5`) — el propio Lender se crea una empresa, mismo shape que `POST /api/admin/lenders/:id/companies`; cierra el hueco de un Lender auto-registrado sin ninguna `LenderCompany` |
| PATCH / DELETE | `/api/lenders/me/companies/:companyId` | LENDER | `D-P4-9`, nuevo — el propio Lender edita/borra una empresa suya, mismas reglas que `PATCH`/`DELETE /api/admin/lenders/:id/companies/:companyId` (`D-P4-8`), salvo que `PATCH` autoservicio nunca acepta `status` (suspender/reactivar sigue siendo solo del Admin) |
| ~~POST~~ | ~~`/api/lenders/me/borrowers`~~ | LENDER | **Deshabilitado 2026-09-11 (`D-P5-1`)** — creaba `User(role=BORROWER)` + `BorrowerProfile` (sin `lenderId`) + `LenderBorrower(lenderCompanyId, ...)`; sin reemplazo todavía, ver [00](00-contradicciones-y-decisiones.md#decisión-2026-09-11-be-045be-048-deshabilitados-a-pedido-explícito--pendiente-cerrar-el-reemplazo) |
| GET | `/api/lenders/me/borrowers` | LENDER | across **todas** las `LenderCompany` del Lender |
| GET | `/api/lenders/me/borrowers/:id` | LENDER | `EXISTS(LenderBorrower WHERE borrowerProfileId=:id AND lenderCompanyId IN (mis empresas) AND status=ACTIVE)` |
| ~~PATCH~~ | ~~`/api/lenders/me/borrowers/:id`~~ | LENDER | **Deshabilitado 2026-09-11 (`D-P5-1`)** — editaba contacto del `BorrowerProfile` |
| DELETE | `/api/lenders/me/borrowers/:id` | LENDER | **desvincula** (`LenderBorrower.removedAt`, `M-3`) — nunca borra el `BorrowerProfile`, el deudor puede tener otros lenders; bloqueado si tiene contratos `ACTIVE`/`DELINQUENT` con esa empresa |

## 6.4 Borrowers (autoservicio)

| Método | Ruta | Rol | Tenant |
|---|---|---|---|
| GET | `/api/borrowers/me` | BORROWER | propio |
| PATCH | `/api/borrowers/me` | BORROWER | dirección propia (`addressLine1`/`city`/`state`/`postalCode`), nunca `lenderId` ni `phone` (`D-P5-2`, se edita por `PATCH /api/auth/me`). Bloqueado (`403 PASSWORD_CHANGE_REQUIRED`) mientras `mustChangePassword=true` (`D-P4-2`) |
| POST | `/api/borrowers/me/password` | BORROWER | `BE-050` — cambia la contraseña temporal del primer login; exige `currentPassword`, revoca todos los refresh tokens, apaga `mustChangePassword` |
| POST | `/api/borrowers/me/password` | BORROWER | cambia la contraseña temporal en primer login |

## 6.5 Contracts

| Método | Ruta | Rol | Tenant |
|---|---|---|---|
| POST | `/api/contracts` | LENDER | crea `Contract(DRAFT)` + `ContractTerms(v1, DRAFT)` |
| GET | `/api/contracts` | LENDER (propios), BORROWER (donde es `ContractBorrower`) | filtrado por sesión |
| GET | `/api/contracts/:id` | LENDER (propio), BORROWER (asociado) | verificado |
| PATCH | `/api/contracts/:id` | LENDER | solo dirección/metadatos mientras `ContractTerms` vigente está `DRAFT` |
| DELETE | `/api/contracts/:id` | LENDER | solo si `status ∈ {DRAFT}` sin actividad — ver [8.1](08-contratos.md#81-ciclo-de-vida-y-estados) |
| POST | `/api/contracts/:id/cancel` | LENDER | cancela `ACTIVE`/`PENDING_ACCEPTANCE`, regla de negocio ver [8.1](08-contratos.md#81-ciclo-de-vida-y-estados) |
| POST | `/api/contracts/:id/borrowers` | LENDER | asocia un `BorrowerProfile` propio |
| DELETE | `/api/contracts/:id/borrowers/:borrowerId` | LENDER | retira (soft) |
| GET | `/api/contracts/:id/terms` | LENDER, BORROWER asociado | historial de versiones |
| POST | `/api/contracts/:id/terms` | LENDER | propone nueva versión (solo si la vigente no está `DRAFT`) |
| POST | `/api/contracts/:id/terms` (submit) → `/api/contracts/:id/terms/:termsId/submit` | LENDER | `DRAFT → PENDING_ACCEPTANCE`, notifica a deudores |
| POST | `/api/contracts/:id/terms/:termsId/accept` | BORROWER asociado | registra `ContractTermsAcceptance`, dispara activación si completa quórum |
| POST | `/api/contracts/:id/terms/:termsId/reject` | BORROWER asociado | idem, con `comment` |
| GET | `/api/contracts/:id/schedule` | LENDER, BORROWER asociado | `ScheduledPayment[]` |
| GET | `/api/contracts/:id/balance` | LENDER, BORROWER asociado | saldo vivo + interés devengado no facturado |

## 6.6 Payments

| Método | Ruta | Rol | Tenant |
|---|---|---|---|
| POST | `/api/payment-methods` | BORROWER | adjunta método vía `SetupIntent` |
| GET | `/api/payment-methods` | BORROWER | propios |
| DELETE | `/api/payment-methods/:id` | BORROWER | propio |
| POST | `/api/contracts/:id/payments` | BORROWER asociado | crea `Transaction` (ACH puntual) |
| POST | `/api/contracts/:id/payments/manual` | LENDER, ADMIN | registro administrativo (wire/cheque); `waiveLateFee` solo ADMIN (09-pagos.md §9.7) |
| GET | `/api/contracts/:id/transactions` | LENDER, BORROWER asociado | historial |
| GET | `/api/transactions/:id` | LENDER, BORROWER del contrato asociado | detalle + allocations |
| POST | `/api/transactions/:id/reverse` | ADMIN | ACH return manual/soporte |
| POST | `/api/webhooks/stripe` | Público, verificado por firma | ciclo ACH asíncrono |

## 6.7 Audit

| Método | Ruta | Rol | Tenant |
|---|---|---|---|
| GET | `/api/audit-logs` | ADMIN (todo), LENDER (acotado a `lenderId` propio) | filtros por `entityType`/`actorUserId`/rango de fecha |

## 6.8 Infraestructura

| Método | Ruta | Notas |
|---|---|---|
| GET | `/api/health` | ya existe, sin cambios |

---

## 6.9 Loan Requests / Marketplace (nuevo, `D-S2-1`, cotizaciones corregidas `D-S2-21`/`D-S2-22`)

> Ver [00 §D-S2-1](00-contradicciones-y-decisiones.md#decisiones-2026-09-10-ronda-product-spec-v2--commitment-letter-spec), [00 §Decisiones 2026-09-11](00-contradicciones-y-decisiones.md#decisiones-2026-09-11-ronda-fase-13--cotizaciones-de-marketplace-antes-de-implementar) y [04 §4.7](04-base-de-datos.md#47-modelo-extendido--marketplace-fees-vetting-notificaciones-ratings-revisión-2026-09-10). Detalle de tickets en [fases/fase-13-rating-loan-requests.md](fases/fase-13-rating-loan-requests.md).
>
> **Corregido 2026-09-11**: el flujo ya no es "el primer Prestamista que hace match se queda el deal" — pasa por cotización (`LoanQuote`) y selección explícita del Deudor. `POST .../match` se elimina; `POST .../invites` (email, sin cuenta) convive con el nuevo `POST .../targets` (Prestamistas ya registrados, varios).

| Método | Ruta | Rol | Notas |
|---|---|---|---|
| POST | `/api/borrowers/me/loan-requests` | BORROWER | crea `LoanRequest(DRAFT)`, requiere `propertyId` propio |
| GET | `/api/borrowers/me/loan-requests` | BORROWER | propios, cualquier `status` |
| GET | `/api/borrowers/me/loan-requests/:id` | BORROWER | propio |
| PATCH | `/api/borrowers/me/loan-requests/:id` | BORROWER | solo mientras `status=DRAFT` |
| POST | `/api/borrowers/me/loan-requests/:id/publish` | BORROWER | `DRAFT → PUBLISHED`, exige `visibility` |
| POST | `/api/borrowers/me/loan-requests/:id/withdraw` | BORROWER | `PUBLISHED → WITHDRAWN` |
| POST | `/api/borrowers/me/loan-requests/:id/targets` | BORROWER | `D-S2-22`, nuevo — agrega una o más `LenderCompany` (ya en la plataforma) elegidas para pedirles cotización (`LoanRequestLenderTarget`), sin importar `visibility` |
| DELETE | `/api/borrowers/me/loan-requests/:id/targets/:lenderCompanyId` | BORROWER | `D-S2-22` — quita un Prestamista de la lista (mientras no haya cotizado) |
| POST | `/api/borrowers/me/loan-requests/:id/invites` | BORROWER | `D-S2-14` — invita por email a alguien que puede no tener cuenta todavía (`LoanRequestInvite`) — distinto de `targets`, arriba |
| ~~POST~~ | ~~`/api/borrowers/me/loan-requests/:id/photos`~~ | BORROWER | **Reemplazado** por `POST /api/loan-requests/:id/documents` (§6.21) |
| GET | `/api/borrowers/me/loan-requests/:id/quotes` | BORROWER | `D-S2-21`, nuevo — lista las `LoanQuote` recibidas, para comparar |
| POST | `/api/borrowers/me/loan-requests/:id/quotes/:quoteId/select` | BORROWER | `D-S2-21`, nuevo — elige una cotización: crea `Contract(DRAFT, originationSource=MARKETPLACE, loanRequestId)` pre-llenado desde ella (`BE-051`); el resto de cotizaciones `SUBMITTED` → `DECLINED`; `LoanRequest.status → MATCHED`. `D-P5-3` (cierra `D-P5-1`): también crea/reactiva el `LenderBorrower(ACTIVE)` ganador y agrega al Deudor como `ContractBorrower` |
| GET | `/api/marketplace/loan-requests` | LENDER | listado de `LoanRequest(PUBLISHED)` visibles para el Lender — `PUBLIC` (identidad/dirección exacta ocultas) más los `PRIVATE` donde está en `LoanRequestLenderTarget` |
| GET | `/api/marketplace/loan-requests/:id` | LENDER | detalle (mismo enmascarado si `PUBLIC`) |
| POST | `/api/marketplace/loan-requests/:id/quotes` | LENDER | `D-S2-21`, reemplaza a `POST .../match` — crea o reemplaza (mientras siga `SUBMITTED`) la `LoanQuote` propia; **no** crea el `Contract`. `lenderCompanyId` obligatorio en el body si el Lender tiene más de una `LenderCompany` (mismo patrón que `BE-045`, `D-S2-20`) |
| DELETE | `/api/marketplace/loan-requests/:id/quotes` | LENDER | retira la cotización propia (`status → WITHDRAWN`) mientras el Deudor no haya seleccionado ninguna |
| POST | `/api/loan-requests/invites/:token/accept` | Público (con token) | acepta una invitación privada (`D-S2-14`); si el invitado no tiene cuenta, lo deriva al auto-registro (`D-P2-1`) con el `LoanRequest` pre-vinculado |
| POST | `/api/properties/:id/rentcast-comps` | LENDER, BORROWER dueño | dispara `fetchRentCastComps(propertyId)` (`D-S2-7`), actualiza `Property.rentCompsSnapshot`/`saleCompsSnapshot` |

## 6.10 Fees de contrato (nuevo, `D-S2-2`/`D-S2-5`)

| Método | Ruta | Rol | Notas |
|---|---|---|---|
| GET | `/api/contracts/:id/terms/:termsId/fees` | LENDER, BORROWER asociado | lista `ContractFeeItem[]` de esa versión — la "Closing Fee Summary Table" |
| POST | `/api/contracts/:id/terms/:termsId/fees` | LENDER | agrega un `ContractFeeItem` (incluye `CUSTOM`); solo mientras `ContractTerms.status=DRAFT` |
| DELETE | `/api/contracts/:id/terms/:termsId/fees/:feeId` | LENDER | solo mientras `DRAFT` |

`ContractFeeItem(code=MARKETPLACE_CONNECTION)` se inserta automáticamente por el servicio (no vía este endpoint) cuando `Contract.originationSource=MARKETPLACE` — ver `D-S2-5`.

## 6.11 Borrower Application / Vetting (nuevo, `D-S2-6`)

| Método | Ruta | Rol | Notas |
|---|---|---|---|
| POST | `/api/lenders/me/borrowers/:id/applications` | LENDER | exige la aplicación completa a un deudor vinculado |
| GET | `/api/borrowers/me/applications` | BORROWER | propias, cualquier Prestamista |
| GET | `/api/lenders/me/borrowers/:id/applications` | LENDER | de ese deudor, para su empresa |
| POST | `/api/borrowers/me/applications/:id/submit` | BORROWER | adjunta `Document(type=BORROWER_APPLICATION_DOCUMENT)`, `SUBMITTED` |
| POST | `/api/borrowers/me/applications/:id/pay` | BORROWER | marca `feePaidAt` (integración de cobro real bloqueada por `A-3`, ver [15](15-riesgos-y-decisiones-pendientes.md)) |
| POST | `/api/lenders/me/borrowers/:id/applications/:appId/review` | LENDER | `APPROVED`/`REJECTED` + `rejectionReason` |

## 6.12 Dashboards (nuevo)

| Método | Ruta | Rol | Notas |
|---|---|---|---|
| GET | `/api/borrowers/me/dashboard` | BORROWER | agregados: loan requests activos, contratos por estado, próximos cierres, notificaciones sin leer |
| GET | `/api/lenders/me/dashboard` | LENDER | agregados: Commitment Letters enviadas, `availableCapital`/`deployedCapital` derivado (`D-S2-11`), contratos activos + return rate, próximos cierres/payoffs, notificaciones sin leer |

## 6.13 Notificaciones (nuevo, `D-S2-12`) — **implementado 2026-09-29** ([Fase 19](fases/fase-19-notificaciones.md); se suma `GET /api/notifications/unread-count`)

| Método | Ruta | Rol | Notas |
|---|---|---|---|
| GET | `/api/notifications` | Autenticado | propias, paginado, filtro `isRead` |
| POST | `/api/notifications/:id/read` | Autenticado | propia |
| POST | `/api/notifications/read-all` | Autenticado | propias |

## 6.14 Lender Reviews (nuevo, `D-S2-13`)

| Método | Ruta | Rol | Notas |
|---|---|---|---|
| POST | `/api/contracts/:id/lender-review` | BORROWER asociado | crea `LenderReview`; `409` si ya existe una para ese `(contractId, borrowerProfileId)` |
| GET | `/api/lenders/:id/reviews` | Público o Autenticado (a definir con frontend) | reseñas de un `LenderCompany`, paginado |

## 6.15 Commitment Letter (nuevo, `D-S2-9`)

No agrega rutas propias — reutiliza el flujo ya existente de `ContractTerms` (§6.5): `POST /api/contracts/:id/terms/:termsId/accept` (último borrower que completa el quórum) dispara, en la misma operación que `generateAmortizationSchedule` (`BE-059`): generación del PDF (`Document(type=COMMITMENT_LETTER)`) y el envío automático a `Contract.closingAttorneyEmail` + `Contract.insuranceCompanyId` (si está asignado). Endpoint de solo lectura:

| Método | Ruta | Rol | Notas |
|---|---|---|---|
| GET | `/api/contracts/:id/commitment-letter` | LENDER, BORROWER asociado | URL firmada de corta vida al `Document(type=COMMITMENT_LETTER)` vigente |

## 6.16 Admin Overview (nuevo, 2026-09-25, [Fase 16](fases/fase-16-admin-overview.md))

| Método | Ruta | Rol | Notas |
|---|---|---|---|
| GET | `/api/admin/overview` | ADMIN | **Implementado (`AD-001`)**. Agregación pura para `pml_v4/admin/admin-panel.html`: KPIs, closing fees + serie de 6 meses, últimos deals, alertas de mora + verificaciones, últimos signups. Lo que no tiene fuente todavía (suscripciones, interest share, afiliados) viaja `null`. Lectura, exenta de 2FA. Ver [`D-A1`](00-contradicciones-y-decisiones.md#decisiones-2026-09-25-ronda-admin-overview) |
| GET | `/api/admin/borrowers` | ADMIN | ⬜ `AD-010` — listado paginado para la pantalla Borrowers del sidebar |
| GET | `/api/admin/verifications` | ADMIN | **Implementado (`AD-003`)**. Cola de verificaciones, filtros `status`/`subject`/`search`, paginada. Lectura, exenta de 2FA |
| POST | `/api/admin/verifications/:id/approve` \| `.../reject` | ADMIN | **Implementado (`AD-003`)**. Escritura, 2FA. `reject` exige `{ reason }` |
| POST/GET | `/api/lenders/me/companies/:companyId/verification` | LENDER (dueño) | **Implementado (`AD-003`)**. Envía/consulta la verificación de esa empresa. `POST` con 2FA, `GET` sin |
| POST/GET | `/api/borrowers/me/verification` | BORROWER | **Implementado (`AD-003`)**. Ídem, para el propio Deudor. Ninguna de las dos exige 2FA |

Ver [`D-A9`](00-contradicciones-y-decisiones.md#decisiones-2026-09-25-ronda-admin-overview) — solo el tier *Business Verified* (entidad + EIN); el tier *Fully Verified* (identidad) sigue siendo `BorrowerApplication`/`PB-018` (§6.11), sin implementar.

## 6.17 Mensajería (nuevo, 2026-09-28, [Fase 17](fases/fase-17-messaging.md))

En la lista de hilos del Lender, `borrowerProfile.user` (nombre y correo) llega `null` hasta que haya un `Contract` fuera de `DRAFT`. Chat directo Lender ↔ Borrower, habilitado solo si hay una `LoanQuote` `SUBMITTED` en negociación o un `Contract` fuera de `DRAFT` entre ambos (`messaging.service.ts#canMessage`, único lugar que decide la regla). Una vez habilitado, no se vuelve a apagar por cambio de estado del contrato. Sin `Conversation` propia: el "hilo" es todo `Message` de un mismo `(lenderCompanyId, borrowerProfileId)`. Ningún endpoint exige 2FA (no es una escritura de negocio en el sentido de `D-P3-1`).

| Método | Ruta | Rol | Notas |
|---|---|---|---|
| POST | `/api/lenders/me/messages` | LENDER | **Implementado (`PB-028`)**. Body `{ borrowerProfileId, lenderCompanyId?, body }` — `lenderCompanyId` obligatorio solo si el Lender tiene más de una empresa. `403 MESSAGING_NOT_ALLOWED` si no hay oferta en negociación ni préstamo |
| POST | `/api/borrowers/me/messages` | BORROWER | **Implementado (`PB-028`)**. Body `{ lenderCompanyId, body }` |
| GET | `/api/lenders/me/messages/threads` | LENDER | **Implementado (`PB-029`)**. Borrowers con al menos un mensaje, con `lastMessage` + `unreadCount` |
| GET | `/api/borrowers/me/messages/threads` | BORROWER | **Implementado (`PB-029`)**. Ídem, del lado del Deudor |
| GET | `/api/lenders/me/messages/threads/:borrowerProfileId` | LENDER | **Implementado (`PB-029`)**. Historial paginado; `?lenderCompanyId=` si tiene más de una empresa. `404 THREAD_NOT_FOUND` si nunca hubo mensajes — el historial se lee aunque la elegibilidad para escribir ya no se cumpla |
| GET | `/api/borrowers/me/messages/threads/:lenderCompanyId` | BORROWER | **Implementado (`PB-029`)**. Ídem |
| POST | `/api/lenders/me/messages/threads/:borrowerProfileId/read` | LENDER | **Implementado (`PB-030`)**. Marca `readAt` en los mensajes recibidos de ese Borrower |
| POST | `/api/borrowers/me/messages/threads/:lenderCompanyId/read` | BORROWER | **Implementado (`PB-030`)**. Ídem |

## 6.18 Ratings Lender ↔ Borrower (nuevo, 2026-09-29, [Fase 18](fases/fase-18-ratings-lender-borrower.md))

Reseñas 1–5 estrellas + comentario entre las partes de un `Contract` `ACTIVE`/`DELINQUENT`/`PAID_OFF` (`reviews.service.ts`, la elegibilidad vive en un solo lugar). Request/response completos en [API_REFERENCE](../API_REFERENCE.md).

| Método | Ruta | Rol | Notas |
|---|---|---|---|
| POST | `/api/contracts/:id/reviews` | LENDER / BORROWER del contrato | **Implementado (`PB-032`)**. Body `{ rating, comment?, borrowerProfileId? }` (lo manda el Lender; el Borrower no). El sentido se infiere del lado del contrato. `403 REVIEW_NOT_ALLOWED` · `409 REVIEW_ALREADY_EXISTS` |
| GET | `/api/contracts/:id/reviews` | LENDER / BORROWER / ADMIN | **Implementado (`PB-032`)**. Reseñas del contrato + `canReview` + `pendingBorrowerProfileIds` |
| GET | `/api/lenders/:lenderCompanyId/rating` | Autenticado | **Implementado (`PB-033`)**. `average`, `count`, `distribution`, reseñas paginadas (públicas) |
| GET | `/api/borrowers/:borrowerProfileId/rating` | LENDER / BORROWER (él) / ADMIN | **Implementado (`PB-033`)**. Mismo shape; `reviews` solo para él, Admin y un Lender con contrato (R5) |
| GET | `/api/me/reviews/pending` | LENDER / BORROWER | **Implementado (`PB-034`)**. Contratos donde aún falta calificar |

Fuera de alcance en v1: adjuntos (sin `Document`/S3 todavía), tiempo real (REST + polling del cliente alcanza al volumen actual), notificaciones por email (depende de `Notification`/`PB-022`, Fase 11), Bookkeeper/Admin/Insurance Company como participantes, hilos grupales entre co-deudores.

## 6.19 Suscripciones (nuevo, 2026-11-02, [18](18-suscripciones.md), Fase 20)

Detalle de request/response y errores en [18 §18.7](18-suscripciones.md#187-api).

| Método | Ruta | Rol |
|---|---|---|
| GET | `/api/subscription/me` | usuario con `BorrowerProfile` |
| POST | `/api/subscription/me/pay` | idem (cobro simulado, `BILLING_MODE=simulated`) |
| POST | `/api/subscription/me/cancel` | idem |
| GET | `/api/subscription/me/payments` | idem |
| GET | `/api/admin/subscriptions` | ADMIN |
| GET | `/api/admin/subscriptions/:id` | ADMIN |
| POST | `/api/admin/subscriptions/:id/grant` | ADMIN |
| POST | `/api/admin/subscriptions/:id/cancel` | ADMIN |
| POST | `/api/webhooks/stripe` | *(etapa 2)* |

## 6.20 Afiliados (nuevo, 2026-11-02, [19](19-afiliados.md), Fase 21)

Detalle de request/response y errores en [19 §19.5](19-afiliados.md#195-api).

| Método | Ruta | Rol |
|---|---|---|
| GET | `/api/affiliates/validate?code=` | público (rate limit por IP) |
| POST | `/api/affiliates/me/apply` | cualquier sesión |
| DELETE | `/api/affiliates/me` | cualquier sesión |
| GET | `/api/affiliates/me` | cualquier sesión |
| GET | `/api/affiliates/me/referrals` | cualquier sesión |
| GET | `/api/affiliates/me/commissions` | cualquier sesión |
| GET | `/api/admin/affiliates` | ADMIN |
| GET | `/api/admin/affiliates/:id` | ADMIN |
| POST | `/api/admin/affiliates/:id/approve` · `/reject` · `/suspend` | ADMIN |
| PATCH | `/api/admin/affiliates/:id/commission` | ADMIN |
| POST | `/api/admin/affiliates/:id/commissions` | ADMIN (comisión manual) |
| GET | `/api/admin/affiliates/commissions` | ADMIN |
| PATCH | `/api/admin/affiliates/commissions/:id` | ADMIN (`payableAt`) |
| POST | `/api/admin/affiliates/commissions/:id/mark-paid` · `/void` | ADMIN |

También: `POST /api/auth/register` acepta `referralCode`; `GET /api/auth/me` agrega `isAffiliate` y `affiliateStatus`.


## 6.21 Documentos (nuevo, 2026-11-05, [Fase 11 §PB-002](fases/fase-11-documentos-pdf.md#pb-002--tabla-document--storage-s3-privado--urls-firmadas))

Cifrados en el backend antes de S3 (`D-DOC-1`). Detalle de request/response y errores en [API_REFERENCE §Documentos](../API_REFERENCE.md#documentos-srcappapicontractsiddocuments-srcappapiloan-requestsiddocuments-srcappapidocuments).

| Método | Ruta | Rol |
|---|---|---|
| POST | `/api/contracts/:id/documents` | LENDER, BORROWER con acceso al contrato (`multipart`, campo `files`, 1–10) |
| GET | `/api/contracts/:id/documents` | LENDER, BORROWER asociado, ADMIN |
| POST | `/api/loan-requests/:id/documents` | BORROWER dueño, LENDER destinatario o con contrato (no el que solo la ve por `PUBLIC`, `D-DOC-6`) |
| GET | `/api/loan-requests/:id/documents` | lo anterior + LENDER que la ve en el marketplace + ADMIN |
| GET | `/api/documents/:id/content` | quien puede leer el padre — devuelve el archivo descifrado |
| DELETE | `/api/documents/:id` | solo quien lo subió |

Además, `POST`/`PATCH` de `/api/contracts` y de `/api/borrowers/me/loan-requests` aceptan los archivos en la misma llamada (multipart: JSON en `data` + `files`; `data` opcional en el `PATCH` — `D-DOC-9`/`D-DOC-10`).

---

[← Índice del plan](README.md)  ·  [Anterior: 5. Qué NO debemos copiar de Owner](05-que-no-copiar-de-owner.md)  ·  [Siguiente: 7. Autenticación y autorización](07-autenticacion-y-autorizacion.md)
