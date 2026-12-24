# Bowl web con órdenes para Gestión

Fecha: 2026-12-15 · Estado: implementado en el bowl web y en Gestión. Actualizado el 2026-12-21 (valoración, servicios sin tarjeta y ajustes al revisar) y el 2026-12-24 (precios en dólares y cupón personalizado; ver las notas al final).

## Objetivo

Hoy, ingresar a una persona nueva en Gestión es manual. El bowl lo arma una persona externa, en otro computador, y después hay que volver a escribir en Gestión los servicios, la duración, el ticket y los coaches.

La meta es que quien arma el bowl deje **todo el ingreso listo**: persona, servicios, duración, ticket y el coach de cada servicio. Así, en Gestión solo queda revisar, indicar si ya pagó y pulsar **Ingresar**.

## Decisiones tomadas

| Tema | Decisión |
|---|---|
| Dónde vive el bowl | Página web en **Vercel**, protegida con login. |
| Base maestra | Se queda **solo en el Mac** (Gestión, SQLite). Nunca recibe conexiones de afuera. |
| Dirección de la comunicación | Gestión **llama** a Vercel cuando tú pulsas un botón: publica el menú y trae las órdenes. Vercel nunca llama a Gestión. |
| Login | **Una clave común** para todos los que arman bowls. Al entrar, la persona escribe su nombre; queda como atribución declarada, no como permiso. |
| Coaches | Quien arma el bowl puede elegir **cualquier coach activo para cualquier servicio**. |
| Qué ve quien arma el bowl | Precios de venta, tickets y nombres de coaches. **Nunca** costos, márgenes, saldos, pagos ni notas internas. |
| Cuándo nace el programa | Solo cuando tú pulsas **Ingresar** en Gestión. Una orden que nadie paga no toca el balance. |

## Arquitectura

```
┌─ Gestión (Mac, base maestra) ─────┐              ┌─ Bowl web (Vercel + login) ─────────────┐
│                                    │  Publicar    │                                          │
│ Configuración → «Publicar menú»    ├─────────────▶│ Menú: precios de venta, tickets,         │
│  (precios de venta, tickets,       │  PUT menú    │ coaches activos (sin costos)             │
│   coaches activos)                 │              │                                          │
│                                    │              │ Quien vende: arma el bowl, asigna coach  │
│                                    │              │ por servicio, llena los datos de la      │
│                                    │   Traer      │ persona → PDF para el cliente +          │
│ Personas → «Traer planes»          │◀─────────────┤ «Enviar plan» (orden HC-XXXXXX)          │
│  → Ingresos pendientes             │  GET órdenes │                                          │
│  → Revisar → Ingresar / Descartar  │              │ «Mis envíos»: estado de cada orden       │
│                                    │  Marcar      │                                          │
│                                    ├─────────────▶│ recibida → ingresada / descartada        │
└────────────────────────────────────┘  POST estado └──────────────────────────────────────────┘
```

Todas las llamadas de Gestión son **manuales**, igual que la publicación al portal de coaches (`portal_sync.py`). Ninguna se hace sola al abrir la app ni al guardar.

## Contratos (firma común)

Los dos contratos llevan `schema` y `version`. Si una de las dos apps recibe una versión que no conoce, rechaza el mensaje con un error claro en lugar de adivinar.

### 1. Menú (Gestión → Vercel)

`PUT /api/gestion/menu`. Gestión lo genera desde su catálogo, sus coaches y `DISCOUNTS`.

```json
{
  "schema": "hc-menu",
  "version": 1,
  "revision": 14,
  "published_at": "2026-12-15T16:40:00-05:00",
  "currency": "COP",
  "items": [
    {"id": "entrenamiento", "name": "Entrenamiento salud", "category": "base",
     "billing": "monthly", "price": 149900, "requires_coach": true},
    {"id": "capsula-fisiologia", "name": "Cápsula de fisiología", "category": "topping",
     "billing": "package", "price": 30000, "requires_coach": false}
  ],
  "tickets": [
    {"id": "trimestre10", "name": "Trimestre · 10%", "kind": "percent", "value": 10, "months": 3},
    {"id": "valoracion-inicial", "name": "Valoración inicial · $30.000", "kind": "fixed", "value": 30000}
  ],
  "coaches": [
    {"id": "3", "name": "Laura"},
    {"id": "5", "name": "Camilo"}
  ]
}
```

- `items` lleva solo los servicios habilitados, **sin `cost`**. `requires_coach` es `cost > 0` y se publica como booleano, sin revelar el costo.
- `coaches` lleva solo los coaches activos, con el `id` de Gestión.
- `revision` crece de uno en uno. Vercel rechaza una revisión igual o menor a la vigente, salvo que el contenido sea idéntico; en ese caso responde OK, para que reintentar sea seguro.
- `category` es `base`, `topping` o `valuation`. Desde el 2026-12-21 se publican las tres: la valoración se arma en el bowl y se puede enviar sola.

### 2. Orden de plan (Vercel → Gestión)

`GET /api/gestion/orders?status=pending` devuelve una lista de órdenes como esta:

```json
{
  "schema": "hc-orden-plan",
  "version": 1,
  "id": "HC-7F3K2Q",
  "created_at": "2026-12-15T16:52:10-05:00",
  "created_by": "Mariana",
  "menu_revision": 14,
  "status": "pending",
  "person": {
    "name": "Andrea", "last_name": "Gómez", "phone": "3001234567",
    "email": "", "instagram": "", "age": ""
  },
  "plan": {
    "months": 3,
    "start": "2026-12-20",
    "ticket_id": "trimestre10",
    "notes": "Prefiere entrenar en la mañana."
  },
  "items": [
    {"ref": "entrenamiento", "name": "Health Training", "billing": "monthly", "coach_id": "3", "bowl_key": "entrenamiento"},
    {"ref": "nutricion", "name": "Nutrición", "billing": "monthly", "coach_id": "5", "bowl_key": "nutricion"},
    {"ref": "virtual-4", "name": "4 sesiones virtuales", "billing": "package", "coach_id": "3", "bowl_key": "clases:virtual-4"},
    {"ref": "capsula-fisiologia", "name": "Educación en conceptos de fisiología.", "billing": "package", "coach_id": null, "bowl_key": "capsulas:fisiologia"}
  ],
  "quoted": {"subtotal": 1219400, "discount": 121940, "total": 1097460, "currency": "COP"}
}
```

- `id`: `HC-` seguido de 6 caracteres en Crockford base32 (sin I, L, O ni U). Lo genera el servidor. Sale impreso en el PDF del cliente, para cruzarlo con el comprobante que llega por WhatsApp. Gestión lo usa como `request_id` al crear el programa, de modo que una orden no se puede ingresar dos veces.
- `items[].ref`: id del servicio en el catálogo de Gestión. `bowl_key` es la selección original del bowl (`id:variante`) y queda solo como rastro.
- `items[].coach_id`: obligatorio si el ítem tiene `requires_coach`. Si no, puede ser `null`.
- `plan.start` es opcional. Si falta, Gestión sugiere hoy. Siempre se puede editar antes de ingresar.
- `plan.months`: 1, 2, 3 o 6.
- `plan.ticket_id`: un id de `tickets` o `null`.
- `plan.coupon_percent` *(desde el 2026-12-24)*: porcentaje del cupón personalizado (entero de 1 a 100) o `null`. Si viene, `ticket_id` es `null`.
- `quoted`: lo que se le mostró al cliente en el PDF. Desde el 2026-12-24 incluye `total_usd`, el total en dólares del PDF.

**Estados de una orden:**

```
pending ──(Gestión trae)──▶ received ──(Ingresar)──▶ ingested
   │                           └──(Descartar)──▶ discarded
   └──(quien vendió la retira)──▶ withdrawn
```

`POST /api/gestion/orders/{id}/status` recibe `{"status": "received" | "ingested" | "discarded", "program_id": "...", "reason": "..."}`. El cambio es idempotente: repetir el mismo estado responde OK. Una orden en `ingested` o `discarded` ya no cambia.

## Equivalencias entre el bowl y Gestión

`ingredientes.json` sigue teniendo la presentación: descripciones, detalles, colores, íconos y bowls predeterminados. Se añade el campo `ref` en cada ingrediente sin opciones y en cada opción:

| Bowl (`id` / opción) | `ref` en Gestión |
|---|---|
| `entrenamiento`, `performance-training`, `nutricion`, `acompanamiento`, `salud-preventiva` | el mismo id |
| `antropometria` / `domicilio` | `antropometria` |
| `antropometria` / `punto` *(opción nueva)* | `antropometria-punto` |
| `capsulas` / `fisiologia`, `nutricion`, `mentalidad` | `capsula-fisiologia`, `capsula-nutricion`, `capsula-mentalidad` |
| `clases` / `virtual-4` … `presencial-12` | el mismo id de la opción |

Los precios y tickets que usa el bowl salen **del menú publicado**, nunca de `ingredientes.json`:

- Si un `ref` no está en el menú, esa opción no se muestra; si el ingrediente se queda sin opciones, no se muestra.
- Si un servicio del menú no tiene ningún `ref` en `ingredientes.json`, se muestra con una tarjeta genérica (nombre y categoría de Gestión). Un ingrediente con ese `ref` y `enabled: false` lo oculta.
- Si no hay menú publicado, el bowl muestra «El menú aún no está disponible» y no deja enviar.
- Los tickets usan `name`, `kind`, `value` y `months` del menú. `months` se traduce a `periodId` (2 → bimestral, 3 → trimestral, 6 → semestral). La descripción visible sigue en `ingredientes.json`.

Con esto los precios quedan en un solo lugar: el catálogo de Gestión.

## Cálculo y controles

- Las reglas ya coinciden: los servicios mensuales se multiplican por los meses y los paquetes se cobran una vez. Los porcentajes se redondean igual (`Math.round` en el bowl y `(x·v + 50) // 100` en Gestión) y el ticket se aplica una vez sobre el subtotal.
- **Al enviar,** el servidor de Vercel recalcula con `core.mjs` y el menú vigente. Si el total no coincide con el que vio quien vendió (porque el menú cambió durante la sesión), rechaza el envío con «El menú se actualizó; revisa el plan antes de enviarlo».
- **Al ingresar,** Gestión recalcula con su propio catálogo. Si el total difiere de `quoted.total`, muestra «Se le cotizó $X; el menú actual da $Y» y te deja decidir: ingresar con el valor actual, o aplicar un descuento manual de la diferencia con motivo «Respetar cotización HC-XXXXXX».
- Si un `coach_id` ya no existe o está inactivo, la orden se abre con ese servicio marcado como «Asigna un coach».
- Si un `ref` ya no existe o está deshabilitado, la orden se abre marcada para revisión y no se puede ingresar hasta corregirla.

## Bowl web: cambios

1. **Login:** pantalla con clave común y «¿Quién eres?» (nombre libre, que se recuerda en el navegador). Cookie de sesión firmada con HMAC, `HttpOnly`, `Secure`, `SameSite=Strict`, válida 12 horas.
2. **Menú:** al cargar, se pide `GET /api/menu` y se combina con `ingredientes.json` mediante `ref`.
3. **Coach por servicio:** en el resumen y en la revisión, cada línea con `requires_coach` tiene un selector con todos los coaches del menú. Es obligatorio para enviar.
4. **Datos de la persona** en la revisión: nombre y celular obligatorios; apellido, correo, Instagram, edad y fecha de inicio opcionales. El celular es la llave para no duplicar personas en Gestión.
5. **«Enviar plan y descargar PDF»:** envía la orden, recibe el código `HC-XXXXXX` y genera el PDF con ese código. Se puede seguir descargando un PDF sin enviar, como cotización informal sin código.
6. **El PDF del cliente no muestra coaches** por ahora. Mantiene el diseño actual: servicios, duración, total, Bre-B y código.
7. **«Mis envíos»:** las órdenes de los últimos 30 días con su estado. Como la clave es común, se filtran por el nombre declarado al entrar. Una orden `pending` o `received` se puede **retirar**.
8. Se elimina `server.py`: Vercel sirve los archivos estáticos. La política de seguridad de contenido (CSP) se mantiene en `vercel.json`.

## API en Vercel

Proyecto sin framework: archivos estáticos en `public/` y funciones Node en `api/`. `core.mjs` se comparte entre el navegador y las funciones.

| Método y ruta | Quién | Qué hace |
|---|---|---|
| `POST /api/login` | navegador | `{password, name}` → cookie de sesión. Con límite de intentos por IP. |
| `POST /api/logout` | navegador | Borra la cookie. |
| `GET /api/session` | navegador | Nombre de la sesión activa, o 401. |
| `GET /api/menu` | sesión | Devuelve el menú vigente. |
| `POST /api/orders` | sesión | Crea una orden. Idempotente por `client_request_id`, un UUID que genera el navegador. |
| `GET /api/orders` | sesión | «Mis envíos»: últimos 30 días del nombre de la sesión, sin datos de contacto. |
| `POST /api/orders/{id}/withdraw` | sesión | Retira una orden `pending` o `received`. |
| `GET /api/gestion/menu` | Gestión (token) | Revisión vigente, para publicar la siguiente. |
| `PUT /api/gestion/menu` | Gestión (token) | Publica el menú. |
| `GET /api/gestion/orders?status=pending` | Gestión (token) | Órdenes por traer. |
| `POST /api/gestion/orders/{id}/status` | Gestión (token) | `received`, `ingested` o `discarded`. |

**Variables de entorno en Vercel:**
- `BOWL_PASSWORD_HASH`: `pbkdf2_sha256$iteraciones$salHex$hashHex`, el mismo formato del portal de coaches.
- `SESSION_SECRET`: al menos 32 caracteres aleatorios.
- `GESTION_TOKEN`: secreto aparte. Solo lo conoce Gestión y nunca llega al navegador.
- `DATABASE_URL`: lo crea la integración de Neon.

**Base de datos (Neon Postgres, desde el Marketplace de Vercel):**

```sql
CREATE TABLE menu (
  revision     integer PRIMARY KEY,
  published_at timestamptz NOT NULL,
  body         jsonb NOT NULL
);

CREATE TABLE orders (
  id                text PRIMARY KEY,           -- HC-XXXXXX
  client_request_id uuid UNIQUE NOT NULL,
  created_at        timestamptz NOT NULL DEFAULT now(),
  created_by        text NOT NULL,
  menu_revision     integer NOT NULL REFERENCES menu(revision),
  status            text NOT NULL,              -- pending|received|ingested|discarded|withdrawn
  status_at         timestamptz NOT NULL DEFAULT now(),
  program_id        text,
  reason            text,
  person            jsonb,                      -- se vacía al purgar
  plan              jsonb NOT NULL,
  items             jsonb NOT NULL,
  quoted            jsonb NOT NULL
);

CREATE TABLE login_attempts (
  ip           text NOT NULL,
  window_start timestamptz NOT NULL,
  count        integer NOT NULL,
  PRIMARY KEY (ip, window_start)
);
```

**Datos personales en la nube:** cada `GET /api/gestion/orders` aprovecha para purgar. Pone `person = NULL` en las órdenes `ingested`, `discarded` o `withdrawn` con más de 7 días en ese estado, y marca como `withdrawn` y purga las `pending` con más de 60 días. Así la nube no acumula datos de clientes y no hace falta un cron.

## Gestión: cambios

1. **Configuración → Bowl web:** dirección HTTPS y `GESTION_TOKEN`, guardados igual que la configuración del portal: la clave nunca se muestra de vuelta. Un módulo nuevo, `bowl_sync.py`, sigue el patrón de `portal_sync.py` (sin redirecciones, `User-Agent` propio, errores claros).
2. **«Publicar menú»:** primero muestra qué se va a publicar (servicios, precios, tickets y coaches) y después publica. Si cambias una tarifa o un coach, Configuración recuerda «El menú publicado está desactualizado».
3. **Personas → «Traer planes»:** descarga las órdenes `pending` y las guarda en una tabla local nueva, `incoming_orders` (id, JSON completo, estado local, fechas). Después marca cada una como `received` en Vercel. Una vez traídas, puedes trabajar sin internet.
4. **Ingresos pendientes:** lista con código, persona, quién la armó, total y fecha. Al abrir una orden se ve el checkout ya lleno:
   - **Persona:** se busca por celular normalizado (solo dígitos y los últimos 10). Si no hay coincidencia, por nombre y apellido exactos. Si hay coincidencia, se muestra «Ficha existente: …» con opción de cambiarla. Si no, la ficha se crea **al ingresar**, no antes.
   - **Programa:** si la persona ya tiene programas, la orden entra como `renewal`; si no, como `new`. Se usan `months`, `start`, `ticket_id` y la `selection` con `item_id = ref` y su `coach_id`. Las tareas recurrentes por defecto salen solas de `quote()`, como hoy.
   - **Pago:** «¿Ya pagó?», igual que en el checkout actual.
5. **Ingresar:** se crea (si hace falta) la ficha y `create_program` con `request_id = id de la orden`, en una sola transacción local. Luego se marca `ingested` en Vercel con el `program_id`. Si no hay internet en ese momento, la orden queda localmente como «Ingresada · falta avisar a la web» y se reintenta en el siguiente «Traer planes».
6. **Descartar:** pide un motivo. Se marca localmente y en Vercel como `discarded`.
7. Las notas del programa incluyen «Orden HC-XXXXXX · armada por Mariana» para que quede el rastro.

## Seguridad: resumen

- Nada de dinero real ni de contabilidad sale del Mac. A la nube solo suben precios de venta, nombres de coaches y las órdenes que se arman allá.
- Hay dos credenciales separadas: la clave común (personas) y el `GESTION_TOKEN` (solo Gestión). Con la clave común se puede armar y enviar, pero no publicar el menú ni cambiar el estado de las órdenes.
- Las funciones de Vercel validan el tamaño, el `schema`, la `version` y cada campo, con los mismos límites que `domain.text()`.
- Las peticiones que modifican datos desde el navegador verifican el `Origin`.
- Los datos personales se borran de la nube a los 7 días de cerrada la orden.

## Estructura del repo nuevo

```
health-bowl-web/
├── public/              # index.html, app.mjs, core.mjs, pdf.mjs, bowl-scene.mjs,
│                        # styles.css, ingredientes.json, vendor/, assets/, logo_breb.png
├── api/                 # login, logout, menu, orders, gestion/*
├── lib/                 # db.mjs, auth.mjs, validate.mjs (importan ../public/core.mjs)
├── db/schema.sql
├── tests/               # core, contrato de orden, auth, idempotencia
├── docs/plans/          # este documento
├── vercel.json          # cabeceras CSP y de seguridad
├── package.json
└── LEEME.md
```

## Orden de trabajo

1. **Repo y despliegue base:** mover el plan-maker a `public/`, añadir `vercel.json` y login con clave común. Desplegar una versión de prueba (preview).
2. **Menú:** tabla `menu`, `GET /api/menu`, `PUT /api/gestion/menu` y campo `ref` en `ingredientes.json`. En Gestión: configuración del bowl y «Publicar menú».
3. **Órdenes en el bowl:** selector de coach, datos de la persona, «Enviar plan», código en el PDF y «Mis envíos». Con recálculo en el servidor e idempotencia.
4. **Órdenes en Gestión:** «Traer planes», tabla `incoming_orders`, lista de pendientes, checkout prellenado, aviso de diferencia de total, Ingresar y Descartar.
5. **Cierre:** purga de datos personales, pruebas de punta a punta con datos ficticios y actualización del LEEME de ambos proyectos.

Pruebas mínimas:
- `core.mjs` produce el mismo total que `domain.quote()` para los mismos servicios, meses y ticket (con casos compartidos en JSON y probados en Node y en Python).
- Una orden enviada dos veces crea una sola orden.
- Ingresar dos veces la misma orden crea un solo programa.
- Con la clave común no se puede llamar a `/api/gestion/*`.
- Un menú con una revisión vieja se rechaza.

## Pendientes y para después

- Subir el comprobante de pago desde el bowl. Por ahora el pago se sigue confirmando en Gestión.
- Mostrar los coaches en el PDF del cliente.
- Si algún día hacen falta permisos por persona, cambiar la clave común por usuarios individuales. El campo `created_by` ya deja el espacio.

## Notas de implementación (2026-12-15)

- Repo: `healthcodebyaa-web/plan-maker`. Todas las rutas `/api/*` llegan a una sola función (`api/handler.js`) por reescritura en `vercel.json`. La lógica está en `lib/app.mjs` y se prueba con un almacén en memoria (`tests/api.test.mjs`).
- El navegador envía su selección del bowl (`id` y `variantId`) y el coach de cada línea. El servidor traduce a `ref` con `ingredientes.json` y el menú vigente, así que nunca confía en refs que mande el navegador.
- Cada ítem de la orden trae también `name` y `billing`, para mostrar la orden en Gestión sin consultar nada más.
- El código de la orden sale en el pie del PDF y en las instrucciones de pago («Menciona el código HC-XXXXXX»).
- Se quitó el editor de catálogo de la página. El catálogo de presentación se cambia en el repo y los precios, en Gestión.
- Quien arma el bowl puede dejar un servicio sin coach solo si ese servicio tiene `requires_coach: false` (costo cero en Gestión).

## Notas de implementación (2026-12-21)

- **Valoración en el bowl.** Gestión publica también la categoría `valuation`. En el bowl es un tercer tipo de ingrediente, con su pestaña (visible solo si el menú trae alguna valoración). `canFinalize` pasa a ser «al menos una base o una valoración»: un acompañamiento sigue necesitando una base. El servidor aplica la misma regla al recibir la orden.
- **Todo servicio del menú se ofrece.** Antes, un servicio de Gestión sin `ref` en `ingredientes.json` no aparecía y nadie se enteraba. Ahora `applyMenu` le crea una tarjeta genérica con `ref` igual al id del servicio, así que la orden llega a Gestión como cualquier otra.
- **Programaciones.** `ingredientes.json` ya trae las tarjetas HealthCrossfit y HealthHyrox, enlazadas a `programacion-crossfit` y `programacion-hyrox`. Aparecen cuando esos servicios existan en el menú de Gestión, que ahora da ids legibles a los servicios nuevos a partir del nombre.
- **Ajustes al revisar en Gestión.** En «Planes del bowl» se pueden añadir o quitar servicios antes de ingresar. La orden original no cambia: los servicios revisados se guardan en la revisión local (`services`) y el programa queda con la nota «Servicios ajustados en Gestión al revisar». Con servicios cambiados no se ofrece «respetar lo cotizado».
- **Orden de despliegue.** Primero el bowl y después «Publicar menú» desde la Gestión nueva. Un bowl anterior rechaza el menú con valoraciones con el mensaje «category debe ser base o topping» y conserva el menú vigente.
- La lista de ingredientes tiene scroll propio. Cuando quedan tarjetas debajo, un botón lo avisa («Hay N ingredientes más abajo») y baja la lista.
- La sesión se valida con el mismo reloj con el que se crea (`now` de `handle`). En producción no cambia nada; las pruebas, que fijan la fecha, dejaron de fallar al día siguiente de escribirse.

## Notas de implementación (2026-12-24)

- **Precios en dólares.** Todo precio se muestra en pesos y en dólares, en la página y en el PDF. La tasa es fija (1 USD = 3.000 COP) y no se muestra. El precio en dólares de cada servicio se redondea hacia arriba al siguiente múltiplo de 5. Los totales en dólares se suman desde esos precios (meses × precio), no convirtiendo el total en pesos, para que el reporte cuadre. El descuento en dólares se redondea hacia abajo al múltiplo de 5. Todo está en `core.mjs` (`COP_PER_USD`, `USD_STEP`, `toUSD` y `plan.usd`).
- **Cupón personalizado.** Cambia la decisión inicial de que el bowl no daba descuentos manuales: además de los tickets del menú, quien arma el bowl puede aplicar un cupón con el porcentaje que escriba (entero de 1 a 100), con cualquier duración. Reemplaza al ticket; no se acumulan. El servidor valida el porcentaje y recalcula el descuento, igual que con un ticket.
- **Contrato.** La orden sigue en `hc-orden-plan` v1, con dos campos nuevos que una Gestión anterior ignora: `plan.coupon_percent` y `quoted.total_usd`. Gestión trabaja solo en pesos.
- **Gestión.** Desde el 2026-12-24, Gestión lee `coupon_percent` (`bowl_sync.py`). Calcula el porcentaje con `quote()`, que redondea igual que el bowl, sobre los servicios con los que se ingresa el plan, y lo guarda como un descuento de valor fijo con el motivo «Cupón personalizado N % · orden HC-… del bowl». Se guarda fijo y no como porcentaje porque en Gestión los porcentajes manuales continúan en las cuentas de cobro mensuales, y el cupón vale solo para el pago inicial, como dice el PDF. Una Gestión anterior ignora el campo: la orden se ve como «Se le cotizó $X; el menú actual da $Y» y hay que marcar «Respetar lo cotizado».
- **PDF.** La caja de totales tiene dos columnas (pesos y dólares) y una línea más para el total en dólares. Para que un plan típico siga en una página, se redujeron unos milímetros los márgenes entre cajas.
