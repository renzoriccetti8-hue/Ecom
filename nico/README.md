# Nico: panel de operaciones para ecommerce COD (Shopify + WhatsApp + logística)

> **Para la IA que lea esto:** este es el código completo de un panel interno que funcionó en producción en una tienda Shopify de cosmética con **pago contra reembolso** en España y Portugal. El objetivo es **adaptarlo a otra tienda**, con otra logística y otra cuenta de Meta. No trae datos ni claves: todo lo que hay que rellenar está marcado con `__RELLENAR__…` o `TU-….example.com`. Lee primero este archivo entero y después `supabase/schema.sql`.

---

## 1. Arquitectura

```
Shopify ──webhooks──► n8n ──► Supabase (Postgres) ◄── Nico (este repo, Next.js)
   ▲                   │  ▲                                │
   │                   ▼  │                                │ botones → webhooks n8n
   │              Chatwoot/WhatsApp                        │ (reactivar WA, email MRW,
   │                   │                                   │  doblaje de anuncios…)
Logística (LOPI/Trakium, antes Beeping) ◄── n8n pollers ───┘
Meta Ads API ──► n8n (cron) ──► meta_ads_daily / gasto_ads_diario
```

- **Nico no habla directamente con Shopify, Meta ni la logística.** Solo **lee y escribe en Supabase** y llama a algunos **webhooks de n8n** para hacer acciones.
- Todos los datos llegan a Supabase a través de **flujos de n8n**:
  - Los de atención al cliente van en un paquete aparte (`flujos-ATC-n8n`).
  - Los que alimentan las métricas están en [`n8n-flujos-datos/`](n8n-flujos-datos/).
- Para adaptarlo a otra tienda, casi todo el trabajo está en **n8n** (conectar su Shopify, su logística y su Meta). El panel apenas cambia, siempre que las tablas se llenen con el mismo formato.

## 2. Stack

- **Next.js 16** (App Router, JavaScript, sin TypeScript), **React 19** y **Tailwind 4**. Gráficas con Chart.js y Recharts.
- **Supabase**: base de datos y login (Supabase Auth con email y contraseña). Se usa la librería `@supabase/ssr`.
- Solo necesita **2 variables de entorno** (ver `.env.example`):
  - `NEXT_PUBLIC_SUPABASE_URL`
  - `NEXT_PUBLIC_SUPABASE_ANON_KEY`
- Despliegue con `Dockerfile` (multi-stage, `output: 'standalone'`, puerto 3000).

## 3. Puesta en marcha

1. **Supabase**: crea un proyecto (cloud o self-hosted) y ejecuta [`supabase/schema.sql`](supabase/schema.sql) en el SQL Editor. Crea las 34 tablas vacías, con sus funciones, triggers y políticas.
   > El SQL se sacó de la base real, pero no se ha probado sobre una instalación limpia. Si una línea falla, normalmente es por el orden o porque falta una extensión.
2. **Usuarios**: créalos en Supabase Auth. El rol se guarda en `app_metadata.role`:
   - `admin` (o sin rol) ve todo el panel.
   - `atc` solo ve `/semaforo`.

   Los roles se definen en `src/lib/roles.js` y `src/middleware.js` (están duplicados a propósito, por el runtime edge).
3. **Local**:
   ```bash
   cp .env.example .env.local   # y rellenar
   npm install && npm run dev
   ```
4. **Datos mínimos** para que las páginas no salgan vacías:
   - Filas en `productos`, cada una con un `slug` que identifica el producto. Los flujos n8n usan ese slug para asignar ventas y gasto.
   - Al menos una fila en `costes_fulfillment` con `activo = true`.
5. **Despliegue en Dokploy** (o cualquier servidor con Docker):
   - Tipo de build **Dockerfile**.
   - Pasar `NEXT_PUBLIC_SUPABASE_URL` y `NEXT_PUBLIC_SUPABASE_ANON_KEY` como **build args**, no solo como variables de entorno. Next.js las mete en el código del navegador al compilar.
   - Puerto 3000 y un dominio con HTTPS.
   - En el original, cada push a `main` redesplegaba automáticamente.
6. **Placeholders en el código**: busca `TU-` y `__RELLENAR__` en `src/`:
   - `TU-CHATWOOT.example.com/app/accounts/3/...`: enlaces a las conversaciones. Cambia el dominio y el `3` por su id de cuenta de Chatwoot.
   - `TU-N8N.example.com/webhook/...`: los webhooks de n8n que llaman los botones.
   - `TU-TIENDA`: enlaces al admin de Shopify.
   - `src/app/seguimiento/[tracking]/page.js`: página pública de seguimiento. Llama a la API de Beeping **desde el navegador** con Basic Auth. ⚠️ **No pongas una clave real ahí**, porque queda visible para cualquiera. Haz que pase por n8n o por una API route de servidor.

## 4. Páginas → tablas → de dónde vienen los datos

| Página | Qué hace | Tablas que lee o escribe | Quién llena esas tablas |
|---|---|---|---|
| `/semaforo` ⭐ | **Centro de ATC**: pedidos por estado (pendiente, confirmado, enviado, incidencia), riesgo del cliente, incidencias con franja reprogramada, carritos que han respondido, confirmados sin enviar, botones de reactivar WhatsApp y de mandar email a la transportadora | `client_risk_profiles`, `incident_notifications`, `abandoned_carts`, `resolution_history`, `entregas_diarias` | Flujos ATC (Flujo 1, Cerebro, poller, Flujo 4, carritos) |
| `/` (inicio) | Resumen: ventas, entregas, gasto en ads, stock y beneficio | `ventas_diarias`, `entregas_diarias`, `gasto_ads_diario`, `stock_actual`, `gastos_*`, `costes_fulfillment`, `productos`… | Flujos de datos (Shopify→ventas, entregas, Meta) |
| `/facturacion` | P&L real: facturación = entregados × precio, menos ads, envío, COD, devoluciones y gastos fijos | Las de arriba + `client_risk_profiles` | Igual |
| `/fulfillment` | Tarifas de la logística por periodos (envío, packing, COD, devolución) | `costes_fulfillment` | Manual |
| `/baleares` | Análisis de envíos a una zona concreta (CP 07xxx) | `client_risk_profiles` | ATC |
| `/ads-performance` | Rendimiento por anuncio (CPA, ROAS), alertas y anuncios pausados | `meta_ads_daily`, `ads_alerts`, `ads_paused`, `products_config` | `Meta-Ads-Diario-por-Anuncio` |
| `/ads-studio` (+ historial, voces, productos) | Genera briefs de anuncios y dobla vídeos a castellano o portugués (ElevenLabs) | `briefs_ads`, `ads_voces`, `ads_productos_config`, `productos` | `Ads-Studio-Brief-Generator`, `Ads-Studio-Doblaje` (webhooks `ads-studio-upload` y `ads-studio-dub`) |
| `/productos` | Ficha de producto: ventas, entregas, stock y proveedores | `productos`, `ventas_diarias`, `entregas_diarias`, `stock_actual`, `productos_proveedores` | Datos + manual |
| `/proveedores`, `/pedidos-proveedor`, `/compras` | Compras de stock a proveedores y en qué estado están | `proveedores`, `pedidos_proveedor`, `productos_proveedores` | Manual |
| `/klarna` | Pagos a plazos de las compras de stock | `pagos_klarna`, `plazos_klarna` | Manual |
| `/gastos` | Gastos fijos y variables (multimoneda) | `gastos_fijos`, `gastos_variables`, `pagos_gastos_fijos` | Manual |
| `/motor-predictivo` | Proyección de stock y cashflow según presupuesto y CPA | Casi todas las de métricas | Calculado |
| `/rendimiento` | Métricas agregadas | Varias | Calculado |
| `/diario` | Vídeo-diario personal con evaluación por IA. **Opcional, se puede borrar** | `diario_entries`, `diario_focos` | Webhooks `diario-*` (no incluidos) |

## 5. La tabla central: `client_risk_profiles`

Hay **una fila por pedido** (`shopify_order_name` es único). Casi todo el ATC se apoya en ella:

| Campos | Qué guardan |
|---|---|
| `phone`, `client_name`, `product_summary`, `order_total`, `shipping_address_clean` / `_raw`, `country` | Datos del pedido y del cliente |
| `semaforo` + `*_delivery_pct` / `*_sent` / `*_delivered` | **Riesgo del cliente** según su historial de entregas en las plataformas COD |
| `chatwoot_status` | Lo que decidió la IA del Cerebro: `confirmado`, `cancelar`, `cambiar_dir`, `revisar` |
| `resolution_status` | Estado logístico: `pendiente`, `enviar`, `enviado`, `incidencia`, `entregado`, `devuelto`, `cancelado` |
| `has_*_incident`, `incident_*` | Incidencias de entrega: franja reprogramada (`incident_dia_franja`), resumen y seguimiento. Los triggers rellenan `incident_resolved_at` y `incident_last_outreach_at` solos |
| `beeping_tracking_number`, `beeping_tracking_state`, `wa_tracking_sent` | Tracking. Se llaman `beeping_*` por herencia, pero se usan con cualquier logística |
| `notes_log` (jsonb) | Notas del equipo. **Antes de escribir, vuelve a leer el valor actual**, o pisarás notas de otros |
| `pinned_review`, `manual_review`, `scheduled_ship_*` | Marcas manuales desde el Semáforo |

## 6. Flujos n8n que alimentan las métricas ([`n8n-flujos-datos/`](n8n-flujos-datos/))

| Archivo | Qué hace |
|---|---|
| `Shopify-a-Supabase-Ventas-Diarias.json` | Pedidos de Shopify → `ventas_diarias` (por producto y día, vía `rpc/upsert_ventas_diarias`) |
| `Entregas-Diarias-Beeping-LOPI.json` | Cron cada 30 min. Recalcula enviados, entregados y devueltos por producto y día a partir de `client_risk_profiles` → `entregas_diarias` |
| `Enriquecer-Producto-Pedidos-Tarjeta.json` | Rellena el producto de pedidos que llegaban sin él (pago con tarjeta) consultando Shopify |
| `Meta-Ads-Diario-por-Anuncio.json` | Meta Graph API (insights por anuncio, últimos 7 días) → `meta_ads_daily` (`rpc/upsert_meta_ads_daily_batch`) |
| `Meta-Ads-Gasto-Facturacion.json` | Gasto total de Meta por producto → `gasto_ads_diario`. Suma **2 cuentas publicitarias**, una en EUR y otra en USD ×0,92 |
| `Stock-Logistica-a-Supabase.json` | Stock del almacén → `stock_actual` (`rpc/upsert_stock_actual`) |
| `Ads-Studio-Brief-Generator.json` / `Ads-Studio-Doblaje.json` | Backend de Ads Studio: Google Drive + OpenAI + ElevenLabs + ffmpeg |

Las claves están quitadas (`__RELLENAR__…`). Las credenciales nativas de n8n (Shopify, Meta, OpenAI, Google, ElevenLabs) hay que volver a asignarlas.

**El producto se asigna por nombre**: los flujos reconocen el producto por el nombre del anuncio, de la campaña o de la línea de pedido de Shopify, y lo traducen al `slug` de `productos`. Esa tabla de traducción está en nodos Code y **hay que cambiarla por los productos de la nueva tienda**.

## 7. Qué cambiar para otra tienda o logística

1. **Shopify**: credencial en n8n, dominio `TU-TIENDA` y traducción de productos a slug.
2. **Logística**: el original usaba LOPI (con MRW de transportista) y Trakium como plataforma de tracking e incidencias. Antes usaba Beeping. Con otra logística hay que rehacer:
   - El poller de tracking (estados → `resolution_status`).
   - El webhook o poller de incidencias.
   - El alta de pedidos.

   Nico solo depende de que se rellenen `resolution_status`, el tracking y los campos `incident_*`.
3. **Meta**: los IDs de cuenta (`act___RELLENAR__CUENTA_ADS_1__`) y el token, en n8n.
4. **Chatwoot y WhatsApp**: dominio, id de cuenta y plantillas aprobadas. Todo esto va en los flujos ATC.
5. **Textos y negocio**: el panel está en español y tiene supuestos de este negocio:
   - Packs 2x1 y 4x2 (`pvp_2x1`, `pvp_4x2`).
   - COD.
   - Baleares como zona lenta.
   - Portugal por el prefijo +351.

   Revísalos en `src/app/(dashboard)/semaforo/page.js` y `facturacion/page.js`, que son los archivos más grandes.

## 8. Avisos de seguridad (heredados del original)

- Muchas políticas RLS son `using (true)` para `anon`, porque n8n escribía con la anon key. **Recomendado**: que n8n use la `service_role` key y dejar esas tablas solo para `authenticated`.
- Las claves del original estaban escritas a mano en los nodos de n8n y en una página pública. En la versión nueva, mételas en credenciales de n8n o en variables de entorno.
