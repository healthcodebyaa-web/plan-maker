# HealthCode · Bowl web

Página donde quien vende arma el bowl con la persona, asigna el coach de cada servicio y envía el plan a **Gestión**. La base maestra sigue en el Mac. Gestión **publica** el menú (precios de venta, tickets y coaches) y **trae** las órdenes; la web nunca llama a Gestión.

Diseño completo: [`docs/plans/2026-12-15-bowl-web-ordenes.md`](docs/plans/2026-12-15-bowl-web-ordenes.md).

## Cómo se usa

1. **Entrar:** clave común del equipo y tu nombre. El nombre queda en cada plan que envíes.
2. **Armar el bowl:** elige en las pestañas **Bases**, **Acompañamientos** y **Valoración**. Los precios salen del menú publicado por Gestión y cada uno se muestra en pesos y en dólares. Un plan necesita al menos una base; la valoración también se puede enviar sola.
3. **Descuento (opcional):** aplica un ticket del menú o el **cupón personalizado**, en el que tú escribes el porcentaje (de 1 a 100). El cupón vale con cualquier duración. Solo se usa uno a la vez.
4. **Ver reporte de pago:** en «Datos para el ingreso» eliges el coach de cada servicio y llenas celular, apellido, inicio sugerido y una nota para Gestión. Estos datos **no** salen en el PDF.
5. **Enviar a Gestión y descargar PDF:** la orden queda guardada con un código `HC-XXXXXX` y se descarga el PDF para la persona. El código aparece en las instrucciones de pago para que lo mencione al enviar el comprobante. Si pulsas de nuevo sin cambiar nada, no se crea otra orden.
6. **Mis envíos:** tus planes de los últimos 30 días y su estado: Enviado, Recibido en Gestión, Ingresado, Descartado o Retirado. Mientras Gestión no lo ingrese, puedes retirarlo.

«Solo descargar PDF» genera una cotización sin enviarla y sin código.

## Desplegar en Vercel (una sola vez)

1. **Proyecto:** en Vercel, *Add New → Project* e importa `healthcodebyaa-web/plan-maker`. Preset: **Other**. Deja el build vacío: `vercel.json` ya indica que se sirve `public/` y que `/api/*` va a `api/handler.js`.
2. **Base de datos:** en el proyecto, *Storage → Create Database → Neon* y conéctala al proyecto. Esto crea `DATABASE_URL`.
3. **Tablas:** abre el *SQL Editor* de Neon y pega el contenido de [`db/schema.sql`](db/schema.sql). También puedes hacerlo desde tu equipo: `vercel env pull .env` y luego `npm run db:migrate`.
4. **Claves:** en tu equipo, dentro de esta carpeta, ejecuta `npm install` y después `npm run secrets`. Te pide la clave común (sin mostrarla) e imprime tres valores. Cópialos en *Settings → Environment Variables* (Production y Preview):
   - `BOWL_PASSWORD_HASH`: la clave común, en formato hash. La clave en texto plano no se guarda en ninguna parte.
   - `SESSION_SECRET`: firma las sesiones (duran 12 horas).
   - `GESTION_TOKEN`: solo para Gestión. Guárdalo también en Gestión y no se lo des a quien arma bowls.
5. **Redeploy** para que tome las variables.
6. **Publicar el menú.** Hasta que Gestión tenga el botón «Publicar menú», puedes publicarlo a mano. Copia `scripts/menu-ejemplo.json`, cambia los coaches ficticios por los reales (con su id numérico de Gestión) y sube `revision` si ya existe una:

   ```sh
   curl -X PUT https://TU-DOMINIO/api/gestion/menu \
     -H "Authorization: Bearer $GESTION_TOKEN" -H "Content-Type: application/json" \
     --data @menu.json
   ```

Para cambiar la clave común: `npm run secrets`, reemplaza `BOWL_PASSWORD_HASH` y haz redeploy. Si cambias `SESSION_SECRET`, se cierran todas las sesiones.

## API

| Ruta | Quién | Para qué |
|---|---|---|
| `POST /api/login` · `POST /api/logout` · `GET /api/session` | navegador | Sesión con clave común |
| `GET /api/menu` | sesión | Menú vigente |
| `POST /api/orders` · `GET /api/orders` | sesión | Enviar plan · Mis envíos |
| `POST /api/orders/{id}/withdraw` | sesión | Retirar un envío propio |
| `GET` · `PUT /api/gestion/menu` | token de Gestión | Revisión vigente · Publicar menú |
| `GET /api/gestion/orders?status=pending` | token de Gestión | Traer órdenes (también `received`) |
| `POST /api/gestion/orders/{id}/status` | token de Gestión | `received`, `ingested` (con `program_id`) o `discarded` (con `reason`) |

La orden lleva en `plan` un `ticket_id` (ticket del menú) o un `coupon_percent` (cupón personalizado, entero de 1 a 100), nunca los dos. Gestión aplica el cupón al traer la orden: calcula el porcentaje sobre los servicios con los que se ingresa el plan y lo guarda como un descuento de una sola vez, que no continúa en las cuentas de cobro mensuales. Necesita la versión de Gestión del 24 de diciembre de 2026 o posterior; una versión anterior ignora el cupón y obliga a marcar «Respetar lo cotizado».

Cada vez que Gestión trae órdenes, la web también limpia: borra los datos personales de las órdenes cerradas hace más de 7 días y retira las pendientes con más de 60 días.

## Seguridad

- **Lo que sube a la nube:** precios de venta, nombres de coaches y las órdenes. Nunca costos, pagos ni saldos.
- **Credenciales separadas:** la clave común permite armar y enviar planes. Publicar el menú o cambiar el estado de una orden exige `GESTION_TOKEN`.
- **Sesión:** cookie `HttpOnly`, `Secure` y `SameSite=Strict`, firmada con HMAC.
- **Peticiones del navegador:** las que cambian datos verifican el origen.
- **Login:** máximo 10 intentos fallidos por IP cada 15 minutos.
- **Recálculo en el servidor:** el servidor vuelve a calcular el total. Si el menú cambió mientras se armaba el plan, rechaza el envío y la página muestra el total nuevo.
- **Archivos públicos:** los archivos estáticos (HTML, JS y catálogo de presentación) son públicos, igual que el código de este repositorio. Los datos (menú, coaches y órdenes) solo se entregan con sesión o con token.

## Desarrollo local

```sh
npm install
npm test        # catálogo, PDF y API completa con un almacén en memoria
npm run dev     # http://127.0.0.1:3000 · clave: healthcode-dev
```

`npm run dev` no necesita Vercel ni Neon. Usa `scripts/menu-ejemplo.json`, con coaches ficticios, y guarda las órdenes en memoria. Para probar como si fueras Gestión, usa el token que imprime al arrancar.

## Precios en dólares

Todo precio sale en pesos y, al lado, en dólares: tarjetas, resumen, revisión, «Mis envíos» y PDF. Las reglas están en `public/core.mjs`:

- **Tasa fija:** 1 USD = 3.000 COP (`COP_PER_USD`). Es un supuesto del bowl y no se muestra en ninguna parte.
- **Valores cerrados:** el precio en dólares de cada servicio es su precio en pesos convertido y redondeado **hacia arriba** al siguiente múltiplo de 5 (`USD_STEP`). Por ejemplo, $ 149.900 → US$ 50 y $ 199.900 → US$ 70.
- **Los totales se suman en dólares:** meses × precio en dólares de cada servicio, más los paquetes. Así el reporte cuadra línea por línea. Por eso el total en dólares no es el total en pesos dividido entre 3.000: puede quedar unos dólares por encima.
- **Descuentos:** el porcentaje se aplica sobre el subtotal en dólares y se redondea **hacia abajo** al múltiplo de 5, para que el total siga siendo un valor cerrado y nunca baje por el redondeo. Un descuento pequeño puede quedar en US$ 0.

Gestión sigue trabajando solo en pesos. La orden guarda el total en dólares que vio la persona (`quoted.total_usd`) como referencia.

## Catálogo de presentación

`public/ingredientes.json` define nombres, descripciones, colores, íconos, bowls predeterminados y la llave Bre-B. **Los precios de este archivo se ignoran:** cada ingrediente u opción se enlaza a un servicio de Gestión mediante `ref`, y el precio sale del menú publicado. Si un `ref` no está en el menú, esa opción no se muestra.

**Todo servicio del menú se ofrece.** Si Gestión publica un servicio que ningún ingrediente referencia, el bowl lo muestra con una tarjeta genérica: el nombre de Gestión, su categoría y su precio. Para darle nombre comercial, descripción, color e ícono, añade aquí un ingrediente con su `ref` (Gestión da a los servicios nuevos un id legible, como `programacion-crossfit`). Para ocultar un servicio en el bowl, añade un ingrediente con su `ref` y `"enabled": false`.

| Campo | Qué hace |
|---|---|
| `ref` | Id del servicio en Gestión, en el ingrediente o en cada opción (por ejemplo, `virtual-4`, `capsula-fisiologia`). |
| `type` | `base`, `topping` o `valuation`. Un acompañamiento necesita una base; una valoración se puede enviar sola. La pestaña Valoración solo aparece si el menú trae alguna. |
| `name` · `description` · `details` | Textos visibles. |
| `color` · `icon` | Presentación. Íconos: `dumbbell`, `leaf`, `heart`, `headset`, `coach`, `moon`, `chart`, `calendar`, `clipboard`, `sparkles`. |
| `multiple` | `true` para elegir varias opciones a la vez (cápsulas). |
| `presets` | Bowls predeterminados. |
| `discounts` | Textos de los tickets. El valor y la duración salen del menú. El cupón personalizado no se configura aquí: siempre está disponible. |

## Archivos

- `public/`: la página (`app.mjs`, `core.mjs` con las reglas de precio, `menu.mjs`, `pdf.mjs`, `bowl-scene.mjs`, estilos, `vendor/` y `assets/`).
- `api/handler.js`: la única función de Vercel.
- `lib/`: lógica del servidor (`app.mjs` rutas, `auth.mjs`, `orders.mjs`, almacenes Neon y memoria).
- `db/schema.sql`: tablas. `scripts/`: claves, migración, servidor local y menú de ejemplo.

Bibliotecas incluidas: Three.js 0.187.0 y jsPDF 4.2.1 (MIT, en `public/vendor/`). Fuentes Montserrat y Lato bajo SIL Open Font License (`public/assets/`).
