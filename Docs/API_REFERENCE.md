# API Reference — PayMyLoan Backend

Documentación de las APIs **realmente implementadas** en este momento — a
diferencia de [`plan/06-api-endpoints.md`](plan/06-api-endpoints.md) (el mapa
completo de todo lo que el plan prevé, incluyendo lo que todavía no existe),
este documento describe solo lo que hoy corre: request, response, códigos de
error y variables de entorno de cada endpoint, tal como está en el código.
Fuente de verdad = `src/app/api/**/route.ts` + sus controllers/services — si
este documento y el código alguna vez difieren, gana el código.

Estado de avance por fase: [IMPLEMENTATION_PROGRESS.md](IMPLEMENTATION_PROGRESS.md).
Decisiones de diseño detrás de cada endpoint de auth: [plan/07](plan/07-autenticacion-y-autorizacion.md) y [plan/17](plan/17-fase-2-actualizada.md).

---

## Índice

- [Convenciones](#convenciones)
- [Variables de entorno](#variables-de-entorno)
- [Salud](#salud)
- [Usuarios](#usuarios-srcappapiusers)
- [Autenticación](#autenticación-srcappapiauth)
- [Administración de usuarios](#administración-de-usuarios-srcappapiadminusersid)
- [Prestamistas — Admin](#prestamistas--admin-srcappapiadminlenders)
- [Deudores — Admin](#deudores--admin-srcappapiadminborrowers)
- [Prestamistas y Deudores — autoservicio](#prestamistas-y-deudores--autoservicio)
- [Contratos](#contratos-srcappapicontracts)
- [Pagos](#pagos-srcappapicontractsidpayments-srcappapitransactions)
- [Suscripciones](#suscripciones-srcappapisubscription-srcappapiadminsubscriptions)
- [Afiliados](#afiliados-srcappapiaffiliates-srcappapiadminaffiliates)
- [Auditoría](#auditoría-srcappapiaudit-logs)
- [Admin — Overview](#admin--overview-srcappapiadminoverview)
- [Verificación de entidad](#verificación-de-entidad-srcappapiadminverificationsborrowersmeverificationlendersmecompaniescompanyidverification)
- [Marketplace / Loan Requests](#marketplace--loan-requests-srcappapiborrowersmeloan-requests-srcappapimarketplaceloan-requests)
- [Mensajería](#mensajería-srcappapilendersmemessages-srcappapiborrowersmemessages)
- [Documentos](#documentos-srcappapicontractsiddocuments-srcappapiloan-requestsiddocuments-srcappapidocuments)
- [Catálogo de códigos de error](#catálogo-de-códigos-de-error)

---

## Convenciones

**Base URL**: `http://localhost:4000` en desarrollo (`PORT`, default `4000`). Todas las rutas cuelgan de `/api`.

**Formato de respuesta** — toda ruta devuelve uno de estos dos sobres (`src/types/api.ts`), nunca el dato "pelado":

```jsonc
// éxito
{ "success": true, "data": { /* lo que sea que documente cada endpoint */ } }

// error
{ "success": false, "error": { "message": "texto para mostrar", "code": "CODIGO_ESTABLE" } }
```

`code` es lo que un cliente debería usar para bifurcar lógica (nunca parsear `message`, que es texto humano en español y puede cambiar). Ver el [catálogo completo](#catálogo-de-códigos-de-error) al final.

**Autenticación**: `Authorization: Bearer <accessToken>` en las rutas marcadas "Autenticado". El access token es un JWT propio (no NextAuth, no cookies) firmado con `JWT_ACCESS_SECRET`, payload `{ sub: userId, role }` — **sin** `lenderId` (ver [D-P2-2](plan/00-contradicciones-y-decisiones.md#decisiones-2026-09-06-ronda-fase-2)); para saber con qué `LenderCompany`(s) opera un usuario hay que llamar a [`GET /api/auth/me`](#get-apiauthme). Vida corta: 15 min (`JWT_ACCESS_TTL`).

**Sesión vs. rol**: `src/middlewares/withAuth.ts` (verifica el token, adjunta `session`) y `src/middlewares/withRole.ts` (verifica el rol) son los middlewares definitivos (Fase 3). **`withRole` además exige 2FA activo por default para ADMIN/LENDER** en endpoints de negocio (escrituras) — ver el aviso en cada endpoint afectado y el código `TWO_FACTOR_REQUIRED` en el [catálogo](#catálogo-de-códigos-de-error). Quedan exentos de ese chequeo de 2FA: lecturas (`GET /api/users`), autoservicio sin rol específico (`logout`, `logout-all`, `GET`/`PATCH /api/auth/me`) y las propias rutas `/api/auth/2fa/*` (ahí es donde se activa el 2FA que la regla exige en el resto).

**Rate limiting**: en memoria por proceso (`src/middlewares/rateLimit.ts`), no distribuido — si el backend corre con más de una réplica, cada una lleva su propio contador. La clave es `"<bucket>:<ip>"`, con la IP tomada de `X-Forwarded-For` (primer valor de la lista; sin ese header, la clave es `"<bucket>:unknown"` y todos los clientes sin ese header comparten el mismo cupo). Cada bucket (`login`, `login2fa`, `password-forgot`) es independiente — agotar uno no afecta a los demás (criterio explícito de `BE-028`: un código de 2FA incorrecto no debe consumir el cupo de `login`).

**`x-request-id`**: todo response lleva ese header (generado por `src/proxy.ts` si el cliente no lo mandó); útil para correlacionar con los logs estructurados del backend.

**Paginación** (`GET /api/admin/lenders`, `GET /api/lenders/me/borrowers`): query params `page` (default `1`), `pageSize` (default `20`, máximo `100`), `search` (opcional). Respuesta:

```jsonc
{ "success": true, "data": { "items": [ /* ... */ ], "page": 1, "pageSize": 20, "total": 3, "totalPages": 1 } }
```

**Acceso multi-empresa sin selector de tenant** (`D-P4-1`, confirmado definitivo por `D-P6-1`): un `LENDER` puede tener más de una `LenderCompany`. No existe (ni se va a construir — `withTenantScope` quedó descartado, no solo diferido) ningún mecanismo para indicar "con cuál empresa estoy operando" que persista entre requests: las lecturas de `/api/lenders/me/borrowers*` devuelven resultados de **todas** las empresas del Lender, y la creación (`POST .../borrowers`, `POST /api/contracts`) resuelve la empresa destino sola si hay una sola, o exige `lenderCompanyId` explícito si hay más de una. Mismo patrón que usará el matching de marketplace (Fase 13) una vez implementado.

---

## Variables de entorno

Fuente única: `src/config/env.ts` (`.env.example` documenta lo mismo con comentarios). En `NODE_ENV=production`, el proceso corta al arrancar si falta `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `DATABASE_URL` o `DOCUMENTS_MASTER_KEY`; el resto tiene un valor por defecto seguro para desarrollo.

| Variable | Default (dev) | Usada por | Para qué |
|---|---|---|---|
| `PORT` | `4000` | todo el proceso | Puerto donde escucha Next |
| `NODE_ENV` | `development` | todo el proceso | `development` / `production` / `test` — cambia validaciones fail-fast, seeders bloqueados, etc. |
| `DATABASE_URL` | — (obligatoria) | todo lo que toca Prisma | Conexión a Postgres |
| `JWT_ACCESS_SECRET` | placeholder inseguro | `src/auth/jwt.ts` | Firma/verifica access tokens **y** pending tokens de 2FA (mismo secreto, distinguidos por el claim `purpose`) |
| `JWT_REFRESH_SECRET` | placeholder inseguro | *(provisionada, aún sin uso)* | Reservada — el refresh token implementado es opaco (no JWT), así que hoy no la lee ningún código; queda exigida en producción por si un futuro rediseño la necesita |
| `JWT_ACCESS_TTL` | `15m` | `signAccessToken` | Vida del access token |
| `JWT_REFRESH_TTL` | `30d` | `login`/`loginTwoFactor`/`refresh` (`auth.service.ts`) | Vida del refresh token (columna `RefreshToken.expiresAt`) |
| `BCRYPT_COST` | `12` | `src/auth/password.ts`, `users.service.ts` | Costo de `bcrypt.hash` para `User.password` |
| `CORS_ORIGIN` | `http://localhost:3000` | `src/proxy.ts` (CORS) y `passwordReset.service.ts` (arma la URL del link de reset) | Origen permitido; también base del link `{CORS_ORIGIN}/reset-password?token=...` que se envía por correo |
| `TOTP_ISSUER` | `PayMyLoan` | `src/auth/totp.ts` | Nombre que muestra la app autenticadora (Google Authenticator, etc.) al escanear el QR |
| `REQUIRE_TWO_FACTOR` | `true` (exigido salvo `"false"` explícito) | `src/middlewares/withRole.ts` | Interruptor temporal (`D-P4-4`) para probar el resto de la API sin activar 2FA en cada usuario de prueba — en `"false"`, `withRole` saltea solo el chequeo de 2FA (rol, cuenta activa, `mustChangePassword` siguen exigidos). Nunca se toca en producción; pensado para sacarse del todo más adelante |
| `EMAIL_PROVIDER` | `resend` | `src/lib/email.ts` | Proveedor detrás de `sendEmail()` — hoy solo `"resend"` está implementado |
| `EMAIL_API_KEY` | *(vacío)* | `src/lib/email.ts` | API key de Resend. **Si está vacío, `sendEmail()` no llama a ningún proveedor — loguea el correo completo (`to`/`subject`/`html`) y retorna** (modo dev, ver [D-P2-1](plan/00-contradicciones-y-decisiones.md#decisiones-2026-09-06-ronda-fase-2)) |
| `EMAIL_FROM` | `servicing@paymyloan.ai` | `src/lib/email.ts` | Remitente en los correos enviados vía Resend |
| `RATE_LIMIT_LOGIN_MAX` | `5` | `login`, `login/2fa`, `password/forgot` | Intentos permitidos por ventana, por bucket+IP |
| `RATE_LIMIT_LOGIN_WINDOW_MS` | `900000` (15 min) | idem | Duración de la ventana |
| `SUBSCRIPTION_PRICE_CENTS` | `900` | `subscription.service.ts` | Precio mensual de la suscripción del Borrower, en centavos. Cambiarlo = editar y redesplegar; afecta solo cobros futuros ([plan/18](plan/18-suscripciones.md)) |
| `SUBSCRIPTION_TRIAL_DAYS` | `7` | idem | Días de trial al crear la suscripción (`0` = vencida desde el inicio) |
| `SUBSCRIPTION_CURRENCY` | `usd` | idem | Moneda guardada en cada pago |
| `VERIFICATION_FEE_CENTS` | `9900` | idem | Tarifa única de verificación del Deudor (`BorrowerApplication`, `D-S2-6`); los $99 van a la plataforma. Se expone en `GET /api/subscription/price` (`verificationFeeCents`) y el front la toma de ahí |
| `AFFILIATE_APPROVAL_MODE` | `admin` | `affiliates.service.ts#applyAffiliate` | `admin`: el Admin aprueba las solicitudes; `self`: el usuario se prende/apaga solo ([plan/19](plan/19-afiliados.md)) |
| `AFFILIATE_DEFAULT_COMMISSION_TYPE` / `AFFILIATE_DEFAULT_COMMISSION_VALUE` | `PERCENT` / `0` | `resolveTerms` | Tarifa para afiliados sin tarifa propia. Valor `0` = no se genera comisión |
| `AFFILIATE_DEFAULT_PAYOUT_DELAY_DAYS` | *(vacío)* | `computePayableAt` | Retraso por defecto antes de poder pagar una comisión; vacío = inmediato |
| `ALLOW_SIMULATED_BILLING` | `false` | `subscription.service.ts#payMySubscription` | En producción el cobro simulado responde `403 SIMULATED_BILLING_DISABLED` salvo que sea `true` ([plan/18](plan/18-suscripciones.md), `D-SU-8`) |
| `BILLING_MODE` | `simulated` | `subscription.service.ts#payMySubscription` | `simulated` registra el pago sin pasarela; `stripe` (etapa 2) hace que `pay` responda `409 BILLING_NOT_SIMULATED` |
| `STRIPE_SECRET_KEY` / `STRIPE_WEBHOOK_SECRET` / `STRIPE_PUBLISHABLE_KEY` | *(vacío)* | *(sin uso todavía)* | Reservadas para Fase 7 (Pagos) — bloqueadas por la decisión Stripe Connect vs. cuenta única |
| `AWS_REGION` | `us-east-2` | `src/lib/s3.ts` | Región del bucket de documentos |
| `S3_BUCKET` | `paymyloan-bucket` | `src/lib/s3.ts` | Bucket privado de documentos (todo bajo el prefijo `documents/`) |
| `AWS_ACCESS_KEY_ID` / `AWS_SECRET_ACCESS_KEY` | *(vacío)* | SDK de AWS (cadena estándar) | Credenciales con `s3:PutObject`/`GetObject`/`DeleteObject` sobre `arn:aws:s3:::paymyloan-bucket/documents/*`. Vacías = el SDK busca un rol IAM |
| `DOCUMENTS_MASTER_KEY` | placeholder inseguro (obligatoria en prod) | `src/lib/documentCrypto.ts` | 32 bytes en base64 (`openssl rand -base64 32`). Envuelve la clave propia de cada documento. **Si se pierde, los documentos ya subidos son irrecuperables** |

---

## Salud

### `GET /api/health`

**¿Para qué sirve?** Para que un balanceador de carga, Docker o un monitoreo externo verifiquen que el proceso sigue vivo — no lo llama el frontend de la app.

Sonda de infraestructura (Docker `HEALTHCHECK`, balanceador, monitoreo externo) — no es un endpoint de negocio y no toca la base de datos.

- **Auth**: Público.
- **Response `200`**:
  ```json
  { "success": true, "data": { "status": "ok", "environment": "development", "uptime": 123.45, "timestamp": "2026-09-07T14:38:48.471Z" } }
  ```

---

## Usuarios (`src/app/api/users/`)

> **Restringido a ADMIN desde el 2026-09-07 (`D-P2-4`, `BE-098`).** Hasta esa fecha estos 4 endpoints no verificaban sesión ni rol — quedó documentado acá como aviso mientras duró y ya no aplica. Hoy los 4 exigen `Authorization: Bearer <accessToken>` de un usuario con `role=ADMIN`.

### `GET /api/users`

**¿Para qué sirve?** Para que un Admin vea de un vistazo todas las cuentas del sistema (de cualquier rol) y decida a quién activar, desactivar o editar.

Lista los usuarios **no eliminados lógicamente** (`deletedAt IS NULL`) — incluye tanto activos como inactivos, es lo que el Admin necesita ver para decidir a quién activar/desactivar.

- **Auth**: Autenticado, rol `ADMIN`.
- **Response `200`**: `data` = array de `SafeUser` (ver forma abajo), orden `createdAt desc`. Cada uno trae además `roles: UserRole[]` — roles activos (`D-P7-1`): un usuario dual trae `LENDER` y `BORROWER` aunque `role` sea solo el de registro.
- **Query params (opcionales, AB-01)**: `page`, `pageSize` (máx. 100), `search` (nombre o email), `role` (`ADMIN`\|`LENDER`\|`BORROWER`\|`BOOKKEEPER`\|`INSURANCE_COMPANY`), `isActive` (`true`\|`false`). **Sin ningún query param** la respuesta es el array completo de arriba; **con al menos uno**, `data` es el sobre paginado `{ items: SafeUser[], page, pageSize, total, totalPages }`. Valor inválido → `400 VALIDATION_ERROR`.
- **Errores**: `401 UNAUTHENTICATED`/`INVALID_TOKEN` · `403 FORBIDDEN` (sesión válida pero no es ADMIN).

### `POST /api/users`

**¿Para qué sirve?** Para que un Admin dé de alta una cuenta a mano (sin pasar por el auto-registro público) — es el único camino para crear cuentas de roles que no pueden auto-registrarse (`ADMIN`, `BOOKKEEPER`, `INSURANCE_COMPANY`).

Alta de usuario por un Admin (identidad + rol, opcionalmente teléfono e `isActive`). **No pide contraseña** (`D-P2-5`, 2026-09-07) — nace sin una utilizable, igual que el auto-registro (`POST /api/auth/register`, más abajo). No confundir tampoco con ese endpoint: acá lo llama un Admin autenticado y la cuenta queda **activa por default** salvo que se mande `isActive:false` explícito (el auto-registro siempre nace inactivo).

- **Auth**: Autenticado, rol `ADMIN`. Es una escritura de negocio — el Admin necesita 2FA activo (`D-P3-1`, ver [Convenciones](#convenciones)).
- **Request body**:

  | Campo | Tipo | Validación |
  |---|---|---|
  | `name` | string | 1–120 caracteres, se recorta (`trim`) |
  | `email` | string | formato email, se normaliza a minúsculas |
  | `phone` | string | opcional — **exactamente 10 dígitos** (`^\d{10}$`), sin espacios/guiones/`+` |
  | `role` | string | uno de `ADMIN`, `BOOKKEEPER`, `INSURANCE_COMPANY` — obligatorio, sin default. `LENDER`/`BORROWER` responden `400 VALIDATION_ERROR`: solo nacen por auto-registro (`D-P4-5`) |
  | `isActive` | boolean | opcional — sin este campo, nace **activo** (mismo default que la tabla) |

  ```json
  {
    "name": "Jane Cooper",
    "email": "jane.cooper@example.com",
    "phone": "5125550100",
    "role": "BORROWER",
    "isActive": true
  }
  ```

- **Response `201`**:
  ```jsonc
  {
    "success": true,
    "data": {
      /* ...SafeUser... */
      // presentes salvo que se haya mandado isActive:false
      "temporaryPassword": "48213967",
      "emailSent": true
    }
  }
  ```
  Sin `isActive:false` en el body, la cuenta queda activa de inmediato: se genera una contraseña temporal de **8 dígitos numéricos**, se intenta enviar por correo, y se devuelve en `temporaryPassword` — mismo mecanismo que activar por `PATCH`/`POST /api/admin/users/:id/activate` (ver [esas secciones](#patch-apiusersid)). Con `isActive:false`, la respuesta no trae `temporaryPassword` ni `emailSent` — la cuenta queda sin contraseña utilizable hasta que alguien la active después.
- **Errores**: `400 VALIDATION_ERROR` (body inválido, incluyendo un `phone` que no tiene 10 dígitos) · `401 UNAUTHENTICATED`/`INVALID_TOKEN` · `403 FORBIDDEN` (no es ADMIN) · `403 TWO_FACTOR_REQUIRED` (es ADMIN, pero sin 2FA activo) · `409 EMAIL_TAKEN` (el correo ya existe).

### `PATCH /api/users/:id`

**¿Para qué sirve?** Para que un Admin corrija los datos de cualquier cuenta, o la active/desactive — es el mismo endpoint que se usa para "prender" a alguien que nació inactivo.

Edición parcial — cualquier subconjunto no vacío de `name`/`email`/`phone`/`password`/`isActive`.

- **Auth**: Autenticado, rol `ADMIN` + 2FA activo (`D-P3-1`, es una escritura de negocio).
- **Request body**: mismos campos que `POST` (todos opcionales), pero **al menos uno** debe venir.

  ```json
  {
    "name": "Jane Cooper",
    "phone": "5125550100",
    "isActive": true
  }
  ```

- **Response `200`**:
  ```jsonc
  {
    "success": true,
    "data": {
      /* ...SafeUser... */
      // presentes solo si este PATCH disparó una primera activación (ver abajo)
      "temporaryPassword": "48213967",
      "emailSent": true
    }
  }
  ```
- **Errores**: `400 VALIDATION_ERROR` · `401 UNAUTHENTICATED`/`INVALID_TOKEN` · `403 FORBIDDEN` (no es ADMIN) · `403 TWO_FACTOR_REQUIRED` (es ADMIN, pero sin 2FA activo) · `404 USER_NOT_FOUND` · `409 EMAIL_TAKEN` (si el nuevo correo ya lo usa otro usuario).
- **`isActive`, activación/desactivación desde este mismo endpoint (`D-P2-4`)**: si `isActive` pasa de `false` a `true`, corre exactamente la misma lógica que [`POST /api/admin/users/:id/activate`](#post-apiadminusersidactivate) — en la primera activación (el usuario nunca inició sesión) genera una contraseña temporal, la guarda hasheada, intenta enviarla por correo, **y la devuelve en la respuesta** (`temporaryPassword`) — mientras no haya un proveedor de correo real configurado, esta es la forma confiable de que el Admin la vea. Una reactivación (el usuario ya había iniciado sesión antes) no toca la contraseña ni agrega `temporaryPassword`. Si `isActive` pasa de `true` a `false`, revoca todos los refresh tokens vigentes del usuario, igual que `/deactivate`. Un `password` explícito enviado en el mismo body que dispara una primera activación se ignora — gana la contraseña generada.

### `DELETE /api/users/:id`

**¿Para qué sirve?** Para que un Admin dé de baja una cuenta sin destruir su historial — préstamos, documentos y auditoría pueden seguir apuntando a ese usuario.

Eliminación **lógica**: pone `deletedAt = now()`. Nunca borra la fila (puede estar referenciada desde préstamos, documentos o auditoría) — distinto de `isActive` (activar/desactivar), que es reversible y no oculta al usuario de listados.

- **Auth**: Autenticado, rol `ADMIN` + 2FA activo (`D-P3-1`, es una escritura de negocio).
- **Response `200`**: `data` = `SafeUser` con `deletedAt` seteado.
- **Errores**: `401 UNAUTHENTICATED`/`INVALID_TOKEN` · `403 FORBIDDEN` (no es ADMIN) · `403 TWO_FACTOR_REQUIRED` (es ADMIN, pero sin 2FA activo) · `404 USER_NOT_FOUND`.

### Forma de `SafeUser`

Nunca incluye `password` ni `twoFactorSecret` — es lo único que la API expone de un `User`:

```jsonc
{
  "id": "01a0...",           // UUIDv7
  "name": "Dev Admin",
  "email": "admin@paymyloan.dev",
  "phone": null,              // string de 10 dígitos, o null
  "role": "ADMIN",           // ADMIN | LENDER | BORROWER | BOOKKEEPER | INSURANCE_COMPANY
  "isActive": true,
  "isTwoFactorEnabled": false,
  "mustChangePassword": false, // true mientras siga siendo una contraseña generada por el sistema (D-P4-2)
  "createdAt": "2026-09-04T23:45:41.967Z",
  "updatedAt": "2026-09-04T23:45:41.967Z",
  "deletedAt": null
}
```

---

## Autenticación (`src/app/api/auth/`)

JWT propio (access + refresh), sin NextAuth ni cookies — ver [plan/07 §7.1](plan/07-autenticacion-y-autorizacion.md#71-estrategia-de-sesión). Resumen de todos los endpoints de este módulo:

| Método | Ruta | Auth | Rate limit |
|---|---|---|---|
| POST | `/api/auth/register` | Público | — |
| POST | `/api/auth/login` | Público | bucket `login` |
| POST | `/api/auth/login/2fa` | Público (con `pendingToken`) | bucket `login2fa` |
| POST | `/api/auth/refresh` | Público (con `refreshToken`) | — |
| POST | `/api/auth/logout` | Autenticado | — |
| POST | `/api/auth/logout-all` | Autenticado | — |
| GET | `/api/auth/me` | Autenticado | — |
| PATCH | `/api/auth/me` | Autenticado | — |
| POST | `/api/auth/password/forgot` | Público | bucket `password-forgot` |
| POST | `/api/auth/password/reset` | Público (con `token`) | — |
| POST | `/api/auth/2fa/setup` | Autenticado, rol ADMIN o LENDER | — |
| POST | `/api/auth/2fa/verify` | Autenticado, rol ADMIN o LENDER | — |
| POST | `/api/auth/2fa/disable` | Autenticado, rol ADMIN o LENDER | — |
| POST | `/api/auth/2fa/recovery-codes` | Autenticado, rol ADMIN o LENDER | — |

### `POST /api/auth/register`

**¿Para qué sirve?** Para que una persona (futuro Lender o Borrower) cree su propia cuenta sin que nadie la haya dado de alta antes, definiendo ella misma su contraseña. Queda inactiva hasta que un Admin la active.

Auto-registro de `LENDER` o `BORROWER` — el usuario crea su propia cuenta, sin que un Admin/Lender lo haya dado de alta antes (`D-P1-10`). **Pide contraseña propia** (`D-P2-6` — ya no se genera una provisional para este camino). La cuenta nace `isActive=false`; solo un Admin puede activarla (`POST /api/admin/users/:id/activate`, más abajo), pero esa activación ya no genera ni envía ninguna contraseña — el usuario entra con la que eligió en el registro.

- **Auth**: Público.
- **Request body**:

  | Campo | Tipo | Validación |
  |---|---|---|
  | `name` | string | 1–120 caracteres |
  | `email` | string | formato email, se normaliza a minúsculas |
  | `phone` | string | opcional — exactamente 10 dígitos (`^\d{10}$`) |
  | `password` | string | 8–72 caracteres, al menos 1 mayúscula y 1 número (`D-P2-6`) |
  | `role` | string | **solo** `LENDER` o `BORROWER` — `ADMIN`/`BOOKKEEPER`/`INSURANCE_COMPANY` no pueden auto-registrarse |
  | `referralCode` | string | opcional — 4–16 caracteres, se normaliza a mayúsculas. Código de un afiliado `APPROVED` ([Afiliados](#afiliados-srcappapiaffiliates-srcappapiadminaffiliates)); uno inexistente o de un afiliado no aprobado **se ignora en silencio** (no bloquea el registro) |

  ```json
  {
    "name": "Jane Cooper",
    "email": "jane.cooper@example.com",
    "phone": "5125550100",
    "password": "ClaveSegura123",
    "role": "BORROWER"
  }
  ```

- **Response `202`** (siempre, exista o no ya el correo — anti-enumeración, misma postura que `password/forgot`):
  ```json
  { "success": true, "data": { "message": "Si los datos son válidos, tu cuenta quedará pendiente de activación hasta que un administrador la apruebe." } }
  ```
- **Errores**: `400 VALIDATION_ERROR` (rol inválido, contraseña que no cumple las reglas, campos faltantes).
- **Qué pasa por dentro**: crea `User(isActive=false, password=hash de la contraseña recibida)` + `LenderProfile(createdByAdminId=null)` o `BorrowerProfile(createdByUserId=null)`, en una transacción. Si el correo ya existe, no hace nada — responde igual.

### `POST /api/auth/login`

**¿Para qué sirve?** Iniciar sesión con correo y contraseña — primer paso del login. Si la cuenta tiene 2FA activo, todavía no entrega tokens de sesión: hay que completar el paso 2 (`/login/2fa`).

Paso 1 de login. Si el usuario tiene 2FA activo, no emite tokens todavía — hay que completar el paso 2.

- **Auth**: Público. **Rate limit**: bucket `login` (`RATE_LIMIT_LOGIN_MAX` intentos por `RATE_LIMIT_LOGIN_WINDOW_MS`, por IP).
- **Request body**: `{ "email": string, "password": string (1–72 chars) }`.

  ```json
  { "email": "lender1@paymyloan.dev", "password": "DevPass!2026" }
  ```

- **Response `200`** — dos formas posibles:
  ```jsonc
  // sin 2FA
  { "success": true, "data": { "requiresTwoFactor": false, "accessToken": "...", "refreshToken": "...", "user": /* SafeUser */ {} } }

  // con 2FA activo — todavía no hay sesión
  { "success": true, "data": { "requiresTwoFactor": true, "pendingToken": "..." } }
  ```
  `pendingToken` vive 2 minutos y solo sirve para `POST /api/auth/login/2fa` — no es un access token válido para ninguna otra ruta.
- **Errores**:
  - `401 INVALID_CREDENTIALS` — correo inexistente **o** contraseña incorrecta. **A propósito devuelven el mismo mensaje y código**, y el caso "correo inexistente" corre igual un `bcrypt.compare` contra un hash dummy — mitigación de timing attack, para que el tiempo de respuesta no delate cuál de los dos casos fue.
  - `403 ACCOUNT_INACTIVE` — contraseña correcta pero `isActive=false` (se revisa recién *después* de validar la contraseña, para que tampoco sirva para enumerar cuentas).
  - `429 RATE_LIMITED`.

### `POST /api/auth/login/2fa`

**¿Para qué sirve?** Completar el login cuando la cuenta tiene 2FA activo — recién acá se entregan `accessToken`/`refreshToken`.

Paso 2, solo alcanzable con un `pendingToken` válido del paso 1. Acepta un código TOTP **o** un recovery code de un solo uso.

- **Auth**: Público (el `pendingToken` hace de credencial). **Rate limit**: bucket `login2fa`, independiente del bucket `login` — un código incorrecto acá nunca consume el cupo de `/login`.
- **Request body**: `{ "pendingToken": string, "code": string }` — `code` puede ser un TOTP de 6 dígitos o uno de los 8 recovery codes entregados al activar 2FA.

  ```json
  { "pendingToken": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...", "code": "482913" }
  ```

- **Response `200`**: igual que el login exitoso sin 2FA (`requiresTwoFactor: false, accessToken, refreshToken, user`).
- **Errores**: `401 INVALID_TOKEN` (pendingToken inválido/expirado) · `401 INVALID_CREDENTIALS` (el usuario detrás del pendingToken ya no es válido — desactivado, borrado, o perdió el 2FA entre el paso 1 y el 2) · `401 INVALID_2FA_CODE` (código y recovery code, ambos inválidos) · `429 RATE_LIMITED`.
- **Nota**: un recovery code usado una vez queda marcado (`usedAt`) y no vuelve a funcionar.

### `POST /api/auth/refresh`

**¿Para qué sirve?** Renovar la sesión (pedir un `accessToken` nuevo, que dura solo 15 min) sin volver a pedir usuario/contraseña, usando el `refreshToken` que se recibió al loguearse.

Rota el refresh token en cada uso — nunca se puede reusar uno ya canjeado.

- **Auth**: Público (el `refreshToken` hace de credencial).
- **Request body**: `{ "refreshToken": string }`.

  ```json
  { "refreshToken": "8f3b1c2a-9e4d-4a7b-9c3e-1a2b3c4d5e6f" }
  ```

- **Response `200`**: nuevo par `{ accessToken, refreshToken, user }` — el `refreshToken` viejo queda revocado (`revokedAt`), enlazado al nuevo vía `replacedByTokenId`.
- **Errores**:
  - `401 INVALID_TOKEN` — token inexistente, expirado, o ya revocado.
  - **Detección de robo**: si el token presentado ya había sido **rotado** antes (alguien más lo canjeó primero — `replacedByTokenId` seteado) y se reintenta el original, se revocan **todos** los refresh tokens vigentes de ese usuario, en todas sus sesiones/dispositivos. Un token revocado por un `logout()` normal (sin rotación previa) no dispara esta cascada — solo se rechaza ese token puntual.

### `POST /api/auth/logout`

**¿Para qué sirve?** Cerrar sesión en un solo dispositivo/pestaña — revoca únicamente el `refreshToken` que se le manda, el resto de sesiones abiertas del usuario siguen activas.

Revoca un refresh token puntual.

- **Auth**: Autenticado (`Authorization: Bearer <accessToken>`) + el `refreshToken` a revocar en el body.
- **Request body**: `{ "refreshToken": string }`.

  ```json
  { "refreshToken": "8f3b1c2a-9e4d-4a7b-9c3e-1a2b3c4d5e6f" }
  ```

- **Response `200`**: `{ "loggedOut": true }`.
- **Errores**: `401 UNAUTHENTICATED` (sin access token) · `401 INVALID_TOKEN` (access token inválido/expirado) · `400 VALIDATION_ERROR`.

### `POST /api/auth/logout-all`

**¿Para qué sirve?** Cerrar sesión en todos los dispositivos a la vez — por ejemplo si el usuario sospecha que alguien más tiene acceso a su cuenta.

Revoca **todos** los refresh tokens vigentes del usuario autenticado (todas sus sesiones).

- **Auth**: Autenticado. Sin body.
- **Response `200`**: `{ "loggedOut": true }`.

### `GET /api/auth/me`

**¿Para qué sirve?** Es el endpoint que cualquier cliente (frontend, mobile) llama justo después de loguearse, para saber quién es el usuario y con qué `LenderCompany`(s) puede operar — el token JWT en sí no trae esa información.

Perfil propio + el detalle de rol correspondiente. Como el JWT no lleva `lenderId` (ver [Convenciones](#convenciones)), esta es la forma de que el cliente sepa con qué `LenderCompany`(s) puede operar.

- **Auth**: Autenticado.
- **Response `200`**:
  ```jsonc
  {
    "success": true,
    "data": {
      "user": /* SafeUser */ {},
      // roles activos (D-P7-1) — puede incluir LENDER y BORROWER a la vez
      "roles": ["BORROWER", "LENDER"],
      // Fase 21: true solo si el AffiliateProfile está APPROVED; affiliateStatus es null si nunca pidió serlo
      "isAffiliate": false,
      "affiliateStatus": null,
      // presente si existe un LenderProfile (no depende de `user.role`)
      "lenderProfile": {
        "id": "...",
        "lenderCompanies": [ { "id": "...", "companyName": "...", "status": "ACTIVE", "isOpenToDeals": true } ]
      },
      // presente si existe un BorrowerProfile (no depende de `user.role`)
      "borrowerProfile": {
        "id": "...",
        "lenderCompanies": [ { "id": "...", "companyName": "..." } ]
      }
    }
  }
  ```
- **Errores**: `401 UNAUTHENTICATED` / `401 INVALID_TOKEN` · `404 USER_NOT_FOUND` (el usuario del token fue borrado después de emitirse).

### `PATCH /api/auth/me`

**¿Para qué sirve?** Para que cualquier usuario logueado (de cualquier rol) edite su propio nombre, teléfono o correo, sin depender de un Admin.

Autoservicio (`BE-099`, nuevo `D-P2-4`): el usuario edita su propia información de contacto (`name`/`phone`/`email`). Deliberadamente **no** acepta `password`/`role`/`isActive` — un campo fuera de este schema se descarta en vez de aplicarse, así que no hay forma de colarlos en el mismo body.

Cambiar `email` es distinto de `name`/`phone`: es también la credencial de login y el canal de recuperación de cuenta, así que exige `currentPassword` en el mismo body (`D-P2-7`, 2026-09-24) — mismo criterio de step-up que `changePasswordSchema`/`twoFactorStepUpSchema`, evita que una sesión robada por sí sola secuestre la cuenta cambiándole el correo. Al cambiar `email`: valida `currentPassword` contra el hash actual (`401 INVALID_CREDENTIALS` si no coincide), verifica que el nuevo correo no esté tomado (`409 EMAIL_TAKEN`), revoca todos los refresh tokens vigentes del usuario (fuerza re-login en todos los dispositivos, igual que un reset de contraseña) y audita el cambio (`USER_EMAIL_CHANGED`, con el correo viejo y el nuevo en `metadata`). Si `email` no viene en el body, `currentPassword` tampoco hace falta.

- **Auth**: Autenticado. Sin restricción de rol — cualquiera edita lo suyo.
- **Request body**: `{ "name"?: string, "phone"?: string, "email"?: string, "currentPassword"?: string }` — al menos uno de `name`/`phone`/`email`. `currentPassword` es **obligatorio si y solo si** viene `email`.

  ```json
  { "name": "Jane Cooper", "phone": "5125550100" }
  ```
  ```json
  { "email": "jane.new@example.com", "currentPassword": "SuperSecreta123!" }
  ```

- **Response `200`**:
  ```json
  { "success": true, "data": { "user": /* SafeUser actualizado */ {} } }
  ```
- **Errores**: `401 UNAUTHENTICATED`/`INVALID_TOKEN` · `401 INVALID_CREDENTIALS` (`currentPassword` incorrecta al cambiar `email`) · `409 EMAIL_TAKEN` · `400 VALIDATION_ERROR` (body vacío, `phone`/`email` inválido, o `email` sin `currentPassword`).

### `POST /api/auth/password/forgot`

**¿Para qué sirve?** Pedir un correo con un link para restablecer la contraseña cuando no se la recuerda (o nunca se logueó y no tiene una todavía).

- **Auth**: Público. **Rate limit**: bucket `password-forgot`.
- **Request body**: `{ "email": string }`.

  ```json
  { "email": "lender1@paymyloan.dev" }
  ```

- **Response `200`** (siempre, exista o no el correo — anti-enumeración):
  ```json
  { "success": true, "data": { "message": "Si el correo existe, vas a recibir instrucciones para restablecer tu contraseña." } }
  ```
- **Qué pasa por dentro** (si el correo existe): genera un `PasswordResetToken` opaco (expira en 1h, solo se guarda su hash SHA-256) y envía un correo (plantilla `password-reset`) con el link `{CORS_ORIGIN}/reset-password?token=<token-en-claro>`.

### `POST /api/auth/password/reset`

**¿Para qué sirve?** Fijar una contraseña nueva usando el token que llegó por correo desde `/password/forgot` — cierra el flujo de "olvidé mi contraseña".

- **Auth**: Público (el `token` del correo hace de credencial).
- **Request body**: `{ "token": string, "newPassword": string (8–72 chars) }`.

  ```json
  { "token": "3f9a8b7c6d5e4f3a2b1c0d9e8f7a6b5c", "newPassword": "NewPass!2026" }
  ```

- **Response `200`**: `{ "message": "Contraseña actualizada." }`.
- **Errores**: `400 INVALID_TOKEN` (token inexistente, ya usado, o expirado) · `400 VALIDATION_ERROR`.
- **Efecto secundario importante**: revoca **todos** los refresh tokens del usuario — fuerza a volver a loguearse en todos los dispositivos.

### `POST /api/auth/2fa/setup`

**¿Para qué sirve?** Primer paso para activar 2FA en la cuenta: genera el secreto y el QR para escanear con Google Authenticator/Authy. Todavía no activa nada.

Genera el secreto TOTP — **no activa 2FA todavía**, eso pasa recién en `/verify`.

- **Auth**: Autenticado, rol `ADMIN` o `LENDER`. Sin body.
- **Response `200`**:
  ```json
  { "success": true, "data": { "secret": "4Z3E3OZW...", "otpAuthUrl": "otpauth://totp/PayMyLoan:user%40example.com?secret=...&issuer=PayMyLoan" } }
  ```
  `otpAuthUrl` es lo que se codifica como QR para escanear con Google Authenticator / Authy / etc.
- **Errores**: `403 FORBIDDEN` (rol no permitido) · `409 TWO_FACTOR_ALREADY_ENABLED`.

### `POST /api/auth/2fa/verify`

**¿Para qué sirve?** Segundo y último paso para activar 2FA: confirma que la app autenticadora quedó bien configurada (el usuario manda un código válido) y recién ahí prende `isTwoFactorEnabled`, entregando los recovery codes.

Confirma que el usuario efectivamente pudo generar un código con el secreto de `/setup` — recién ahí activa 2FA.

- **Auth**: Autenticado, rol `ADMIN` o `LENDER`.
- **Request body**: `{ "code": string }` (código TOTP de 6 dígitos).

  ```json
  { "code": "482913" }
  ```

- **Response `200`**:
  ```json
  { "success": true, "data": { "recoveryCodes": ["IqM0k63iCI", "UJspkfptW2", "...8 en total..."] } }
  ```
  Los 8 recovery codes se muestran **una única vez** — solo se guarda su hash SHA-256, no hay forma de volver a consultarlos en claro (si se pierden, hay que regenerarlos con `/recovery-codes`).
- **Errores**: `403 FORBIDDEN` · `401 INVALID_2FA_CODE` (código incorrecto — 2FA sigue sin activarse) · `409 TWO_FACTOR_ALREADY_ENABLED` · `409 TWO_FACTOR_SETUP_REQUIRED` (no se llamó a `/setup` antes).

### `POST /api/auth/2fa/disable`

**¿Para qué sirve?** Apagar 2FA en la cuenta (por ejemplo si se cambió de celular y se perdió acceso a la app autenticadora, pero todavía se tiene un recovery code o la app vieja).

Exige contraseña **y** código TOTP vigente — nunca alcanza con tener la sesión activa (evita que un access token robado, por sí solo, pueda apagar 2FA).

- **Auth**: Autenticado, rol `ADMIN` o `LENDER`.
- **Request body**: `{ "password": string, "code": string }`.

  ```json
  { "password": "DevPass!2026", "code": "482913" }
  ```

- **Response `200`**: `{ "disabled": true }`.
- **Errores**: `403 FORBIDDEN` · `401 INVALID_CREDENTIALS` (password o código incorrectos) · `409 TWO_FACTOR_NOT_ENABLED`.
- **Efecto**: `isTwoFactorEnabled=false`, borra el secreto y **todos** los recovery codes existentes.

### `POST /api/auth/2fa/recovery-codes`

**¿Para qué sirve?** Generar un set nuevo de 8 códigos de respaldo (por ejemplo porque se perdieron o se gastaron los anteriores), invalidando los viejos.

Regenera el set de 8 recovery codes — invalida los anteriores. Misma exigencia que `/disable`.

- **Auth**: Autenticado, rol `ADMIN` o `LENDER`.
- **Request body**: `{ "password": string, "code": string }`.

  ```json
  { "password": "DevPass!2026", "code": "482913" }
  ```

- **Response `200`**: `{ "recoveryCodes": [ /* 8 nuevos, en claro, una única vez */ ] }`.
- **Errores**: igual que `/disable`.

---

## Administración de usuarios (`src/app/api/admin/users/[id]/`)

Adelantados desde Fase 4 (`BE-097`, ver [D-P2-1](plan/00-contradicciones-y-decisiones.md#decisiones-2026-09-06-ronda-fase-2)) porque sin ellos el auto-registro (`POST /api/auth/register`) es un callejón sin salida: una cuenta que nace `isActive=false` necesita alguna forma de activarse.

### `POST /api/admin/users/:id/activate`

**¿Para qué sirve?** Habilitar el acceso de una cuenta que nació inactiva (auto-registro, o creada con `isActive:false`). Si la cuenta fue creada por un Admin sin contraseña propia y nunca inició sesión, además le genera y envía una contraseña temporal — es el paso que "destraba" a alguien dado de alta así. Un auto-registrado (`D-P2-6`) ya trae su propia contraseña desde el registro, así que activar su cuenta **no** genera ni envía ninguna.

- **Auth**: Autenticado, rol `ADMIN` + 2FA activo (`D-P3-1`, es una escritura de negocio).
- **Response `200`**:
  ```jsonc
  {
    "success": true,
    "data": {
      "user": /* SafeUser, isActive: true */ {},
      "emailSent": true,
      // presente solo en una primera activación (ver abajo)
      "temporaryPassword": "48213967"
    }
  }
  ```
- **Errores**: `401 UNAUTHENTICATED`/`INVALID_TOKEN` · `403 FORBIDDEN` (no es ADMIN) · `403 TWO_FACTOR_REQUIRED` (es ADMIN, pero sin 2FA activo) · `404 USER_NOT_FOUND`.
- **Comportamiento según si la contraseña en disco sigue siendo un placeholder** (`mustChangePassword && lastLoginAt` nulo — nunca inició sesión con una contraseña real; `D-P2-6` corrigió esto para que ya no dependa solo de `lastLoginAt`, porque un auto-registrado también lo tiene nulo antes de su primer login pero **sí** tiene contraseña propia):
  - **Necesita contraseña temporal** (típicamente un usuario creado por un Admin sin contraseña propia, `D-P2-5`, o un Borrower creado directo por un Lender, `BE-045` — nunca un auto-registrado): genera una contraseña temporal, la guarda hasheada (bcrypt), intenta enviarla por correo (plantilla `account-activated`, ver [variables de entorno](#variables-de-entorno) — sin `EMAIL_API_KEY`, el correo se loguea en vez de enviarse de verdad) **y la devuelve también en `temporaryPassword`** (`D-P2-4` — mientras no haya un proveedor de correo real conectado, es la forma confiable de que el Admin la tenga a mano). `emailSent` indica si el envío tuvo éxito, independientemente de que `temporaryPassword` siempre esté presente en este caso.
  - **No la necesita** (auto-registrado con su propia contraseña, o reactivación de alguien que ya inició sesión antes): solo pone `isActive=true`, **no** toca la contraseña ni envía correo — `emailSent` viene `false` y `temporaryPassword` no viene en la respuesta.
  - Si el correo de la primera activación falla, el reintento es: `deactivate` → `activate` de nuevo (sigue sin haber logueado, así que regenera y reenvía).
  - El mismo comportamiento (con la misma forma de respuesta) se dispara también desde `PATCH /api/users/:id` con `{ "isActive": true }` — ver [esa sección](#patch-apiusersid).

### `POST /api/admin/users/:id/deactivate`

**¿Para qué sirve?** Bloquear el acceso de una cuenta sin borrarla, y cerrar de paso cualquier sesión que tuviera abierta en ese momento.

- **Auth**: Autenticado, rol `ADMIN` + 2FA activo (`D-P3-1`, es una escritura de negocio).
- **Response `200`**: `{ "success": true, "data": /* SafeUser, isActive: false */ {} }`.
- **Errores**: igual que `/activate`.
- **Efecto secundario**: revoca todos los refresh tokens vigentes del usuario — una cuenta desactivada no puede seguir usando una sesión que ya tenía abierta.

---

## Prestamistas — Admin (`src/app/api/admin/lenders/`)

`BE-041..044`, `BE-040` (rescopeado `D-P4-5`). Este módulo ya **no** da de alta personas — un `LENDER` nace por autoservicio ([`POST /api/auth/register`](#post-apiauthregister)) y un Admin lo activa ([`POST /api/admin/users/:id/activate`](#post-apiadminusersidactivate)). Lo que sí cubre este módulo es la empresa (`LenderCompany`) — el tenant real — sobre un `LenderProfile` que ya existe.

> **`:id` en las 4 rutas de abajo acepta `LenderProfile.id` o el `User.id` de la persona** (`D-P4-7`) — indistintamente. Existen porque [`GET /api/users`](#get-apiusers) (el único lugar donde un Admin ve el id de un Lender sin pasar por `GET /api/admin/lenders`) solo expone `User.id`; exigir `LenderProfile.id` ahí hacía inutilizable ese camino.

### `POST /api/admin/lenders/:id/companies`

**¿Para qué sirve?** Crearle una empresa (`LenderCompany`) nueva a un Lender que ya existe como persona — es lo que convierte a alguien en prestamista "operativo" (sin ninguna empresa, no puede recibir deudores ni contratos).

Un Admin asocia una `LenderCompany` **nueva** a un Lender que ya existe — nunca toca `User`/`LenderProfile`, solo campos de la empresa (`D-P4-5`: rescopeo de `BE-040`, que antes creaba la persona también). Mismo servicio (`lenders.service.ts#createLenderCompany`) que usa la variante autoservicio, [`POST /api/lenders/me/companies`](#post-apilendersmecompanies), abajo.

- **Auth**: Autenticado, rol `ADMIN` + 2FA activo (`D-P3-1`).
- **Request body**:

  | Campo | Tipo | Validación |
  |---|---|---|
  | `companyName` | string | 1–200 caracteres |
  | `ein` | string | formato `XX-XXXXXXX` |
  | `contactPhone` | string | opcional, 10 dígitos — teléfono de la empresa (`LenderCompany.contactPhone`) |
  | `addressLine1` / `addressLine2` / `city` / `state` (2 letras) / `postalCode` | string | dirección de la empresa; `addressLine2` opcional |

  ```json
  {
    "companyName": "Lone Star Capital LLC",
    "ein": "12-3456789",
    "contactPhone": "5125550100",
    "addressLine1": "100 Congress Ave",
    "addressLine2": "Suite 200",
    "city": "Austin",
    "state": "TX",
    "postalCode": "78701"
  }
  ```

- **Response `201`**: `{ "success": true, "data": { /* LenderCompanySummary, ver forma abajo */ } }`.
- **Errores**: `400 VALIDATION_ERROR` · `401 UNAUTHENTICATED`/`INVALID_TOKEN` · `403 FORBIDDEN`/`TWO_FACTOR_REQUIRED` · `404 LENDER_NOT_FOUND` · `409 EIN_TAKEN`.

### `PATCH /api/admin/lenders/:id/companies/:companyId`

**¿Para qué sirve?** Editar los datos de una empresa de un Lender, o — algo que solo puede hacer el Admin — suspenderla (`status: SUSPENDED`) o marcarla como cerrada a nuevos negocios (`isOpenToDeals: false`).

`D-P4-8`, nuevo. Un Admin edita cualquier campo de una `LenderCompany` puntual — incluidos `status` (suspender/reactivar una empresa, `D-P1-8`) e `isOpenToDeals` (`M-4`). `:companyId` se valida contra `:id`: una empresa que existe pero es de otro Lender responde `404`, igual que si no existiera.

- **Auth**: Autenticado, rol `ADMIN` + 2FA activo (`D-P3-1`).
- **Request body**: todos los campos de `POST .../companies` (arriba), todos opcionales, más `isOpenToDeals` (boolean) y `status` (`"ACTIVE"` | `"SUSPENDED"`) — al menos uno.

  ```json
  { "isOpenToDeals": false, "status": "SUSPENDED" }
  ```

- **Response `200`**: `{ "success": true, "data": { /* LenderCompanySummary */ } }`.
- **Errores**: `400 VALIDATION_ERROR` · `401`/`403`/`403 TWO_FACTOR_REQUIRED` · `404 LENDER_NOT_FOUND` · `404 LENDER_COMPANY_NOT_FOUND` · `409 EIN_TAKEN`.

### `DELETE /api/admin/lenders/:id/companies/:companyId`

**¿Para qué sirve?** Dar de baja una sola empresa de un Lender (no a la persona ni a sus otras empresas) — por ejemplo si cerró esa entidad legal puntual.

`D-P4-8`, nuevo. Soft-delete de **una sola** `LenderCompany` (no del Lender ni de sus otras empresas) — bloqueado si esa empresa tiene un `Contract` `ACTIVE`/`DELINQUENT`. Puede dejar al Lender con cero empresas — estado ya válido (el mismo que un recién auto-registrado, `D-P2-1`).

- **Auth**: Autenticado, rol `ADMIN` + 2FA activo (`D-P3-1`).
- **Response `200`**: `{ "success": true, "data": { "deleted": true } }`.
- **Errores**: `401`/`403`/`403 TWO_FACTOR_REQUIRED` · `404 LENDER_NOT_FOUND` · `404 LENDER_COMPANY_NOT_FOUND` · `409 LENDER_HAS_ACTIVE_CONTRACTS`.

### `GET /api/admin/lenders`

**¿Para qué sirve?** Para que un Admin busque y liste todos los Lenders del sistema junto con sus empresas — la pantalla típica de "gestión de prestamistas".

Lista + búsqueda (por nombre/email de la persona o `companyName`) + paginación (ver [Convenciones](#convenciones)) + filtro `status` (`ACTIVE`/`SUSPENDED`, sobre alguna `LenderCompany` del Lender).

- **Auth**: Autenticado, rol `ADMIN` (lectura, exenta de 2FA).
- **Response `200`**: `data` = [resultado paginado](#convenciones) de objetos con la forma de `Lender` (ver abajo).

### `POST /api/admin/lenders/:id/alerts`

**¿Para qué sirve?** El botón "Send lender alert" del Overview: el Admin le manda un aviso in-app a un Lender. `AB-10`.

Crea una [notificación](#notificaciones-srcappapinotifications) `type: "ADMIN_ALERT"` para la persona (sin `relatedEntity`) y registra `LENDER_ALERT_SENT` en auditoría. `:id` acepta `LenderProfile.id` o `User.id` (`D-P4-7`).

- **Auth**: Autenticado, rol `ADMIN` + 2FA activo (escritura).
- **Request body**: `{ "title": "...", "body": "..." }` — `title` 1–200, `body` 1–1000 caracteres.
- **Response `201`**: `data` = la `Notification` creada.
- **Errores**: `400 VALIDATION_ERROR`/`INVALID_JSON` · `401`/`403`/`403 TWO_FACTOR_REQUIRED` · `404 LENDER_NOT_FOUND`.

### `GET /api/admin/lenders/:id`

**¿Para qué sirve?** Ver el detalle completo de un Lender puntual: todas sus empresas, cuántos deudores tiene y cuántos contratos activos — la pantalla de "ficha de prestamista".

Incluye el resumen agregado de **todas** las `LenderCompany` del Lender — no depende de ninguna "empresa activa".

- **Auth**: Autenticado, rol `ADMIN` (lectura, exenta de 2FA).
- **Response `200`**:
  ```jsonc
  {
    "success": true,
    "data": {
      "id": "...",                 // LenderProfile.id
      "user": /* SafeUser */ {},
      "lenderCompanies": [ { "id": "...", "companyName": "...", "ein": "...", "contactPhone": null, "addressLine1": "...", "addressLine2": null, "city": "...", "state": "TX", "postalCode": "...", "isOpenToDeals": true, "status": "ACTIVE" } ],
      "borrowersCount": 3,         // LenderBorrower activos, todas sus empresas
      "activeContractsCount": 1    // Contract en ACTIVE o DELINQUENT, todas sus empresas
    }
  }
  ```
- **Errores**: `401`/`403` (igual que arriba) · `404 LENDER_NOT_FOUND`.

> `LenderProfile` no tiene ningún campo propio editable (`D-P4-8`: su único campo, `contactPhone`, se eliminó por redundante con `User.phone`) — no hay `PATCH /api/admin/lenders/:id`. Editar una empresa es `PATCH .../companies/:companyId` (arriba); editar el nombre/teléfono de la persona es [`PATCH /api/users/:id`](#patch-apiusersid).

### `DELETE /api/admin/lenders/:id`

**¿Para qué sirve?** Dar de baja a un Lender completo: la persona y todas sus empresas de una — bloqueado si alguna empresa tiene contratos en curso, para no dejar deuda huérfana.

Soft-delete de `User` + `LenderProfile` + **todas** sus `LenderCompany` (`deletedAt`, y el `User` además `isActive=false` + revoca sus refresh tokens) — bloqueado si alguna empresa tiene un `Contract` `ACTIVE`/`DELINQUENT`.

- **Auth**: Autenticado, rol `ADMIN` + 2FA activo (escritura).
- **Response `200`**: `data` = `SafeUser` con `deletedAt` seteado.
- **Errores**: `401`/`403`/`403 TWO_FACTOR_REQUIRED` · `404 LENDER_NOT_FOUND` · `409 LENDER_HAS_ACTIVE_CONTRACTS`.

---

## Deudores — Admin (`src/app/api/admin/borrowers/`)

### `GET /api/admin/borrowers`

**¿Para qué sirve?** Para que un Admin busque y liste todos los Deudores — la pantalla de "gestión de deudores" (espejo de [`GET /api/admin/lenders`](#get-apiadminlenders)). `AB-02`.

Lista + paginación (ver [Convenciones](#convenciones)). Query params opcionales: `search` (nombre/email de la persona o `entityName`) y `verification` (`PENDING`\|`APPROVED`\|`REJECTED`: deudores con al menos una solicitud de verificación en ese estado). Orden `createdAt desc`; excluye borrados lógicamente.

- **Auth**: Autenticado, rol `ADMIN` (lectura, exenta de 2FA).
- **Response `200`**: `data` = [resultado paginado](#convenciones) de:
  ```jsonc
  {
    "id": "...",                       // BorrowerProfile.id
    "user": /* SafeUser */ {},
    "entityName": "Zeta Holdings LLC", // null = persona natural (AB-03)
    "addressLine1": null, "city": null, "state": null, "postalCode": null,
    "verification": "PENDING",         // APPROVED > PENDING > REJECTED por precedencia; null = nunca envió una solicitud
    "contractsCount": 2                // contratos no borrador ni cancelados (PENDING_ACCEPTANCE/ACTIVE/DELINQUENT/PAID_OFF) donde es codeudor activo
  }
  ```
- **Errores**: `400 VALIDATION_ERROR` · `401 UNAUTHENTICATED`/`INVALID_TOKEN` · `403 FORBIDDEN`.

---

## Prestamistas y Deudores — autoservicio

### `GET /api/lenders/me`

**¿Para qué sirve?** Para que un Lender vea su propio perfil y sus empresas, sin depender de un Admin — es el `/me` equivalente de `GET /api/admin/lenders/:id`.

`BE-100` (nuevo — el mapa de endpoints del plan lo preveía sin ningún ticket detrás, `D-P4-3`). Mismo shape que `GET /api/admin/lenders/:id` (arriba), pero sobre el `LenderProfile` de la sesión. No hay `PATCH` acá (`D-P4-8`): `LenderProfile` no tiene ningún campo propio editable — `name`/`phone` de `User` se editan por [`PATCH /api/auth/me`](#patch-apiauthme) (`BE-099`); editar una empresa propia es cosa del Admin por ahora (`PATCH /api/admin/lenders/:id/companies/:companyId`), no hay autoservicio de edición de empresa todavía.

- **Auth**: Autenticado, rol `LENDER`, exenta de 2FA (lectura).
- **Errores**: `401`/`403` · `404 LENDER_NOT_FOUND`.

### `POST /api/lenders/me/companies`

**¿Para qué sirve?** Para que el propio Lender se cree su primera empresa (o una adicional) sin esperar a que un Admin se la cree — un Lender recién auto-registrado nace sin ninguna, y sin al menos una no puede recibir deudores ni contratos.

`BE-101`, nuevo (`D-P4-5`). El propio Lender se crea una `LenderCompany` — mismo body/servicio que [`POST /api/admin/lenders/:id/companies`](#post-apiadminlendersidcompanies), resolviendo el `LenderProfile` desde la sesión en vez de un `:id`. Cierra el hueco de un Lender auto-registrado (`D-P2-1`) que nace con `LenderProfile` pero sin ninguna `LenderCompany` — antes no había ningún endpoint para que se diera de alta la primera.

- **Auth**: Autenticado, rol `LENDER` + 2FA activo (`D-P3-1`).
- **Request body**: igual que `POST /api/admin/lenders/:id/companies` (`companyName`/`ein`/`contactPhone`?/dirección) — **sin** `name`/`email`, esos son de la persona, no de la empresa.

  ```json
  {
    "companyName": "Lone Star Capital LLC",
    "ein": "12-3456789",
    "contactPhone": "5125550100",
    "addressLine1": "100 Congress Ave",
    "addressLine2": "Suite 200",
    "city": "Austin",
    "state": "TX",
    "postalCode": "78701"
  }
  ```

- **Response `201`**: `{ "success": true, "data": { /* LenderCompanySummary, ver forma abajo */ } }`.
- **Errores**: `400 VALIDATION_ERROR` · `401`/`403`/`403 TWO_FACTOR_REQUIRED` · `404 LENDER_NOT_FOUND` (perfil de prestamista de la sesión no encontrado) · `409 EIN_TAKEN`.

### `PATCH`/`DELETE /api/lenders/me/companies/:companyId`

**¿Para qué sirve?** Para que el Lender edite o borre una empresa suya sin pasar por un Admin — salvo suspender/reactivar (`status`), que sigue siendo exclusivo del Admin.

`D-P4-9`, nuevo. El propio Lender edita o borra una empresa suya — mismo servicio que `PATCH`/`DELETE /api/admin/lenders/:id/companies/:companyId` (`D-P4-8`), resolviendo el `LenderProfile` desde la sesión en vez de un `:id`. `:companyId` que existe pero es de otro Lender responde `404 LENDER_COMPANY_NOT_FOUND`, igual que si no existiera.

- **Auth**: Autenticado, rol `LENDER` + 2FA activo (`D-P3-1`).
- **Request body (`PATCH`)**: igual que `POST /api/lenders/me/companies` (arriba), todos opcionales, más `isOpenToDeals` (boolean) — al menos uno. **`status` no está disponible por esta vía** (`D-P4-9`): suspender/reactivar una empresa sigue siendo exclusivo del Admin (`PATCH /api/admin/lenders/:id/companies/:companyId`); si se manda igual, se descarta en vez de aplicarse — no es un error de validación.

  ```json
  { "companyName": "Lone Star Capital LLC", "isOpenToDeals": false }
  ```

- **Response `200` (`PATCH`)**: `{ "success": true, "data": { /* LenderCompanySummary */ } }`.
- **Response `200` (`DELETE`)**: `{ "success": true, "data": { "deleted": true } }` — soft-delete de esa sola empresa, no de todo el Lender ni sus otras empresas.
- **Errores**: `400 VALIDATION_ERROR` (`PATCH`) · `401`/`403`/`403 TWO_FACTOR_REQUIRED` · `404 LENDER_COMPANY_NOT_FOUND` · `409 EIN_TAKEN` (`PATCH`) · `409 LENDER_HAS_ACTIVE_CONTRACTS` (`DELETE`, esa empresa tiene un `Contract` `ACTIVE`/`DELINQUENT`).

### `GET`/`PUT /api/lenders/me/companies/:companyId/preferences`

**¿Para qué sirve?** Leer y guardar los criterios por defecto de una empresa del Lender (vista "Lending preferences"). Se guardan en `LenderCompany.lendingPreferences` (JSON).

- **Auth**: Autenticado, rol `LENDER`; `PUT` exige 2FA activo. Empresa ajena o inexistente → `404 LENDER_COMPANY_NOT_FOUND`.
- **`GET` → `200`**: `data` es el objeto de abajo, o `null` si aún no se configuraron.
- **`PUT` body** (reemplaza todo; devuelve el mismo objeto):

  ```json
  { "maxLtv": 75, "minAmount": 50000, "maxAmount": 500000, "rateRange": "10% - 12%", "loanTerms": "6 months only", "borrowerExperience": "No minimum - first deals welcome", "states": ["TX", "TN"] }
  ```

  `maxLtv` entero 50–90; `minAmount` ≤ `maxAmount`; `states` códigos de 2 letras.
- **Errores**: `400 VALIDATION_ERROR` · `401`/`403`/`403 TWO_FACTOR_REQUIRED` · `404 LENDER_COMPANY_NOT_FOUND`.

### `POST /api/lenders/me/become-borrower`

**¿Para qué sirve?** Para que un Lender que también quiere pedir dinero (rol dual, `D-P7-1`) adquiera el rol BORROWER sin crear una cuenta nueva — completa la dirección que ese rol exige y listo.

`D-P7-1`, nuevo. Crea el `BorrowerProfile` del usuario de la sesión (no existía) con la dirección enviada. Devuelve un `accessToken` nuevo con los `roles` actualizados — el anterior sigue siendo válido hasta que expire, pero no trae `BORROWER` en `roles`.

- **Auth**: Autenticado, rol `LENDER` + 2FA activo (`D-P3-1`, escritura de negocio).
- **Request body**: dirección completa, todos los campos obligatorios (a diferencia de `PATCH /api/borrowers/me`, acá el perfil no existe todavía).

  ```json
  { "addressLine1": "500 Lamar Blvd", "city": "Austin", "state": "TX", "postalCode": "78701" }
  ```

- **Response `201`**:
  ```jsonc
  {
    "success": true,
    "data": {
      "user": /* SafeUser */ {},
      "borrowerProfile": { "id": "...", "addressLine1": "...", "city": "...", "state": "...", "postalCode": "..." },
      "lenderCompanies": [],
      "accessToken": "..."
    }
  }
  ```
- **Errores**: `400 VALIDATION_ERROR` · `401`/`403`/`403 TWO_FACTOR_REQUIRED` · `409 BORROWER_PROFILE_ALREADY_EXISTS`.

### ~~`POST /api/lenders/me/borrowers`~~ — ⚠️ deshabilitado (`D-P5-1`, 2026-09-11)

`BE-045`, comentado en `route.ts` a pedido explícito — responde `405` (ningún handler registrado para `POST` en esa ruta). Un `LENDER` ya no puede crear un Borrower directo. El código de servicio (`lenderBorrowersService.createBorrower`) sigue intacto; se documenta el shape original acá por si se reactiva.

**Reemplazo (`D-P5-3`, 2026-09-13)**: la única forma de crear un `LenderBorrower` nuevo hoy es seleccionar una cotización de marketplace — ver [`POST /api/borrowers/me/loan-requests/:id/quotes/:quoteId/select`](#post-apiborrowersmeloan-requestsidquotesquoteidselect) más abajo y [00 — `D-P5-3`](plan/00-contradicciones-y-decisiones.md#decisión-2026-09-13-d-p5-3-cierra-d-p5-1--el-vínculo-lenderborrower-nuevo-solo-se-crea-vía-match-de-marketplace).

- ~~**Request body**~~: `name`, `email`, `phone?`, `lenderCompanyId?` (obligatorio solo con más de una `LenderCompany`).
- ~~**Response `201`**~~: `{ "success": true, "data": { "borrower": { /* ver forma abajo */ }, "emailSent": true } }`.

### `GET /api/lenders/me/borrowers`

**¿Para qué sirve?** Para que un Lender vea y busque todos los deudores vinculados a cualquiera de sus empresas — la pantalla de "mis deudores".

Lista + búsqueda (nombre/email) + paginación, a través de **todas** las `LenderCompany` del Lender (`D-P4-1`) — cada fila trae `lenderCompanies` con las empresas del Lender de las que ese deudor es parte, para distinguirlas si tiene más de una.

- **Auth**: Autenticado, rol `LENDER` (lectura, exenta de 2FA).
- **Response `200`**: `data` = [resultado paginado](#convenciones) de objetos con la forma de `Borrower` (ver abajo).

### `GET /api/lenders/me/borrowers/:id`

**¿Para qué sirve?** Ver el detalle de un deudor puntual vinculado al Lender (ficha del deudor).

`:id` = `BorrowerProfile.id`. Mismo criterio anti-enumeración que [`requireContractAccess`](plan/07-autenticacion-y-autorizacion.md#75-rbac--aislamiento-multi-tenant--cómo-se-evita-que-un-prestamista-acceda-a-datos-de-otro): un deudor que existe pero no es del Lender responde `404`, nunca `403`.

- **Auth**: Autenticado, rol `LENDER` (lectura, exenta de 2FA).
- **Response `200`**:
  ```jsonc
  {
    "success": true,
    "data": {
      "id": "...",                // BorrowerProfile.id
      "user": /* SafeUser */ {},
      "addressLine1": null, "city": null, "state": null, "postalCode": null,
      "lenderCompanies": [ { "id": "...", "companyName": "..." } ]
    }
  }
  ```
- **Errores**: `401`/`403` · `404 NOT_FOUND`.

### ~~`PATCH /api/lenders/me/borrowers/:id`~~ — ⚠️ deshabilitado (`D-P5-1`, 2026-09-11)

`BE-048`, comentado en `route.ts` a pedido explícito — responde `405`. Editaba campos de contacto del `BorrowerProfile` (`addressLine1`/`city`/`state`/`postalCode` — `phone` ya no vive acá, `D-P5-2`); el código de servicio (`lenderBorrowersService.updateBorrower`) sigue intacto.

### `DELETE /api/lenders/me/borrowers/:id`

**¿Para qué sirve?** Desvincular a un deudor de las empresas del Lender (sin borrar su perfil — puede seguir teniendo contratos con otros lenders). Bloqueado si hay un contrato activo de por medio.

`BE-049` (`M-3`). **Desvincula** (`LenderBorrower.removedAt`+`status=REMOVED`) — nunca borra el `BorrowerProfile`, el deudor puede tener otros lenders. Bloqueado si tiene un `Contract` `ACTIVE`/`DELINQUENT` con alguna de las empresas de las que se lo está desvinculando.

- **Auth**: Autenticado, rol `LENDER` + 2FA activo (escritura).
- **Response `200`**: `{ "success": true, "data": { "removed": true } }`.
- **Errores**: `401`/`403`/`403 TWO_FACTOR_REQUIRED` · `404 NOT_FOUND` · `409 BORROWER_HAS_ACTIVE_CONTRACTS`.

### `GET /api/borrowers/me` / `PATCH /api/borrowers/me`

**¿Para qué sirve?** Para que el propio Deudor vea o edite su dirección de contacto — el `/me` equivalente a lo que hace un Lender con sus propios datos.

`BE-050`. Perfil propio del Deudor — campos de contacto propios, nunca `lenderCompanyId`.

- **Auth**: Autenticado, rol `BORROWER` (`BORROWER` nunca exige 2FA, `D-P3-1`).
- **`PATCH` bloqueado con `403 PASSWORD_CHANGE_REQUIRED`** mientras `mustChangePassword=true` (`D-P4-2`) — un deudor recién creado por un Lender tiene que cambiar su contraseña temporal antes de poder editar su perfil. `GET` no está bloqueado (necesita poder ver el estado del flag).
- **Response `200` (`GET`)**:
  ```jsonc
  {
    "success": true,
    "data": {
      "user": /* SafeUser */ {},
      "borrowerProfile": { "id": "...", "addressLine1": null, "city": null, "state": null, "postalCode": null, "entityName": null },
      "lenderCompanies": [ { "id": "...", "companyName": "..." } ]
    }
  }
  ```
- **Request body (`PATCH`)**: `addressLine1`/`city`/`state`/`postalCode`/`entityName` (nombre de la entidad/empresa, `AB-03`) — `phone` se edita por [`PATCH /api/auth/me`](#patch-apiauthme) (`D-P5-2`, ya no vive en `BorrowerProfile`).

  ```json
  {
    "addressLine1": "500 Lamar Blvd",
    "city": "Austin",
    "state": "TX",
    "postalCode": "78701"
  }
  ```

- **Errores**: `400 VALIDATION_ERROR` (solo `PATCH`) · `401 UNAUTHENTICATED`/`INVALID_TOKEN` · `403 PASSWORD_CHANGE_REQUIRED` (solo `PATCH`) · `404 BORROWER_NOT_FOUND`.

### `POST /api/borrowers/me/become-lender`

**¿Para qué sirve?** Para que un Deudor que también quiere prestar dinero (rol dual, `D-P7-1`) adquiera el rol LENDER sin crear una cuenta nueva — completa los datos de su primera empresa y listo.

`D-P7-1`, nuevo. Crea el `LenderProfile` del usuario de la sesión (no existía) junto con su primera `LenderCompany`, en la misma transacción — mismo body que [`POST /api/lenders/me/companies`](#post-apilendersmecompanies). Devuelve un `accessToken` nuevo con los `roles` actualizados.

- **Auth**: Autenticado, rol `BORROWER` (sin exigir 2FA — todavía no es LENDER al momento de esta llamada).
- **Request body**: igual que `POST /api/lenders/me/companies` (`companyName`/`ein`/`contactPhone`?/dirección).

  ```json
  {
    "companyName": "Lone Star Capital LLC",
    "ein": "12-3456789",
    "contactPhone": "5125550100",
    "addressLine1": "100 Congress Ave",
    "addressLine2": "Suite 200",
    "city": "Austin",
    "state": "TX",
    "postalCode": "78701"
  }
  ```

- **Response `201`**:
  ```jsonc
  {
    "success": true,
    "data": {
      "lenderProfileId": "...",
      "company": /* LenderCompanySummary */ {},
      "accessToken": "..."
    }
  }
  ```
- **Errores**: `400 VALIDATION_ERROR` · `401`/`403` · `409 LENDER_PROFILE_ALREADY_EXISTS` · `409 EIN_TAKEN`.

### `POST /api/borrowers/me/password`

**¿Para qué sirve?** Para que el Deudor cambie su contraseña estando ya logueado — es también la única forma de apagar el aviso "tenés que cambiar tu contraseña temporal" (`mustChangePassword`).

`BE-050`. Cambia la contraseña mientras el usuario ya está autenticado — exige la contraseña actual (defensa en profundidad, mismo criterio que `/2fa/disable`, `BE-034`). **Siempre accesible**, incluso con `mustChangePassword:true` — es el único camino para apagarlo.

- **Auth**: Autenticado, rol `BORROWER`.
- **Request body**: `{ "currentPassword": string, "newPassword": string (8–72 chars) }`.

  ```json
  { "currentPassword": "DevPass!2026", "newPassword": "NewPass!2026" }
  ```

- **Response `200`**: `{ "success": true, "data": { "changed": true } }`.
- **Errores**: `400 VALIDATION_ERROR` · `401 UNAUTHENTICATED`/`INVALID_TOKEN` · `401 INVALID_CREDENTIALS` (`currentPassword` incorrecta) · `404 USER_NOT_FOUND`.
- **Efecto secundario**: apaga `mustChangePassword`, revoca todos los refresh tokens del usuario — igual que `password/reset` (`BE-032`).

### Formas de `Lender`, `LenderCompanySummary` y `Borrower`

```jsonc
// Lender (GET /api/admin/lenders*, GET /api/lenders/me)
{
  "id": "...",                 // LenderProfile.id
  "user": /* SafeUser */ {},
  "lenderCompanies": [ /* LenderCompanySummary[] */ ]
  // GET /api/admin/lenders/:id y GET /api/lenders/me además traen borrowersCount/activeContractsCount
}

// LenderCompanySummary — un ítem de "lenderCompanies" arriba, y también la
// respuesta directa de POST/PATCH /api/admin/lenders/:id/companies[/:companyId]
// y POST /api/lenders/me/companies
{
  "id": "...", "companyName": "...", "ein": "...", "contactPhone": null,
  "addressLine1": "...", "addressLine2": null, "city": "...", "state": "TX", "postalCode": "...",
  "isOpenToDeals": true, "status": "ACTIVE"
}

// Borrower (GET /api/lenders/me/borrowers* — POST/PATCH deshabilitados, D-P5-1)
{
  "id": "...",                 // BorrowerProfile.id
  "user": /* SafeUser */ {},   // el teléfono vive acá (user.phone), no en BorrowerProfile (D-P5-2)
  "addressLine1": null, "city": null, "state": null, "postalCode": null,
  "lenderCompanies": [ { "id": "...", "companyName": "..." } ]  // solo las que comparte con el Lender que consulta
}
```

---

## Contratos (`src/app/api/contracts/`)

Fase 6 (`BE-051..064`, `PB-020`). Sin endpoint propio de `Property` en el plan (`D-P6-2`): `POST /api/contracts` recibe la dirección/valuación embebida en el mismo body y crea `Property`+`Contract(DRAFT)`+`ContractTerms(v1, DRAFT)` en una sola transacción. Todo endpoint de este módulo pasa por [`requireContractAccess`](plan/07-autenticacion-y-autorizacion.md#75-rbac--aislamiento-multi-tenant--cómo-se-evita-que-un-prestamista-acceda-a-datos-de-otro) (`BE-038`) — `LENDER` dueño de la `LenderCompany` (contra **todas** sus empresas) o `BORROWER` asociado vía `ContractBorrower` activo; un contrato ajeno responde `404`, nunca `403`.

**Fase 7 (2026-09-15, pedido explícito de Spencer)**: `ADMIN` también puede ver **cualquier** contrato (lecturas: lista, detalle, schedule, balance, fees, transactions — sin restricción de tenant) y editarlo (`PATCH`, con 2FA — es una escritura de negocio). `DELETE`/`cancel`/gestión de codeudores/propuesta de términos siguen siendo exclusivas de `LENDER`, no se pidieron para Admin.

### Cómo funciona: el flujo completo de un contrato

Un `Contract` tiene **dos estados que avanzan juntos pero no son lo mismo**: el del contrato (`Contract.status`) y el de la versión de términos vigente (`ContractTerms.status`). Casi toda la confusión de este módulo viene de no separar esos dos conceptos, así que van los dos diagramas:

```
Contract.status
────────────────
DRAFT ──(submit + todos aceptan)──► ACTIVE ──(atraso de pago)──► DELINQUENT
  │         │                          │                             │
  │         │ (algún borrower rechaza) │                             │
  │         └──────────◄───────────────┘                             │
  │                                    │                             │
  │ DELETE (sin Transaction)           └────────► CANCELLED ◄─────────┘
  ▼                                        (POST .../cancel, en cualquiera de los 3 estados de arriba)
(borrado)

ContractTerms.status (una fila por versión — v1, v2, v3...)
────────────────────
DRAFT ──POST .../submit──► PENDING_ACCEPTANCE ──todos ACCEPT──► ACCEPTED
  ▲                                │                                │
  │                                └──algún REJECT──► REJECTED      │
  │ (PATCH mientras sigue DRAFT)                                    │
  └── al crear una v(n+1) con POST .../terms, la versión ACCEPTED vigente pasa a SUPERSEDED de inmediato
```

Paso a paso, quién hace qué y con qué endpoint:

1. **El Lender crea el contrato** — [`POST /api/contracts`](#post-apicontracts). En un solo llamado nace la propiedad, el contrato en `DRAFT` y su primera versión de términos (`ContractTerms` v1, también `DRAFT`). Todavía no hay ningún compromiso: es un borrador que solo ve el Lender.
2. **El Lender lo termina de armar mientras está en `DRAFT`** — [`PATCH /api/contracts/:id`](#patch-apicontractsid) para ajustar propiedad/términos, [`POST`/`DELETE /api/contracts/:id/borrowers`](#post-apicontractsidborrowers--delete-apicontractsidborrowersborrowerid) para sumar o sacar codeudores, [`POST`/`DELETE .../fees`](#getpost-apicontractsidtermstermsidfees--delete-feesfeeid) para cargar puntos de originación u otros cargos. Todo esto se puede tirar abajo con [`DELETE /api/contracts/:id`](#delete-apicontractsid) mientras nadie lo haya aceptado y no tenga movimientos de dinero.
3. **El Lender manda los términos a firma** — [`POST /api/contracts/:id/terms/:termsId/submit`](#post-apicontractsidtermstermsidsubmit): la versión pasa `DRAFT → PENDING_ACCEPTANCE`, se les avisa por correo a todos los deudores asociados, y (si es la primera vez) el contrato entero pasa `Contract.status: DRAFT → PENDING_ACCEPTANCE`. A partir de acá el Lender ya no puede tocar los términos con `PATCH` — quedaron "congelados" esperando respuesta.
4. **Cada deudor acepta o rechaza** — [`POST .../terms/:termsId/accept`](#post-apicontractsidtermstermsidaccept--reject) o `.../reject`. Si **todos** los codeudores aceptan (quórum), esa versión pasa a `ACCEPTED`, se genera el calendario de pagos completo y el contrato pasa a `ACTIVE` (ya es un préstamo en curso). Si **cualquiera** rechaza, la versión pasa a `REJECTED` y el contrato vuelve a `DRAFT` para que el Lender la corrija y la vuelva a mandar (vuelve al paso 2/3).
5. **Con el contrato `ACTIVE`**, se puede consultar en cualquier momento el calendario y el saldo — [`GET .../schedule`](#get-apicontractsidschedule--balance) / `.../balance`.
6. **Renegociar un contrato ya activo** (cambiar tasa, plazo, etc.): [`POST /api/contracts/:id/terms`](#get-apicontractsidterms--post-apicontractsidterms) crea una versión nueva (`DRAFT`) y **supersede de inmediato** a la versión `ACCEPTED` vigente. Esa versión nueva repite el mismo circuito que un contrato nuevo: se edita (paso 2), se manda a firma (paso 3), se acepta o rechaza (paso 4) — y si se acepta, regenera el calendario desde ahí (anulando las cuotas futuras que quedaron pendientes de la versión anterior).
7. **Cancelar** — [`POST /api/contracts/:id/cancel`](#post-apicontractsidcancel) corta el contrato en cualquiera de los tres estados "en curso" (`PENDING_ACCEPTANCE`/`ACTIVE`/`DELINQUENT`), con motivo obligatorio auditado. Nunca borra el calendario ni los pagos ya hechos.

**Quién puede hacer qué**: casi todas las escrituras (crear, editar, cancelar, borrar, subir términos) son del `LENDER` y exigen 2FA activo. La única acción del lado `BORROWER` es aceptar/rechazar términos, y nunca exige 2FA.

### `POST /api/contracts`

**¿Para qué sirve?** Es el punto de partida de todo el módulo: el Lender crea un contrato desde cero (propiedad + términos financieros) para un deudor que ya tiene vinculado. Ver el flujo completo arriba.

Crea el contrato en un solo paso.

- **Auth**: Autenticado, rol `LENDER` + 2FA activo (escritura).
- **Request body**:

  | Campo | Tipo | Notas |
  |---|---|---|
  | `lenderCompanyId` | string | Obligatorio solo si el Lender tiene más de una `LenderCompany` (mismo patrón que `BE-045`) |
  | `property` | object | `addressLine1`/`city`/`state`/`postalCode`/`propertyType` obligatorios; resto de campos de valuación (`bedrooms`, `estimatedMarketValue`, `afterRepairValue`, etc.) opcionales, carga manual |
  | `terms` | object | `structure` (`INTEREST_ONLY`/`AMORTIZED`/`BALLOON`), `principalAmount`, `interestRate`, `amortizationTermMonths`, `firstPaymentDate`, `paymentDueDay` (1–31, opcional: si falta se toma el día de `firstPaymentDate`; si viene, `firstPaymentDate` debe caer en ese día — o en el último día de su mes si el mes no lo tiene), `maturityDate` (> `firstPaymentDate`, es la fecha del **último** pago, inclusive), `lateFeeType`/`lateFeeAmount`, `gracePeriodDays` (default 10), `prePayPenaltyType`/`prePayPenaltyAmount` (opcionales, juntos o ninguno) |
  | `insuranceCompanyId` | string | Opcional |
  | `borrowerProfileIds` | string[] | Opcional — cada uno debe tener un `LenderBorrower` `ACTIVE` con la `LenderCompany` resuelta |

  ```json
  {
    "lenderCompanyId": "01a0c1e2-3b4d-7e5f-8a9b-0c1d2e3f4a5b",
    "property": {
      "addressLine1": "500 Lamar Blvd",
      "addressLine2": "Unit 3",
      "city": "Austin",
      "state": "TX",
      "postalCode": "78701",
      "county": "Travis",
      "parcelNumber": "01-2345-6789",
      "propertyType": "SINGLE_FAMILY",
      "bedrooms": 3,
      "bathrooms": 2,
      "squareFootage": 1800,
      "lotSize": 6000,
      "yearBuilt": 1998,
      "conditionScale": 3,
      "estimatedRepairCost": 15000,
      "estimatedMarketValue": 320000,
      "afterRepairValue": 350000,
      "lastSalePrice": 280000,
      "lastSaleDate": "2020-06-15",
      "annualPropertyTax": 6500,
      "annualInsuranceEstimate": 1800
    },
    "terms": {
      "structure": "AMORTIZED",
      "principalAmount": 200000,
      "interestRate": 9.5,
      "dayCountConvention": "THIRTY_360",
      "amortizationTermMonths": 24,
      "firstPaymentDate": "2026-11-01",
      "paymentDueDay": 1,
      "maturityDate": "2028-10-01",
      "lateFeeType": "FLAT",
      "lateFeeAmount": 50,
      "gracePeriodDays": 10,
      "prePayPenaltyType": "PERCENTAGE",
      "prePayPenaltyAmount": 2
    },
    "insuranceCompanyId": "01a0c1e2-3b4d-7e5f-8a9b-0c1d2e3f4a5c",
    "borrowerProfileIds": ["01a0c1e2-3b4d-7e5f-8a9b-0c1d2e3f4a5d"]
  }
  ```

  Notas: `lenderCompanyId` solo hace falta si el Lender tiene más de una `LenderCompany`; `insuranceCompanyId` y `borrowerProfileIds` son opcionales; `prePayPenaltyType`/`prePayPenaltyAmount` viajan juntos o ninguno de los dos.

- **Con documentos (opcional, PB-002)**: mandar `multipart/form-data` con el mismo JSON (como texto) en el campo `data` y 1–10 archivos en `files` (PDF/JPEG/PNG/WEBP/HEIC, 10 MB c/u). Se cifran igual que en [Documentos](#documentos-srcappapicontractsiddocuments-srcappapiloan-requestsiddocuments-srcappapidocuments) y se guardan **en la misma transacción**: si un archivo es inválido, S3 falla o el alta no pasa sus validaciones, no se crea el contrato ni queda ningún archivo. Sin archivos, el JSON de siempre sigue funcionando igual.

  ```bash
  curl -X POST "$API/api/contracts" -H "Authorization: Bearer $TOKEN" \
    -F 'data={"property":{...},"terms":{...}}' -F "files=@pagare.pdf" -F "files=@fachada.jpg"
  ```

- **Response `201`**: `Contract` completo (ver forma abajo), `status: "DRAFT"`, `currentTerms` con `versionNumber: 1` y `status: "DRAFT"`, más `documents: DocumentMeta[]` (vacío si no se mandaron archivos).
- **Errores**: `400 VALIDATION_ERROR` · `400 INVALID_JSON`/`INVALID_FORM_DATA`/`FILE_TOO_LARGE`/`UNSUPPORTED_FILE_TYPE` (archivos) · `502 STORAGE_ERROR` · `400 LENDER_COMPANY_REQUIRED` · `401`/`403`/`403 TWO_FACTOR_REQUIRED` · `404 NOT_FOUND` (`lenderCompanyId`/`insuranceCompanyId`/algún `borrowerProfileId` ajeno o no vinculado) · `409 NO_LENDER_COMPANY` · `409 SELF_LENDING_NOT_ALLOWED` (`D-P7-2`) · `409 PROPERTY_SELF_ENCUMBERED` (`D-P7-3`).

### `POST /api/contracts/import`

**¿Para qué sirve?** Dar de alta un contrato que **ya venía cobrándose** fuera de la plataforma. Nace `ACTIVE` directo (sin aceptación de los deudores, por ahora), con `originationSource: "LEGACY_IMPORT"` y `ContractTerms` v1 `ACCEPTED`.

- **Auth**: Autenticado, rol `LENDER` (dueño de la empresa) o `ADMIN` + 2FA activo (escritura). El Admin debe mandar `lenderCompanyId`.
- **Request body**: mismo shape que [`POST /api/contracts`](#post-apicontracts) (sin documentos), con estas diferencias:

  | Campo | Tipo | Notas |
  |---|---|---|
  | `terms` | object | Los términos **originales**: `principalAmount` = monto prestado al inicio; `firstPaymentDate` puede estar en el pasado |
  | `loanStartDate` | date | Obligatorio. Inicio real del préstamo (≤ `firstPaymentDate`) |
  | `currentBalance` | number | Obligatorio. Saldo de capital hoy (> 0 y ≤ `principalAmount`) |
  | `borrowerProfileIds` | string[] | Obligatorio (1–10) |

- **Cómo se arma el cronograma**: las cuotas con vencimiento anterior a hoy quedan `PAID` (sin `Transaction`). El capital ya pagado (`principalAmount − currentBalance`) se reparte entre ellas en proporción a su capital teórico — un abono extra queda absorbido ahí —, de modo que el saldo proyectado de la última cuota pasada es exactamente `currentBalance`. Las cuotas futuras se recalculan desde `currentBalance` con la tasa y los meses que faltan hasta `maturityDate`. `currentPrincipalBalance` y `nextPaymentDueDate` salen de ese cronograma.
- **Response `201`**: `Contract` completo, `status: "ACTIVE"`.
- **Errores**: `400 VALIDATION_ERROR` (incluye `maturityDate` ya vencida o `currentBalance` fuera de rango) · `400 LEGACY_CONTRACT_IN_ARREARS` (el saldo es mayor al que permite el cronograma original: contrato atrasado, aún no soportado) · `400 LENDER_COMPANY_REQUIRED` · `401`/`403`/`403 TWO_FACTOR_REQUIRED` · `404 NOT_FOUND` · `409 SELF_LENDING_NOT_ALLOWED` · `409 PROPERTY_SELF_ENCUMBERED`.

### `GET /api/contracts`

**¿Para qué sirve?** Listar los contratos propios — la pantalla de "mis contratos", tanto para el Lender (todos los de sus empresas) como para el Borrower (todos donde es codeudor activo).

Lista + filtros `status` y `search` (número de contrato o dirección de la propiedad, sin distinguir mayúsculas — `AB-04`) + paginación. `LENDER` ve todas sus `LenderCompany`; `BORROWER` ve donde es `ContractBorrower` activo; `ADMIN` ve todos, sin filtro de tenant (Fase 7).

- **Auth**: Autenticado, rol `LENDER`, `BORROWER` o `ADMIN` (lectura, exenta de 2FA).
- **Response `200`**: `data` = [resultado paginado](#convenciones) de `Contract`.

### `GET /api/contracts/:id`

**¿Para qué sirve?** Ver el detalle completo de un contrato puntual (propiedad, términos vigentes, codeudores, saldo) — la ficha del contrato.

- **Auth**: Autenticado, rol `LENDER`/`BORROWER` asociado, o `ADMIN` (cualquier contrato, Fase 7).
- **Errores**: `401`/`403` · `404 NOT_FOUND`.

### `PATCH /api/contracts/:id`

**¿Para qué sirve?** Corregir datos de la propiedad o de la aseguradora en cualquier momento, y ajustar los términos financieros **solo mientras siguen en borrador** (paso 2 del flujo de arriba). Para cambiar términos de un contrato ya enviado/activo hay que abrir una versión nueva (`POST .../terms`, paso 6).

`property`/`insuranceCompanyId` editables en cualquier estado del contrato; `terms` solo si la `ContractTerms` vigente está `DRAFT` — para cambiar términos financieros de un contrato ya enviado/activo, usar `POST .../terms` (nueva versión).

- **Auth**: Autenticado, rol `LENDER` (dueño) o `ADMIN` (cualquier contrato, Fase 7) + 2FA activo.
- **Request body**: `property` (parcial, mismos campos que la creación), `terms` (parcial, mismos campos que la creación), `insuranceCompanyId` (`string`, o `null` para quitarlo) — todos opcionales, al menos uno.

  ```json
  {
    "property": { "estimatedMarketValue": 325000, "conditionScale": 4 },
    "terms": { "interestRate": 9 },
    "insuranceCompanyId": null
  }
  ```

- **Con documentos (opcional, PB-002)**: `multipart/form-data` con el JSON (como texto) en `data` y 1–10 archivos en `files` (PDF/JPEG/PNG/WEBP/HEIC, 10 MB c/u), cifrados igual que en [Documentos](#documentos-srcappapicontractsiddocuments-srcappapiloan-requestsiddocuments-srcappapidocuments). Con archivos, `data` es **opcional** (se puede mandar solo `files` para adjuntar sin cambiar nada más). Cambios y documentos se guardan **en la misma transacción**: si un archivo es inválido, S3 falla o el cambio no pasa sus reglas (p. ej. `409 TERMS_NOT_EDITABLE`), no se guarda ni el cambio ni ningún archivo. La respuesta agrega `documents: DocumentMeta[]` (los recién subidos). Solo el `LENDER` puede adjuntar acá: el `ADMIN` puede editar pero no subir archivos (`403 FORBIDDEN`, `D-DOC-6`).

  ```bash
  curl -X PATCH "$API/api/contracts/$CONTRACT_ID" -H "Authorization: Bearer $TOKEN" \
    -F 'data={"property":{"city":"Dallas"}}' -F "files=@tasacion.pdf"
  ```

- **Errores**: `400 VALIDATION_ERROR` · `400 INVALID_JSON`/`INVALID_FORM_DATA`/`FILE_TOO_LARGE`/`UNSUPPORTED_FILE_TYPE` (archivos) · `502 STORAGE_ERROR` · `401`/`403`/`403 TWO_FACTOR_REQUIRED` · `404 NOT_FOUND` · `409 TERMS_NOT_EDITABLE` · `409 NO_CURRENT_TERMS`.

### `DELETE /api/contracts/:id`

**¿Para qué sirve?** Descartar un borrador de contrato que todavía no se le mandó a nadie a firmar y no tiene ningún movimiento de dinero — por ejemplo si se cargó por error o el negocio se cayó antes de arrancar.

Solo `status=DRAFT` y sin ninguna `Transaction` (08-contratos.md §8.1).

- **Auth**: Autenticado, rol `LENDER` + 2FA activo.
- **Response `200`**: `{ "success": true, "data": { "deleted": true } }`.
- **Errores**: `401`/`403`/`403 TWO_FACTOR_REQUIRED` · `404 NOT_FOUND` · `409 CONTRACT_NOT_DELETABLE` · `409 CONTRACT_HAS_TRANSACTIONS`.

### `POST /api/contracts/:id/cancel`

**¿Para qué sirve?** Terminar anticipadamente un contrato que ya estaba en curso (esperando firma, activo, o en mora) — por ejemplo un acuerdo de cancelación entre las partes. A diferencia de `DELETE`, no borra nada: deja el rastro completo (calendario, pagos) y exige un motivo auditado.

Permitido en `PENDING_ACCEPTANCE`/`ACTIVE`/`DELINQUENT`; nunca borra `ScheduledPayment`/`Transaction`.

- **Auth**: Autenticado, rol `LENDER` + 2FA activo.
- **Request body**: `{ "reason": string }` (obligatorio, auditado).

  ```json
  { "reason": "Borrower requested to cancel before closing." }
  ```

- **Errores**: `400 VALIDATION_ERROR` · `401`/`403`/`403 TWO_FACTOR_REQUIRED` · `404 NOT_FOUND` · `409 CONTRACT_NOT_CANCELLABLE`.

### `POST /api/contracts/:id/borrowers` / `DELETE /api/contracts/:id/borrowers/:borrowerId`

**¿Para qué sirve?** Sumar o sacar codeudores de un contrato puntual — por ejemplo agregar al cónyuge como co-firmante, o corregir un contrato armado con la persona equivocada antes de mandarlo a firma.

Asocia/retira (soft) un `BorrowerProfile` — validado contra `LenderBorrower ACTIVE` de la `LenderCompany` del contrato (07 §7.5 punto 4), nunca contra un `lenderId` directo (no existe desde `D-P1-4`).

- **Auth**: Autenticado, rol `LENDER` + 2FA activo.
- **Request body (`POST`)**: `{ "borrowerProfileId": string, "isPrimary"?: boolean }`.

  ```json
  { "borrowerProfileId": "01a0c1e2-3b4d-7e5f-8a9b-0c1d2e3f4a5d", "isPrimary": true }
  ```

- **Errores**: `400 VALIDATION_ERROR` · `401`/`403`/`403 TWO_FACTOR_REQUIRED` · `404 NOT_FOUND` (deudor no vinculado, o ya no asociado en el `DELETE`) · `409 ALREADY_ASSOCIATED` · `409 SELF_LENDING_NOT_ALLOWED` (`D-P7-2`, solo `POST`).

### `GET /api/contracts/:id/terms` / `POST /api/contracts/:id/terms`

**¿Para qué sirve?** `GET` muestra el historial de todas las versiones de términos que tuvo el contrato (para auditar cambios). `POST` es el paso 6 del flujo de arriba: abre una versión nueva para **renegociar** un contrato cuya versión vigente ya fue aceptada — nunca se usa para el ajuste inicial de un borrador (eso es `PATCH /api/contracts/:id`).

`GET`: historial completo de versiones, más reciente primero. `POST`: propone una nueva versión — solo si la vigente **no** está `DRAFT` (si lo está, usar `PATCH /api/contracts/:id`); mismo shape de `terms` que la creación, sin copiar los `ContractFeeItem` de la versión anterior. La versión anterior pasa a `SUPERSEDED` de inmediato.

- **Auth**: `GET` — `LENDER`/`BORROWER` asociado, lectura. `POST` — `LENDER` + 2FA.
- **Request body (`POST`)**: mismo shape completo que `terms` en [`POST /api/contracts`](#post-apicontracts) (arriba) — no admite parcial.

  ```json
  {
    "structure": "AMORTIZED",
    "principalAmount": 195000,
    "interestRate": 9,
    "dayCountConvention": "THIRTY_360",
    "amortizationTermMonths": 24,
    "firstPaymentDate": "2027-01-01",
    "paymentDueDay": 1,
    "maturityDate": "2028-12-01",
    "lateFeeType": "FLAT",
    "lateFeeAmount": 50,
    "gracePeriodDays": 10,
    "changeSummary": "Rate reduced after refinance negotiation."
  }
  ```

- **Errores (`POST`)**: `400 VALIDATION_ERROR` · `401`/`403`/`403 TWO_FACTOR_REQUIRED` · `404 NOT_FOUND` · `409 NO_CURRENT_TERMS` · `409 TERMS_STILL_DRAFT`.

### `POST /api/contracts/:id/terms/:termsId/submit`

**¿Para qué sirve?** El Lender "envía a firma" una versión de términos que ya terminó de armar — paso 3 del flujo de arriba. Antes de este llamado, los deudores no ven ni saben nada del contrato; después, quedan esperando que acepten o rechacen.

`DRAFT → PENDING_ACCEPTANCE`, notifica por correo a todos los `ContractBorrower` activos (`terms-updated`). Si el contrato nunca se activó, también mueve `Contract.status → PENDING_ACCEPTANCE`.

- **Auth**: Autenticado, rol `LENDER` + 2FA activo.
- **Errores**: `401`/`403`/`403 TWO_FACTOR_REQUIRED` · `404 NOT_FOUND` · `409 TERMS_NOT_DRAFT` · `409 NO_BORROWERS`.

### `POST /api/contracts/:id/terms/:termsId/accept` / `.../reject`

**¿Para qué sirve?** Es la "firma digital" del deudor — paso 4 del flujo de arriba. `accept` es dar el visto bueno a los términos propuestos; si es el último codeudor en aceptar, el contrato queda activo automáticamente (se genera todo el calendario de pagos ahí mismo, sin ningún paso extra). `reject` es rechazarlos con un comentario opcional — basta con que **un solo** codeudor rechace para tumbar toda la versión, aunque el resto ya hubiera aceptado.

`accept`: registra `ContractTermsAcceptance(ACCEPTED)`; al completar el quórum (todos los `ContractBorrower` activos), `ContractTerms.status → ACCEPTED` y, en la misma transacción: si el contrato nunca se activó, genera el calendario completo y `Contract.status → ACTIVE`; si ya estaba `ACTIVE` (renegociación), anula las filas futuras `PENDING`/`PARTIALLY_PAID` de la versión anterior y genera el calendario de la nueva. `reject`: registra `ContractTermsAcceptance(REJECTED)` — un solo rechazo termina la versión (`ContractTerms.status → REJECTED`) sin esperar al resto de co-deudores; si el contrato nunca se activó, `Contract.status → DRAFT`; notifica al Lender por correo (`terms-rejected`).

- **Auth**: Autenticado, rol `BORROWER` asociado (nunca exige 2FA).
- **Request body (`reject`)**: `{ "comment"?: string }`.

  ```json
  { "comment": "Interest rate is higher than what we discussed." }
  ```

- **Errores**: `401`/`403` · `404 NOT_FOUND` · `409 TERMS_NOT_PENDING` · `409 ALREADY_DECIDED`.

### `GET /api/contracts/:id/schedule` / `.../balance`

**¿Para qué sirve?** `schedule` es la tabla de amortización completa (todas las cuotas, pasadas y futuras) de un contrato activo. `balance` es la foto rápida de "cuánto se debe hoy" — pensados para la pantalla de detalle del préstamo, tanto para el Lender como para el Borrower.

`schedule`: `ScheduledPayment[]` completo (incluye filas `VOIDED` de versiones superadas), cada fila con `dueSoon: boolean` agregado (Fase 7, pedido explícito) — `true` cuando `status` es `PENDING`/`PARTIALLY_PAID` y `dueDate` cae dentro de los próximos 7 días; **calculado al vuelo, nunca persistido** (no es un valor de `ScheduledPaymentStatus`). `balance`: `{ principalBalance, accruedInterestNotYetBilled, nextPaymentDueDate, asOf }` — el interés devengado se calcula desde `activatedAt` con `calculateAccruedInterest`; `principalBalance` refleja los pagos ya aplicados (Fase 7, `Contract.currentPrincipalBalance` baja con cada `Transaction` `SUCCEEDED`, ver [Pagos](#pagos-srcappapicontractsidpayments-srcappapitransactions)).

- **Auth**: Autenticado, rol `LENDER`/`BORROWER` asociado, o `ADMIN` (Fase 7) — lectura.
- **Errores**: `401`/`403` · `404 NOT_FOUND`.

### `GET`/`POST /api/contracts/:id/terms/:termsId/fees` · `DELETE .../fees/:feeId`

**¿Para qué sirve?** Cargar los cargos de cierre de una versión de términos puntual (puntos de originación, procesamiento, suscripción, etc.) — es la tabla que arma el desglose de costos que el deudor ve antes de firmar. Solo se puede tocar mientras esa versión sigue en `DRAFT` (paso 2 del flujo).

`PB-020` — Closing Fee Summary Table. Solo editable (`POST`/`DELETE`) mientras `ContractTerms.status=DRAFT`. `computedAmount` se resuelve al crear la fila (`amountValue` si `FLAT`, o `amountValue`% × `principalAmount` de esa versión si `PERCENTAGE`) y nunca se recalcula. `code=MARKETPLACE_CONNECTION` está reservado — lo inserta automáticamente el propio servicio desde Fase 13 (`D-S2-5`), nunca este endpoint.

- **Auth**: `GET` — `LENDER`/`BORROWER` asociado, o `ADMIN` (Fase 7). `POST`/`DELETE` — `LENDER` + 2FA.
- **Request body (`POST`)**: `{ "category": "LENDER"|"PLATFORM", "code": "ORIGINATION_POINTS"|"PROCESSING"|"UNDERWRITING"|"DOC_PREP"|"CUSTOM"|"MARKETPLACE_CONNECTION", "label"?: string (obligatorio si code=CUSTOM), "amountType": "FLAT"|"PERCENTAGE", "amountValue": number }`.

  ```json
  { "category": "LENDER", "code": "ORIGINATION_POINTS", "amountType": "PERCENTAGE", "amountValue": 2 }
  ```

  ```json
  { "category": "PLATFORM", "code": "CUSTOM", "label": "Wire fee", "amountType": "FLAT", "amountValue": 35 }
  ```

- **Errores**: `400 VALIDATION_ERROR` · `400 RESERVED_FEE_CODE` (`code=MARKETPLACE_CONNECTION`) · `401`/`403`/`403 TWO_FACTOR_REQUIRED` · `404 NOT_FOUND` · `409 TERMS_NOT_EDITABLE`.

### Forma de `Contract`

```jsonc
{
  "id": "...", "contractNumber": "PML-2026-000001", "status": "DRAFT",
  "lenderCompanyId": "...", "insuranceCompanyId": null,
  "property": { "id": "...", "addressLine1": "...", "propertyType": "SINGLE_FAMILY", /* ... */ },
  "currentTerms": {
    "id": "...", "versionNumber": 1, "status": "DRAFT", "structure": "AMORTIZED",
    "principalAmount": "200000", "interestRate": "6", "calculatedMonthlyPayment": null,
    "feeItems": [ /* ContractFeeItem[] */ ]
  },
  "borrowers": [ { "borrowerProfileId": "...", "isPrimary": true, "addedAt": "..." } ],
  "currentPrincipalBalance": null, "nextPaymentDueDate": null,
  "loanStartDate": null, "activatedAt": null, "paidOffAt": null, "cancelledAt": null, "createdAt": "..."
}
```

`loanStartDate`: inicio del préstamo. En contratos nuevos se fija al activarse (= `activatedAt`); en contratos importados (`originationSource: "LEGACY_IMPORT"`) es la fecha que capturó el usuario, mientras `activatedAt` es cuándo se dieron de alta en el sistema.

Los montos (`Decimal` de Prisma) serializan como string en el JSON de respuesta.

---

## Pagos (`src/app/api/contracts/[id]/payments`, `src/app/api/transactions`)

Fase 7 (`BE-067`/`068`/`069`/`071`). `BE-065`/`066`/`070` (SetupIntent, ACH del deudor, webhook de Stripe) siguen **bloqueados** por la decisión de negocio pendiente (Connect vs cuenta única — ver [15. Riesgos y decisiones pendientes](plan/15-riesgos-y-decisiones-pendientes.md)); todo lo de acá abajo funciona sin Stripe, para reconciliación manual desde el día uno.

**Cómo funciona**: el Lender —o el Admin, desde el centro de pagos— registra un pago que ya se cobró fuera de la plataforma (wire, cheque). No hay proveedor de pagos entre Lender y Borrower, así que **el pago siempre se carga a mano**; el Borrower solo lo consulta (no puede registrarlo). La `Transaction` nace directamente `SUCCEEDED` (no hay webhook async que esperar) y se aplica en el acto con el waterfall de `calculatePaymentAllocation`: sobre las filas `PENDING`/`PARTIALLY_PAID` del calendario, de la más antigua a la más nueva, cada peso se reparte primero a **mora**, después a **interés**, y por último a **capital**, hasta agotar el monto pagado o las filas pendientes. Un pago que supera el saldo total pendiente del contrato se rechaza entero (`400 AMOUNT_EXCEEDS_BALANCE`) — no queda ninguna `Transaction` a medio aplicar. `Contract.currentPrincipalBalance`/`nextPaymentDueDate` se actualizan como parte de la misma operación.

### `POST /api/contracts/:id/payments/manual`

**¿Para qué sirve?** El Lender (en sus contratos) o el Admin (en cualquiera) concilia a mano un pago que llegó por wire/cheque — no depende de Stripe.

- **Auth**: Autenticado, rol `LENDER` (dueño del contrato) o `ADMIN` (cualquier contrato) + 2FA activo.
- **Request body**: `{ "amount": number (> 0), "method"?: "WIRE"|"CHECK"|"MANUAL" (default "MANUAL"), "occurredAt"?: string (fecha real del pago, default ahora), "notes"?: string, "waiveLateFee"?: boolean (solo ADMIN) }`.

  ```json
  { "amount": 1850.42, "method": "WIRE", "notes": "Wire ref #48213" }
  ```

- **Response `201`**: `Transaction` con `status: "SUCCEEDED"` y `allocations` (`TransactionAllocation[]`, una fila por `(scheduledPaymentId, allocationType)`).
- **Errores**: `400 VALIDATION_ERROR` · `400 AMOUNT_EXCEEDS_BALANCE` · `401`/`403`/`403 TWO_FACTOR_REQUIRED` · `403 FORBIDDEN` (un `LENDER` envió `waiveLateFee`) · `404 NOT_FOUND` · `409 CONTRACT_NOT_ACTIVE` (el contrato no está `ACTIVE`/`DELINQUENT`, no tiene calendario para aplicar el pago).

**Pagos atrasados y `waiveLateFee` (centro de pagos del Admin)**: la mora (`ScheduledPayment.lateFeeAssessed`) la asigna el job `assessLateFee` tras `gracePeriodDays`, y el waterfall la cobra primero. Hay dos casos al cargar un pago que ya venció:

| Caso | Quién | Qué enviar | Resultado |
|---|---|---|---|
| El Borrower pagó tarde (la mora es legítima) | Lender o Admin | `waiveLateFee` omitido/`false` | El pago cubre primero la mora pendiente, después interés y capital. |
| El Borrower pagó a tiempo pero el Lender tardó en cargarlo | **Solo Admin** | `waiveLateFee: true` (+ `occurredAt` = fecha real) | Antes de aplicar el pago, la mora pendiente de las cuotas abiertas se condona (`lateFeeAssessed` baja a lo ya cobrado de mora; `lateFeeAssessedAt` se conserva, así el job no la reasigna). El pago va a interés y capital. |

Condonar **solo** borra el cargo por mora; el interés ordinario no se recalcula a la fecha real. La mora condonada queda en `AuditLog` (`TRANSACTION_CREATED`, `metadata.waivedLateFee`) con el Admin como actor. `prepayment`/`payoff` no aceptan `waiveLateFee`.

### Abono a capital y liquidación anticipada

Solo si la `ContractTerms` aceptada tiene `allowPrepayment: true` (lo define el Lender al crear/proponer los términos, default `false`); si no, todo lo de abajo responde `403 PREPAYMENT_NOT_ALLOWED`. Contrato `ACTIVE`/`DELINQUENT` (si no, `409 CONTRACT_NOT_ACTIVE`).

- **Lender**: ejecuta en el acto (la `Transaction` nace `SUCCEEDED`). **Borrower** asociado: deja una solicitud (`Transaction` `PENDING`, avisa al Lender con la notificación `PAYMENT_REQUESTED`) que el Lender confirma o rechaza.
- **Abono** (`PRINCIPAL_PREPAYMENT`): el monto va 100 % a capital, se **mantiene el plazo** y se rehace el calendario: baja la cuota; el interés de la cuota en curso se parte (días previos sobre el saldo viejo, el resto sobre el nuevo) y las demás cuotas se recalculan sobre el saldo nuevo. Requiere cuenta al día (`409 ACCOUNT_NOT_CURRENT`) y monto menor al capital (`400 USE_PAYOFF`).
- **Liquidación** (`PAYOFF_PAYMENT`): capital pendiente + interés devengado a la fecha de la cuota en curso + cuotas vencidas completas (mora incluida). Cierra el contrato (`PAID_OFF`) y deja las cuotas sin completar `VOIDED`.
- Ninguna de las dos es reversible (`409 TRANSACTION_NOT_REVERSIBLE`). La penalidad `prePayPenalty*` todavía no se cobra.

| Endpoint | Auth | Body / query | Respuesta |
|---|---|---|---|
| `GET /api/contracts/:id/payoff-quote?asOf=` | `LENDER`/`BORROWER` asociado/`ADMIN` | `asOf` opcional (default ahora) | `{ principal, accruedInterest, lateFees, total, asOf }` |
| `POST /api/contracts/:id/payments/prepayment` | `LENDER` (ejecuta) o `BORROWER` (solicita) | `{ amount, method?, occurredAt?, notes? }` | `201` `Transaction` (`SUCCEEDED` o `PENDING`) |
| `POST /api/contracts/:id/payments/payoff` | `LENDER` (ejecuta) o `BORROWER` (solicita) | `{ method?, occurredAt?, notes? }` | `201` `Transaction` (el monto es la cotización; en la solicitud se re-cotiza al confirmar) |
| `POST /api/transactions/:id/confirm` | `LENDER` dueño | — | `200` `Transaction` `SUCCEEDED` |
| `POST /api/transactions/:id/reject` | `LENDER` dueño | `{ reason? }` | `200` `Transaction` `CANCELLED` |

Errores comunes: `409 TRANSACTION_NOT_PENDING` (confirm/reject sobre algo que no es una solicitud pendiente).

### `GET /api/contracts/:id/transactions` / `GET /api/transactions/:id`

**¿Para qué sirve?** El historial de pagos de un contrato (lista) o el detalle de uno puntual — para el Lender, el Borrower asociado, o el Admin.

Lista paginada (`GET .../transactions`) u obtención puntual (`GET /api/transactions/:id`), ambos con `allocations` incluidas. Mismo criterio de acceso que el resto del módulo (`requireContractAccess`) — un tercero recibe `404`, nunca `403`.

- **Auth**: Autenticado, rol `LENDER`/`BORROWER` asociado, o `ADMIN` (lectura, exenta de 2FA).
- **Response `200`**: `GET .../transactions` → [resultado paginado](#convenciones) de `Transaction`; `GET /api/transactions/:id` → `Transaction` puntual.
- **Errores**: `401`/`403` · `404 NOT_FOUND`.

### `POST /api/transactions/:id/reverse`

**¿Para qué sirve?** Deshacer un pago que se acreditó por error o que terminó rebotando (ACH return, wire mal aplicado) — exclusivo del Admin, nunca del Lender que lo registró (09-pagos.md §9.5).

Revierte `ScheduledPayment.amountPaid`/`status` de las filas que ese pago había afectado y devuelve el capital reversado a `Contract.currentPrincipalBalance`. Nunca borra ni edita `TransactionAllocation` (registro append-only, igual que `AuditLog`) — deja la `Transaction` en `status: "RETURNED"`; el próximo cálculo de waterfall ya la ignora sola (solo cuenta lo asignado por transacciones `SUCCEEDED`), así que ese mismo monto se puede volver a aplicar con un pago nuevo si corresponde. Solo reversible una vez.

- **Auth**: Autenticado, rol `ADMIN` + 2FA activo.
- **Request body**: `{ "reason": string }` (obligatorio, auditado).

  ```json
  { "reason": "Wire bounced — insufficient funds." }
  ```

- **Response `200`**: `Transaction` con `status: "RETURNED"`.
- **Errores**: `400 VALIDATION_ERROR` · `401`/`403`/`403 TWO_FACTOR_REQUIRED` · `404 NOT_FOUND` · `409 TRANSACTION_NOT_REVERSIBLE` (no está `SUCCEEDED`).

---

## Suscripciones (`src/app/api/subscription/`, `src/app/api/admin/subscriptions/`)

Fase 20 — diseño completo y reglas en [plan/18-suscripciones.md](plan/18-suscripciones.md) (`D-SU-1`..`D-SU-7`). Solo los usuarios con `BorrowerProfile` tienen suscripción (un Lender dual también, tras `become-borrower`). **Cobro simulado** (etapa 1): Stripe llega en la etapa 2 sin cambiar estas rutas.

**Estado efectivo**: `TRIALING` / `ACTIVE` / `CANCELLED` (cancelada pero con acceso) / `EXPIRED` (derivado: sin trial ni periodo vigente). `hasAccess` = trial vigente o periodo pagado vigente.

**Gate `403 SUBSCRIPTION_REQUIRED`**: sin `hasAccess`, el Borrower no puede iniciar un préstamo nuevo — `POST`/`publish` de `/api/borrowers/me/loan-requests`, `.../quotes/:quoteId/select` y `POST /api/contracts/:id/terms/:termsId/accept` **cuando el contrato está en `PENDING_ACCEPTANCE`** (las enmiendas de un préstamo ya activo no se bloquean). Pagos, payoff, lecturas, mensajería y `/api/subscription/*` nunca se bloquean.

### `GET /api/subscription/me`

- **Auth**: Autenticado, rol `BORROWER` (sin 2FA). Crea la suscripción si el Borrower aún no la tenía.
- **Response `200`**: `{ id, status, hasAccess, daysLeftInTrial, trialEndsAt, currentPeriodEnd, cancelledAt, priceCents, currency, billingMode }`.
- **Errores**: `401`/`403` · `404 SUBSCRIPTION_NOT_FOUND` (el usuario no tiene `BorrowerProfile`).

### `POST /api/subscription/me/pay`

Cobro simulado: inserta un `SubscriptionPayment` (`SIMULATED`, `SUCCEEDED`, monto `SUBSCRIPTION_PRICE_CENTS`), deja la suscripción `ACTIVE` y extiende un mes desde el fin del periodo/trial vigente (no se pierden días). El primer pago con monto > 0 lleva `isFirstPayment=true` (dispara la comisión de afiliado cuando exista el módulo).

- **Response `201`**: `{ subscription: { ...GET /me }, payment: { id, amountCents, currency, status, source, isFirstPayment, periodStart, periodEnd, paidAt } }`.
- **Errores**: `401`/`403` · `403 SIMULATED_BILLING_DISABLED` (producción sin `ALLOW_SIMULATED_BILLING=true`) · `404 SUBSCRIPTION_NOT_FOUND` · `409 BILLING_NOT_SIMULATED`.

### `POST /api/subscription/me/cancel`

Marca `CANCELLED`; el acceso sigue hasta el fin del periodo/trial. Pagar de nuevo la reactiva.

- **Response `200`**: la suscripción (misma forma que `GET /me`).
- **Errores**: `401`/`403` · `404 SUBSCRIPTION_NOT_FOUND` · `409 SUBSCRIPTION_ALREADY_CANCELLED`.

### `GET /api/subscription/me/payments`

- **Query**: `page` (1), `pageSize` (20, máx. 100). **Response `200`**: `{ items: SubscriptionPayment[], page, pageSize, total, totalPages }`, más reciente primero.

### `GET /api/admin/subscriptions`

- **Auth**: `ADMIN` + 2FA (`D-P3-1`). **Query**: `status` (`TRIALING`/`ACTIVE`/`CANCELLED`/`EXPIRED`, efectivo), `search` (nombre o correo), `page`, `pageSize`.
- **Response `200`**: paginado de `{ id, user: { id, name, email }, status, hasAccess, trialEndsAt, currentPeriodEnd, lastPaymentAt, priceCents }`.

### `GET /api/admin/subscriptions/:id`

- **Response `200`**: la suscripción (forma de `GET /me`) + `user` + `payments[]`. **Errores**: `400 VALIDATION_ERROR` (id) · `404 SUBSCRIPTION_NOT_FOUND`.

### `POST /api/admin/subscriptions/:id/grant`

- **Request body**: `{ "days": 30, "reason": "Cortesía" }` (`days` entero 1–365, `reason` obligatorio).
- Extiende el acceso `days` días desde el fin vigente, deja `ACTIVE` e inserta un pago `ADMIN_GRANT` de monto `0` (nunca dispara comisión).
- **Response `201`**: `{ subscription, payment }`. **Errores**: `400 VALIDATION_ERROR` · `404 SUBSCRIPTION_NOT_FOUND`.

### `POST /api/admin/subscriptions/:id/cancel`

- **Request body**: `{ "immediate": false }` (opcional, default `false`). Con `true` corta el acceso ya (`trialEndsAt` y `currentPeriodEnd` = ahora).
- **Response `200`**: la suscripción. **Errores**: `404 SUBSCRIPTION_NOT_FOUND` · `409 SUBSCRIPTION_ALREADY_CANCELLED` (sin `immediate`).

---

## Afiliados (`src/app/api/affiliates/`, `src/app/api/admin/affiliates/`)

Fase 21 — reglas y diseño en [plan/19-afiliados.md](plan/19-afiliados.md) (`D-AF-1`..`D-AF-7`). **Afiliado no es un rol**: cualquier usuario autenticado puede serlo. `isAffiliate` = `status === APPROVED`. Estados: `PENDING` · `APPROVED` · `REJECTED` · `SUSPENDED` (Admin) · `INACTIVE` (lo apagó el propio usuario).

**Comisión**: se genera una sola vez por referido, en su **primer pago de suscripción con monto > 0**, si el afiliado sigue `APPROVED` y la comisión calculada es > 0. `PERCENT` → `round(pago × valor / 100)`; `FIXED` → `round(valor × 100)` centavos. El monto queda guardado (cambiar la tarifa después no lo altera). Pago **manual** del Admin (`mark-paid`).

**Forma de un perfil** (`POST apply`, `DELETE me`, `approve`, `reject`, `suspend`, `PATCH commission`): `{ id, isAffiliate, status, code, link, commissionType, commissionValue, payoutDelayDays, statusReason }`. `link` = `{CORS_ORIGIN}/register?ref={code}`; `code` es `null` hasta la primera aprobación y no cambia nunca. `commissionType`/`commissionValue`/`payoutDelayDays` ya vienen resueltos (tarifa propia o default de `.env`).

**Forma de una comisión**: `{ id, affiliateId, referredUserId, subscriptionPaymentId, source (SUBSCRIPTION|MANUAL), baseAmountCents, commissionType, commissionValue, amountCents, currency, status (PENDING|PAID|VOID), payableAt, paidAt, paidById, paymentReference, voidedAt, voidedById, note, createdAt }`.

### Público

#### `GET /api/affiliates/validate?code=ABC123XY`
- Sin sesión. **Response `200`**: `{ "valid": true }` solo si el código es de un afiliado `APPROVED`; inexistente, de un afiliado no aprobado o mal formado → `{ "valid": false }` (nunca `400`). No devuelve datos del afiliado.
- **Rate limit**: 30 consultas por IP cada 15 min → `429 RATE_LIMITED`. Solo es comodidad para el front: `POST /api/auth/register` no la necesita.

### Usuario (cualquier sesión autenticada, sin 2FA)

#### `POST /api/affiliates/me/apply`
- Modo `admin` → `PENDING`; modo `self` → `APPROVED` al instante. Un `INACTIVE` vuelve a `APPROVED` sin pedir permiso; un `REJECTED` vuelve a `PENDING`.
- **Response `201`**: el perfil. **Errores**: `401` · `409 AFFILIATE_ALREADY_ACTIVE` (`APPROVED`/`PENDING`) · `409 AFFILIATE_SUSPENDED`.

#### `DELETE /api/affiliates/me`
- `APPROVED → INACTIVE`. Sus referidos y comisiones se conservan. **Response `200`**: el perfil. **Errores**: `401` · `409 AFFILIATE_NOT_ACTIVE`.

#### `GET /api/affiliates/me`
- **Response `200`**: sin perfil `{ "isAffiliate": false, "status": null }`; con perfil, el perfil + `referralsCount`, `subscribedCount`, `pendingCents`, `paidCents`.

#### `GET /api/affiliates/me/referrals`
- **Query**: `page`, `pageSize`. **Response `200`**: paginado de `{ name, joinedAt, subscribed }` (sin correo ni teléfono).

#### `GET /api/affiliates/me/commissions`
- **Query**: `status` (`PENDING`/`PAID`/`VOID`), `page`, `pageSize`. **Response `200`**: paginado de comisiones.

### Admin (`ADMIN` + 2FA, `D-P3-1`)

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/api/admin/affiliates` | Paginado. Filtros `status`, `search` (nombre, correo o código), `page`, `pageSize`. Ítem: perfil + `user:{id,name,email}`, `referralsCount`, `pendingCents`, `paidCents`, `createdAt` |
| GET | `/api/admin/affiliates/:id` | Perfil + `user` + totales + `referrals[]` (hasta 50) + `commissions[]` (últimas 20) |
| POST | `/api/admin/affiliates/:id/approve` | Body opcional `{ commissionType, commissionValue, payoutDelayDays }` (tipo y valor van juntos; `PERCENT` ≤ 100). Desde `PENDING`/`REJECTED`/`SUSPENDED`. Genera `code` la primera vez y notifica al usuario |
| POST | `/api/admin/affiliates/:id/reject` | Body `{ reason }`. Solo desde `PENDING` |
| POST | `/api/admin/affiliates/:id/suspend` | Body `{ reason }`. Solo desde `APPROVED` |
| PATCH | `/api/admin/affiliates/:id/commission` | Body `{ commissionType, commissionValue, payoutDelayDays? }` (`null` = inmediato). Solo afecta comisiones futuras |
| POST | `/api/admin/affiliates/:id/commissions` | Comisión manual `{ amountCents (>0), referredUserId?, note, payableAt? }` → `201`. `409 AFFILIATE_INVALID_STATE` si el afiliado nunca fue aprobado |
| GET | `/api/admin/affiliates/commissions` | Paginado. Filtros `status`, `affiliateId`, `payable=true` (`PENDING` con `payableAt` ya cumplida) |
| PATCH | `/api/admin/affiliates/commissions/:id` | Body `{ payableAt }`. Solo `PENDING` |
| POST | `/api/admin/affiliates/commissions/:id/mark-paid` | Body `{ paymentReference?, force? }`. Solo `PENDING`; con `payableAt` futuro → `409 AFFILIATE_COMMISSION_NOT_PAYABLE_YET` salvo `force: true`. Notifica al afiliado |
| POST | `/api/admin/affiliates/commissions/:id/void` | Body `{ note }`. Solo `PENDING` |

**Errores comunes del bloque**: `400 VALIDATION_ERROR` · `401`/`403`/`403 TWO_FACTOR_REQUIRED` · `404 AFFILIATE_NOT_FOUND` (afiliado o comisión) · `409 AFFILIATE_INVALID_STATE` (transición no permitida) · `409 AFFILIATE_COMMISSION_NOT_PENDING`.

---

## Auditoría (`src/app/api/audit-logs`)

### `GET /api/audit-logs`

**¿Para qué sirve?** Ver el rastro de auditoría (`AuditLog`, de solo inserción) — quién hizo qué, cuándo, sobre qué contrato/entidad.

`ADMIN` ve todo; `LENDER` solo `lenderCompanyId IN (mis empresas)` (mismo criterio tenant-scoped que el resto de los listados — `withTenantScope` sigue descartado, `D-P6-1`); `BORROWER` no tiene acceso.

- **Auth**: Autenticado, rol `ADMIN` o `LENDER` (lectura, exenta de 2FA).
- **Query params**: `page`, `pageSize`, y opcionales `contractId`, `action`, `entityType`, `actorId` (UUID del `User` que hizo la acción), `from`/`to` (rango sobre `createdAt`, ISO 8601, ambos inclusivos; fecha inválida → `400 VALIDATION_ERROR`) — `AB-14`.
- **Response `200`**: `data` = [resultado paginado](#convenciones) de `AuditLog`.
- **Errores**: `401`/`403`.

---

## Admin — Overview (`src/app/api/admin/overview/`)

`AD-001` ([Fase 16](plan/fases/fase-16-admin-overview.md), 2026-09-25). Agregación pura para la vista `pml_v4/admin/admin-panel.html` — sin tablas propias, todo se deriva en el momento de la consulta.

### `GET /api/admin/overview`

**¿Para qué sirve?** Para que el Admin vea de un vistazo el estado de la plataforma: cuántos deals hay activos, cuánto se fondeó, cuánto ingresó por closing fees, qué contratos están en mora y quién se registró recién — todo en una sola llamada, sin armar las métricas en el cliente.

- **Auth**: Autenticado, rol `ADMIN` (lectura, exenta de 2FA).
- **Query params**: ninguno.
- **Response `200`**: `data` =

```jsonc
{
  "kpis": {
    "activeDeals": { "count": 34, "addedLast7d": 3 },  // Contract ACTIVE + DELINQUENT; addedLast7d = activados en los últimos 7 días
    "totalFunded": "3800000",                          // suma de principalAmount de los términos vigentes de contratos ACTIVE/DELINQUENT/PAID_OFF
    "lateContracts": 3,                                // Contract DELINQUENT
    "pendingVerifications": 2                          // VerificationRequest PENDING, lender + borrower (AD-003)
  },
  "revenue": {
    "month": "2026-09",                                // mes en curso, UTC
    "closingFees": "1725",                             // MARKETPLACE_CONNECTION (D-S2-5) de contratos activados en el mes
    "subscriptions": null, "interestShare": null, "affiliatePayouts": null, "net": null,   // sin fuente todavía (AD-006/AD-007)
    "last6Months": [ { "month": "2026-04", "total": "0" } /* ...6 meses, el último es el actual; hoy total = solo closing fees */ ]
  },
  "activeDeals": [                                     // los 5 contratos PENDING_ACCEPTANCE/ACTIVE/DELINQUENT más recientes
    {
      "contractId": "...", "contractNumber": "PML-2026-000002",
      "property": { "addressLine1": "1600 Riverside Dr", "city": "Austin", "state": "TX" },
      "principalAmount": "180000",                     // términos vigentes; null si el contrato aún no tiene
      "status": "ACTIVE",                              // PENDING_ACCEPTANCE ≈ "Pending close" de la vista (D-A2)
      "daysPastDue": null,                             // días desde el vencimiento impago más antiguo, null si no hay
      "nextPaymentDueDate": "2026-10-01T00:00:00.000Z"
    }
  ],
  "needsAttention": [                                  // verificaciones (1 alerta agregada) + mora (máx. 10); más tipos cuando existan sus módulos
    { "type": "VERIFICATIONS_PENDING", "severity": "red", "title": "2 verifications pending",
      "detail": "1 lender entity, 1 borrower entity awaiting review", "entityType": "VerificationRequest", "entityId": null, "occurredAt": "2026-09-20T00:00:00.000Z" },
    { "type": "LATE_PAYMENT", "severity": "red", "title": "5521 Germantown Rd", "detail": "15 days past due",
      "entityType": "Contract", "entityId": "...", "occurredAt": "2026-09-06T00:00:00.000Z" }
  ],
  "recentSignups": [                                   // los 5 LENDER/BORROWER más recientes (los roles de staff no se auto-registran)
    { "userId": "...", "name": "Marcus Johnson", "entityName": null, "role": "BORROWER", "isActive": true, "createdAt": "...", "verification": "PENDING", "dealsCount": 1 }
  ]
}
```

- **Notas**: los montos (`Decimal`) serializan como string. `lateContracts`/`needsAttention` dependen de `Contract.status = DELINQUENT`, que mantiene al día `recomputeContractDelinquencyStatus`, programado con `node-cron` (diario 02:00 UTC + una corrida al arrancar el servidor, `AD-002`), así que puede tener hasta un día de desfase respecto del vencimiento real. `recentSignups[].entityName` es `BorrowerProfile.entityName` (`null` para lenders y personas naturales, `AB-03`). `recentSignups[].role` es el rol de registro (no los roles activos de un usuario dual) y `name` es `User.name` (persona). `recentSignups[].verification` es `"APPROVED"`/`"PENDING"`/`"REJECTED"`/`null` (nunca envió una solicitud) — la más reciente de todas las suyas por precedencia `APPROVED > PENDING > REJECTED` (`AD-003`, ver [Admin — Verifications](#admin--verifications-srcappapiadminverifications) abajo). Las decisiones detrás de cada número están en [00 §D-A1..D-A12](plan/00-contradicciones-y-decisiones.md#decisiones-2026-09-25-ronda-admin-overview); lo que falta, en [Fase 16](plan/fases/fase-16-admin-overview.md).
- **Errores**: `401 UNAUTHENTICATED`/`INVALID_TOKEN` · `403 FORBIDDEN` (sesión válida pero no es ADMIN).

---

## Verificación de entidad (`src/app/api/{admin/verifications,borrowers/me/verification,lenders/me/companies/:companyId/verification}`)

`AD-003` ([Fase 16](plan/fases/fase-16-admin-overview.md), 2026-09-27). Tier **Business Verified** (`D-A9`): un Lender o un Deudor envía los datos de su entidad (nombre, tipo, EIN, estado de formación) para que un Admin los revise. Sin archivos ni SSN — eso es identidad (`BorrowerApplication`/`PB-018`, no implementado). Es puramente informativo: no bloquea recibir deudores, publicar un `LoanRequest` ni cotizar (`D-A10`).

### `POST`/`GET /api/lenders/me/companies/:companyId/verification`

**¿Para qué sirve?** Para que el propio Lender envíe (o consulte el estado de) la verificación de una empresa suya.

- **Auth**: Autenticado, rol `LENDER`, dueño de `:companyId`. `POST` es escritura de negocio (2FA, `D-P3-1`); `GET` no.
- **Request body (`POST`)**: `entityName` (string), `entityType` (`LLC`/`CORPORATION`/`LP`/`TRUST`/`INDIVIDUAL`/`OTHER`), `ein` (formato `XX-XXXXXXX`), `stateOfFormation` (2 letras), `signatoryName?`, `signatoryTitle?`.
- **Response `201`/`200`**: `data` = la `VerificationRequest` (o `null` en el `GET` si nunca se envió una).
- **Errores**: `400 VALIDATION_ERROR` · `404 LENDER_COMPANY_NOT_FOUND` (`:companyId` no es del Lender) · `409 VERIFICATION_PENDING`/`VERIFICATION_ALREADY_APPROVED` (ya hay una en curso o aprobada).

### `POST`/`GET /api/borrowers/me/verification`

**¿Para qué sirve?** Lo mismo que arriba, para el propio Deudor. Ninguna de las dos rutas exige 2FA — `D-P3-1` no alcanza a `BORROWER`.

- **Auth**: Autenticado, rol `BORROWER`.
- **Request body / Response / Errores**: igual que arriba, sin `LENDER_COMPANY_NOT_FOUND` (no hay `:companyId`).

### `GET /api/admin/verifications`

**¿Para qué sirve?** La cola de revisión del Admin — todas las solicitudes, de cualquier Lender o Deudor.

- **Auth**: Autenticado, rol `ADMIN` (lectura, exenta de 2FA).
- **Query params**: `page`, `pageSize`, `search` (por `entityName`), y opcionales `status` (`PENDING`/`APPROVED`/`REJECTED`) y `subject` (`LENDER`/`BORROWER`). Con `status=PENDING`, ordena la más vieja primero (es una cola); el resto, la más reciente primero.
- **Response `200`**: `data` = [resultado paginado](#convenciones) de `VerificationRequest`, cada uno con `lenderCompany`/`borrowerProfile` y `submittedByUser` resumidos.

### `POST /api/admin/verifications/:id/approve` / `.../reject`

**¿Para qué sirve?** Aprobar o rechazar una solicitud `PENDING`.

- **Auth**: Autenticado, rol `ADMIN` (escritura, 2FA).
- **Request body (`reject`)**: `{ "reason": "..." }`, obligatorio (1–500 caracteres, se recorta; sin él → `400 VALIDATION_ERROR`). Queda guardado en `VerificationRequest.rejectionReason` y en el `metadata` del audit log (`AB-13`).
- **Response `200`**: `data` = la `VerificationRequest` actualizada.
- **Errores**: `404 VERIFICATION_NOT_FOUND` · `409 VERIFICATION_NOT_PENDING` (ya se revisó — incluida la carrera de dos Admins aprobando/rechazando a la vez, gana el primer `UPDATE`).

---

## Marketplace / Loan Requests (`src/app/api/borrowers/me/loan-requests`, `src/app/api/marketplace/loan-requests`)

Fase 13 parcial (`PB-011`/`PB-026`/`PB-017`, reescrito 2026-09-11 — `D-S2-21`/`D-S2-22`, ver [00](plan/00-contradicciones-y-decisiones.md#decisiones-2026-09-11-ronda-fase-13--cotizaciones-de-marketplace-antes-de-implementar)). El Deudor publica un `LoanRequest` (con su `Property` embebida, sin endpoint propio — mismo criterio que `POST /api/contracts`, `D-P6-2`/`D-S2-25`), elige a qué Prestamistas pedirles cotización (o lo publica abierto), cada Prestamista interesado responde con su propia `LoanQuote`, y el Deudor selecciona una — esa selección es la que crea el `Contract`. **No implementado en esta ronda**: `LoanRequestInvite` (invitar por correo a alguien sin cuenta todavía), fotos, RentCast, `BorrowerApplication`, `BorrowerSubscription`, pitch deck PDF.

### Cómo funciona: el flujo completo de Marketplace

Piensen a Marketplace como una "licitación": el Deudor pide plata contando su proyecto, varios Lenders le ofrecen condiciones distintas, y el Deudor elige una — esa elección **crea automáticamente un `Contract`** en el módulo de [Contratos](#contratos-srcappapicontracts) (arranca en `DRAFT`, en el paso 1 de ese flujo). Es el único puente entre ambos módulos hoy: no hay otra forma de originar un contrato "de mercado".

Dos objetos con estados independientes:

```
LoanRequest.status (lo publica el Deudor — "estoy buscando plata para esto")
──────────────────
DRAFT ──POST .../publish──► PUBLISHED ──el Deudor selecciona una LoanQuote──► MATCHED
  │                              │                                      (acá nace el Contract)
  │ PATCH (editable)             │ POST .../withdraw
  ▼                              ▼
(sigue en DRAFT)              WITHDRAWN (declina todas las quotes SUBMITTED que tuviera)

LoanQuote.status (una fila por cada LenderCompany que cotiza ese LoanRequest)
─────────────────
SUBMITTED ──el Deudor elige ESTA──► SELECTED
    │
    ├──Lender la borra (DELETE)────► WITHDRAWN
    └──el Deudor elige OTRA, o retira el LoanRequest──► DECLINED
```

Paso a paso:

1. **El Deudor arma la solicitud** — [`POST /api/borrowers/me/loan-requests`](#post-apiborrowersmeloan-requests). Un solo llamado con la propiedad embebida (igual que un contrato), el tipo de proyecto, cuánto necesita, y la **visibilidad** (`PUBLIC` o `PRIVATE`) — esto último se fija acá y no cambia después. Nace en `DRAFT`, invisible para cualquier Lender todavía.
2. **El Deudor la termina de editar y, opcionalmente, la dirige a Lenders puntuales** — [`PATCH .../loan-requests/:id`](#getpatch-apiborrowersmeloan-requestsid) mientras sigue en `DRAFT`, y [`POST`/`DELETE .../targets`](#post-apiborrowersmeloan-requestsidtargets--delete-targetslendercompanyid) para armar una lista de `LenderCompany` invitadas puntualmente. **Ojo**: `targets` es independiente de `visibility` — sirve tanto para invitar a alguien puntual a una solicitud `PUBLIC` (que igual es visible para todos los demás) como para una `PRIVATE` (que solo ven los targeteados; una `PRIVATE` sin ningún target no la ve ningún Lender).
3. **El Deudor la publica** — [`POST .../loan-requests/:id/publish`](#post-apiborrowersmeloan-requestsidpublish--withdraw): `DRAFT → PUBLISHED`. Recién acá empieza a ser visible para Lenders.
4. **Los Lenders la descubren** — [`GET /api/marketplace/loan-requests`](#get-apimarketplaceloan-requests--get-apimarketplaceloan-requestsid) (listado) o `/:id` (detalle). Una `PUBLIC` aparece para **cualquier** Lender, pero con la dirección exacta y el dueño ocultos, salvo que ese Lender puntual esté en `targets` (ahí la ve completa). Una `PRIVATE` solo aparece — completa — para los Lenders que están en `targets`; para el resto, ni siquiera existe (`404`).
5. **Cada Lender interesado cotiza** — [`POST /api/marketplace/loan-requests/:id/quotes`](#post-apimarketplaceloan-requestsidquotes--delete-quotes): crea su propia `LoanQuote` (`SUBMITTED`) con tasa/plazo/estructura propuestos. Mientras siga `SUBMITTED` puede enviar una contraoferta (otro `POST`, queda en el historial) o retirarla con `DELETE`.
6. **El Deudor compara todas las ofertas** — [`GET .../loan-requests/:id/quotes`](#get-apiborrowersmeloan-requestsidquotes).
7. **El Deudor elige una** — [`POST .../quotes/:quoteId/select`](#post-apiborrowersmeloan-requestsidquotesquoteidselect). Esto dispara, en una sola transacción:
   - el resto de cotizaciones `SUBMITTED` de ese `LoanRequest` quedan `DECLINED`;
   - el `LoanRequest` pasa a `MATCHED`;
   - se crea un `Contract` nuevo en `DRAFT` (paso 1 del flujo de Contratos) con los términos pre-cargados desde la cotización ganadora;
   - se crea (o reactiva) el vínculo `LenderBorrower` entre el Deudor y la empresa del Lender ganador — **hoy es la única forma de crear ese vínculo**, porque el alta directa (`POST /api/lenders/me/borrowers`) está deshabilitada;
   - se le agrega automáticamente un cargo `MARKETPLACE_CONNECTION` al contrato;
   - se le avisa por correo al Lender que tiene un contrato nuevo esperando que lo termine de completar.
8. **De acá en adelante es un contrato normal**: el Lender sigue el flujo de [Contratos](#contratos-srcappapicontracts) desde el paso 2 en adelante (completar/editar términos, mandar a firma, esperar aceptación).

En cualquier punto entre el paso 3 y el 7, el Deudor puede arrepentirse y bajar toda la solicitud con [`POST .../withdraw`](#post-apiborrowersmeloan-requestsidpublish--withdraw), lo que además declina cualquier cotización pendiente.

### `POST /api/borrowers/me/loan-requests`

**¿Para qué sirve?** Es el punto de partida del flujo de arriba: el Deudor describe qué proyecto quiere financiar y cuánto necesita, para empezar a recibir cotizaciones de Lenders.

- **Auth**: Autenticado, rol `BORROWER` (nunca exige 2FA).
- **Request body**: `property` (mismo shape que `POST /api/contracts`, ver [arriba](#post-apicontracts)), `projectType` (`RENTAL`/`FIX_AND_FLIP`/`SLOW_FLIP`/`COMMERCIAL`/`NEW_CONSTRUCTION`), `purchasePrice`/`rehabAmount`/`totalLoanAmountRequested`, `requestedClosingDate`, `requestedTimelineNotes`?, `visibility` (`PUBLIC`/`PRIVATE` — se fija acá, no en `publish`).

  ```json
  {
    "property": {
      "addressLine1": "500 Lamar Blvd",
      "city": "Austin",
      "state": "TX",
      "postalCode": "78701",
      "propertyType": "SINGLE_FAMILY",
      "bedrooms": 3,
      "bathrooms": 2,
      "squareFootage": 1800,
      "estimatedMarketValue": 320000,
      "afterRepairValue": 350000
    },
    "projectType": "FIX_AND_FLIP",
    "purchasePrice": 250000,
    "rehabAmount": 40000,
    "totalLoanAmountRequested": 260000,
    "requestedClosingDate": "2026-11-15",
    "requestedTimelineNotes": "Looking to close within 30 days of an accepted offer.",
    "visibility": "PUBLIC"
  }
  ```

- **Con documentos (opcional, PB-002)**: mandar `multipart/form-data` con el mismo JSON (como texto) en el campo `data` y 1–10 archivos en `files` (PDF/JPEG/PNG/WEBP/HEIC, 10 MB c/u). Se cifran igual que en [Documentos](#documentos-srcappapicontractsiddocuments-srcappapiloan-requestsiddocuments-srcappapidocuments) y se guardan **en la misma transacción**: si un archivo es inválido, S3 falla o el alta no pasa sus validaciones, no se crea la loan request ni queda ningún archivo. Sin archivos, el JSON de siempre sigue funcionando igual.

  ```bash
  curl -X POST "$API/api/borrowers/me/loan-requests" -H "Authorization: Bearer $TOKEN" \
    -F 'data={"property":{...},"projectType":"FIX_AND_FLIP",...}' -F "files=@cocina.jpg" -F "files=@presupuesto.pdf"
  ```

- **Response `201`**: `LoanRequest` completo, `status: "DRAFT"`, `property.lenderCompanyId: null`, más `documents: DocumentMeta[]` (vacío si no se mandaron archivos).
- **Errores**: `400 VALIDATION_ERROR` · `400 INVALID_JSON`/`INVALID_FORM_DATA`/`FILE_TOO_LARGE`/`UNSUPPORTED_FILE_TYPE` (archivos) · `502 STORAGE_ERROR` · `401`/`403` · `404 BORROWER_NOT_FOUND`.

### `GET`/`PATCH /api/borrowers/me/loan-requests/:id`

**¿Para qué sirve?** Ver o corregir una solicitud propia mientras todavía está en borrador (paso 2 del flujo) — una vez publicada, ya no se puede editar (habría que retirarla y crear una nueva).

Propios. `PATCH` (incluye `property`) solo mientras `status=DRAFT`.

- **Auth**: Autenticado, rol `BORROWER`.
- **Request body (`PATCH`)**: cualquier subconjunto no vacío de los campos de la creación (`property` parcial incluida).

  ```json
  { "totalLoanAmountRequested": 270000, "requestedTimelineNotes": "Flexible on closing date, 30-45 days." }
  ```

- **Con documentos en el `PATCH` (opcional, PB-002)**: `multipart/form-data` con el JSON (como texto) en `data` y 1–10 archivos en `files` (PDF/JPEG/PNG/WEBP/HEIC, 10 MB c/u), cifrados igual que en [Documentos](#documentos-srcappapicontractsiddocuments-srcappapiloan-requestsiddocuments-srcappapidocuments). Con archivos, `data` es **opcional** (se puede mandar solo `files` para adjuntar sin cambiar nada más). Cambios y documentos se guardan **en la misma transacción**: si un archivo es inválido, S3 falla o el cambio no pasa sus reglas (solo `DRAFT` → `409 LOAN_REQUEST_NOT_EDITABLE`), no se guarda ni el cambio ni ningún archivo. La respuesta agrega `documents: DocumentMeta[]` (los recién subidos). Para una solicitud ya publicada, usar `POST /api/loan-requests/:id/documents`.

  ```bash
  curl -X PATCH "$API/api/borrowers/me/loan-requests/$ID" -H "Authorization: Bearer $TOKEN" -F "files=@bano.jpg"
  ```

- **Errores**: `400 VALIDATION_ERROR` (`PATCH`) · `400 INVALID_JSON`/`INVALID_FORM_DATA`/`FILE_TOO_LARGE`/`UNSUPPORTED_FILE_TYPE` (archivos) · `502 STORAGE_ERROR` · `401`/`403` · `404 NOT_FOUND` · `409 LOAN_REQUEST_NOT_EDITABLE` (`PATCH` fuera de `DRAFT`).

### `POST /api/borrowers/me/loan-requests/:id/publish` / `.../withdraw`

**¿Para qué sirve?** `publish` es lo que hace visible la solicitud para los Lenders (paso 3) — antes de esto, nadie más que el Deudor la ve. `withdraw` es bajarla de circulación (por ejemplo si ya no necesita el préstamo), declinando de paso cualquier cotización que hubiera recibido.

`publish`: `DRAFT → PUBLISHED`. `withdraw`: `PUBLISHED → WITHDRAWN`, declina (`DECLINED`) cualquier `LoanQuote` `SUBMITTED` recibida.

- **Auth**: Autenticado, rol `BORROWER`.
- **Errores**: `401`/`403` · `404 NOT_FOUND` · `409 LOAN_REQUEST_NOT_DRAFT` (`publish`) · `409 LOAN_REQUEST_NOT_PUBLISHED` (`withdraw`).

### `POST /api/borrowers/me/loan-requests/:id/targets` / `DELETE .../targets/:lenderCompanyId`

**¿Para qué sirve?** Invitar puntualmente a Lenders específicos a cotizar una solicitud — útil tanto para una solicitud `PRIVATE` (que si no, nadie la ve) como para "avisarle" a un Lender de confianza sobre una `PUBLIC` que igual es visible para todos.

`D-S2-22`. Elige (o quita) `LenderCompany` ya registradas a quienes pedirles cotización puntualmente — reemplaza al viejo `invitedLenderCompanyId` singular. Independiente de la visibilidad (`PUBLIC` también puede targetear).

- **Auth**: Autenticado, rol `BORROWER`.
- **Request body (`POST`)**: `{ "lenderCompanyId": string }`.

  ```json
  { "lenderCompanyId": "01a0c1e2-3b4d-7e5f-8a9b-0c1d2e3f4a5b" }
  ```

- **Errores**: `400 VALIDATION_ERROR` · `401`/`403` · `404 NOT_FOUND` (loan request ajeno, o `lenderCompanyId` inexistente) · `409 LOAN_REQUEST_NOT_TARGETABLE` · `409 ALREADY_TARGETED` · `409 SELF_LENDING_NOT_ALLOWED` (`D-P7-2`).

### `GET /api/marketplace/loan-requests` / `GET /api/marketplace/loan-requests/:id`

**¿Para qué sirve?** Es la vitrina del Lender: listar (o ver el detalle de) las solicitudes de préstamo disponibles para cotizar — las públicas de todo el mercado, más las privadas donde fue invitado puntualmente (paso 4 del flujo).

Para `LENDER`: `PUBLIC` visibles a todos + `PRIVATE` donde su `LenderCompany` está en `LoanRequestLenderTarget`. `PUBLIC` enmascara `borrowerProfileId` y la dirección exacta (`addressLine1`/`addressLine2`/`county`/`parcelNumber` vacíos) — regla 17 de [04 §4.7](plan/04-base-de-datos.md#reglas-de-negocio-nuevas-extiende-46); `PRIVATE` targeteado se ve completo (el Deudor ya eligió compartirlo con ese Lender puntual).

- **Auth**: Autenticado, rol `LENDER` (lectura, exenta de 2FA).
- **Errores**: `401`/`403`/`404 LENDER_NOT_FOUND` · `404 NOT_FOUND` (`:id` inexistente, no `PUBLISHED`, o `PRIVATE` sin target).

### `POST /api/marketplace/loan-requests/:id/quotes` / `DELETE .../quotes`

**¿Para qué sirve?** Es la "oferta" del Lender: proponer sus propias condiciones (tasa, plazo, estructura) para una solicitud que le interesa financiar (paso 5). `DELETE` retira esa oferta si se arrepiente antes de que el Deudor la elija.

`PB-026`. Crea la `LoanQuote` propia — una fila por `(loanRequestId, lenderCompanyId)`. Mientras siga `SUBMITTED`, otro `POST` es una contraoferta (no requiere que el Deudor haya negociado): actualiza la oferta vigente y las anteriores quedan en `rounds`. `DELETE` la retira (`status → WITHDRAWN`).

- **Auth**: Autenticado, rol `LENDER` + 2FA activo (escritura).
- **Request body (`POST`)**: `{ "lenderCompanyId"?: string, "structure": "INTEREST_ONLY"|"AMORTIZED"|"BALLOON", "principalAmount": number, "interestRate": number, "amortizationTermMonths": number, "estimatedClosingCostsAmount"?: number, "message"?: string, "expiresAt"?: string }`. `lenderCompanyId` obligatorio solo si el Lender tiene más de una `LenderCompany` (mismo patrón que `BE-045`).

  ```json
  {
    "lenderCompanyId": "01a0c1e2-3b4d-7e5f-8a9b-0c1d2e3f4a5b",
    "structure": "INTEREST_ONLY",
    "principalAmount": 255000,
    "interestRate": 10.5,
    "amortizationTermMonths": 12,
    "estimatedClosingCostsAmount": 5500,
    "message": "Can close in 3 weeks, no prepayment penalty.",
    "expiresAt": "2026-10-01T00:00:00.000Z"
  }
  ```

- **Response `201`**: `LoanQuote`.
- **Errores**: `400 VALIDATION_ERROR` · `400 LENDER_COMPANY_REQUIRED` · `401`/`403`/`403 TWO_FACTOR_REQUIRED` · `404 NOT_FOUND` (loan request no visible para este Lender) · `409 LOAN_REQUEST_ALREADY_MATCHED` · `409 SELF_LENDING_NOT_ALLOWED` (`D-P7-2`, rechazo temprano — la comprobación que cuenta es en `.../select`).

### `GET /api/borrowers/me/loan-requests/:id/quotes`

**¿Para qué sirve?** Para que el Deudor compare todas las ofertas que recibió sobre una solicitud (paso 6) antes de elegir una.

Todas las cotizaciones recibidas (cualquier `status`), para comparar.

- **Auth**: Autenticado, rol `BORROWER`.
- **Errores**: `401`/`403` · `404 NOT_FOUND`.

### `POST /api/borrowers/me/loan-requests/:id/quotes/:quoteId/negotiate`

**¿Para qué sirve?** El Deudor responde a una oferta con las condiciones que estaría dispuesto a aceptar. Abre la negociación: desde ahí ese Lender ve la dirección completa (la identidad del Deudor sigue oculta). El Lender contesta con `POST /api/marketplace/loan-requests/:id/quotes` (mismos términos para aceptarlas, u otros). La oferta vigente solo la cambia el Lender, y el contrato nace únicamente con `.../select`.

- **Auth**: Autenticado, rol `BORROWER`.
- **Request body**: `{ "principalAmount": number, "interestRate": number, "amortizationTermMonths": number, "message"?: string }`.
- **Response `201`**: `LoanQuote` (con `negotiationStartedAt`).
- **Errores**: `400 VALIDATION_ERROR` · `401`/`403` · `404 NOT_FOUND` · `409 LOAN_REQUEST_NOT_PUBLISHED` · `409 QUOTE_NOT_SUBMITTED`.

**Historial**: las cotizaciones de `GET .../borrowers/me/loan-requests/:id/quotes` y de `GET /api/marketplace/loan-requests[/:id]` traen `rounds[]` (`authorRole`, `principalAmount`, `interestRate`, `amortizationTermMonths`, `message`, `createdAt`). Si una oferta se cierra, ese Lender recibe `409 LOAN_QUOTE_CLOSED` al intentar ofertar otra vez, con cualquiera de sus empresas, y la dirección vuelve a ocultarse.

### `POST /api/borrowers/me/loan-requests/:id/quotes/:quoteId/select`

**¿Para qué sirve?** Es el paso decisivo del flujo (paso 7): el Deudor acepta la oferta de un Lender puntual y eso **crea el contrato automáticamente** — de acá en adelante el negocio sigue como un contrato normal, en el módulo de Contratos.

`PB-017`. El Deudor elige una cotización: en una sola transacción, declina el resto `SUBMITTED` de ese `LoanRequest`, backfillea `Property.lenderCompanyId` con la `LenderCompany` ganadora (`D-S2-25`), mueve `LoanRequest.status → MATCHED`, y crea `Contract(DRAFT, originationSource=MARKETPLACE, loanRequestId)` (mismo servicio que `BE-051`) con `ContractTerms` v1 pre-llenada desde la cotización — `structure`/`principalAmount`/`interestRate`/`amortizationTermMonths` vienen de la `LoanQuote`; `firstPaymentDate` se deriva como un mes después de `requestedClosingDate`, `maturityDate` a partir de ahí + `amortizationTermMonths`, mora `FLAT $50`/10 días de gracia por default — todo editable por el Lender después (`PATCH /api/contracts/:id`, mientras `ContractTerms` siga `DRAFT`). Inserta automáticamente `ContractFeeItem(MARKETPLACE_CONNECTION)` (1pt del `principalAmount`, mínimo $999, `D-S2-5`).

**`D-P5-3` (2026-09-13)**: en la misma transacción crea (o reactiva si estaba `REMOVED`) el `LenderBorrower(ACTIVE)` entre el Deudor y la `LenderCompany` ganadora — `invitedByUserId` queda en el usuario Lender que mandó esa cotización — y agrega al Deudor como `ContractBorrower(isPrimary: true)` del `Contract` recién creado. Es la única forma de crear un `LenderBorrower` nuevo con `POST /api/lenders/me/borrowers` deshabilitado (`D-P5-1`). Después de crear el contrato, envía al Lender el correo `loan-quote-selected` avisándole que tiene un contrato en `DRAFT` listo para revisar/completar.

- **Auth**: Autenticado, rol `BORROWER`.
- **Response `201`**: `{ "success": true, "data": { "contractId": "..." } }`.
- **Errores**: `401`/`403` · `404 NOT_FOUND` · `409 LOAN_REQUEST_NOT_PUBLISHED` · `409 QUOTE_CHANGED` (body opcional `{ "offerRoundId" }`: la última ronda `LENDER` que el Deudor tenía en pantalla ya no es la vigente) · `409 QUOTE_NOT_SUBMITTED` (ya `SELECTED`/`DECLINED`/`WITHDRAWN`/`EXPIRED`, o perdió la carrera contra otra selección) · `409 SELF_LENDING_NOT_ALLOWED` (`D-P7-2`).

---

## Mensajería (`src/app/api/lenders/me/messages`, `src/app/api/borrowers/me/messages`)

`PB-027`..`PB-030` ([Fase 17](plan/fases/fase-17-messaging.md), 2026-09-28). Chat directo Lender ↔ Borrower, habilitado solo si hay una `LoanQuote` `SUBMITTED` en negociación o un `Contract` fuera de `DRAFT` entre ambos (`messaging.service.ts#canMessage` — único lugar que decide la regla; puede cambiar sin tocar los endpoints). Una vez habilitado, no se vuelve a apagar por cambio de estado del contrato — leer el historial nunca depende de esta regla, solo mandar mensajes nuevos. Sin `Conversation` propia: el "hilo" es todo `Message` de un mismo `(lenderCompanyId, borrowerProfileId)`. Ningún endpoint exige 2FA (no es una escritura de negocio en el sentido de `D-P3-1`).

### `POST /api/lenders/me/messages` / `POST /api/borrowers/me/messages`

**¿Para qué sirve?** Mandar un mensaje a la contraparte de una negociación u préstamo activo.

- **Auth**: Autenticado, rol `LENDER` o `BORROWER` según la ruta.
- **Request body (Lender)**: `{ "borrowerProfileId": "...", "lenderCompanyId": "...", "body": "..." }` — `lenderCompanyId` opcional (auto-resuelve si tiene una sola empresa, obligatorio si tiene más de una).
- **Request body (Borrower)**: `{ "lenderCompanyId": "...", "body": "..." }`.
- **Response `201`**: `data` = el `Message` creado.
- **Errores**: `400 VALIDATION_ERROR` (body vacío o >4000 caracteres) · `400 LENDER_COMPANY_REQUIRED` · `403 MESSAGING_NOT_ALLOWED` (no hay oferta en negociación ni préstamo) · `404 NOT_FOUND`/`LENDER_NOT_FOUND`/`BORROWER_NOT_FOUND`.

### `GET /api/lenders/me/messages/threads` / `GET /api/borrowers/me/messages/threads`

**¿Para qué sirve?** La bandeja de entrada: con quién hay al menos un mensaje, para armar la lista de conversaciones.

- **Auth**: Autenticado, rol `LENDER` o `BORROWER` según la ruta.
- **Response `200`**: `data` = array de `{ borrowerProfile | lenderCompany, lastMessage, unreadCount }`, ordenado por el mensaje más reciente primero. Solo contrapartes con al menos un mensaje enviado o recibido (no lista relaciones elegibles todavía sin mensajes).

### `GET /api/lenders/me/messages/threads/:borrowerProfileId` / `GET /api/borrowers/me/messages/threads/:lenderCompanyId`

**¿Para qué sirve?** El historial completo con una contraparte puntual.

- **Auth**: Autenticado, rol correspondiente.
- **Query params**: `page`, `pageSize`; el lado Lender además acepta `lenderCompanyId` (obligatorio si tiene más de una empresa).
- **Response `200`**: `data` = [resultado paginado](#convenciones) de `Message`, orden cronológico ascendente.
- **Errores**: `400 LENDER_COMPANY_REQUIRED` · `404 THREAD_NOT_FOUND` (nunca hubo mensajes con esa contraparte — se puede leer el historial aunque la elegibilidad para escribir ya no se cumpla, D4).

### `POST /api/lenders/me/messages/threads/:borrowerProfileId/read` / `POST /api/borrowers/me/messages/threads/:lenderCompanyId/read`

**¿Para qué sirve?** Marcar como leídos los mensajes recibidos de esa contraparte (baja el `unreadCount` de `GET .../threads`).

- **Auth**: Autenticado, rol correspondiente.
- **Response `200`**: `{ "success": true, "data": { "success": true } }`.

---

## Ratings Lender ↔ Borrower (`src/app/api/contracts/[id]/reviews`, `src/app/api/{lenders,borrowers}/:id/rating`, `src/app/api/me/reviews/pending`)

`PB-031`..`PB-034` ([Fase 18](plan/fases/fase-18-ratings-lender-borrower.md), 2026-09-29). Cada parte de un `Contract` en `ACTIVE`/`DELINQUENT`/`PAID_OFF` califica a la contraparte con 1–5 estrellas y un comentario opcional (máx. 1000). Una reseña por contrato + deudor + sentido; no se edita ni se borra. Promedios siempre derivados (`AVG`), nunca guardados. Ningún endpoint exige 2FA.

### `POST /api/contracts/:id/reviews`

**¿Para qué sirve?** Que el Lender (dueño de la `LenderCompany` del contrato) o un Borrower activo del contrato califique a la contraparte. El sentido (`LENDER_TO_BORROWER` / `BORROWER_TO_LENDER`) se infiere del lado del usuario **en ese contrato**, no de `User.role`.

- **Auth**: Autenticado, rol `LENDER` o `BORROWER`.
- **Body**: `{ "rating": 1-5 (entero), "comment"?: string (≤1000, se recorta; vacío → null), "borrowerProfileId"?: uuid }` — `borrowerProfileId` es **obligatorio solo si califica el Lender** (a qué co-deudor); el Borrower no lo manda, el calificado es la `LenderCompany` del contrato.
- **Response `201`**: la `Review` creada (`id`, `contractId`, `lenderCompanyId`, `borrowerProfileId`, `direction`, `reviewerUserId`, `rating`, `comment`, `createdAt`).
- **Errores**: `400 VALIDATION_ERROR` · `400 BORROWER_PROFILE_REQUIRED` · `401` · `403 REVIEW_NOT_ALLOWED` (contrato en `DRAFT`/`PENDING_ACCEPTANCE`/`CANCELLED`) · `404 NOT_FOUND` (no es parte del contrato, co-deudor removido o `borrowerProfileId` ajeno) · `409 REVIEW_ALREADY_EXISTS` · `409 SELF_REVIEW_NOT_ALLOWED`.

### `GET /api/contracts/:id/reviews`

**¿Para qué sirve?** Ver las reseñas del contrato (las dos direcciones) y si el usuario actual todavía puede calificar.

- **Auth**: Autenticado, `LENDER`/`BORROWER` del contrato o `ADMIN`.
- **Response `200`**: `{ "reviews": [{ id, rating, comment, createdAt, direction, borrowerProfileId }], "canReview": boolean, "pendingBorrowerProfileIds": [uuid] }` — `pendingBorrowerProfileIds` lista a quién le falta calificar (varios si el Lender tiene co-deudores). Admin: siempre `canReview=false`.
- **Errores**: `401` · `404 NOT_FOUND`.

### `GET /api/lenders/:lenderCompanyId/rating` / `GET /api/borrowers/:borrowerProfileId/rating`

**¿Para qué sirve?** Promedio, conteo, distribución 1–5 y reseñas paginadas (`?page`, `?pageSize`) de una `LenderCompany` o un Borrower.
- **Auth**: Autenticado, `LENDER`/`BORROWER`/`ADMIN`.
- **Response `200`**: `{ "average": number|null, "count": n, "distribution": {"1":n,…,"5":n}, "reviews": { items: [{ id, rating, comment, createdAt }], page, pageSize, total, totalPages } | null }`. No se expone quién reseñó.
- **Visibilidad (`R5`)**: los comentarios de una `LenderCompany` son visibles para cualquier autenticado. Del Borrower: promedio y conteo los ve cualquier Lender, Admin y él mismo; **`reviews` solo** el propio Borrower, Admin y un Lender con contrato con él (para el resto viaja `null`). Otro Borrower recibe `404`.
- **Errores**: `401` · `404 NOT_FOUND`.

### `GET /api/me/reviews/pending`

**¿Para qué sirve?** Contratos elegibles donde el usuario todavía no calificó a la contraparte (ambos lados en una lista; tope 100 por lado).

- **Auth**: Autenticado, `LENDER` o `BORROWER`.
- **Response `200`**: `[{ contractId, contractNumber, direction, lenderCompanyId, borrowerProfileId, counterpartName }]`.

---

## Notificaciones (`src/app/api/notifications`)

`PB-035`..`PB-039` ([Fase 19](plan/fases/fase-19-notificaciones.md), 2026-09-29). Notificaciones in-app del usuario autenticado. Se crean solas desde los servicios (`src/lib/notify.ts`, nunca falla la operación de negocio) — no hay endpoint para crearlas. Un usuario con rol dual recibe las de ambos lados en una sola lista. Ningún endpoint exige rol ni 2FA; todos filtran por el usuario de la sesión. **ADMIN** puede llamarlos igual que cualquier rol (`AB-15`), pero hoy el sistema no le genera ninguna notificación automática (la cola de verificaciones pendientes se ve en `GET /api/admin/overview` y `GET /api/admin/verifications`): su lista llega siempre vacía.

| `type` | Para | Cuándo | `relatedEntityType` / `relatedEntityId` |
|---|---|---|---|
| `LOAN_QUOTE_REQUESTED` | Lender (dueño de la empresa) | El Borrower publica la solicitud (o agrega al lender como target ya publicada) — solo los targets, no todo el marketplace | `LoanRequest` |
| `LOAN_QUOTE_RECEIVED` | Borrower | Un Lender envía/actualiza su oferta | `LoanQuote` |
| `LOAN_QUOTE_NEGOTIATION` | Lender | El Borrower responde con las condiciones que aceptaría | `LoanRequest` |
| `LOAN_QUOTE_SELECTED` | Lender | El Borrower selecciona su oferta (contrato en `DRAFT`) | `Contract` |
| `CONTRACT_TERMS_SUBMITTED` | Borrower (cada co-deudor activo) | El Lender envía los términos | `Contract` |
| `CONTRACT_TERMS_ACCEPTED` | Lender | Un Borrower acepta y el contrato **aún no se activa** (el body indica cuántos faltan). Si esa aceptación completa el quórum, el Lender recibe solo `CONTRACT_ACTIVATED` | `Contract` |
| `CONTRACT_TERMS_REJECTED` | Lender | Un Borrower rechaza (body incluye su comentario) | `Contract` |
| `CONTRACT_ACTIVATED` | Lender y Borrower(es) | Se completa el quórum en la primera activación | `Contract` |
| `ADMIN_ALERT` | Lender | Un Admin le envía una alerta con [`POST /api/admin/lenders/:id/alerts`](#post-apiadminlendersidalerts) (`title`/`body` libres) | — |
| `MESSAGE_RECEIVED` | La contraparte | Mensaje nuevo. **Coalescida por hilo**: mientras haya una sin leer del mismo hilo se actualiza (`body` = último mensaje) en vez de crear otra; `POST .../messages/threads/:id/read` la marca leída | `MessageThread` (id = `LenderCompany` si la recibe el Borrower, `BorrowerProfile` si la recibe el Lender) |

### `GET /api/notifications`

**¿Para qué sirve?** Lista de notificaciones propias, más nuevas primero.

- **Query**: `page`, `pageSize` (máx. 100), `isRead=true|false`, `type=<tipo>`.
- **Response `200`**: `data` = `{ items: Notification[], page, pageSize, total, totalPages }`; cada item: `id`, `type`, `title`, `body`, `relatedEntityType`, `relatedEntityId`, `isRead`, `readAt`, `createdAt`.
- **Errores**: `400 VALIDATION_ERROR` · `401`.

### `GET /api/notifications/unread-count`

**¿Para qué sirve?** Badge de la campana (el front hace polling sobre este endpoint).

- **Response `200`**: `data` = `{ "unread": number }`. **Errores**: `401`.

### `POST /api/notifications/:id/read`

**¿Para qué sirve?** Marcar una notificación propia como leída. Idempotente.

- **Response `200`**: `data` = la `Notification`. **Errores**: `400 VALIDATION_ERROR` (id no-uuid) · `401` · `404 NOT_FOUND` (no existe o es de otro usuario).

### `POST /api/notifications/read-all`

**¿Para qué sirve?** Marcar todas las propias sin leer.

- **Response `200`**: `data` = `{ "updated": number }`. **Errores**: `401`.

---

## Documentos (`src/app/api/contracts/[id]/documents`, `src/app/api/loan-requests/[id]/documents`, `src/app/api/documents`)

Documentos (PDF) e imágenes (JPEG, PNG, WEBP, HEIC) colgados de un **contrato** o de una **loan request**. Cada archivo se cifra en el backend con AES-256-GCM y una clave propia (envuelta con `DOCUMENTS_MASTER_KEY`) **antes** de subirse a S3; S3 nunca tiene el contenido en claro. Por eso no hay URLs firmadas: el archivo se ve siempre a través de `GET /api/documents/:id/content`, que lo descifra.

- **Quién sube**: `LENDER` y `BORROWER` con acceso al padre (escritura de `LENDER` exige 2FA, `D-P3-1`).
- **Quién ve**: los mismos, más `ADMIN`.
- **Quién borra**: **solo quien lo subió** (`403 FORBIDDEN` para el resto con acceso; `404` para quien no tiene acceso).
- **Acceso a una loan request**: el Borrower dueño y un Lender a quien va dirigida (`PUBLISHED` + target de su empresa) o cuyo contrato nació de ella ven y suben; un Lender que solo la ve por ser `PUBLIC` en el marketplace **solo ve** (subir → `403 FORBIDDEN`); `ADMIN` ve todo. Acceso a un contrato: el mismo de `GET /api/contracts/:id`.
- **De contrato a loan request**: `GET /api/contracts/:id` incluye `loanRequestId` y `loanRequest: { id, status, projectType, totalLoanAmountRequested, requestedClosingDate, createdAt } | null` (null si el contrato fue directo). Las fotos/documentos de esa loan request se listan con `GET /api/loan-requests/:loanRequestId/documents`.

- **Al crear o editar**: `POST`/`PATCH` de `/api/contracts` y de `/api/borrowers/me/loan-requests` también aceptan archivos en la misma llamada (multipart, campo `data` + `files`; en el `PATCH` `data` es opcional), con el mismo cifrado y todo o nada junto con el alta o el cambio — ver cada endpoint.

Forma de `DocumentMeta`: `{ id, contractId|null, loanRequestId|null, originalFileName, mimeType, sizeBytes, uploadedByUserId, createdAt }`.

### `POST /api/contracts/:id/documents` · `POST /api/loan-requests/:id/documents`

**¿Para qué sirve?** Subir uno o varios archivos de una vez.

- **Body**: `multipart/form-data`, campo `files` repetido (1–10 archivos, máx. 10 MB cada uno).
- **Todo o nada**: si un archivo es inválido o falla la subida de uno, no queda guardado ninguno.
- El tipo se detecta por el contenido del archivo (no por la extensión ni el `Content-Type` del cliente).
- **Response `201`**: `DocumentMeta[]`.
- **Errores**: `400 INVALID_FORM_DATA` / `VALIDATION_ERROR` (0 o más de 10 archivos) / `FILE_TOO_LARGE` / `UNSUPPORTED_FILE_TYPE` · `401`/`403` · `404 NOT_FOUND` · `502 STORAGE_ERROR` (S3 falló).

```bash
curl -X POST "$API/api/contracts/$CONTRACT_ID/documents" -H "Authorization: Bearer $TOKEN" \
  -F "files=@nota.pdf" -F "files=@fachada.jpg"
```

### `GET /api/contracts/:id/documents` · `GET /api/loan-requests/:id/documents`

**¿Para qué sirve?** Listar los documentos del padre (solo metadatos, más nuevos primero).

- **Response `200`**: `DocumentMeta[]`.
- **Errores**: `401`/`403` · `404 NOT_FOUND`.

### `GET /api/documents/:id/content`

**¿Para qué sirve?** Ver o descargar el archivo, ya descifrado.

- **Response `200`**: el archivo binario con su `Content-Type` real, `Content-Disposition: inline` (o `attachment` con `?download=1`) y `Cache-Control: private, no-store`. No es JSON.
- **Errores**: `401`/`403` · `404 NOT_FOUND` (también si la fila existe pero el objeto ya no está en S3) · `500 DOCUMENT_CORRUPTED` (el objeto en S3 fue alterado o no corresponde a la clave) · `502 STORAGE_ERROR` (S3 no disponible).

### `DELETE /api/documents/:id`

**¿Para qué sirve?** Eliminar un documento definitivamente: borra el objeto de S3 y la fila (queda `DOCUMENT_DELETED` en AuditLog).

- **Auth**: solo quien lo subió.
- **Response `200`**: `{ "deleted": true }`.
- **Errores**: `401` · `403 FORBIDDEN` (no lo subiste vos) · `404 NOT_FOUND` · `502 STORAGE_ERROR` (S3 no disponible — la fila no se borra, se puede reintentar).

---

## Catálogo de códigos de error

`code` es estable entre versiones; `message` es texto en **inglés** (convención fijada 2026-09-08 — toda respuesta de la API, éxito o error, va en inglés; el resto del código/documentación sigue en español) pensado para mostrarse tal cual, no para parsearse.

| `code` | HTTP | Cuándo |
|---|---|---|
| `INVALID_JSON` | 400 | El body no es JSON válido |
| `AFFILIATE_NOT_FOUND` | 404 | Afiliado o comisión inexistente ([Afiliados](#afiliados-srcappapiaffiliates-srcappapiadminaffiliates)) |
| `AFFILIATE_ALREADY_ACTIVE` | 409 | `apply` estando `APPROVED` o `PENDING` |
| `AFFILIATE_SUSPENDED` | 409 | `apply` estando `SUSPENDED` |
| `AFFILIATE_NOT_ACTIVE` | 409 | `DELETE /api/affiliates/me` sin estar `APPROVED` |
| `AFFILIATE_INVALID_STATE` | 409 | Transición no permitida; comisión manual a un afiliado nunca aprobado |
| `AFFILIATE_COMMISSION_NOT_PENDING` | 409 | `mark-paid` / `void` / `PATCH` sobre una comisión ya `PAID` o `VOID` |
| `AFFILIATE_COMMISSION_NOT_PAYABLE_YET` | 409 | `mark-paid` con `payableAt` futuro y sin `force` |
| `SUBSCRIPTION_REQUIRED` | 403 | El Borrower no tiene trial ni periodo pagado vigente y quiso iniciar un préstamo nuevo (ver [Suscripciones](#suscripciones-srcappapisubscription-srcappapiadminsubscriptions)) |
| `SUBSCRIPTION_NOT_FOUND` | 404 | Suscripción inexistente, o el usuario no tiene `BorrowerProfile` |
| `SUBSCRIPTION_ALREADY_CANCELLED` | 409 | Cancelar una suscripción ya cancelada |
| `SIMULATED_BILLING_DISABLED` | 403 | `POST /api/subscription/me/pay` en producción sin `ALLOW_SIMULATED_BILLING=true` |
| `BILLING_NOT_SIMULATED` | 409 | `POST /api/subscription/me/pay` con `BILLING_MODE≠simulated` |
| `VALIDATION_ERROR` | 400 | El body no cumple el schema Zod del endpoint (primer error de validación) |
| `LENDER_COMPANY_REQUIRED` | 400 | `POST /api/marketplace/loan-requests/:id/quotes`, `POST /api/lenders/me/messages` y `GET /api/lenders/me/messages/threads/:borrowerProfileId` (Fase 17), y (mientras estuvo activo) `POST /api/lenders/me/borrowers` (`D-P5-1`, deshabilitado) — el Lender tiene más de una `LenderCompany` y no mandó `lenderCompanyId` |
| `INVALID_TOKEN` | 400 o 401 | Refresh token / pending token / access token / token de reset: inválido, manipulado o expirado. `password/reset` usa 400 (es un dato del body); el resto usa 401 |
| `UNAUTHENTICATED` | 401 | Falta el header `Authorization: Bearer` en un endpoint que lo exige |
| `INVALID_CREDENTIALS` | 401 | Login: correo inexistente o contraseña incorrecta (mismo código para ambos). También: 2FA con sesión de verificación inválida, o `disable`/`recovery-codes` con password/código incorrectos |
| `INVALID_2FA_CODE` | 401 | Código TOTP y recovery code, ambos inválidos, en `/login/2fa` o `/2fa/verify` |
| `ACCOUNT_INACTIVE` | 403 | Login con contraseña correcta pero `User.isActive=false`. También: un ADMIN/LENDER con `isActive=false` intenta una escritura de negocio con un access token todavía vigente (`withRole` lo revisa en vivo, `BE-036`) |
| `FORBIDDEN` | 403 | Sesión válida pero el rol no tiene permiso para el endpoint (p.ej. un BORROWER llamando a `/2fa/setup`, un LENDER llamando a `/admin/users/:id/activate`, o un LENDER llamando a `POST /api/transactions/:id/reverse`, ADMIN-only); también `requireContractAccess` para un rol sin modelo de acceso a contratos (ni LENDER/BORROWER/ADMIN — p.ej. BOOKKEEPER) |
| `TWO_FACTOR_REQUIRED` | 403 | ADMIN/LENDER sin 2FA activo intenta una escritura de negocio (`D-P3-1`) — hoy: `POST`/`PATCH`/`DELETE /api/users`, `POST /api/admin/users/:id/activate\|deactivate`, `POST /api/admin/lenders/:id/companies`, `PATCH`/`DELETE /api/admin/lenders/:id/companies/:companyId`, `DELETE /api/admin/lenders/:id`, `POST /api/lenders/me/companies`, `PATCH`/`DELETE /api/lenders/me/companies/:companyId` (`D-P4-9`), `DELETE /api/lenders/me/borrowers/:id` (`POST`/`PATCH` de ese mismo módulo deshabilitados, `D-P5-1`), todo endpoint de escritura de `LENDER` bajo `/api/contracts/**` (crear/editar/borrar/cancelar contrato, borrowers, terms, fees — nunca `accept`/`reject`, esos son `BORROWER`), `PATCH /api/contracts/:id` también para `ADMIN` (Fase 7), `POST /api/contracts/:id/payments/manual`, `POST /api/transactions/:id/reverse`, y `POST`/`DELETE /api/marketplace/loan-requests/:id/quotes` (Fase 13). No aplica a lecturas, autoservicio sin rol específico, ni a `/api/auth/2fa/*`. Puede desactivarse temporalmente con `REQUIRE_TWO_FACTOR=false` (`D-P4-4`, ver [Variables de entorno](#variables-de-entorno)) |
| `PASSWORD_CHANGE_REQUIRED` | 403 | `PATCH /api/borrowers/me` con `mustChangePassword=true` (`D-P4-2`) — el Deudor todavía no cambió la contraseña temporal que se le generó al crearlo |
| `MESSAGING_NOT_ALLOWED` | 403 | `POST /api/lenders/me/messages` o `POST /api/borrowers/me/messages` (Fase 17) — no hay ninguna `LoanQuote` `SUBMITTED` en negociación ni ningún `Contract` fuera de `DRAFT` entre esa `LenderCompany` y ese `BorrowerProfile` |
| `REVIEW_NOT_ALLOWED` | 403 | `POST /api/contracts/:id/reviews` (Fase 18) — el contrato está en `DRAFT`, `PENDING_ACCEPTANCE` o `CANCELLED` (solo `ACTIVE`/`DELINQUENT`/`PAID_OFF` se pueden calificar) |
| `BORROWER_PROFILE_REQUIRED` | 400 | `POST /api/contracts/:id/reviews` (Fase 18) — el Lender no indicó a qué co-deudor califica |
| `REVIEW_ALREADY_EXISTS` | 409 | `POST /api/contracts/:id/reviews` (Fase 18) — ya calificó a esa contraparte en ese contrato |
| `SELF_REVIEW_NOT_ALLOWED` | 409 | `POST /api/contracts/:id/reviews` (Fase 18) — el usuario es ambas partes del mismo contrato |
| `USER_NOT_FOUND` | 404 | `:id` no corresponde a ningún usuario (o está borrado lógicamente) |
| `NOT_FOUND` | 404 | `requireContractAccess` (`BE-038`, usado por todo el módulo de Contratos y Pagos): el contrato no existe, o existe pero no pertenece a la sesión (`ADMIN` nunca cae acá, Fase 7). También (mientras estuvo activo) `POST /api/lenders/me/borrowers` con un `lenderCompanyId` que no es del Lender (`D-P5-1`, deshabilitado), `POST /api/contracts` con un `insuranceCompanyId`/`borrowerProfileId` ajeno, `POST /api/contracts/:id/borrowers` con un deudor no vinculado, `.../terms/:termsId*` con un `termsId` que no es de ese contrato, `.../fees/:feeId` con un fee que no es de esa versión, `GET /api/transactions/:id` o `POST .../reverse` con un `:id` que no corresponde a ninguna `Transaction`. También en el módulo de marketplace (Fase 13): un `LoanRequest` ajeno o inexistente, un `lenderCompanyId` inexistente en `.../targets`, un `LoanRequest` `PRIVATE` que el Lender no puede ver (sin `target`/no `PUBLISHED`), una `LoanQuote` que no es de ese `LoanRequest`. Mismo código para "no existe" y "existe pero no es tuyo" a propósito (anti-enumeración, §7.5); los casos de tenant mismatch además quedan auditados (`AuditLog.action=ACCESS_DENIED`, `BE-039`) |
| `LENDER_NOT_FOUND` | 404 | `:id` de `/api/admin/lenders*` no corresponde a ningún `LenderProfile` ni `User.id` de un Lender (o está borrado lógicamente, `D-P4-7`); o el `User` autenticado en `/api/lenders/me*` no tiene `LenderProfile` |
| `LENDER_COMPANY_NOT_FOUND` | 404 | `:companyId` de `PATCH`/`DELETE /api/admin/lenders/:id/companies/:companyId` no es una `LenderCompany` de ese `:id` (o está borrada lógicamente); mismo código en `PATCH`/`DELETE /api/lenders/me/companies/:companyId` (`D-P4-9`) si `:companyId` no es del Lender de la sesión |
| `BORROWER_NOT_FOUND` | 404 | El `User` autenticado en `/api/borrowers/me*` no tiene `BorrowerProfile` |
| `VERIFICATION_NOT_FOUND` | 404 | `POST /api/admin/verifications/:id/approve\|reject` — `:id` no corresponde a ninguna `VerificationRequest` (`AD-003`) |
| `THREAD_NOT_FOUND` | 404 | `GET /api/lenders/me/messages/threads/:borrowerProfileId` o `GET /api/borrowers/me/messages/threads/:lenderCompanyId` (Fase 17) — nunca hubo ningún `Message` con esa contraparte |
| `EMAIL_TAKEN` | 409 | `POST`/`PATCH /api/users`, y (mientras estuvo activo) `POST /api/lenders/me/borrowers` (`D-P5-1`, deshabilitado) con un correo que ya existe |
| `EIN_TAKEN` | 409 | `POST /api/admin/lenders/:id/companies`, `POST /api/lenders/me/companies`, `POST /api/borrowers/me/become-lender` (`D-P7-1`), o `PATCH /api/admin\|lenders/.../companies/:companyId` (incluido `D-P4-9`) con un `ein` que ya usa otra `LenderCompany` |
| `LENDER_PROFILE_ALREADY_EXISTS` | 409 | `POST /api/borrowers/me/become-lender` (`D-P7-1`) — el usuario ya tiene un `LenderProfile` |
| `BORROWER_PROFILE_ALREADY_EXISTS` | 409 | `POST /api/lenders/me/become-borrower` (`D-P7-1`) — el usuario ya tiene un `BorrowerProfile` |
| `SELF_LENDING_NOT_ALLOWED` | 409 | `POST /api/contracts`, `POST /api/contracts/:id/borrowers`, `POST /api/marketplace/loan-requests/:id/quotes`, `.../quotes/:quoteId/select`, o `POST /api/borrowers/me/loan-requests/:id/targets` (`D-P7-2`) — el dueño de la `LenderCompany` y el del `BorrowerProfile` son el mismo usuario |
| `PROPERTY_SELF_ENCUMBERED` | 409 | `POST /api/contracts` (`D-P7-3`) — la propiedad ya está financiada por ese mismo usuario actuando como Deudor (mismo `Contract` no `PAID_OFF`/`CANCELLED`, misma dirección normalizada) |
| `LENDER_HAS_ACTIVE_CONTRACTS` | 409 | `DELETE /api/admin/lenders/:id` (alguna de sus `LenderCompany` tiene un `Contract` `ACTIVE`/`DELINQUENT`) o `DELETE .../companies/:companyId` (esa empresa puntual lo tiene) — Admin o autoservicio (`D-P4-9`) |
| `NO_LENDER_COMPANY` | 409 | `POST /api/marketplace/loan-requests/:id/quotes`, y (mientras estuvo activo) `POST /api/lenders/me/borrowers` (`D-P5-1`, deshabilitado) — el Lender todavía no tiene ninguna `LenderCompany` |
| `BORROWER_HAS_ACTIVE_CONTRACTS` | 409 | `DELETE /api/lenders/me/borrowers/:id` — el deudor tiene un `Contract` `ACTIVE`/`DELINQUENT` con alguna de las empresas de las que se lo está desvinculando |
| `VERIFICATION_PENDING` | 409 | `POST /api/lenders/me/companies/:companyId/verification` o `POST /api/borrowers/me/verification` — ya hay una `VerificationRequest` `PENDING` para ese sujeto (`AD-003`) |
| `VERIFICATION_ALREADY_APPROVED` | 409 | Igual que arriba, pero ya está `APPROVED` — no tiene sentido reenviar |
| `VERIFICATION_NOT_PENDING` | 409 | `POST /api/admin/verifications/:id/approve\|reject` sobre una solicitud que ya no está `PENDING` (ya revisada, incluida la carrera de dos Admins a la vez) |
| `TWO_FACTOR_ALREADY_ENABLED` | 409 | `/2fa/setup` o `/2fa/verify` cuando el usuario ya tiene 2FA activo |
| `TWO_FACTOR_NOT_ENABLED` | 409 | `/2fa/disable` o `/2fa/recovery-codes` cuando el usuario no tiene 2FA activo |
| `TWO_FACTOR_SETUP_REQUIRED` | 409 | `/2fa/verify` sin haber llamado antes a `/2fa/setup` |
| `CONTRACT_NOT_DELETABLE` | 409 | `DELETE /api/contracts/:id` con `status` distinto de `DRAFT` |
| `INVALID_FORM_DATA` | 400 | `POST .../documents` cuyo body no es `multipart/form-data`, o `POST /api/contracts`/`POST /api/borrowers/me/loan-requests` en multipart sin el campo `data` (en los `PATCH` es opcional) |
| `FILE_TOO_LARGE` | 400 | `POST .../documents` con un archivo vacío o de más de 10 MB |
| `UNSUPPORTED_FILE_TYPE` | 400 | `POST .../documents` con un archivo que no es PDF/JPEG/PNG/WEBP/HEIC (detectado por contenido) |
| `STORAGE_ERROR` | 502 | Cualquier falla de S3 al subir, ver o borrar un documento (credenciales, permisos, red, bucket). Mensaje **siempre genérico** (`Document storage is temporarily unavailable, please try again later`): el error real de AWS (que puede traer ARNs o nombres IAM) queda solo en el log del servidor (`S3 operation failed`, con `operation`/`key`/`errorName`), nunca en la respuesta. Al subir, no queda guardado ningún archivo del lote ni el alta/cambio asociado |
| `DOCUMENT_CORRUPTED` | 500 | `GET /api/documents/:id/content`: el objeto en S3 no se pudo descifrar (alterado o clave incorrecta) |
| `CONTRACT_HAS_TRANSACTIONS` | 409 | `DELETE /api/contracts/:id` — el contrato (aunque `DRAFT`) ya tiene alguna `Transaction` |
| `CONTRACT_NOT_CANCELLABLE` | 409 | `POST /api/contracts/:id/cancel` con `status` fuera de `PENDING_ACCEPTANCE`/`ACTIVE`/`DELINQUENT` |
| `ALREADY_ASSOCIATED` | 409 | `POST /api/contracts/:id/borrowers` — ese `borrowerProfileId` ya está asociado (activo) a ese contrato |
| `NO_CURRENT_TERMS` | 409 | `PATCH /api/contracts/:id` o `POST .../terms` sobre un contrato sin `currentTermsId` (no debería ocurrir en la práctica — `POST /api/contracts` siempre deja uno) |
| `TERMS_NOT_EDITABLE` | 409 | `PATCH /api/contracts/:id` (campo `terms`) o `POST`/`DELETE .../fees*` cuando la `ContractTerms` vigente no está `DRAFT` |
| `TERMS_STILL_DRAFT` | 409 | `POST /api/contracts/:id/terms` cuando la vigente todavía está `DRAFT` — usar `PATCH /api/contracts/:id` en su lugar |
| `TERMS_NOT_DRAFT` | 409 | `POST .../terms/:termsId/submit` sobre una versión que no está `DRAFT` |
| `TERMS_NOT_PENDING` | 409 | `POST .../terms/:termsId/accept\|reject` sobre una versión que no está `PENDING_ACCEPTANCE` |
| `ALREADY_DECIDED` | 409 | `POST .../terms/:termsId/accept\|reject` — ese `BorrowerProfile` ya registró una decisión (`ContractTermsAcceptance`) sobre esa versión |
| `NO_BORROWERS` | 409 | `POST .../terms/:termsId/submit` — el contrato no tiene ningún `ContractBorrower` activo a quién notificar |
| `SCHEDULE_ALREADY_GENERATED` | 409 | Intento de generar el calendario (`generateAmortizationSchedule`) dos veces para la misma `ContractTerms` |
| `RESERVED_FEE_CODE` | 400 | `POST .../fees` con `code=MARKETPLACE_CONNECTION` — reservada para inserción automática (Fase 13) |
| `CONTRACT_NOT_ACTIVE` | 409 | `POST /api/contracts/:id/payments/manual` — el contrato no está `ACTIVE`/`DELINQUENT` (no tiene calendario sobre el cual aplicar un pago) |
| `AMOUNT_EXCEEDS_BALANCE` | 400 | `POST /api/contracts/:id/payments/manual` — el monto pagado supera el saldo total pendiente del contrato; no se crea ninguna `Transaction` |
| `TRANSACTION_NOT_REVERSIBLE` | 409 | `POST /api/transactions/:id/reverse` sobre una `Transaction` que no está `SUCCEEDED` (ya `RETURNED`, o nunca llegó a serlo) |
| `LOAN_REQUEST_NOT_EDITABLE` | 409 | `PATCH /api/borrowers/me/loan-requests/:id` con `status` distinto de `DRAFT` |
| `LOAN_REQUEST_NOT_DRAFT` | 409 | `POST .../publish` con `status` distinto de `DRAFT` |
| `LOAN_REQUEST_NOT_PUBLISHED` | 409 | `POST .../withdraw` o `.../quotes/:quoteId/select` con `status` distinto de `PUBLISHED` |
| `LOAN_REQUEST_NOT_TARGETABLE` | 409 | `POST .../targets` sobre un `LoanRequest` que ya no es `DRAFT`/`PUBLISHED` |
| `ALREADY_TARGETED` | 409 | `POST .../targets` — esa `LenderCompany` ya está en la lista |
| `LOAN_REQUEST_ALREADY_MATCHED` | 409 | `POST /api/marketplace/loan-requests/:id/quotes` sobre un `LoanRequest` ya `MATCHED`/`WITHDRAWN`/`EXPIRED` |
| `QUOTE_NOT_SUBMITTED` | 409 | `POST .../quotes/:quoteId/select` sobre una cotización que ya no está `SUBMITTED` (incluye la carrera de dos selecciones casi simultáneas) |
| `RATE_LIMITED` | 429 | Se superó `RATE_LIMIT_LOGIN_MAX` intentos en la ventana, para el bucket+IP correspondiente |
| `INTERNAL_ERROR` | 500 | Cualquier excepción no prevista — se loguea con `requestId` para rastrearla en los logs del servidor |

---

[← Docs](README.md)
