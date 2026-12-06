# Sistema Mastrocola · Plan de trabajo (paso 1)

Estado: **aprobado con cambios (ver abajo)**. Fuente: `docs/prototype/index.html` (leído completo) + tu brief.

## Cambios acordados después de la primera revisión (mandan sobre el resto del documento)

1. **Un solo negocio, un solo usuario.** Se elimina todo lo de roles/permisos: sin `app_role`, sin vistas por rol, sin matriz de permisos, sin Ajustes → Usuarios (la tarjeta se quita). Queda **un login** (email + contraseña, usuario creado una vez a mano en Supabase Auth) para que la URL pública de Vercel no exponga los datos. RLS: solo `authenticated`. Costos y ganancia se ven siempre. Sin Edge Functions.
2. **Código del Excel:** es un código interno (uso incierto). Se guarda en `internal_ref` (opcional, sin clave única forzada). Lo importante: **buscar/filtrar por código de barras y por nombre**. Para el upsert del import se usa `REP-xxxx` si viene, o nombre+marca normalizados. A confirmar con Nico.
3. **Anulaciones y devoluciones: entran.** Caso real: el cliente se lleva 2 y devuelve 1. Por eso no alcanza con anular la venta entera: se hace **devolución parcial o total sobre un remito** (`create_return`), con documento propio numerado:
   - repone stock (movimiento `devolucion`, vuelve a stock vendible),
   - si la venta fue a cuenta corriente, baja el saldo del cliente; si fue contado, queda como reintegro (efectivo/transferencia) que resta en el cierre de caja,
   - se valora al precio y descuento de la venta original (snapshot), nunca al precio actual,
   - anular un pago (`void_payment`) con motivo; todo auditado y sin borrar nada.
   Se diseña en detalle al llegar a la Etapa 2.
4. **Infraestructura:** todavía no existe el proyecto Supabase ni el de Vercel; los creás vos durante el desarrollo. Dominio: el de Vercel por ahora. **Sin Docker** → no hay `supabase start`; el desarrollo apunta a un proyecto Supabase de desarrollo en la nube (CLI de Supabase como dependencia del proyecto, migraciones con `db push`). Los tests SQL se resolverán sin Docker (ver más abajo) y si más adelante instalás Docker, se suman pgTAP locales.
5. **Hardware sin probar** (lectores USB e inalámbrico, impresora). Se diseña para lector tipo teclado; la prueba real queda pendiente y el CSS de etiquetas se ajusta cuando haya impresora.
6. **Prioridad:** lo primero es **poder cargar los productos y contabilizar lo que hay hoy en el depósito**. Orden de trabajo: cimientos → productos + importación + conteo/ajuste de stock → recién después ventas y clientes. Ritmo lento y verificable, paso a paso.

---

---

## 0. Qué es "solo demo" en el prototipo y qué hago con cada cosa

| En el prototipo | En el sistema real |
|---|---|
| Pastilla "Prototipo con datos de ejemplo", tarjeta "Sobre este prototipo", botón "Volver a los datos de ejemplo", pie "Prototipo de Axtar Studio" | Se quitan. El seed de demo vive solo en `supabase/seed.sql` (dev). |
| Chips "Probalo sin lector" en Nueva venta | Se quitan (solo visibles con `VITE_DEMO=1`). |
| WhatsApp muestra un aviso | Link real `wa.me/<tel>?text=...` con resumen del documento (PDF adjunto queda para después). |
| Pedido sugerido → "WhatsApp" por proveedor (aviso) | `wa.me` con el teléfono del proveedor (hay que guardarlo). |
| "Descargar todo en Excel" (aviso) | Real, solo Dueño: productos, clientes, movimientos (.xlsx, generado en el navegador). |
| "Invitar" usuario (aviso) | Real, pero necesita una Edge Function (ver duda 2). |
| "Copia automática hecha hoy 03:00" (texto fijo) | Se lee de una tabla `backup_log` que escribe el script de backup. Sin registro → "Todavía no hay copias registradas". No finjo. |
| "Historial de cambios: Activo" | Visor real de `audit_log` (solo Dueño, lista simple con filtros). |
| Importar: "Usar planilla de ejemplo" | Lector real de `.xlsx` (arrastrar/elegir archivo) con validación fila por fila. |
| Pie de documentos "Documento interno de ejemplo, sin validez fiscal" | Texto configurable (duda 13). |
| CUIT `20-00000000-0`, mail `.example` | Vienen de Ajustes → Datos del negocio. |
| Saludo "Buen día, Nico" fijo | Usa el nombre del perfil. |

Cosas del prototipo que **no copio tal cual** porque son atajos de maqueta: todo el estado en memoria, ids `REP-xxxx` calculados en el cliente, `Math.round` de pesos en JS, stock editado directo, precios enviados desde el cliente, el estado "vencido" calculado en pantalla (se mantiene como lo ve el usuario, pero se deriva en la base).

---

## 1. Decisiones de diseño que se apartan o precisan el brief (para que las apruebes)

1. **Costo/precio por rol con vistas y RPC, no con RLS por columna.** RLS filtra *filas*, no columnas. Si `products` tiene `cost` y todos los roles son `authenticated`, "Mostrador no ve costos" solo se logra ocultando en UI (prohibido). Diseño:
   - Las tablas base no tienen `SELECT` para `authenticated` en lo sensible (`products`, `sale_items`, `sales`, …). Las escrituras tampoco (todo por RPC `security definer`).
   - El cliente lee vistas/RPC por rol (`products_v`, `search_products`, `sales_v`…) que devuelven `cost`/márgenes solo si `app_role() = 'dueno'` y `price` solo si el rol no es `deposito`; si no, la columna no existe en la respuesta (RPC separadas por rol donde conviene) o viene `null`.
   - Realtime solo sobre `stock_movements` (sin montos) y solo como señal para invalidar queries. Así no se filtra plata por el canal.
2. **Numeración sin huecos: tabla `doc_counters` con bloqueo de fila, no secuencias nativas.** Las `sequence` de Postgres *no son transaccionales*: si una venta falla después de `nextval`, queda un hueco. Para "sin huecos ni duplicados" uso `update doc_counters set last = last + 1 where type = $1 returning last` **dentro de la misma transacción de la RPC** (se pide al final, después de validar todo): si la transacción aborta, el número vuelve. Costo: las ventas se serializan un instante en ese UPDATE; a este volumen es irrelevante. Se prueba con pgTAP y con un test concurrente.
3. **Idempotencia en todas las RPC de escritura**, no solo `create_sale`: `idempotency_key uuid unique` en `sales`, `payments`, `quotes`, `goods_receipts`, `statements` y en los ajustes de stock. La RPC devuelve el documento ya creado si la clave existe (mismo usuario). El cliente genera la clave al abrir la pantalla/modal y la renueva solo tras éxito.
4. **El servidor pone los precios.** `create_sale` recibe `{product_id, qty}`, nunca precio ni costo. Toma `price`/`cost` de `products` bajo bloqueo y los congela en `sale_items`.
5. **Snapshots completos en los documentos:** `sale_items`/`quote_items` guardan además código, nombre, marca y pasillo (rubro). Si renombran un producto o lo cambian de estantería, el remito viejo y las métricas por rubro no cambian. También `balance_after` en `sales` y `payments` (el "saldo luego de esta venta/pago" que muestra el papel).
6. **`receipts` se llama `goods_receipts`** (ingresos de mercadería) para no confundirlo con los *recibos* de pago (`payments`).
7. **"Vencido" no se guarda**: `quotes.status` es `abierto|convertido`; la vista `quotes_v` expone `effective_status` con `vencido` cuando `abierto` y pasaron `valid_days`. No hace falta cron.
8. **Dos tablas nuevas pequeñas:** `aisles(letter, name)` (el prototipo agrupa estantes en pasillos A–D con nombre) y `doc_counters`. Más `backup_log`.
9. **Rubro = pasillo.** Las métricas "rubros" agrupan por pasillo (como en el prototipo: Filtros y lubricantes, Frenos, Encendido y eléctrico, Suspensión y distribución). Se congela en `sale_items.aisle`.
10. **Búsqueda:** columna `search_text` mantenida por trigger (`lower(unaccent(code||' '||name||' '||brand||' '||shelf||' '||coalesce(ean,'')))`) + índice GIN `gin_trgm_ops`; códigos con índice único b-tree para el camino rápido del escáner. Tabla de stock con paginación en servidor + virtualización (`@tanstack/react-virtual`, páginas de 100).
11. **Stock entero** (`integer`). El prototipo no usa fracciones (el aceite se vende por envase). Si Nico vende a granel, cambia (duda 17).
12. **Vistas "derivadas" en SQL, nunca guardadas:** `client_ledger`, `client_balance`, `client_aging` (FIFO), `product_stats`, `period_stats`, `cash_day`. FIFO en una sola consulta: por cada cargo ordenado por fecha, `restante = least(monto, greatest(acumulado_cargos − total_pagado, 0))`, luego se reparte en tramos 0-15 / 16-30 / 31-60 / +60 por días en zona Buenos Aires.
13. **Zona horaria:** todo "hoy/ayer/cierre" usa `(ts at time zone 'America/Argentina/Buenos_Aires')::date` vía función `ar_date()`; en JS un único módulo `lib/dates.ts` (Intl con esa zona), nunca `new Date()` suelto.
14. **Gestión de esquema:** solo `supabase/migrations/*.sql` con Supabase CLI. No voy a usar `apply_migration` del conector MCP ni el dashboard para el esquema (no deja el SQL versionado en el repo). Esto exige **Docker Desktop** en tu PC para `supabase start` y los tests (duda 12).

---

## 2. Plan por etapas (≈ 6 semanas)

### Etapa 0 · Cimientos (semana 1, entra en el pago de la Etapa 1)
Entregables verificables:
- Repo inicializado (rama `main`), Vite + React 18 + TS estricto, Tailwind v4 con los tokens del prototipo como variables CSS, Geist/Geist Mono **self-hosted** (los `woff2` ya están embebidos en el prototipo en base64: los extraigo a `public/fonts`).
- Supabase CLI inicializado, migraciones base (extensiones, roles, `profiles`, `business`, RLS de arranque, `audit_log`, `doc_counters`), tipos TS generados.
- Auth (email + contraseña), `app_role()`, guard por rol en rutas.
- Shell completo: barra lateral, barra superior, barra de pestañas inferior en celular, modales→hojas inferiores, toasts, tooltips, tema claro/oscuro, atajos (`Ctrl/⌘K`, `F2`, `/`), buscador global (esqueleto).
- Helper `Money` (centavos enteros, formato `$ 1.234.567` con espacio no cortable) con tests Vitest.
- CI (GitHub Actions): typecheck, lint, Vitest, `supabase test db`, Playwright.
- Deploy a Vercel con el subdominio.

### Etapa 1 · Stock (semanas 1–3)
Base de datos: `aisles`, `shelves`, `suppliers`, `products`, `stock_movements` (+trigger de stock, `verify_stock()`), `goods_receipts(+items)`, RPC `receive_stock`, `adjust_stock`(+lote para conteo), `upsert_product`, `move_shelf`, `search_products`, `import_products`, `reorder_plan`, vistas de alertas. RLS por rol. Seed demo (los 46 productos y 16 estantes del prototipo).
Pantallas (fieles al prototipo): Inicio (tarjetas de stock; las de plata llegan en Etapa 2/3), Stock (tabla, filtros, chips, orden, selección), ficha de producto (Resumen / Movimientos / Editar + ajuste), Nuevo producto (código autogenerado + código de barras Code 39 + campo EAN), Ingreso de mercadería escaneando (actualiza costo, avisa si sube >8 %), Pedido sugerido por proveedor (copiar + WhatsApp), Depósito (mapa, contar estantería, mover, etiqueta de estante), Etiquetas imprimibles, Importar Excel (UI), `scripts/import-products.ts`, campana de alertas (parte de stock).
Criterios de "listo":
- Escanear con lector (teclado + Enter) en Ingreso y buscador: foco automático, sonido, fila resaltada.
- `sum(stock_movements.qty) = products.stock` para todos (`verify_stock()` en test).
- Importar 20.000 filas con validación sin colgar el navegador; el script es repetible (2ª corrida no duplica).
- Tabla de stock fluida con 20.000 productos; búsqueda < 150 ms.
- Depósito no ve precios; Mostrador no ve costos (tests pgTAP + Playwright por rol).
Tests: Vitest (Money, Code 39, validador de importación, normalización de escáner), pgTAP (trigger, `receive_stock`, `adjust_stock`, RLS por rol, idempotencia), Playwright (ingreso con lector, conteo de estantería).

### Etapa 2 · Clientes y ventas (semanas 3–5)
Base de datos: `clients`, `sales`/`sale_items`, `payments`, `quotes`/`quote_items`, RPC `create_sale`, `register_payment`, `create_quote`, `convert_quote`, `upsert_client`, vistas `client_ledger`/`client_balance`/`client_aging`, bloqueo `for update` ordenado, `balance_after`, triggers de inmutabilidad, auditoría de límite de crédito/precios.
Pantallas: Nueva venta (escáner, carrito, cliente, contado/cuenta, descuento 0/3/5/10, barra de crédito, bloqueo por falta de stock, "quedará bajo el mínimo", ganancia estimada **solo Dueño**), remito automático al confirmar, Clientes (lista con filtros, detalle, cuenta corriente, compras, "qué compra", antigüedad), Nuevo/Editar cliente (saldo inicial + fecha), Registrar pago (todo/mitad, recibo), Presupuestos (guardar desde el carrito, 7 días, convertir en venta), resto de la campana de alertas (deudas vencidas, excedidos, presupuestos sin respuesta), tarjetas de Inicio de plata.
Criterios de "listo":
- Doble clic / reintento no duplica la venta (test).
- 20 ventas concurrentes sobre el mismo producto con stock 5 → exactamente 5 unidades vendidas, resto rechazado (test SQL con conexiones paralelas).
- Numeración correlativa sin huecos tras fallos forzados.
- `saldo = inicial + ventas a cuenta − pagos` coincide con el libro; aging FIFO verificado con casos a mano (pago parcial, pago > deuda, saldo inicial viejo).
- Cambiar el precio de un producto no altera remitos viejos.
Tests: Vitest (totales/redondeo del carrito), pgTAP (todas las RPC, FIFO, inmutabilidad, concurrencia), Playwright (venta con lector, pago, presupuesto→venta).

### Etapa 3 · Documentación y métricas (semanas 5–6)
- Documentos: lista con filtros, remito/presupuesto/recibo/resumen de cuenta en A4 (CSS `@media print`), "Imprimir / PDF", WhatsApp real (`wa.me`), `create_statement` (snapshot jsonb), búsqueda.
- Métricas (solo Dueño): `period_stats`, `product_stats`, ranking (unidades/ganancia/ventas), rubros, mejores clientes, plata en la calle, stock parado, entra/sale, comparación con el período anterior, gráfico por día. Todo en SQL.
- Cierre de caja (`cash_day`) con impresión.
- Ajustes: datos del negocio, reglas (días de deuda, margen mínimo, factor del pedido sugerido), usuarios y roles, backups (`backup_log`), tarjeta informativa de etapas adicionales (igual al prototipo), "Descargar todo en Excel", visor de auditoría.
- Cierre: README (puesta en marcha en 5 comandos), guía de VPS (Caddy + Supabase self-hosted + backups diarios fuera del servidor + script de restauración probado), `.env.example`, pasada de accesibilidad (foco, AA, teclado en tablas y buscador), prueba de migración cloud → VPS, datos reales vía `import-products.ts`.

Cada etapa termina con: migraciones aplicadas, seed demo, tests en verde y lista "qué probar a mano" en `docs/etapa-N-checklist.md`.

---

## 3. Esquema SQL propuesto (resumen ejecutable de las migraciones)

```sql
-- 0001 · base
create extension if not exists pg_trgm;
create extension if not exists unaccent;
create type app_role      as enum ('dueno','mostrador','deposito');
create type movement_type as enum ('venta','ingreso','ajuste');          -- + 'anulacion' si aprobás duda 3
create type pay_type      as enum ('contado','cuenta');
create type pay_method    as enum ('efectivo','transferencia');
create type quote_status  as enum ('abierto','convertido');

create table profiles (
  id uuid primary key references auth.users on delete cascade,
  name text not null, role app_role not null, active boolean not null default true,
  created_at timestamptz not null default now());

create table business (                                   -- una sola fila
  id smallint primary key default 1 check (id = 1),
  name text not null, owner_name text, cuit text, address text, phone text, email text,
  tax_condition text, pos_number text not null default '0001',
  settings jsonb not null default '{"debt_days":30,"min_margin_pct":25,"reorder_factor":2,"quote_valid_days":7,"doc_footer":""}');

create table doc_counters (doc_type text primary key, last_number bigint not null default 0);
-- doc_type: remito | presupuesto | recibo | resumen | ingreso

-- 0002 · depósito y productos
create table aisles  (letter char(1) primary key, name text not null);
create table shelves (code text primary key check (code ~ '^[A-Z]-[0-9]+$'),
                      aisle char(1) not null references aisles, name text not null, active boolean not null default true);
create table suppliers (id uuid primary key default gen_random_uuid(), name text not null unique,
                        phone text, notes text, active boolean not null default true);

create table products (
  id uuid primary key default gen_random_uuid(),
  seq bigint generated always as identity unique,
  code text generated always as ('REP-' || lpad(seq::text, 4, '0')) stored unique,   -- REP-0001
  ean text unique,                                    -- código del fabricante, opcional
  name text not null, brand text not null default '—',
  shelf text not null references shelves, supplier_id uuid references suppliers,
  min_stock integer not null default 0 check (min_stock >= 0),
  cost  numeric(14,2) not null default 0 check (cost  >= 0),
  price numeric(14,2) not null default 0 check (price >= 0),
  stock integer not null default 0 check (stock >= 0),   -- solo lo toca el trigger
  active boolean not null default true,
  search_text text not null default '',                  -- trigger: lower(unaccent(...))
  created_at timestamptz not null default now(), updated_at timestamptz not null default now());
create index products_search_trgm on products using gin (search_text gin_trgm_ops);
create index products_shelf on products (shelf);
create index products_stock_alert on products (stock, min_stock) where active;

create table stock_movements (
  id bigint generated always as identity primary key,
  product_id uuid not null references products,
  qty integer not null check (qty <> 0),                 -- con signo
  type movement_type not null, reason text,
  ref_type text, ref_id uuid,                            -- sale | goods_receipt | adjustment
  created_by uuid default auth.uid(), created_at timestamptz not null default now());
create index on stock_movements (product_id, created_at desc);
create index on stock_movements (ref_type, ref_id);
-- trigger AFTER INSERT: update products set stock = stock + new.qty where id = new.product_id
-- sin UPDATE ni DELETE (trigger que lanza excepción). verify_stock() devuelve los productos
-- cuyo stock <> coalesce(sum(qty),0): el test pgTAP exige cero filas.

create table goods_receipts (
  id uuid primary key default gen_random_uuid(), number bigint not null unique,
  supplier_id uuid references suppliers, ref text, total numeric(14,2) not null,
  idempotency_key uuid not null unique,
  created_by uuid default auth.uid(), created_at timestamptz not null default now());
create table goods_receipt_items (
  receipt_id uuid references goods_receipts, product_id uuid references products,
  qty integer not null check (qty > 0), unit_cost numeric(14,2) not null check (unit_cost >= 0),
  primary key (receipt_id, product_id));

-- 0003 · clientes, ventas, pagos, presupuestos
create table clients (
  id uuid primary key default gen_random_uuid(),
  name text not null, city text, phone text, tax_id text,
  credit_limit numeric(14,2) not null default 0 check (credit_limit >= 0),   -- 0 = sin límite
  opening_balance numeric(14,2) not null default 0, opening_date date,
  notes text, active boolean not null default true, search_text text not null default '',
  created_at timestamptz not null default now());

create table sales (
  id uuid primary key default gen_random_uuid(), number bigint not null unique,
  client_id uuid references clients,
  payment_type pay_type not null, payment_method pay_method,
  discount_pct numeric(5,2) not null default 0 check (discount_pct between 0 and 100),
  subtotal numeric(14,2) not null, total numeric(14,2) not null, cost_total numeric(14,2) not null,
  balance_after numeric(14,2),                               -- saldo del cliente luego de la venta
  quote_id uuid, idempotency_key uuid not null unique,
  created_by uuid default auth.uid(), created_at timestamptz not null default now(),
  check ((payment_type = 'cuenta' and client_id is not null and payment_method is null)
      or (payment_type = 'contado' and payment_method is not null)));
create table sale_items (
  id bigint generated always as identity primary key,
  sale_id uuid not null references sales, product_id uuid not null references products,
  product_code text not null, product_name text not null, product_brand text,   -- snapshot
  aisle char(1) not null,                                                         -- snapshot rubro
  qty integer not null check (qty > 0),
  unit_price numeric(14,2) not null, unit_cost numeric(14,2) not null);          -- snapshot

create table quotes (
  id uuid primary key default gen_random_uuid(), number bigint not null unique,
  client_id uuid references clients, discount_pct numeric(5,2) not null default 0,
  subtotal numeric(14,2) not null, total numeric(14,2) not null,
  valid_days integer not null default 7, status quote_status not null default 'abierto',
  converted_sale_id uuid references sales, idempotency_key uuid not null unique,
  created_by uuid default auth.uid(), created_at timestamptz not null default now());
create table quote_items (
  id bigint generated always as identity primary key, quote_id uuid not null references quotes,
  product_id uuid not null references products, product_code text not null, product_name text not null,
  product_brand text, qty integer not null check (qty > 0), unit_price numeric(14,2) not null);

create table payments (
  id uuid primary key default gen_random_uuid(), number bigint not null unique,
  client_id uuid not null references clients, amount numeric(14,2) not null check (amount > 0),
  method pay_method not null, note text, balance_after numeric(14,2),
  idempotency_key uuid not null unique,
  created_by uuid default auth.uid(), created_at timestamptz not null default now());

create table statements (
  id uuid primary key default gen_random_uuid(), number bigint not null unique,
  client_id uuid not null references clients, snapshot jsonb not null,   -- filas 60 días, saldo, tramos
  idempotency_key uuid not null unique,
  created_by uuid default auth.uid(), created_at timestamptz not null default now());

-- 0004 · auditoría y backups
create table audit_log (
  id bigint generated always as identity primary key, at timestamptz not null default now(),
  user_id uuid default auth.uid(), action text not null,           -- price_change, credit_limit, stock_adjust, shelf_move, ...
  table_name text not null, record_id text, before jsonb, after jsonb);
create table backup_log (id bigint generated always as identity primary key, finished_at timestamptz not null,
  ok boolean not null, size_bytes bigint, location text, note text);
```

**Inmutabilidad:** triggers `BEFORE UPDATE OR DELETE` que lanzan excepción en `sales`, `sale_items`, `payments`, `statements`, `quote_items`, `stock_movements`, `goods_receipt*`, `audit_log` (en `quotes` solo se permite pasar `abierto → convertido`, hecho por `convert_quote`). Además se revoca todo DML a `authenticated` en estas tablas.

**Vistas/funciones de lectura (todas con corte por rol):**
`client_ledger(client_id)` (cargos: saldo inicial en `opening_date` + ventas a cuenta; abonos: pagos; saldo corrido con `sum() over`) · `client_balance` · `client_aging(client_id)` (FIFO, 4 tramos, días en zona AR) · `product_stats(from,to)` (descuento prorrateado como hace el prototipo) · `period_stats(from,to)` (vendido, costo, ganancia, margen, ticket, contado, cobros, compras, entra/sale) · `cash_day(date)` (efectivo/transferencia ventas y cobros, a cuenta) · `quotes_v` (`effective_status`) · `alerts_summary()` (bajo mínimo, sin stock, deudas > N días, excedidos, presupuestos sin respuesta ≥ 3 días).

**RPC (todas `security definer`, `set search_path = public, pg_temp`, validan rol y reciben `idempotency_key`):**

| RPC | Qué hace, en una sola transacción |
|---|---|
| `create_sale(key, client, payment_type, method, discount, items[{product_id,qty}], quote_id?, allow_over_limit)` | idempotencia → rol → `select … from products where id = any(ids) order by id for update` (orden fijo = sin deadlocks) → valida activo y stock → toma precio/costo del servidor → calcula totales → límite de crédito (error `credit_limit_exceeded` con montos si no viene `allow_over_limit`) → pide número (`doc_counters`) → inserta venta/ítems/movimientos → `balance_after` → auditoría → devuelve la venta. Si trae `quote_id`, bloquea y marca el presupuesto. |
| `register_payment(key, client, amount, method, note)` | inserta pago + `balance_after`, número de recibo. Permite pagar de más (queda saldo a favor, como el prototipo avisa). |
| `receive_stock(key, supplier, ref, items[{product_id,qty,unit_cost}])` | ingreso + movimientos + actualiza `products.cost` al último costo; audita cambios de costo. |
| `adjust_stock(key, items[{product_id,new_qty}], reason)` | calcula diferencia bajo bloqueo, un movimiento `ajuste` por producto con diferencia, audita. Sirve para ajuste individual y conteo de estantería. |
| `create_quote(key, client, discount, items[])` / `convert_quote(key, quote, payment_type, method, allow_over_limit)` | presupuesto con número; convertir reusa el núcleo de `create_sale` y bloquea el presupuesto (no se convierte dos veces). |
| `create_statement(key, client)` | snapshot jsonb (últimos 60 días + tramos) con número. |
| `upsert_product / upsert_client / move_shelf` | CRUD con auditoría de precio, costo, límite de crédito y estantería. |
| `search_products(q, filter, shelf, sort, dir, limit, offset)` | camino rápido por código/EAN exacto; si no, trigram. Devuelve columnas según rol + total. |
| `import_products(rows jsonb, mode)` | valida y hace upsert por clave (duda 1); la usan la UI y el script. |
| `reorder_plan()` | agrupa por proveedor, cantidad = `max(min × factor − stock, 1)`. |

**Matriz de permisos propuesta (duda 4):**

| | Dueño | Mostrador | Depósito |
|---|:-:|:-:|:-:|
| Ver costos, márgenes, ganancia, métricas | ✅ | ❌ | ❌ |
| Ver precios | ✅ | ✅ | ❌ |
| Ver clientes / cuentas corrientes | ✅ | ✅ | ❌ |
| Vender, presupuestar, cobrar, documentos | ✅ | ✅ | ❌ |
| Stock (ver lista sin precio), ingresos, conteo, mover, etiquetas, importar | ✅ | ver (con precio) | ✅ |
| Editar precios / costos / límite de crédito | ✅ | ❌ | ❌ |
| Cierre de caja | ✅ | ✅ (sin costos) | ❌ |
| Ajustes, usuarios, auditoría, Excel | ✅ | ❌ | ❌ |

---

## 4. Estructura de carpetas

```
mastrocola-sistema/
├─ docs/
│  ├─ prototype/index.html            # fuente de verdad visual (no se toca)
│  ├─ PLAN.md   etapa-1-checklist.md …
│  └─ deploy-vps.md
├─ supabase/
│  ├─ config.toml
│  ├─ migrations/                     # 0001_base.sql, 0002_depot.sql, 0003_sales.sql, …
│  ├─ tests/                          # pgTAP: stock.test.sql, sales.test.sql, aging.test.sql, rls.test.sql, concurrency/…
│  ├─ seed.sql                        # demo: 46 productos, 16 estantes, 8 talleres, historial 30 días
│  └─ functions/                      # vacío salvo que apruebes la Edge Function (duda 2)
├─ src/
│  ├─ main.tsx · app/ (router, providers, layout: Sidebar, Topbar, TabBar, guards)
│  ├─ styles/ (tokens.css, base.css, print.css) · assets/fonts/
│  ├─ ui/            # Button, Input, Select, Badge, Tile, Card, Chip, Seg, Table, Modal/Sheet, Toast, Tooltip, Charts, Barcode39, Paper
│  ├─ lib/           # money.ts, dates.ts (AR), supabase.ts, scan.ts, sound.ts, whatsapp.ts, excel.ts, idempotency.ts, permissions.ts
│  ├─ domain/        # lógica pura testeada: cart-totals, code39, import-validate, phone-normalize, reorder-text
│  ├─ features/
│  │  ├─ auth/  home/  sales/  stock/  warehouse/  clients/  documents/  metrics/  settings/  search/  alerts/
│  │  └─ (cada una: api.ts · hooks.ts · components/ · routes.tsx · *.test.ts)
│  └─ types/database.ts              # generado por Supabase CLI
├─ e2e/              # Playwright: sale-scan.spec.ts, payment.spec.ts, receive.spec.ts, count.spec.ts, quote-to-sale.spec.ts
├─ scripts/          # import-products.ts, verify-stock.ts, create-user.ts, backup/ (backup.sh, restore.sh)
├─ deploy/           # Caddyfile, docker-compose.override.yml, env.vps.example
├─ .env.example  README.md  vercel.json  package.json  tsconfig.json  vite.config.ts  vitest.config.ts  playwright.config.ts
└─ .github/workflows/ci.yml
```
Un solo paquete (sin monorepo): `scripts/` importa `src/domain` (la misma validación de importación en UI y script) con `tsx`.

Librerías previstas (pocas): `react-router`, `@tanstack/react-query`, `@tanstack/react-virtual`, `@supabase/supabase-js`, `zod`, `@radix-ui/react-dialog` (foco atrapado y accesibilidad de modales/hojas, estilizado como el prototipo), `exceljs` (carga diferida, lectura y escritura de `.xlsx`). Gráficos: SVG propio como el prototipo.

---

## 5. Riesgos y dudas

### Dudas que necesito que me respondas (con mi propuesta por defecto; si decís "OK" a todo, sigo con ellas)

1. **Excel de carga: ¿qué es la columna "código"?** El brief dice código interno autogenerado (REP-0001) + EAN opcional. *Propuesta:* "código" del Excel = código del fabricante/EAN → se guarda en `ean` y es la **clave de upsert** (2ª corrida actualiza, no duplica); el `REP-xxxx` se genera la primera vez. Fila sin código → clave = nombre+marca normalizados. Stock: solo se carga como movimiento "Carga inicial" al crear; con `--sync-stock` genera ajustes por diferencia. ¿Tenés la planilla real o una muestra para ver sus datos sucios?
2. **Alta de usuarios desde Ajustes ("Invitar").** Crear usuarios requiere la clave `service_role`, que no puede estar en el navegador. Opciones: (a) **una** Edge Function `admin-users` (corre igual en Supabase self-hosted; solo Dueño); (b) solo por `scripts/create-user.ts` que corrés vos. *Propuesta:* (a), sin envío de mails: el Dueño crea el usuario con contraseña temporal y se la pasa en persona (evita depender de SMTP en la VPS). Me pediste avisar antes de usar Edge Functions: por eso pregunto.
3. **Anulaciones y devoluciones.** El brief nombra "anulaciones" en la auditoría, pero el prototipo no tiene botón de anular ni nota de crédito; hay un motivo "Devolución de cliente" solo como ajuste de stock. *Propuesta:* incluir `void_sale` y `void_payment` (solo Dueño, con motivo, contra-asiento de stock y de cuenta corriente, el documento queda con sello ANULADO, nada se borra). Si no lo querés ahora, lo dejo explícitamente fuera.
4. **Matriz de permisos** (tabla de la sección 3). En particular: ¿Mostrador puede ver Stock con precios y hacer el cierre de caja? ¿Quién puede ingresar mercadería (Depósito y Dueño)? Y el **Inicio por rol**, que el prototipo no define: Mostrador sin "Ganancia de hoy" (lo reemplazo por "Cobrado hoy"), Depósito solo con Stock/alertas.
5. **Redondeo.** Prototipo: total = `round(subtotal × (1 − desc))` en pesos enteros. *Propuesta:* mantengo pesos enteros en totales y descuentos (la UI nunca muestra centavos), pero guardo `numeric(14,2)` y calculo en centavos enteros con redondeo half-up.
6. **Presupuesto → venta: ¿a qué precio?** El prototipo recalcula con el precio de lista **actual** (el papel dice "precios sujetos a variación"). *Propuesta:* igual, pero avisar en pantalla si cambió el total respecto del presupuesto.
7. **Límite de crédito.** El prototipo deja "Vender igual" a cualquiera. *Propuesta:* lo puede confirmar Dueño y Mostrador, queda registrado en `audit_log`. ¿Preferís que solo el Dueño?
8. **Costo al ingresar mercadería:** el prototipo pone el **último costo**. *Propuesta:* igual (costo promedio ponderado queda fuera).
9. **Proveedores:** hoy el prototipo deduce el proveedor por la letra del pasillo. *Propuesta:* campo real `supplier_id` por producto, con alta/edición mínima de proveedores (nombre + WhatsApp) dentro de Stock → "Proveedores", cosa que el prototipo no muestra pero el pedido por WhatsApp necesita.
10. **Rubro = pasillo** (sección 1, punto 9). ¿Te sirve o querés rubros independientes de la ubicación?
11. **Hardware:** modelo del lector (verificar que lea Code 39 y no meta el teclado en otro idioma) y de la impresora de etiquetas / tamaño del rollo o la hoja. Defino el CSS de impresión recién con eso; hasta entonces uso 300×~120 px como el prototipo.
12. **Infraestructura:** ¿tenés Docker Desktop en esta PC? ¿Ya existe el proyecto Supabase (org/región) y el equipo de Vercel? ¿Qué subdominio usamos (p. ej. `sistema.<dominio>`) y quién controla el DNS? Para no cambiar la URL al migrar, la API también va en un subdominio propio en la VPS (`api.<dominio>`); mientras tanto la app apunta a `*.supabase.co` por variable de entorno.
13. **Pie legal de los documentos.** Hoy: "Documento interno de ejemplo, sin validez fiscal…". *Propuesta:* campo editable en Ajustes con valor por defecto "Documento no válido como factura".
14. **Cierre de caja:** el prototipo es un **reporte** (hoy/ayer) imprimible. *Propuesta:* lo implemento así, sin arqueo guardado ni conteo de billetes. Si querés un cierre persistido (efectivo contado vs. esperado), es una extensión que no está en el prototipo.
15. **Métricas por período:** el prototipo tiene Hoy / 7 días / 30 días. *Propuesta:* esas tres, comparando con el período anterior; rango de fechas libre queda fuera salvo que lo pidas.
16. **Resumen de cuenta:** cada vez que se genera consume un número (es un documento inmutable). *Propuesta:* mostrar vista previa y numerar recién al tocar "Emitir", para no quemar números por curiosidad.
17. **Unidades fraccionadas (litros a granel):** asumo enteros. Avisame si no es así: cambia tipos y UI.
18. Git: el repo está en `master` pero tu rama principal es `main`. *Propuesta:* renombro a `main` antes del primer commit.

### Riesgos técnicos
- **Lector y distribución de teclado:** muchos lectores "escriben" como teclado US; con teclado en español el guion de `REP-0001` puede salir como `'` o `-` distinto. Mitigación: normalizador de escaneo (acepta `REP0001`, `REP'0001`, minúsculas) y **probar con el lector real en la semana 1**.
- **Supabase free:** se pausa tras ~7 días sin actividad y no incluye backups; está bien para desarrollo, no para datos reales. Los datos reales se cargan recién en la VPS con el script.
- **Migración cloud → VPS:** el JWT/secretos cambian, así que todos tienen que volver a iniciar sesión; la URL de la API cambia (variable de build), la del frontend no. Los datos de demo no se migran: se vuelve a correr migraciones + `import-products.ts`. Hay que **ensayar la restauración** antes de salir.
- **Supabase self-hosted en VPS:** requiere ≥ 4 GB RAM, actualizaciones periódicas y vigilancia de disco; los backups diarios fuera del servidor son obligatorios (los escribe un cron que registra en `backup_log`). Es mantenimiento recurrente para Axtar.
- **Contención en la numeración:** el UPDATE de `doc_counters` serializa ventas; con decenas por día no importa, pero lo cubre un test de concurrencia.
- **Deadlocks en stock:** se evitan bloqueando productos siempre `order by id`.
- **RLS y rendimiento:** las políticas llaman a `(select app_role())` para que se evalúe una vez por consulta, no por fila.
- **Excel sucio** (precios con coma/punto, estanterías inexistentes, duplicados): la validación fila por fila es la parte más delicada; la planilla real es clave.
- **Impresión A4/etiquetas:** `window.print()` varía entre navegadores; se prueba en Chrome/Edge del depósito. PDF adjunto por WhatsApp queda para después.
- **Sin modo sin conexión:** si cae internet en el mostrador no se puede vender. No está en el alcance; lo dejo dicho para que Nico lo sepa.
- **Plazo:** 6 semanas son ajustadas para las 3 etapas + VPS. El mayor riesgo de calendario es lo que depende de terceros (planilla real, hardware, dominio, VPS). Conviene resolverlos en la semana 1.

---

## 6. Cómo sigo cuando me des el OK
1. Respondés las dudas (o decís "OK con las propuestas").
2. Arranco la Etapa 0 con commits chicos y tests, empezando por: repo + CI + tokens + `Money`, después Supabase + auth + roles, después el shell.
3. Al terminar cada etapa te dejo migraciones, seed, tests en verde y el checklist de prueba manual.
