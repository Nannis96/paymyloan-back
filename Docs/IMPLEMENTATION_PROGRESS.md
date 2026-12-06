# PayMyLoan Backend — Progreso de ejecución

Checklist de seguimiento del [plan aprobado](plan/) + deltas del
[Product Board](PML%20—%20PayMyLoan.ai%20Product%20Board.pdf) del 3 sep 2026.
Se va marcando a medida que se completa cada fase — no es el plan en sí, es el
estado de avance.

Leyenda: ✅ hecho y verificado · 🚧 en progreso · ⬜ pendiente

---

## Decisiones que reescriben el plan original

| # | Decisión | Efecto |
|---|---|---|
| C-1 | Deudor a nivel plataforma, no atado a un solo prestamista | Se quita `lenderId` de `BorrowerProfile`; entra tabla puente `LenderBorrower` |
| C-2 | Alcance = backlog completo + Core Features del board | Se agregan payoff, documentos/PDF, rating PML, alta propia del deudor. "Coming Soon" del board queda fuera de esta ronda |
| C-3 | Autopay se modela en el schema, no se activa | Tabla y enums entran ahora; el cobro recurrente queda bloqueado por la decisión de Stripe Connect |
| C-4 | 2026-09-04: nuevo contexto funcional de Spencer + Product Board — roles `BOOKKEEPER`/`INSURANCE_COMPANY`, tenant real = `LenderCompany` (no `LenderProfile`), entidad `Property`, `User.isActive` | `C-1`/`M-1`/`M-4`/`M-5`/`M-6` (abajo) quedan **formalizados** dentro del plan base — ver [00. Decisiones 2026-09-04](plan/00-contradicciones-y-decisiones.md#decisiones-2026-09-04-ronda-fase-1) y el backlog reescrito en [16. Fase 1 — plan actualizado](plan/16-fase-1-actualizada.md) |

Ver detalle completo en el plan aprobado y, para la ronda 2026-09-04, en [16. Fase 1 — plan actualizado](plan/16-fase-1-actualizada.md).

---

## ✅ Fase 0 — Foundation (completa, verificada)

> **Ajuste posterior 2026-09-07 (`D-P2-4`/`D-P2-5`, `BE-098`)**: el CRUD de usuarios (`GET`/`POST`/`PATCH`/`DELETE /api/users`) no verificaba sesión ni rol — cualquiera podía listar/crear/editar/borrar usuarios. Ahora exige sesión ADMIN, gana un campo `phone` (10 dígitos) y permite fijar `isActive` al crear/editar. **Corregido el mismo día (`D-P2-5`)**: la creación ya no pide `password` en absoluto — nace sin contraseña utilizable y, si termina activa, se genera y se devuelve una contraseña temporal (ahora de **8 dígitos numéricos**, antes 16 caracteres con símbolos — el generador es compartido con `BE-097`, así que el formato cambió parejo en los tres endpoints que lo usan). Detalle completo en [00 — Decisiones (`D-P2-4`/`D-P2-5`)](plan/00-contradicciones-y-decisiones.md#decisiones-2026-09-06-ronda-fase-2) y en [13. Backlog — `BE-098`](plan/13-backlog.md#be-098--restringir-apiusers-a-admin--isactive-administrable--userphone--d-p2-5-sin-password-en-la-creación).

| # | Ítem | Notas |
|---|---|---|
| ✅ BE-001 | UUIDv7 como estrategia de IDs | Postgres 16→18, `User.id` con `dbgenerated("uuidv7()")`. **Hallazgo no previsto en el plan:** Postgres 18 cambió la convención de volumen (`/var/lib/postgresql`, ya no `.../data`) — corregido en ambos `docker-compose*.yml`. Verificado con test de integración real. |
| ✅ BE-002 | Validación fail-fast de entorno | `env.ts` corta el proceso si faltan `JWT_ACCESS_SECRET`/`JWT_REFRESH_SECRET`/`DATABASE_URL` en producción. **Dos hallazgos:** (1) `next build` fuerza `NODE_ENV=production`, hubo que distinguir la fase de build (`PHASE_PRODUCTION_BUILD`); (2) un `throw` no tumbaba el proceso (Next lo atrapaba y el contenedor quedaba "Up" sirviendo 500 en bucle) — se forzó `process.exit(1)`. Verificado arrancando la imagen `runner` con y sin secretos. |
| ✅ BE-003 | CORS | `src/middlewares/cors.ts` + `src/proxy.ts`, restringido a `CORS_ORIGIN`. |
| ✅ BE-004 | Logger estructurado + requestId | `src/lib/logger.ts`, propagado por `src/proxy.ts` y logueado en `errorHandler.ts`. |
| ✅ BE-005 | Rate limiting (primitiva) | `src/middlewares/rateLimit.ts`, en memoria por proceso. Falta conectarlo a endpoints reales (Fase 2, aún no existen). |
| ✅ BE-006 | Cliente de correo transaccional | `src/lib/email.ts`, `sendEmail()` agnóstico de proveedor (Resend como placeholder — proveedor real sigue sin confirmar). |
| ✅ BE-007 | Reestructura de carpetas | `src/auth/`, `src/repositories/`, `src/jobs/` creadas (vacías, con README). |
| ✅ — | Entorno de testing (adelantado de Fase 8) | `vitest` unit + integración, servicio `db-test` en `docker-compose.dev.yml`. 14 tests unitarios + 1 de integración, todos verdes. |
| ✅ BE-098 | `/api/users` restringido a ADMIN + `isActive`/`phone` administrables, sin password en la creación (nuevo, `D-P2-4`/`D-P2-5`) | `phone String? @db.VarChar(10)` en `User` (migración `20260907213645_add_user_phone`), validado 10 dígitos en Zod. `POST /api/users` ya no acepta `password` — nace sin una utilizable y, si termina activa (default, o `isActive:true` explícito), `createUser()` reusa la misma lógica de activación que `BE-097` (`src/services/userActivation.service.ts`, compartida, no duplicada) para generar una y devolverla en la respuesta. `PATCH /api/users/:id` con `isActive: false→true` dispara ese mismo camino. `generateTemporaryPassword()` genera 8 dígitos numéricos (antes 16 caracteres con símbolos) — mientras no haya proveedor de correo real, `temporaryPassword` viaja también en la respuesta JSON de los tres endpoints que la usan. |

**Verificado end-to-end:** `type-check`, `lint`, build de `dev` y `runner`, camino dorado por `curl` (health, CORS permitido/rechazado, alta/listado/borrado de usuario con `id` UUIDv7 real). **Ajuste `BE-098` verificado aparte** (ver Fase 2 más abajo): `type-check`/`lint` limpios, 104 tests (31 unit + 73 integración, incluyendo los primeros HTTP de `/api/users`), y camino dorado por `curl` contra el contenedor `api` real: `GET /api/users` sin sesión → 401, con sesión LENDER → 403, con sesión ADMIN → 200; `POST /api/users` con `phone` inválido → 400; `PATCH /api/users/:id` con `{isActive:true}` sobre un usuario recién creado inactivo → `temporaryPassword` en la respuesta, y login exitoso con esa contraseña.

---

## ✅ Fase 1 — Database (completa, verificada)

> **Backlog reescrito 2026-09-04** — implementado contra el plan vigente en [16. Fase 1 — plan actualizado](plan/16-fase-1-actualizada.md), no el original de [fases/fase-01-database.md](plan/fases/fase-01-database.md) (histórico). Los deltas `M-1`, `M-4`, `M-5`, `M-6` ya no son notas sueltas — cada uno tuvo ticket propio, todos aplicados en la misma migración `20260904204328_phase1_database_model` (decisión de implementación: una migración cohesiva para toda la fase en vez de 19 micro-migraciones — dev-only, sin consumidores externos entre pasos, riesgo bajo).
>
> **Ajuste posterior el mismo día (`D-P1-10`)**: Spencer aclaró que `LENDER` y `BORROWER` pueden auto-registrarse (adicional a los flujos existentes, no en reemplazo — ver [00](plan/00-contradicciones-y-decisiones.md#decisiones-2026-09-04-ronda-fase-1)). Esto forzó `LenderProfile.createdByAdminId` de obligatorio a opcional, aplicado en una segunda migración: `20260904234340_lender_profile_self_registration`.

| # | Ítem | Notas |
|---|---|---|
| ✅ BE-008 | Enum `UserRole` (5 valores: + `BOOKKEEPER`, `INSURANCE_COMPANY`) + `User.role` + `User.isActive` | Fila de prueba `fase0@example.com` sin `role` se eliminó antes de migrar (dato descartable de la Fase 0). `createUserSchema`/`users.service.ts` actualizados para exigir `role` — sin esto el endpoint `POST /api/users` existente hubiera roto el build. |
| ✅ BE-009 | Tabla `LenderProfile` (reducida — identidad de la persona) | `createdByAdminId` es opcional (`D-P1-10`) — nulo cuando el Prestamista se auto-registra. |
| ✅ BE-090 | Tabla `LenderCompany` (el tenant real; `ein` único + M-4 `isOpenToDeals`) | |
| ✅ BE-010 | Tabla `BorrowerProfile` (**sin** `lenderId` — plataforma, ver M-1) | |
| ✅ BE-091 | Tabla `LenderBorrower` (N:M, formaliza M-1) | |
| ✅ BE-092 | Tabla `BookkeeperProfile` | |
| ✅ BE-093 | Tabla `LenderCompanyBookkeeper` (N:M) | |
| ✅ BE-094 | Tabla `InsuranceCompanyProfile` (directorio de plataforma) | |
| ✅ BE-095 | Tabla `Property` (dirección + ARV/valuation/taxes — revierte A-4) | Campos de valuation modelados sobre el precedente de `Owner/app/api/analyze/route.ts`, todos `nullable`/carga manual. |
| ✅ BE-011 | Enums de contrato + tabla `Contract` (`lenderCompanyId`, `propertyId`, `insuranceCompanyId`) | |
| ✅ BE-012 | Tabla `ContractTerms` + FK circular `Contract.currentTermsId` | Prisma resolvió la referencia circular automáticamente (crea ambas tablas, agrega el `ALTER TABLE ... ADD CONSTRAINT` al final de la misma migración) — verificado en el SQL generado. |
| ✅ BE-013 | Tabla `ContractTermsAcceptance` | |
| ✅ BE-014 | Tabla `ContractBorrower` | |
| ✅ BE-015 | Enums de pago + tabla `ScheduledPayment` | |
| ✅ BE-016 | Tabla `Transaction` (+ M-5: repuesto `TransactionType.PAYOFF_PAYMENT`) | |
| ✅ BE-017 | Tabla `TransactionAllocation` | |
| ✅ BE-018 | Tabla `PaymentMethod` | |
| ✅ BE-096 | Tabla `Autopay` y sus enums, sin activar (formaliza M-6) | Ningún servicio la referencia todavía, por diseño. |
| ✅ BE-019 | Tabla `WebhookEvent` | |
| ✅ BE-020 | Tabla `AuditLog` (`lenderCompanyId` + `contractId` + acciones nuevas) + helper `logAuditEvent()` en `src/lib/audit.ts` | Se agregó `contractId` a `AuditLog`: el ERD de `04-base-de-datos.md` ya mostraba la relación `Contract ↔ AuditLog` pero la tabla de campos nunca la había listado — inconsistencia heredada del plan original, corregida durante la implementación. |
| ✅ BE-021 | Tablas `RefreshToken`, `PasswordResetToken`, `TwoFactorRecoveryCode` | |
| ✅ BE-022 | Tabla `Document` (opcional) | Implementada en Fase 11 (`PB-002`, 2026-11-05). |
| ✅ BE-023 | Seed inicial (`prisma/seed.ts`, `pnpm run db:seed`) | Admin + 3 Lenders (uno con 2 `LenderCompany`, una `isOpenToDeals=false`; uno auto-registrado sin Admin — `lender3@paymyloan.dev`, `D-P1-10`) + 3 Borrowers auto-registrados (uno vinculado a 2 lenders) + 1 Bookkeeper + 1 Insurance Company + 3 `Property` + 2 `Contract` (`DRAFT` y `ACTIVE` con calendario simplificado, `Transaction`+`TransactionAllocation` de ejemplo). Idempotente: corrido dos veces seguidas, la segunda detecta el admin existente y no repite nada. |

**Verificado end-to-end:** `type-check`, `lint`, 14 tests unitarios + 32 de integración (contra Postgres real en `db-test`, nunca mocks — cubren unicidad de `role`/`ein`/`contractNumber`/tokens, el vínculo N:M multi-lender de `LenderBorrower`/`LenderCompanyBookkeeper`, `LenderProfile.createdByAdminId` nulo (auto-registro, `D-P1-10`), la FK circular `Contract.currentTermsId`, `Transaction.type=PAYOFF_PAYMENT`, `AuditLog` sin `updatedAt`, y `logAuditEvent()`), seed corrido dos veces contra la base de desarrollo, y camino dorado por `curl` contra el contenedor `api` real (`POST /api/users` rechaza sin `role`, acepta con `role` y devuelve `role`/`isActive` en la respuesta).

Detalle ticket por ticket (objetivo, Prisma, migración, tests, criterios de aceptación, riesgos, decisiones pendientes) en [16. Fase 1 — plan actualizado](plan/16-fase-1-actualizada.md).

---

## ✅ Fase 2 — Auth (completa, verificada)

> **Backlog reescrito 2026-09-06/07** — implementado contra el plan vigente en [17. Fase 2 — plan actualizado](plan/17-fase-2-actualizada.md), no el original de [fases/fase-02-authentication.md](plan/fases/fase-02-authentication.md) (histórico, `BE-024`..`BE-034` sin cambios). `PB-013` se corrigió: **ambos** roles `LENDER`/`BORROWER` pueden auto-registrarse (`D-P1-10`, ya lo decía [00](plan/00-contradicciones-y-decisiones.md) — este documento tenía la versión vieja, solo `BORROWER`), y se agregó `BE-097` (activación por Admin, resuelve el riesgo #20). Detalle completo de las tres decisiones en [00 — Decisiones 2026-09-06 (ronda Fase 2)](plan/00-contradicciones-y-decisiones.md#decisiones-2026-09-06-ronda-fase-2).
>
> **Revertido 2026-09-24 (`D-P2-6`)**: el registro **sí** pide contraseña propia (ya no nace sin contraseña ni la genera al activar) — ver [00 — Decisiones 2026-09-24](plan/00-contradicciones-y-decisiones.md#decisiones-2026-09-24-ronda-registro-con-contraseña-propia). `BE-097` sigue existiendo tal cual para cuentas creadas por un Admin sin contraseña propia — solo dejó de aplicar a las auto-registradas.

| # | Ítem | Notas |
|---|---|---|
| ✅ BE-024 | `src/auth/password.ts` (bcrypt) | + `generateTemporaryPassword` (para `BE-097`) y `verifyDummyPassword` (timing attack, `BE-027`) |
| ✅ BE-025 | `src/auth/jwt.ts` (access + refresh) | Payload `{ sub, role }`, sin `lenderId` (`D-P2-2`, corrige §7.1). `jose`, no `jsonwebtoken` — edge-compatible para cuando Fase 3 monte `withAuth` en `src/proxy.ts`. Refresh/reset/recovery codes: token opaco + hash SHA-256 (`D-P2-3`) |
| ✅ BE-026 | `src/auth/totp.ts` (2FA) | `otplib` v13 (API funcional, no la clase `authenticator` de v12). **Hallazgo no previsto**: `epochTolerance` se mide en segundos, no en "steps" — no está documentado así, verificado empíricamente. La ventana ±1 step de 30s es `epochTolerance: 30` |
| ✅ BE-027 | `POST /api/auth/login` | 401 `INVALID_CREDENTIALS` idéntico para correo inexistente y contraseña incorrecta, con `bcrypt.compare` contra un hash dummy en el primer caso |
| ✅ BE-028 | `POST /api/auth/login/2fa` | TOTP o recovery code de un solo uso; bucket de rate limit propio (`login2fa`, separado de `login`) |
| ✅ BE-029 | `POST /api/auth/refresh` | Rota siempre. **Hallazgo no previsto**: la primera versión revocaba toda la cadena del usuario ante *cualquier* token con `revokedAt` seteado — incluyendo uno revocado por un `logout()` normal, lo que tumbaba sesiones de otros dispositivos sin motivo. Corregido: la cascada de revocación solo dispara cuando `replacedByTokenId` está seteado (reuso de un token *rotado*, la señal de robo real que pide el ticket) |
| ✅ BE-030 | `POST /api/auth/logout` y `/logout-all` | |
| ✅ BE-031 | `GET /api/auth/me` | Devuelve `LenderProfile`/`BorrowerProfile` + lista de `LenderCompany` asociadas (reemplaza al `lenderId` que ya no viaja en el JWT, `D-P2-2`) |
| ✅ BE-032 | `POST /api/auth/password/forgot` y `/reset` | Reset revoca todos los refresh tokens del usuario |
| ✅ BE-033 | `POST /api/auth/2fa/setup` y `/verify` | `verify` exitoso genera exactamente 8 recovery codes, devueltos una única vez |
| ✅ BE-034 | `POST /api/auth/2fa/disable` y `/recovery-codes` | Exigen contraseña + código TOTP vigente, no solo la sesión |
| ✅ PB-013 | `POST /api/auth/register` | `LENDER` y `BORROWER` (`D-P2-1`). **Revertido 2026-09-24 (`D-P2-6`)**: pide contraseña propia — ya no se genera una provisional para este camino |
| ✅ BE-097 | `POST /api/admin/users/:id/activate` y `/deactivate` | Nuevo, adelantado desde Fase 4 por `D-P2-1` (resuelve riesgo #20). Genera+envía contraseña temporal solo si la cuenta nació sin contraseña propia (Admin/Lender); reactivación, o un auto-registrado (`D-P2-6`), solo reabre acceso sin tocarla — mismo endpoint sirve de reintento si el correo falló. **Actualizado 2026-09-07 (`D-P2-4`)**: la respuesta incluye `temporaryPassword` directamente cuando aplica (mientras no haya proveedor de correo real) |
| ✅ BE-099 | `PATCH /api/auth/me` | Nuevo, 2026-09-07 (`D-P2-4`) — autoservicio: el usuario edita su propio `name`/`phone`, nunca `password`/`role`/`isActive`. **Ampliado 2026-09-24 (`D-P2-7`)**: también `email`, exigiendo `currentPassword` + revocando refresh tokens + auditoría (`USER_EMAIL_CHANGED`) |

**Cambios en archivos existentes**: `src/lib/email.ts` (plantilla `account-activated`; modo dev que loguea el correo en vez de llamar a Resend cuando `EMAIL_API_KEY` está vacío — sin esto, activar una cuenta era imposible de probar en desarrollo), `src/db/testFixtures.ts` (`createTestUserWithPassword`/`createTestUserWithTwoFactor`, con contraseña bcrypt real — las fixtures de Fase 1 usaban el literal `"hash-de-prueba"`, no verificable), `src/services/users.service.ts` (`toSafeUser` exportado), `src/controllers/users.controller.ts` (usa el `parseOrThrow` compartido, extraído a `src/validations/parse.ts`).

**Verificado end-to-end**: `type-check`, `lint`, 31 tests unitarios (`src/auth/*.test.ts` nuevos: hash/compare, token expirado/manipulado, drift de TOTP) + 73 de integración (contra Postgres real en `db-test`, nunca mocks — incluye `src/app/api/auth/auth-routes.integration.test.ts`, los **primeros tests de este repo a nivel HTTP real**, invocando los route handlers en vez de Prisma/servicios directo: 401 idéntico, 429 de rate limit, camino dorado completo registro→activación→login→`/me`, y `PATCH /api/auth/me`), y camino dorado por `curl` contra el contenedor `api` real con el seed cargado: registro → login rechazado (inactivo) → activación por `admin@paymyloan.dev` → contraseña temporal capturada del log del contenedor (modo dev de `sendEmail`) → login con esa contraseña → `/me` → `refresh` con rotación → reuso del token viejo *y* del nuevo rotado ambos rechazados (cadena revocada) → `2fa/setup` → código TOTP generado a mano (HMAC-SHA1/RFC 6238) → `2fa/verify` → login en dos pasos con 2FA. Sin migraciones nuevas en esta fase — `prisma migrate status` mostraba las mismas 4 de Fase 1 (el ajuste `D-P2-4` posterior sí agregó una migración, `20260907213645_add_user_phone`, ver Fase 0 arriba).

Detalle ticket por ticket (decisiones de diseño, qué cambió respecto al backlog original, tests) en [17. Fase 2 — plan actualizado](plan/17-fase-2-actualizada.md).

---

## ✅ Fase 3 — Authorization (completa, verificada — `BE-037` descartado)

> **Implementada 2026-09-08** — reemplaza al helper provisorio de Fase 2 (`src/auth/session.ts`, ya borrado) por los middlewares definitivos en `src/middlewares/`. `BE-037` (`withTenantScope`) quedó `⬜`, diferido a Fase 4 por decisión explícita (`D-P3-2`) — mismo patrón que `BE-022` en Fase 1: la fase se da por completa igual, con ese ítem puntual anotado y su motivo. Detalle de las dos decisiones de esta ronda (`D-P3-1`, `D-P3-2`) en [00 — Decisiones 2026-09-08](plan/00-contradicciones-y-decisiones.md#decisiones-2026-09-08-ronda-fase-3).
>
> **Actualización 2026-09-10**: Fase 4/5 ya habían resuelto el acceso multi-empresa que necesitaban (`D-P4-1`) sin construir `withTenantScope`. Al llegar a Fase 6 (Contratos) — el módulo que finalmente iba a decidir su mecanismo — se confirmó que tampoco hacía falta: `BE-037` queda **descartado definitivamente** (`D-P6-1`, ver [00](plan/00-contradicciones-y-decisiones.md#decisión-2026-09-10-ronda-fase-6--arranque-d-p6-1-withtenantscope-descartado)), no solo diferido. `POST /api/contracts` (Fase 6) resuelve "con qué empresa opero" con `lenderCompanyId` explícito en el body cuando el Lender tiene más de una — mismo patrón que ya usa `BE-045`.

| # | Ítem | Notas |
|---|---|---|
| ✅ BE-035 | `src/middlewares/withAuth.ts` | Reemplaza a `requireSession` (Fase 2) sin cambiar su lógica — verifica el access token, devuelve `{ userId, role }` |
| ✅ BE-036 | `src/middlewares/withRole.ts` | Agrega lo que `requireRole` (Fase 2) todavía no tenía a propósito: 2FA obligatorio para ADMIN/LENDER (§7.4), default `true`, `{ requireTwoFactor: false }` en `/api/auth/2fa/*` y en `GET /api/users` (lectura). **Acotado explícitamente a escrituras de negocio, no autoservicio** (`D-P3-1`) — sin esto, `PATCH /api/auth/me` o `logout` quedarían bloqueados para un Lender sin 2FA. De paso, en la misma consulta a `isTwoFactorEnabled`, revisa `isActive`/`deletedAt` — una cuenta desactivada a mitad de sesión no puede escribir aunque el access token siga vigente |
| ❌ BE-037 | Middleware `withTenantScope` | **Descartado** (`D-P6-1`, 2026-09-10) — diferido Fase 3 → 4 → 6 sin que ningún módulo lo terminara necesitando. Ver riesgo #18 (resuelto) en [15](plan/15-riesgos-y-decisiones-pendientes.md) |
| ✅ BE-038 | `src/middlewares/requireContractAccess.ts` | Resuelve acceso a un `Contract` para LENDER (dueño de la `LenderCompany`, comparado contra **todas** las empresas del `LenderProfile` — no depende de `withTenantScope`) y BORROWER (`ContractBorrower` activo). Consumido por todo `contracts.service.ts`/`contractFees.service.ts` desde Fase 6 |
| ✅ BE-039 | Auditoría de accesos denegados | `logAuditEvent(action="ACCESS_DENIED")` cableado en los dos rechazos por tenant mismatch de `requireContractAccess` (lender ajeno, borrower no asociado) — el único lugar que hoy tiene un caso real de tenant mismatch para auditar. El 403 `FORBIDDEN` de `withRole` (rol equivocado, no tenant) queda fuera de este ticket a propósito |

**Cambios en archivos existentes**: los 4 controllers de Fase 2 (`users.controller.ts`, `auth.controller.ts`, `twoFactor.controller.ts`, `adminUsers.controller.ts`) migran de `@/auth/session` a `@/middlewares/withAuth`+`@/middlewares/withRole`. `src/db/testFixtures.ts` gana `issueAccessTokenFor()` (hace login, y el paso 2 de 2FA si aplica, contra `authService` directamente) — varios tests HTTP de Fase 2 que creaban un ADMIN sin 2FA para probar una escritura tuvieron que pasar a `createTestUserWithTwoFactor` + esta fixture, porque ahora esa escritura los bloquearía. Código nuevo: `TWO_FACTOR_REQUIRED` (403) y `NOT_FOUND` (404) en el catálogo de errores.

**Verificado end-to-end**: `type-check`, `lint`, 35 tests unitarios (`src/middlewares/withAuth.test.ts` nuevo: sin header/token inválido/expirado → 401, token válido → sesión) + 87 de integración (contra Postgres real — `withRole.integration.test.ts`: rol equivocado → 403, ADMIN/LENDER sin 2FA → 403 `TWO_FACTOR_REQUIRED`, con 2FA → pasa, BORROWER nunca lo dispara, `requireTwoFactor:false` lo saltea, cuenta desactivada → 403 `ACCOUNT_INACTIVE`; `requireContractAccess.integration.test.ts`: los 4 casos del ticket — lender dueño, lender ajeno, borrower asociado, borrower no asociado — más la verificación de que los dos casos de rechazo quedan en `AuditLog`), y camino dorado por `curl` contra el contenedor `api` real con el seed cargado: `admin@paymyloan.dev` sin 2FA → `GET /api/users` funciona (lectura, exenta) pero `POST /api/users` responde `403 TWO_FACTOR_REQUIRED` → `2fa/setup`+`2fa/verify` (rutas exentas, funcionan igual sin 2FA activo todavía) → login en dos pasos → `POST /api/users` ahora sí responde `201`. Sin migraciones nuevas.

---

## ✅ Fase 4 — Admin / Lenders (completa, verificada)

> **Implementada 2026-09-08** contra el schema real (`D-P1-3`) — el ticket original solo mencionaba `LenderProfile`; `BE-040` originalmente creaba `User`+`LenderProfile`+`LenderCompany` en una transacción, porque `companyName`/`ein`/dirección son columnas `NOT NULL` de `LenderCompany`, no de `LenderProfile`. Se agrega además `BE-100` (`GET`/`PATCH /api/lenders/me`), ticket nuevo para un hueco del mapa de endpoints (`D-P4-3`). Detalle completo en [00 — Decisiones 2026-09-08 (ronda Fase 4/5)](plan/00-contradicciones-y-decisiones.md#decisiones-2026-09-08-ronda-fase-45).
>
> **`BE-040` rescopeado el mismo día (`D-P4-5`)**: Spencer señaló que ese diseño estaba mal — duplicaba el auto-registro (`D-P2-1`) y dejaba a todo Lender auto-registrado sin ninguna forma de crearse una empresa (ningún endpoint cubría "agregar una `LenderCompany` a un `LenderProfile` que ya existe"). Se separó: la persona nace por auto-registro (sin tocar), `POST /api/admin/lenders` (nivel raíz) **se eliminó**, y la parte de la empresa pasó a dos rutas nuevas sobre el mismo servicio (`lenders.service.ts#createLenderCompany`/`createOwnLenderCompany`), sin `name`/`email` en el body: `POST /api/admin/lenders/:id/companies` (Admin) y `POST /api/lenders/me/companies` (`BE-101`, nuevo — el propio Lender). Detalle completo en [00 — `D-P4-5`](plan/00-contradicciones-y-decisiones.md#decisión-2026-09-08-rescopeo-post-fase-4-d-p4-5).
>
> **`:id` acepta `User.id` (`D-P4-7`)** y **`LenderProfile.contactPhone` eliminado + PATCH/DELETE de empresa puntual (`D-P4-8`)**, el mismo día: dos correcciones más de Spencer sobre este mismo módulo, ya en pruebas manuales. `requireLenderProfile` resuelve por `LenderProfile.id` **o** `User.id` (el único que `GET /api/users` expone). `LenderProfile.contactPhone` — su único campo propio editable — resultó redundante con `User.phone` y se eliminó (migración `20260908234923_remove_lender_profile_contact_phone`); `PATCH /api/admin/lenders/:id` y `PATCH /api/lenders/me` **se eliminaron** con él (nada que editar), reemplazados por **`PATCH`/`DELETE /api/admin/lenders/:id/companies/:companyId`** (edición/borrado de una `LenderCompany` puntual, del lado Admin). Detalle completo en [00 — `D-P4-7`](plan/00-contradicciones-y-decisiones.md#decisión-2026-09-08-id-de-apiadminlenders-acepta-también-userid-d-p4-7) y [`D-P4-8`](plan/00-contradicciones-y-decisiones.md#decisión-2026-09-08-lenderprofilecontactphone-eliminado--patchdelete-de-lendercompany-puntual-d-p4-8).

| # | Ítem | Notas |
|---|---|---|
| ✅ BE-040 | `POST /api/admin/lenders/:id/companies` | Rescopeado (`D-P4-5`) — ya no crea la persona, solo asocia una `LenderCompany` nueva a un Lender que ya existe. `:id` acepta `LenderProfile.id` o `User.id` (`D-P4-7`). EIN duplicado → `409 EIN_TAKEN`; `:id` inexistente → `404 LENDER_NOT_FOUND` |
| ✅ BE-041 | `GET /api/admin/lenders` (lista + búsqueda + paginación) | Primer endpoint de este backend con paginación real — `src/validations/pagination.ts` nuevo, compartido con `BE-046` |
| ✅ BE-042 | `GET /api/admin/lenders/:id` | Incluye conteo de deudores y contratos `ACTIVE`/`DELINQUENT` de **todas** las `LenderCompany` del Lender (agregados, no depende de una empresa "activa") |
| ⬜ ~~BE-043~~ | ~~`PATCH /api/admin/lenders/:id`~~ | **Eliminado (`D-P4-8`)** — era solo `LenderProfile.contactPhone`, redundante con `User.phone`. Reemplazado por `PATCH .../companies/:companyId`, abajo |
| ✅ BE-044 | `DELETE /api/admin/lenders/:id` | Soft-delete de `User`+`LenderProfile`+todas sus `LenderCompany`; bloqueado (`409 LENDER_HAS_ACTIVE_CONTRACTS`) si alguna tiene un contrato `ACTIVE`/`DELINQUENT`. Acción de auditoría nueva: `LENDER_DELETED` |
| ✅ BE-100 | `GET /api/lenders/me` | Nuevo (`D-P4-3`) — autoservicio del Lender. Sin `PATCH` (`D-P4-8`) — mismo motivo que `BE-043` |
| ✅ BE-101 | `POST /api/lenders/me/companies` | Nuevo (`D-P4-5`) — el propio Lender se crea una empresa; cierra el hueco de un Lender auto-registrado sin ninguna `LenderCompany` |
| ✅ BE-102 | `PATCH`/`DELETE /api/admin/lenders/:id/companies/:companyId` | Nuevo (`D-P4-8`) — Admin edita cualquier campo de una empresa puntual (incluido `status`/`isOpenToDeals`) o la borra (soft-delete de esa sola empresa, bloqueado con contratos activos). `404 LENDER_COMPANY_NOT_FOUND` nuevo si `:companyId` no es del Lender |
| ✅ BE-103 | `PATCH`/`DELETE /api/lenders/me/companies/:companyId` | Nuevo (`D-P4-9`, 2026-09-13) — el propio Lender edita/borra una empresa suya, mismo servicio que `BE-102` resolviendo el `LenderProfile` desde la sesión. `PATCH` autoservicio nunca acepta `status` (`updateOwnLenderCompanySchema` lo omite) — suspender/reactivar sigue siendo exclusivo del Admin |

**Verificado end-to-end**: `type-check`/`lint` limpios, 129 tests de integración (`lenders.service.integration.test.ts`, `lenders-routes.integration.test.ts`, `lender-companies-routes.integration.test.ts` — 5 nuevos de `BE-103`) y camino dorado por `curl`: un Lender auto-registrado y activado (0 empresas) se crea su primera `LenderCompany` por autoservicio; un Admin asocia una empresa adicional a un Lender existente usando el `User.id` que le da `GET /api/users`; el viejo `POST /api/admin/lenders` ya no existe (`405`); Admin edita companyName/contactPhone/isOpenToDeals/status de una empresa puntual y la borra sin afectar al Lender ni sus otras empresas; el propio Lender edita el nombre/dirección de su empresa y la borra, pero un `status` en el body de su `PATCH` se ignora — sigue `ACTIVE` hasta que un Admin la suspenda.

---

## ✅ Fase 5 — Borrowers (completa, verificada)

> **Implementada 2026-09-08** contra `D-P1-4`/`M-1` — el ticket original de `BE-045` decía `BorrowerProfile(lenderId=session.lenderId)`, que ya no existe: hoy crea `BorrowerProfile` (sin `lenderId`) + `LenderBorrower(lenderCompanyId, ...)`. `D-P4-1` resuelve cómo un Lender con N `LenderCompany` opera sobre sus deudores sin construir `withTenantScope`. `D-P4-2` agrega `User.mustChangePassword` (migración `20260908040520_add_must_change_password`), necesaria para que `BE-050` pueda bloquear de verdad hasta que se cambie la contraseña temporal.
>
> **Hueco conocido, no implementado**: el paréntesis "`+ M-3`: invitar deudor ya existente en la plataforma" de `BE-045`/`BE-049` originales — hoy `POST /api/lenders/me/borrowers` con el correo de un usuario que ya existe responde `409 EMAIL_TAKEN`, no lo vincula a la empresa del Lender. Vincular a alguien que ya tiene cuenta (sin recrearlo) implicaría algún tipo de invitación/consentimiento que ningún otro flujo de este backend modela todavía — se deja pendiente en vez de adivinar ese diseño sin pedirlo.
>
> **`BE-045`/`BE-048` deshabilitados 2026-09-11** (`D-P5-1`, pedido explícito, ver [00](plan/00-contradicciones-y-decisiones.md#decisión-2026-09-11-be-045be-048-deshabilitados-a-pedido-explícito--pendiente-cerrar-el-reemplazo)): un `LENDER` ya no puede crear ni editar un Borrower directo desde estos endpoints. `POST`/`PATCH` quedan **comentados, no borrados**, en sus `route.ts`; el código de servicio (`lenderBorrowersService.createBorrower`/`updateBorrower`) sigue intacto.
>
> **Reemplazo cerrado 2026-09-13** (`D-P5-3`, ver [00](plan/00-contradicciones-y-decisiones.md#decisión-2026-09-13-d-p5-3-cierra-d-p5-1--el-vínculo-lenderborrower-nuevo-solo-se-crea-vía-match-de-marketplace)): la **única** forma de crear un `LenderBorrower` nuevo hoy es seleccionar una cotización de marketplace (`PB-017`) — `contracts.service.ts#createContractFromLoanQuote` crea (o reactiva) el `LenderBorrower(ACTIVE)` con la `LenderCompany` ganadora y agrega al Deudor como `ContractBorrower(isPrimary)` del `Contract` recién creado, y `loanQuotes.service.ts#selectQuote` le manda al Lender el correo `loan-quote-selected` avisándole que tiene un contrato en `DRAFT` para revisar. De paso corrigió un bug real de la implementación original de Fase 13: el `Contract` creado al seleccionar una cotización no dejaba **ningún** `ContractBorrower` — el propio Deudor no podía ver su contrato en `GET /api/contracts`.
>
> **`BorrowerProfile.phone` eliminado 2026-09-11** (`D-P5-2`, ver [00](plan/00-contradicciones-y-decisiones.md#decisión-2026-09-11-borrowerprofilephone-eliminado-d-p5-2)) — redundante con `User.phone` (`D-P2-4`), mismo criterio que `LenderProfile.contactPhone` (`D-P4-8`). El teléfono del Deudor se edita por `PATCH /api/auth/me`; `GET /api/lenders/me/borrowers*`/`GET /api/borrowers/me`/`GET /api/auth/me` ya no lo listan aparte (sigue disponible vía `user.phone`). Migración `20260911200000_remove_borrower_profile_phone`.

| # | Ítem | Notas |
|---|---|---|
| ❌ BE-045 | ~~`POST /api/lenders/me/borrowers`~~ | **Deshabilitado** (`D-P5-1`, 2026-09-11) — comentado en `route.ts`. Creaba `User(role=BORROWER)`+`BorrowerProfile`+`LenderBorrower`, activo con contraseña temporal |
| ✅ BE-046 | `GET /api/lenders/me/borrowers` (lista + búsqueda + paginación) | Ve deudores de **todas** las `LenderCompany` del Lender (`D-P4-1`) |
| ✅ BE-047 | `GET /api/lenders/me/borrowers/:id` | `404`, no `403`, si el deudor existe pero no es del Lender — mismo criterio anti-enumeración de `requireContractAccess` (`BE-038`) |
| ❌ BE-048 | ~~`PATCH /api/lenders/me/borrowers/:id`~~ | **Deshabilitado** (`D-P5-1`, 2026-09-11) — comentado en `route.ts`. Editaba campos de contacto del `BorrowerProfile` |
| ✅ BE-049 | `DELETE /api/lenders/me/borrowers/:id` | Desvincula (`LenderBorrower.removedAt`, `M-3`) — nunca borra el `BorrowerProfile`. Bloqueado (`409 BORROWER_HAS_ACTIVE_CONTRACTS`) con un contrato `ACTIVE`/`DELINQUENT` con esa empresa |
| ✅ BE-050 | `GET`/`PATCH /api/borrowers/me`, `POST /api/borrowers/me/password` | `PATCH` bloqueado (`403 PASSWORD_CHANGE_REQUIRED`) mientras `mustChangePassword=true` (`D-P4-2`) — `GET` y el propio cambio de contraseña quedan exentos, si no nadie podría cambiarla. El cambio de contraseña exige `currentPassword` y revoca todos los refresh tokens, igual que `password/reset` (`BE-032`) |

**Cambios en archivos existentes**: `userActivation.service.ts` gana `issueTemporaryPassword()` (extraída de `activateUserAccount`, reusada por `BE-045`; `BE-040` ya no la usa desde el rescopeo `D-P4-5`, no genera contraseñas); `passwordReset.service.ts` apaga `mustChangePassword` al resetear; `withRole.ts` gana la opción `requirePasswordChanged`; `users.service.ts` expone `mustChangePassword` en `SafeUser` y lo apaga si un Admin fija un `password` explícito por `PATCH /api/users/:id`. Códigos de error nuevos: `EIN_TAKEN`, `LENDER_NOT_FOUND`, `LENDER_HAS_ACTIVE_CONTRACTS`, `LENDER_COMPANY_REQUIRED`, `BORROWER_NOT_FOUND`, `BORROWER_HAS_ACTIVE_CONTRACTS`, `NO_LENDER_COMPANY`, `PASSWORD_CHANGE_REQUIRED`.

**Verificado end-to-end**: `type-check`/`lint` limpios, 145 tests en total (35 unit + 110 integración — 23 nuevos de esta ronda: `lenders.service`/`lenderBorrowers.service`/`borrowerProfile.service` + 2 suites HTTP), y camino dorado por `curl` de punta a punta: Admin (2FA) crea un Lender sin contraseña en la respuesta → el Lender loguea con la temporal (del log del contenedor) → intenta crear un Borrower sin 2FA → `403 TWO_FACTOR_REQUIRED` → activa 2FA → crea el Borrower → el Borrower loguea → `PATCH /api/borrowers/me` → `403 PASSWORD_CHANGE_REQUIRED` → cambia su contraseña → `PATCH` ahora funciona. Sin migraciones nuevas en Fase 4; Fase 5 agregó la de `mustChangePassword`.

## ✅ Fase 6 — Contracts (completa, verificada)

> **Implementada 2026-09-11**, `BE-051` ya no depende de `BE-037` (descartado, `D-P6-1`) — resuelve multi-empresa con el mismo patrón que `BE-045`/`PB-017`. Sin endpoint de `Property` en ningún documento del plan: `POST /api/contracts` crea `Property`+`Contract(DRAFT)`+`ContractTerms(v1, DRAFT)` en una sola `$transaction` (`D-P6-2`, nuevo — ver [00](plan/00-contradicciones-y-decisiones.md#decisión-2026-09-11-arranque-de-implementación-de-fase-6-d-p6-2-property-se-crea-embebida-en-post-apicontracts)). `PB-020` (`ContractFeeItem`, ampliada 2026-09-10 por `D-S2-2`) se implementó junto con el resto de la fase — migración `20260911180840_phase6_contract_fee_items` (tabla `contract_fee_items` + enums `ContractFeeCategory`/`ContractFeeCode`/`FeeAmountType` + `ContractTerms.prePayPenaltyType`/`Amount`). `Contract.originationSource`/`loanRequestId` **no** están en esta migración — quedan para Fase 13 (`D-S2-19`).
>
> **Máquina de estados de `ContractTerms.currentTermsId`, no especificada en el plan a nivel de implementación** (decisión de ingeniería tomada al construir, no una decisión de producto): `Contract.currentTermsId` siempre apunta a la versión más reciente ("lo que está sobre la mesa"), se actualice o no `Contract.status` — no necesariamente a la versión que gobierna el calendario activo. La versión que sí gobierna pagos/saldo se resuelve por separado (`ContractTerms.status=ACCEPTED`, a lo sumo una a la vez). Al proponer una versión nueva (`BE-060`), la anterior pasa a `SUPERSEDED` de inmediato. Esto permite renegociar un contrato ya `ACTIVE` sin interrumpir el calendario vigente hasta que la nueva versión complete su propio quórum (`regenerateScheduleAfterTermsChange`).

| # | Ítem | Notas |
|---|---|---|
| ✅ BE-051 | `POST /api/contracts` | Crea `Property`+`Contract(DRAFT)`+`ContractTerms(v1, DRAFT)` en una transacción (`D-P6-2`); `contractNumber` formato `PML-{año}-{6 dígitos}`; asocia deudores iniciales si vienen en el mismo body (validados contra `LenderBorrower` ACTIVE). Multi-empresa: mismo patrón que `BE-045` |
| ✅ BE-052 | `GET /api/contracts` (lista + filtros + paginación) | LENDER ve todas sus `LenderCompany`; BORROWER ve donde es `ContractBorrower` activo |
| ✅ BE-053 | `GET /api/contracts/:id` | Vía `requireContractAccess` (`BE-038`) |
| ✅ BE-054 | `PATCH /api/contracts/:id` | `property`/`insuranceCompanyId` editables en cualquier estado; `terms` solo si la vigente está `DRAFT` (`409 TERMS_NOT_EDITABLE`) |
| ✅ BE-055 | `DELETE /api/contracts/:id` | Solo `DRAFT` sin `Transaction` (`409 CONTRACT_NOT_DELETABLE`/`CONTRACT_HAS_TRANSACTIONS`) |
| ✅ BE-056 | `POST /api/contracts/:id/cancel` | `PENDING_ACCEPTANCE`/`ACTIVE`/`DELINQUENT`, `reason` obligatorio y auditado |
| ✅ BE-057 | `POST`/`DELETE /api/contracts/:id/borrowers/:borrowerId` | Valida `LenderBorrower` ACTIVE contra la `LenderCompany` del contrato (§7.5 punto 4, ya no compara un `lenderId` inexistente) |
| ✅ BE-058 | `src/services/amortization.service.ts` | Funciones puras: `calculateAmortizedPayment`/`calculateInterestOnlyPayment`/`calculateBalloonPayment`/`calculateAccruedInterest` (30/360 y actual/365), con `Prisma.Decimal` de punta a punta — nunca `number` de JS en el cálculo |
| ✅ BE-059 | `generateAmortizationSchedule`/`regenerateScheduleAfterTermsChange` | Corre dentro de la misma `$transaction` que activa el contrato o regenera el calendario tras una renegociación; última fila cierra el saldo en `$0.00` exacto; `409 SCHEDULE_ALREADY_GENERATED` si se intenta dos veces para la misma versión |
| ✅ BE-060 | `POST /api/contracts/:id/terms` + `.../:termsId/submit` | Propone nueva versión (solo si la vigente no está `DRAFT`) y la envía a los deudores (`terms-updated`). `MARKETPLACE_CONNECTION` queda para Fase 13 (`D-S2-19`) |
| ✅ BE-061 | `.../:termsId/accept` y `/reject` | `accept` activa (primera vez) o regenera el calendario (renegociación) al completar el quórum; `reject` regresa el contrato a `DRAFT` (si nunca se activó) y notifica al Lender (`terms-rejected`) — un solo rechazo termina la versión, no espera al resto de co-deudores |
| ✅ BE-062 | `.../:id/schedule` y `/balance` | `balance` usa `calculateAccruedInterest` desde `activatedAt` — sin `Transaction` real todavía (Fase 7), es el mejor ancla disponible |
| ✅ BE-063 | `src/jobs/recomputeContractDelinquency.ts` | `ACTIVE↔DELINQUENT` según mora vencida más allá de `gracePeriodDays` de la versión `ACCEPTED`. Programado en `AD-002` (Fase 16): `node-cron` diario 02:00 UTC + corrida al arrancar, ver `src/jobs/README.md` |
| ✅ BE-064 | `src/jobs/assessLateFees.ts` | Cobra mora una sola vez por fila (`lateFeeAssessedAt` como guard de idempotencia) |
| ✅ PB-020 | `ContractFeeItem` — Closing Fee Summary Table | `GET`/`POST /api/contracts/:id/terms/:termsId/fees`, `DELETE .../fees/:feeId` — solo editable mientras `DRAFT`; `computedAmount` se resuelve al crear (nunca se recalcula); `MARKETPLACE_CONNECTION` manual rechazada (`400 RESERVED_FEE_CODE`, reservada para Fase 13) |

**Archivos nuevos**: `src/services/amortization.service.ts` (+ test unitario), `src/services/contracts.service.ts`, `src/services/contractFees.service.ts`, `src/controllers/contracts.controller.ts`, `src/validations/contracts.validation.ts`, `src/jobs/recomputeContractDelinquency.ts`, `src/jobs/assessLateFees.ts`, 13 rutas bajo `src/app/api/contracts/**`. Códigos de error nuevos: `LENDER_COMPANY_REQUIRED`/`NOT_FOUND` (reutilizados), `CONTRACT_NOT_DELETABLE`, `CONTRACT_HAS_TRANSACTIONS`, `CONTRACT_NOT_CANCELLABLE`, `ALREADY_ASSOCIATED`, `NO_CURRENT_TERMS`, `TERMS_NOT_EDITABLE`, `TERMS_STILL_DRAFT`, `TERMS_NOT_DRAFT`, `TERMS_NOT_PENDING`, `ALREADY_DECIDED`, `NO_BORROWERS`, `SCHEDULE_ALREADY_GENERATED`, `RESERVED_FEE_CODE`.

**Verificado end-to-end**: `type-check`/`lint` limpios, 182 tests en total (44 unit — 7 nuevos de `amortization.service.test.ts`, con casos contra referencia externa de amortización estándar — + 138 de integración, 14 nuevos de esta ronda: `contracts.service`, `contractFees.service`, los dos jobs, y la primera suite HTTP de este módulo), `next build` compila los 41 endpoints (28 previos + 13 nuevos de Fase 6) sin errores.

## ✅ Fase 7 — Pagos manuales (completa, verificada — BE-065/066/070 siguen bloqueados)

> **Implementada 2026-09-15**, contra el schema real (`ScheduledPayment`/`Transaction`/`TransactionAllocation` ya existían desde Fase 1, sin migración nueva). Pedido explícito de Spencer, tres decisiones fuera del backlog original:
>
> **"El primer pago se genera automáticamente al crear el contrato" — ya cubierto, sin cambios**: el calendario completo (incluida la primera fila) ya se generaba solo desde Fase 6 (`generateAmortizationSchedule`, `BE-059`), disparado por `acceptContractTerms` en cuanto el último deudor completa el quórum de aceptación — no al crear el `Contract` (`POST /api/contracts`, que nace `DRAFT` con términos todavía editables). Confirmado con Spencer antes de tocar nada: generar un calendario sobre términos que aún pueden cambiar en `DRAFT` habría sido incorrecto.
>
> **"Pagos que vencen en los próximos 7 días, con estatus pendiente/por vencer"**: se implementó como indicador **calculado**, no persistido — `dueSoon: boolean` agregado a cada fila de `GET /api/contracts/:id/schedule` (`isDueSoon()`, nuevo en `contracts.service.ts`), `true` cuando `status` es `PENDING`/`PARTIALLY_PAID` y `dueDate` cae dentro de los próximos 7 días desde `asOf`. Sin job nuevo ni valor nuevo en `ScheduledPaymentStatus` — decisión explícita de Spencer para no arrastrar un estado más que sincronizar.
>
> **"Contratos y pagos visibles/editables por el Admin"**: `requireContractAccess` (`BE-038`) gana una rama `ADMIN` sin restricción de tenant (antes devolvía `403 FORBIDDEN` a cualquier rol que no fuera LENDER/BORROWER). `contracts.service.ts#listContracts` gana la misma rama (ve todos los contratos, sin filtro de `lenderCompanyId`) y `updateContract` pasa a recibir la `Session` completa (antes solo `userId`, con el rol de `requireContractAccess` hardcodeado a `"LENDER"`) para poder autorizar también al Admin. En el controller, `requireContractReadSession` (antes `requireLenderOrBorrowerSession`) suma `ADMIN` a lecturas (contrato, lista, schedule, balance, fees — nunca exige 2FA) y `requireLenderOrAdminSession` (nuevo) cubre la escritura de `PATCH /api/contracts/:id` (sigue exigiendo 2FA, D-P3-1 — es una escritura de negocio). Alcance acotado a listar/ver/editar (`PATCH`) — `DELETE`/`cancel`/gestión de deudores/propuesta de términos siguen siendo exclusivas de LENDER, no pedidas para Admin.

| # | Ítem | Notas |
|---|---|---|
| ✅ BE-067 | `POST /api/contracts/:id/payments/manual` | LENDER, en sus contratos, **o ADMIN en cualquiera** (centro de pagos); `waiveLateFee` (solo ADMIN, `403 FORBIDDEN` si lo envía un LENDER) condona la mora pendiente antes de aplicar el pago — ver 09-pagos.md §9.7 (2026-12-06); solo `ACTIVE`/`DELINQUENT` (`409 CONTRACT_NOT_ACTIVE`); nace `SUCCEEDED` directo (sin Stripe de por medio, es reconciliación manual) y se aplica en el acto |
| ✅ BE-068 | `src/services/payments.service.ts` — `calculatePaymentAllocation` (pura, unit-testable) + `applyTransaction` | Waterfall mora→interés→capital, filas `PENDING`/`PARTIALLY_PAID` más antiguas primero (dueDate asc); lo "ya pagado" de cada balde se calcula sobre asignaciones de Transactions `SUCCEEDED` únicamente — así una reversión (`BE-071`) no necesita tocar `TransactionAllocation`, el próximo cálculo ya la ignora sola. Pago que excede el saldo total pendiente del contrato → `400 AMOUNT_EXCEEDS_BALANCE`, sin dejar ninguna `Transaction` a medias |
| ✅ BE-069 | `GET /api/contracts/:id/transactions` y `GET /api/transactions/:id` | Paginado, vía `requireContractAccess` (LENDER/BORROWER/ADMIN) |
| ✅ BE-071 | `reverseTransaction` + `POST /api/transactions/:id/reverse` | Solo ADMIN (09-pagos.md §9.5); revierte `amountPaid`/`status` de las filas afectadas y `Contract.currentPrincipalBalance`, deja la `Transaction` en `RETURNED` (nunca borra `TransactionAllocation`, historial append-only); solo reversible una vez (`409 TRANSACTION_NOT_REVERSIBLE`) |
| ✅ BE-072 | `GET /api/audit-logs` | ADMIN ve todo; LENDER solo `lenderCompanyId IN (mis empresas)` (mismo criterio tenant-scoped que el resto, `withTenantScope` sigue descartado); BORROWER `403 FORBIDDEN` |
| 🔒 BE-065/066/070 | Stripe (SetupIntent, ACH del deudor, webhook) — **sigue bloqueado por decisión Connect vs cuenta única** (sección 15) | |

**Archivos nuevos**: `src/services/payments.service.ts` (+ `payments.service.test.ts` unitario del waterfall, `payments.service.integration.test.ts`), `src/services/auditLogs.service.ts`, `src/controllers/payments.controller.ts`, `src/controllers/auditLogs.controller.ts`, `src/validations/payments.validation.ts`, 5 rutas nuevas (`contracts/[id]/payments/manual`, `contracts/[id]/transactions`, `transactions/[id]`, `transactions/[id]/reverse`, `audit-logs`) + `contracts/payments-routes.integration.test.ts` (HTTP). **Cambios en archivos existentes**: `requireContractAccess.ts` (rama ADMIN), `contracts.service.ts` (`listContracts`/`updateContract` admin-aware, `getSchedule` con `dueSoon`, `isDueSoon` exportada), `contracts.controller.ts` (`requireContractReadSession`/`requireLenderOrAdminSession`). Códigos de error nuevos: `CONTRACT_NOT_ACTIVE`, `TRANSACTION_NOT_SUCCEEDED`, `AMOUNT_EXCEEDS_BALANCE`, `TRANSACTION_NOT_REVERSIBLE`. Sin `AuditAction` nuevas — `TRANSACTION_CREATED`/`SUCCEEDED`/`RETURNED` ya estaban reservadas en `src/lib/audit.ts` desde Fase 6.

**Verificado end-to-end**: `type-check`/`lint` limpios, 219 tests en total (53 unit — 9 nuevos: waterfall + `isDueSoon` — + 166 de integración, 18 nuevos sobre la base de 148 que dejó Fase 13: `payments.service` de punta a punta incluyendo mora-antes-que-interés y reversión/reaplicación, la suite HTTP de pagos+Admin, y el ajuste del test de `requireContractAccess` que antes esperaba `403` para ADMIN), `next build` compila los 57 endpoints (52 previos + 5 nuevos) sin errores.

---

## ✅ Fase 8 — Testing (completa, verificada — transversal, cerrada 2026-09-16)

> **Cerrada 2026-09-16**: `BE-073` (entorno de test) y `BE-074`..`BE-077` (unit de amortización/allocation, integración de contratos/pagos, suite HTTP de auth+2FA) ya venían resueltos en paralelo a cada fase, como marca la nota de [fase-08-testing.md](plan/fases/fase-08-testing.md) — nunca tuvieron checklist propio en este documento hasta ahora. Esta ronda cerró dos huecos reales: `BE-078`/`BE-079` no existían como suites propias (solo piezas sueltas dentro de `requireContractAccess.integration.test.ts`, `withRole.integration.test.ts`, `rateLimit.test.ts`, `jwt.test.ts`), y **22 endpoints HTTP activos no tenían ningún test a nivel de ruta real** — solo a nivel de service (bugs de wiring del route handler, parseo de body o mapeo de status code no los hubiera atrapado ninguna suite existente). Se armó un script de auditoría (`grep` por import de cada `route.ts` en `*.test.ts`, por método HTTP) para encontrar los 22 de forma exhaustiva, no a ojo.
>
> **`BE-078` corregido de alcance**: nunca hubo un middleware `withTenantScope` que envolver (`D-P6-1`) — la suite prueba que el patrón real (`lenderCompanyId` explícito + `requireContractAccess`) se sostiene en cada endpoint sensible a tenant, no un middleware único.

| # | Ítem | Notas |
|---|---|---|
| ✅ BE-073 | Entorno de test (`vitest` unit + integración, `db-test`, `pnpm test`/`test:integration`) | Resuelto desde Fase 0, adelantado — ver esa sección arriba |
| ✅ BE-074 | Suite unit: amortización y allocation | `amortization.service.test.ts` (Fase 6), `payments.service.test.ts` (Fase 7) |
| ✅ BE-075 | Suite integration: contratos + calendario | `contracts.service.integration.test.ts` + `contracts-routes.integration.test.ts` (Fase 6) |
| ✅ BE-076 | Suite integration: pagos + waterfall + duplicados | `payments.service.integration.test.ts` + `payments-routes.integration.test.ts` (Fase 7) |
| ✅ BE-077 | Suite API: auth + 2FA | `auth-routes.integration.test.ts` (Fase 2/3) + `auth-2fa-routes.integration.test.ts` (nuevo, HTTP real de `/2fa/setup`/`verify`/`disable`/`recovery-codes`) |
| ✅ BE-078 | Suite multi-tenancy parametrizada (nuevo) | `src/middlewares/multiTenancy.integration.test.ts` — `it.each` sobre 11 endpoints de `/api/contracts/:id/**` (GET/PATCH/DELETE/cancel/schedule/balance/transactions/terms/fees/borrowers) contra un Lender de otra empresa, todos `404` nunca `403` (anti-enumeración); más `GET /api/lenders/me/borrowers/:id`, `PATCH /api/lenders/me/companies/:companyId`, y el par `GET /api/borrowers/me/loan-requests/:id` / `GET /api/marketplace/loan-requests/:id` para un `LoanRequest PRIVATE` no targeteado. 15 tests |
| ✅ BE-079 | Suite de seguridad negativa (nuevo) | `src/middlewares/negativeSecurity.integration.test.ts` — rate limit real por HTTP en `/login`, `/login/2fa` (bucket independiente) y `/password/forgot`; JWT manipulado/expirado rechazado en una ruta protegida real (`GET /api/auth/me`, no solo en `withAuth.test.ts` aislado); el `pendingToken` de 2FA nunca sirve como access token; un recovery code reusado falla también a nivel HTTP; un usuario borrado con access token todavía vigente responde `404 USER_NOT_FOUND`. 8 tests |

**Huecos de cobertura HTTP cerrados esta ronda** (servicio ya probado a fondo, pero el route handler nunca se había invocado directo): `auth/2fa/{setup,verify,disable,recovery-codes}`, `auth/{refresh,logout,logout-all}`, `auth/password/{forgot,reset}`, `admin/users/:id/deactivate` (`auth-2fa-routes.integration.test.ts` + `auth-session-routes.integration.test.ts`, nuevos) — `contracts/:id` `DELETE`, `contracts/:id/{cancel,borrowers,borrowers/:borrowerId}`, `contracts/:id/terms` (`GET`/`POST`), `contracts/:id/terms/:termsId/{reject,fees/:feeId}` (`contracts-lifecycle-routes.integration.test.ts`, nuevo) — `borrowers/me/loan-requests` (`GET` lista), `borrowers/me/loan-requests/:id` (`GET`/`PATCH`), `.../withdraw`, `.../targets/:lenderCompanyId` (`DELETE`), `marketplace/loan-requests/:id` (`GET`), `marketplace/loan-requests/:id/quotes` (`DELETE`, retirar cotización) (`loan-requests-detail-routes.integration.test.ts`, nuevo) — `lenders/me/borrowers/:id` (`GET`/`DELETE`, agregado a `lender-borrowers-routes.integration.test.ts`) — `health` (`health-route.test.ts`, nuevo, unit). También se agregó `auditLogs.service.integration.test.ts` (nuevo) — el servicio nunca había tenido test propio, solo se ejercitaba de paso en `payments-routes.integration.test.ts`; cubre el aislamiento por `lenderCompanyId` que `BE-078` no tocaba (un LENDER nunca ve auditoría de otra empresa) y los filtros `action`/`entityType`/paginación.

**Verificado end-to-end**: `type-check`/`lint` limpios, 272 tests en total (54 unit — 1 nuevo: `health-route.test.ts` — + 218 de integración, 52 nuevos sobre los 166 previos, en 7 archivos nuevos + 2 extendidos), y un script de auditoría de cobertura (por método HTTP, no solo por archivo) confirma que **todo endpoint HTTP activo del backend tiene al menos un test que invoca su route handler real** — los únicos dos métodos que el script sigue señalando (`POST /api/lenders/me/borrowers`, `PATCH /api/lenders/me/borrowers/:id`) están comentados a propósito desde `D-P5-1` (deshabilitados, no borrados), no son un hueco real.

---

## 🟡 Fase 11 — Documentos y generación de PDF (parcial — `PB-002`)

| # | Ítem |
|---|---|
| ⬜ PB-001 | Motor de PDF (`src/lib/pdf.ts`) — pendiente decisión: Chromium en imagen vs API externa |
| ✅ PB-002 | Tabla `Document` + S3 privado — **cifrado en el backend en vez de URLs firmadas** (2026-11-05, `D-DOC-1`..`D-DOC-8`): subida múltiple a contratos y loan requests, vista descifrada, borrado solo por quien subió; el contrato expone su loan request de origen. Detalle en [fase-11 §PB-002](plan/fases/fase-11-documentos-pdf.md#pb-002--tabla-document--storage-s3-privado--urls-firmadas) |
| ⬜ PB-003 | Commitment letter (la aceptación en plataforma es la firma) |
| ⬜ PB-004 | Envío del documento por correo a las partes |

## ⬜ Fase 12 — Payoff request

| # | Ítem |
|---|---|
| ⬜ PB-005 | Tabla `PayoffRequest` |
| ⬜ PB-006 | Servicio `calculatePayoff` |
| ⬜ PB-007 | `POST/GET /api/contracts/:id/payoff-requests` (incluye envío a titulación) |
| ⬜ PB-008 | Aplicación: `Contract.status → PAID_OFF` |

## 🟡 Fase 13 — Marketplace / Loan Requests / Vetting (parcial — `PB-011`/`PB-026`/`PB-017`)

> **Implementado 2026-09-11**: solo el núcleo de cotizaciones (`LoanRequest` con `Property` embebida, `LoanRequestLenderTarget`, `LoanQuote`, selección → `Contract`), reescrito de su diseño original antes de implementarlo (`D-S2-21`/`D-S2-22`, ver [00](plan/00-contradicciones-y-decisiones.md#decisiones-2026-09-11-ronda-fase-13--cotizaciones-de-marketplace-antes-de-implementar)) porque el flujo real (Deudor pide cotización a varios Prestamistas elegidos, compara, selecciona) no era lo que `PB-017` originalmente describía ("el primero que hace match gana"). `Property.lenderCompanyId` pasó a opcional para poder crear la `Property` desde el lado del Deudor sin `LenderCompany` todavía (`D-S2-25`) — migración `20260911190000_phase13_loan_requests_and_quotes`. `Contract.originationSource`/`loanRequestId` (pendientes desde Fase 6, `D-S2-19`) entran en esta misma migración. `LoanRequestInvite` (`D-S2-14`, invitar por correo a alguien sin cuenta), `PB-016` (RentCast), `PB-018` (`BorrowerApplication`), `PB-019` (`BorrowerSubscription`) y `PB-012` (pitch deck PDF) **no** se implementaron — dependen de infraestructura no construida (Fase 11) o son features independientes no pedidas en esta ronda.

| # | Ítem | Notas |
|---|---|---|
| ✅ PB-011 | `POST`/`GET`/`PATCH /api/borrowers/me/loan-requests*`, `.../publish`, `.../withdraw`, `.../targets[/:lenderCompanyId]` | Crea `Property` embebida (`lenderCompanyId=null`) + `LoanRequest(DRAFT)`; `visibility` se fija en la creación (simplificación sobre el diseño original, no en `publish`); editable solo mientras `DRAFT`; `LoanRequestLenderTarget` reemplaza al viejo `invitedLenderCompanyId` (`D-S2-22`) |
| ✅ PB-026 | `POST`/`DELETE /api/marketplace/loan-requests/:id/quotes`, `GET /api/borrowers/me/loan-requests/:id/quotes` | Cada Lender interesado propone su propia `LoanQuote` (`structure`/`principalAmount`/`interestRate`/`amortizationTermMonths`/`message`); una fila por `(loanRequestId, lenderCompanyId)`, se reemplaza mientras `SUBMITTED`; visibilidad: `PUBLIC` o `LoanRequestLenderTarget` activo |
| ✅ PB-017 | `GET /api/marketplace/loan-requests*`, `POST /api/borrowers/me/loan-requests/:id/quotes/:quoteId/select` | Reescrito (`D-S2-21`): el Deudor selecciona una cotización → declina el resto en la misma transacción, backfillea `Property.lenderCompanyId`, `LoanRequest.status→MATCHED`, crea `Contract(DRAFT, originationSource=MARKETPLACE, loanRequestId)` reutilizando `BE-051` con `ContractTerms` v1 pre-llenada desde la cotización elegida (no desde el pedido original). `MARKETPLACE_CONNECTION` se inserta automáticamente (1pt, mín. $999) y se recalcula en cada versión nueva vía `BE-060` (`D-S2-5`, ampliado). **2026-09-13 (`D-P5-3`)**: además crea/reactiva el `LenderBorrower(ACTIVE)` ganador y agrega al Deudor como `ContractBorrower(isPrimary)` — cierra `D-P5-1` y corrige un bug de esta misma ronda (el `Contract` quedaba sin ningún `ContractBorrower`); notifica al Lender por correo (`loan-quote-selected`) |
| ⬜ PB-010 | *(ver Fase 14 — se movieron ahí en la formalización del plan, 2026-09-10)* |
| ⬜ PB-012/016/018/019 | Pitch deck PDF, RentCast, `BorrowerApplication`, `BorrowerSubscription` — no implementados esta ronda |
| ⬜ `LoanRequestInvite` | Invitar por correo a alguien sin cuenta (`D-S2-14`) — no implementado esta ronda |

**Archivos nuevos**: `src/services/loanRequests.service.ts`, `src/services/loanQuotes.service.ts`, `src/controllers/loanRequests.controller.ts`, `src/controllers/loanQuotes.controller.ts`, `src/validations/loanRequests.validation.ts`, `src/validations/loanQuotes.validation.ts`, 11 rutas bajo `src/app/api/borrowers/me/loan-requests/**` y `src/app/api/marketplace/loan-requests/**`. `contracts.service.ts` gana `createContractFromLoanQuote` (reutiliza el núcleo de `BE-051`) y `proposeContractTerms` (`BE-060`) ahora recalcula `MARKETPLACE_CONNECTION` cuando `originationSource=MARKETPLACE`. Códigos de error nuevos: `LOAN_REQUEST_NOT_EDITABLE`, `LOAN_REQUEST_NOT_DRAFT`, `LOAN_REQUEST_NOT_PUBLISHED`, `LOAN_REQUEST_NOT_TARGETABLE`, `ALREADY_TARGETED`, `LOAN_REQUEST_ALREADY_MATCHED`, `QUOTE_NOT_SUBMITTED`.

**Verificado end-to-end**: `type-check`/`lint` limpios, 158 tests en total (44 unit + 148 integración — 10 nuevos de esta ronda: `loanRequests.service`, `loanQuotes.service`, suite HTTP de marketplace), `next build` compila los 52 endpoints (41 previos + 11 nuevos) sin errores.

## ⬜ Fase 15 — Exports contables

| # | Ítem |
|---|---|
| ⬜ PB-015 | Export CSV de transacciones por contrato + reporte año fiscal por prestamista |

## 🟡 Fase 16 — Admin Overview (parcial — `AD-001`, `AD-002`, `AD-003`)

> **Implementado 2026-09-25** contra la vista `pml_v4/admin/admin-panel.html`. Solo lo que ya tiene fuente de datos real; el resto está en la tabla de abajo con su bloqueo. Plan completo, mapa vista→datos y decisiones en [fases/fase-16-admin-overview.md](plan/fases/fase-16-admin-overview.md) y [00 — Decisiones 2026-09-25](plan/00-contradicciones-y-decisiones.md#decisiones-2026-09-25-ronda-admin-overview) (`D-A1`..`D-A12`).

| # | Ítem | Notas |
|---|---|---|
| ✅ AD-001 | `GET /api/admin/overview` | ADMIN, lectura exenta de 2FA. KPIs (deals activos + tendencia 7 días, total funded, mora), closing fees del mes + serie de 6 meses, últimos 5 deals con `daysPastDue`, alertas de mora, últimos 5 signups con `dealsCount`. Sin tablas ni migraciones nuevas. Lo que no tiene fuente viaja `null` (`pendingVerifications`, `subscriptions`, `interestShare`, `affiliatePayouts`, `net`) |
| ✅ AD-002 | Programar el job de mora (`recomputeContractDelinquencyStatus`) | `node-cron` 4.6 dentro del proceso: `0 2 * * *` UTC + una corrida al arrancar (catch-up). Se registra desde `src/instrumentation.ts` → `src/jobs/scheduler.ts`. Una sola instancia de `api` (ceiling anotado con `ponytail:`). `assessLateFees` **no** se programó (cobra dinero, decisión de negocio) |
| ✅ AD-003 | Verificación de entidad (`VerificationRequest`, tier "Business") | Tabla nueva (migración `20260926001016_ad003_verification_requests`) + `POST`/`GET /api/lenders/me/companies/:companyId/verification`, `POST`/`GET /api/borrowers/me/verification`, `GET /api/admin/verifications` (cola paginada, filtros `status`/`subject`/`search`), `POST /api/admin/verifications/:id/approve\|reject`. Conecta `kpis.pendingVerifications`, una alerta agregada en `needsAttention` y `recentSignups[].verification` de `AD-001`, antes `null`. **No** cubre el tier *Fully Verified* (SSN/ID/background check) — eso sigue siendo `BorrowerApplication`/`PB-018`, bloqueado por proveedor (riesgos #22/#23). Puramente informativo: no bloquea ninguna operación existente (`D-A10`) |
| ⬜ AD-004 | Confirmación del PML fee (`Contract.platformFeeConfirmedAt`) | Falta definir qué es "confirmado" (riesgo #34, ahora parcialmente resuelto) |
| ⬜ AD-005 | `BorrowerProfile.entityName` | Nombre de entidad del borrower para signups |
| ⬜ AD-006 | Líneas de ingreso restantes (suscripciones, interest share, net, MRR) | `PB-019` + Stripe Connect (`A-3`) + definiciones de negocio (riesgos #31/#32) |
| ⬜ AD-007 | Afiliados (referidos, comisiones, payouts) | No existe en el plan ni en el schema |
| ⬜ AD-008 | Draw requests | Contradice el diseño v1 manual (riesgo #33, `D-S2-15`) |
| ⬜ AD-009 | Promo codes | Solo aparece en el sidebar, sin definición |
| ⬜ AD-010 | `GET /api/admin/borrowers` + paginar `GET /api/users` | Pantallas Borrowers / All users del sidebar |
| ⬜ AD-011 | Acciones de la vista ("Send lender alert", "Clear all") | Requieren `Notification` (`PB-022`); "Clear all" fuera de v1 (`D-A7`) |

**Archivos nuevos**: `src/services/adminOverview.service.ts`, `src/controllers/adminOverview.controller.ts`, `src/app/api/admin/overview/route.ts`, `src/app/api/admin/overview/admin-overview-routes.integration.test.ts` (`AD-001`); `src/jobs/scheduler.ts`, `src/instrumentation.ts`, `src/jobs/scheduler.integration.test.ts` y la dependencia `node-cron` (`AD-002`); `prisma/schema.prisma` (`VerificationRequest`), la migración, `src/validations/verifications.validation.ts`, `src/services/verifications.service.ts`, `src/controllers/verifications.controller.ts`, 5 rutas bajo `src/app/api/{admin/verifications,borrowers/me/verification,lenders/me/companies/:companyId/verification}` y `src/app/api/admin/verifications/verifications-routes.integration.test.ts` (`AD-003`).

**Verificado end-to-end**: `lint` limpio, 2 tests de integración nuevos contra Postgres real (401 sin token, 403 para LENDER, y camino dorado con contratos `ACTIVE`/`DELINQUENT`/`PENDING_ACCEPTANCE`/`DRAFT`, fee de marketplace y un pago vencido hace 15 días), y `curl` contra el contenedor `api` con el seed cargado (`admin@paymyloan.dev` → 200 con los datos del seed; `lender1@paymyloan.dev` → 403). **`AD-002` verificado además**: 2 tests de integración (la corrida programada marca `DELINQUENT` un contrato con cuota vencida; `startJobs` registra la tarea una sola vez con el patrón `0 2 * * *`), `next dev` real (log `Scheduled jobs registered` + `Delinquency job finished` antes de `Ready`), `next build` y el servidor `standalone` de producción arrancado a mano (confirma que `node-cron` entra en el tracing de la imagen `runner`). **`AD-003` verificado además**: 3 tests de integración (camino dorado Lender envía→cola→overview→aprueba→bloqueo de reenvío; rechazo con motivo + reenvío tras rechazo; control de acceso — EIN inválido, empresa ajena, rol equivocado, sin token, solicitud inexistente), migración aplicada contra `db-test` y contra el contenedor `api` de desarrollo (`prisma generate` + reinicio), verificado por `curl` (`pendingVerifications`/`needsAttention`/`recentSignups[].verification` del seed, sin solicitudes, en 0/vacío/null), y `next build` compila las 5 rutas nuevas. **Al agregar `node-cron` hubo que reconstruir/reinstalar en el contenedor de desarrollo** (`docker compose -f docker-compose.dev.yml up -d --build api`, o `docker exec ... pnpm install` + reinicio): su `node_modules` es un volumen propio y, sin la dependencia nueva adentro, todo request responde 500 (`Module not found`) — mismo cuidado aplicado al agregar la tabla `VerificationRequest` (`prisma generate` + reinicio, sin necesidad de reinstalar). **Suite saneada 2026-09-25**: `type-check` (0 errores), 57 tests unit y 243 de integración en verde. Antes fallaban 6 errores de tipos en `users.service.integration.test.ts` y 2 tests de `users-routes.integration.test.ts` — eran tests desactualizados, no un bug del código: un commit reciente restringió `POST /api/users` a roles de staff (`D-P4-5`, `LENDER`/`BORROWER` solo nacen por auto-registro) y esos tests seguían creando usuarios `BORROWER`. Pasaron a `BOOKKEEPER`, se agregó un test que fija la regla (`LENDER`/`BORROWER` → `400`) y se corrigió la fila `role` de `POST /api/users` en `API_REFERENCE.md`, que aún listaba los 5 roles.

## ✅ Fase 17 — Mensajería Lender ↔ Borrower (completa, verificada)

> **Implementado 2026-09-28**. Chat directo entre Prestamista y Deudor, habilitado solo si hay una `LoanQuote` `SUBMITTED` en negociación o un `Contract` fuera de `DRAFT` entre ambos — regla aislada en una sola función (`messaging.service.ts#canMessage`) para que cambiarla no toque los endpoints. Plan completo, las 11 decisiones de producto y el detalle de cada endpoint en [fases/fase-17-messaging.md](plan/fases/fase-17-messaging.md).

| # | Ítem | Notas |
|---|---|---|
| ✅ PB-027 | Modelo `Message` + `canMessage` | Tabla nueva de solo inserción (migración `20260928220125_pb027_messages`), sin `Conversation` propia — el hilo es todo `Message` de un `(lenderCompanyId, borrowerProfileId)`. Habilitar una vez no se vuelve a apagar por cambio de estado del contrato (`PAID_OFF`/`CANCELLED` incluidos) |
| ✅ PB-028 | `POST /api/lenders/me/messages` y `/api/borrowers/me/messages` | `403 MESSAGING_NOT_ALLOWED` si `canMessage` da falso; sin 2FA (no es escritura de negocio en el sentido de `D-P3-1`) |
| ✅ PB-029 | `GET .../messages/threads` y `.../messages/threads/:counterpartId` (Lender + Borrower) | Bandeja (solo contrapartes con al menos un mensaje) + historial paginado; leer el historial nunca depende de `canMessage`, solo `404 THREAD_NOT_FOUND` si nunca hubo mensajes |
| ✅ PB-030 | `POST .../messages/threads/:counterpartId/read` (Lender + Borrower) | Marca `readAt`, baja el `unreadCount` de la bandeja |

**Archivos nuevos**: `prisma/schema.prisma` (`Message`, enum `MessageSenderRole`) + la migración; `src/validations/messages.validation.ts`; `src/services/messaging.service.ts`; `src/controllers/messages.controller.ts`; 8 rutas bajo `src/app/api/{lenders,borrowers}/me/messages/**`; `src/app/api/messages-routes.integration.test.ts`.

**Verificado end-to-end**: `type-check` y `lint` limpios; 6 tests de integración nuevos contra Postgres real (camino dorado con envío/threads/lectura en ambos sentidos, D4 — la cotización se retira y el envío se bloquea pero el historial se sigue leyendo, D2 — `Contract` fuera de `DRAFT` habilita y `PAID_OFF`/`CANCELLED` no lo apaga, `DRAFT` no habilita, multi-empresa del Lender, y control de acceso — rol equivocado, sin token, contraparte sin mensajes, validación del body); suite completa sin regresiones (`pnpm run test:integration`: 40 archivos, 249 tests en verde).

---

## ✅ Fase 18 — Ratings Lender ↔ Borrower (completa, verificada)

> **Implementado 2026-09-29**, plan aprobado con todas las recomendaciones `R1`–`R10` de [fase-18-ratings-lender-borrower.md](plan/fases/fase-18-ratings-lender-borrower.md). Reseñas 1–5 estrellas + comentario entre las partes de un `Contract` real. **Absorbe `PB-023`** (`LenderReview`, `D-S2-13`): una sola tabla `Review` bidireccional en vez de una solo-Lender.
| # | Ítem | Notas |
|---|---|---|
| ✅ PB-031 | Modelo `Review` + migración + `canReview` | Tabla de solo inserción (migración `20260929000000_pb031_reviews`), `CHECK rating BETWEEN 1 AND 5`, `@@unique([contractId, borrowerProfileId, direction])`. Elegibilidad en `reviews.service.ts` (contrato `ACTIVE`/`DELINQUENT`/`PAID_OFF`; sentido inferido del lado del contrato, no de `User.role`) |
| ✅ PB-032 | `POST` / `GET /api/contracts/:id/reviews` | `403 REVIEW_NOT_ALLOWED`, `409 REVIEW_ALREADY_EXISTS`/`SELF_REVIEW_NOT_ALLOWED`; el `GET` trae `canReview` |
| ✅ PB-033 | `GET /api/lenders/:id/rating` y `GET /api/borrowers/:id/rating` | Promedio derivado + distribución + reseñas paginadas; visibilidad de comentarios según `R5` |
| ✅ PB-034 | `GET /api/me/reviews/pending` | Contratos donde falta calificar, ambos lados |

**Archivos nuevos**: `prisma/schema.prisma` (`Review`, `ReviewDirection`) + la migración; `src/validations/reviews.validation.ts`; `src/services/reviews.service.ts`; `src/controllers/reviews.controller.ts`; 4 rutas; `src/app/api/reviews-routes.integration.test.ts`.

**Verificado end-to-end**: `type-check` y `lint` limpios; 9 tests de integración nuevos contra Postgres real (camino dorado con visibilidad `R5`, duplicado, estados `R2`, acceso/co-deudor removido, co-deudores, rol dual + autocalificación, validaciones, `CHECK` de BD, ratings vacíos) y la suite completa sin regresiones (`pnpm run test:integration`).

## ✅ Fase 19 — Notificaciones Lender ↔ Borrower (completa)

> **Implementado 2026-09-29**, plan aprobado tal cual (`N1`–`N10` con las recomendaciones) de [fase-19-notificaciones.md](plan/fases/fase-19-notificaciones.md). Absorbe `PB-022` (tabla + `notify()`); los disparadores de pagos/payoff/`BorrowerApplication` siguen pendientes de sus fases.

| # | Ítem | Notas |
|---|---|---|
| ✅ PB-035 | Modelo `Notification` + migración + `notify()` | Migración `20260929120000_pb035_notifications`. `src/lib/notify.ts`: `notify`/`notifyLenderCompany`/`notifyBorrowerProfile`, nunca lanzan (`N5`); `type` String + union TS |
| ✅ PB-036 | `GET /api/notifications`, `GET .../unread-count`, `POST .../:id/read`, `POST .../read-all` | Solo las propias; ajena → `404` |
| ✅ PB-037 | Disparadores de cotizaciones | `publishLoanRequest`/`addLoanRequestTarget` (solo targets, `N2`), `submitQuote`, `selectQuote` |
| ✅ PB-038 | Disparadores de contrato | `submitContractTerms`, `acceptContractTerms` (+ `CONTRACT_ACTIVATED` con el quórum), `rejectContractTerms` |
| ✅ PB-039 | Disparador de mensajes | Coalescido por hilo (`N4`-A); leer el hilo apaga la notificación |

**Archivos nuevos**: `Notification` en `prisma/schema.prisma` + migración; `src/lib/notify.ts`; `src/validations/notifications.validation.ts`; `src/services/notifications.service.ts`; `src/controllers/notifications.controller.ts`; 4 rutas bajo `src/app/api/notifications/`; `src/app/api/notifications-routes.integration.test.ts`. **Modificados**: `loanRequests`, `loanQuotes`, `contracts` y `messaging` services.

---

## ✅ Fase 20 — Suscripciones (etapa 1 con cobro simulado, implementada 2026-11-02)

> Fuente de verdad: [plan/18-suscripciones.md](plan/18-suscripciones.md) (`D-SU-1`..`D-SU-7`). Absorbe `PB-019`. Stripe real = etapa 2, fuera de esta entrega.

| # | Ítem | Notas |
|---|---|---|
| ✅ Docs | `18-suscripciones.md` + decisiones, 03/04/06/15 y índices | 2026-11-02 |
| ✅ SU-01 | Variables de entorno + schema + migración (con backfill) | |
| ✅ SU-02 | `subscription.service.ts` (ensure, efectivo, pay, cancel, grant, hook de afiliados vacío) | |
| ✅ SU-03 | Crear suscripción en `activateUserAccount` y `become-borrower` | |
| ✅ SU-04 | Endpoints de Borrower `/api/subscription/me/*` | |
| ✅ SU-05 | Gate `requireActiveSubscription` en rutas de préstamo nuevo | |
| ✅ SU-06 | Endpoints de Admin `/api/admin/subscriptions/*` | |
| ✅ SU-07 | Tests de integración, Bruno, `API_REFERENCE.md` | |

---

## ✅ Fase 21 — Afiliados (implementada 2026-11-02)

> Fuente de verdad: [plan/19-afiliados.md](plan/19-afiliados.md) (`D-AF-1`..`D-AF-7`). Depende de la Fase 20 (suscripciones). Absorbe `AD-007`/`AB-06`.

| # | Ítem | Notas |
|---|---|---|
| ✅ Docs | `19-afiliados.md` + decisiones, 03/04/06 y índices | 2026-11-02 |
| ✅ AFF-01 | Variables de entorno + schema + migración | |
| ✅ AFF-02 | `affiliates.service.ts` (máquina de estados, tarifa, `code`) | |
| ✅ AFF-03 | Endpoints de usuario `/api/affiliates/me/*` | |
| ✅ AFF-04 | Endpoints de Admin sobre afiliados | |
| ✅ AFF-05 | `referralCode` en `register` + `isAffiliate` en `auth/me` | |
| ✅ AFF-06 | Comisión al primer pago de suscripción (`onFirstSubscriptionPayment`) | |
| ✅ AFF-07 | Endpoints de comisiones del Admin (`mark-paid`, `payableAt`, `void`, manual) | |
| ✅ AFF-08 | Tests de integración, Bruno, `API_REFERENCE.md` | |

---

## ⬜ Fase 9 — Docker / Deployment (cierre)

| # | Ítem |
|---|---|
| ⬜ BE-083 | Documentar variables de producción y secretos en README |
| ⬜ BE-084 | Definir networking de producción (nginx compartido vs subdominio) — decisión pendiente |

---

## Fuera de esta ronda (Coming Soon del board — solo diseño, no se construye)

Marketplace de prestamistas · Directorio con filtro Near Me · Mapa de deals a
nivel zip · Integración de seguros **avanzada** (solicitud de EOI dentro de la
plataforma, bidding de carriers, mortgagee clause auto-rellenado) ·
Verificación del deudor (crédito, entidad, background check) ·
Suscripciones y facturación de la plataforma.

*(La asociación básica aseguradora↔contrato al momento de la firma **sí**
entra en esta ronda — `InsuranceCompanyProfile` + `Contract.insuranceCompanyId`,
ver BE-094/BE-011 en [16. Fase 1 — plan actualizado](plan/16-fase-1-actualizada.md).
Lo que queda afuera es el flujo de EOI/bidding en sí, no la tabla.)*

## Decisiones que siguen abiertas (bloquean partes concretas)

| Pendiente | Bloquea |
|---|---|
| Stripe Connect vs cuenta única | BE-065/066/070 y activar Autopay |
| Proveedor de correo real (SendGrid / Postmark / Resend) | Confirmar BE-006 |
| Motor de PDF (Chromium en imagen vs API externa) | PB-001 y toda la Fase 11 |
| Stripe Billing real para la suscripción (etapa 2; precio ya fijo en `.env`) | Cobro real de [plan/18](plan/18-suscripciones.md) |
| Préstamos "blanket" (una propiedad, varios contratos) | Riesgo aceptado, dirección embebida en `Contract` |
| Networking de producción | BE-084 |
| Definición de "interest share" y de "MRR" | `AD-006` — líneas de ingreso del panel de Admin |
| Verificación de identidad (Fully Verified: proveedor de credit pull/background check) + qué es "PML fee confirmado" | `BorrowerApplication`/`PB-018`, `AD-004` |
| Draw requests: ¿manual o con aprobación del lender? | `AD-008` |
