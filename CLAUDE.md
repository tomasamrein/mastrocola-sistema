# Sistema Mastrocola · Axtar Studio

Sistema de gestión a medida para Mastrocola Repuestos (distribuidora de autopartes, Santa Fe, Argentina).
Stock con código de barras y estanterías, clientes con cuenta corriente, ventas con lector, remitos/presupuestos/recibos/resúmenes y métricas.

## Fuente de verdad
- `docs/prototype/index.html`: prototipo navegable. Diseño, flujos y copy salen de ahí.
- Fuera de alcance: ARCA/AFIP, app nativa, módulo de compras, web catálogo, asistente de WhatsApp.

## Stack
Vite + React + TypeScript estricto · React Router · TanStack Query · Tailwind v4 (tokens del prototipo) · Supabase (Postgres, Auth, RLS, Realtime) con migraciones en `supabase/migrations` · Vitest + Playwright.
Producción: VPS con Caddy + Supabase self-hosted. No usar features exclusivas de Supabase cloud.

## Reglas de dominio
- Dinero: numeric(14,2) en DB, centavos enteros en JS, nunca float. Formato es-AR.
- Stock = libro de movimientos (`stock_movements`); `products.stock` lo mantiene un trigger. Nunca editar stock directo.
- Saldo de cliente se calcula del libro; pagos se imputan al más viejo (FIFO).
- Operaciones críticas (venta, pago, ingreso, ajuste, presupuesto) = RPC transaccionales con bloqueo de filas e idempotencia.
- Documentos inmutables con snapshot de precio y costo. Numeración correlativa por tipo, formato 0001-00000123.
- Un solo negocio y un solo usuario (sin roles ni multi-tenant por ahora). Acceso protegido con login + RLS. Zona horaria America/Argentina/Buenos_Aires.
- Auditoría en `audit_log` para precios, límites, ajustes, devoluciones y anulaciones.
- Devoluciones (parciales o totales) sobre un remito: documento propio, reponen stock y bajan la cuenta corriente o salen como reintegro de caja. Nada se borra.

## Convenciones
- UI en español rioplatense ("vos"), sin jerga técnica.
- Commits chicos, con tests. Esquema solo por migraciones.
- Antes de cambiar arquitectura o agregar dependencias grandes, preguntar.
- Atajos a conservar: Ctrl/⌘+K buscador global, F2 nueva venta, "/" buscar.
- Lector de código de barras = teclado: el campo de escaneo siempre tiene el foco y Enter confirma.

## Etapas (cuotas)
1. Stock (semanas 1-2): productos, estanterías, lector, alertas, ingreso, conteo, etiquetas, importación Excel.
2. Clientes y ventas (semanas 3-4): cuentas corrientes, venta con lector, pagos, presupuestos.
3. Documentación y métricas (semanas 5-6): documentos imprimibles, métricas, caja, ajustes, backups.

## Comandos
- `npm run dev` · `npm run build` · `npm run typecheck` · `npm test` (Vitest) · `npm run test:e2e` (Playwright: usa `E2E_EMAIL`/`E2E_PASSWORD` de `.env.local`, un usuario de prueba aparte; corre en el puerto 5199 y limpia lo que crea).
- Tests SQL: `supabase/tests/*.test.sql`, con `npm run test:sql` (necesita `SUPABASE_DB_URL`) o con el conector de Supabase (bloque DO que termina en `raise exception 'TESTS_OK…'`; ese "error" es el éxito y deshace los datos).
- Migraciones: archivos en `supabase/migrations/`, aplicadas con el conector (`apply_migration`). Funciones nuevas nacen sin permiso: cada migración otorga `execute` a `authenticated`.

## Estado y decisiones
- Plan completo y cambios acordados: `docs/PLAN.md`.
- Sin Docker en la PC de desarrollo: se trabaja contra un proyecto Supabase de desarrollo en la nube.
- Prioridad actual: cargar productos y contabilizar el stock actual del depósito.

## Estado actual (Etapa 1, casi completa; lo que falta probar a mano está en `docs/etapa-1-checklist.md`)
- Proyecto Supabase de desarrollo: `mastrocola-sistema` (ref `hvgszfpijenpegzoeejf`, sa-east-1). Config en `.env.local` (ignorado; ver `.env.example`). Deploy en Vercel lo hace Tomás con `VITE_SUPABASE_URL` y `VITE_SUPABASE_PUBLISHABLE_KEY` (el código acepta también el nombre viejo `VITE_SUPABASE_ANON_KEY`). CI en GitHub Actions: typecheck, test y build.
- Hecho: login, lista de productos con filtros y estados (sin contar / sin stock / bajo / ok), ficha, alta y edición, importación de Excel (.xlsx, con validación por fila, idempotente), etiquetas Code 39 (copias por producto y columnas elegibles, para recortar), conteo inicial por escaneo, vincular el código de barras del fabricante (`products.ean`) al contar, ingreso masivo por escaneo (`receive_goods`), eliminar productos (`delete_products`: sin historial se borra, con historial se archiva con `active=false`; nunca se borra el libro).
- Flujo de trabajo acordado: 1) importar nombres y precios desde Excel; 2) escanear producto por producto, vinculando su código y sumando la cantidad inicial (Contar stock); 3) en marcha: ingresos con "Ingreso masivo" escaneando, o desde Excel de compras (pendiente: falta una planilla de ejemplo del cliente).
- Estado "sin contar" = `counted_at is null`. El stock solo se mueve por `stock_movements` (RPC `adjust_stock`, `receive_goods`, `import_products`).
- Trampas conocidas: supabase-js omite argumentos `undefined` en los RPC y puede no resolver la firma, enviar `null` explícito. El código propio ya NO es REP-0001: sale del diccionario (tabla `dictionary`, entradas armadas a mano con prefijo de 2 a 5 letras, ej. Correa elástica = CE → CE-001, CE-002…; Code 39). Un producto sin clasificar no tiene código hasta que se le asigna entrada (`assign_dictionary`) y después no cambia. El EAN del envase va aparte en `products.ean` y es único. Proveedores: `products.supplier_id`; `import_products` reconoce un producto del mismo proveedor por su código (`internal_ref`) para reimportar listas y actualizar costos. Listas de proveedor (ej. Arcore, 27.306 filas CSV): el "Precio" se carga como costo.
- Catálogo de proveedores (reemplaza al catálogo oculto en `products`): tabla `catalog_items` (proveedor + código + marca, EAN de 8 a 14 dígitos, `cost` = precio de lista sin IVA, null = sin precio). Se carga desde Stock → "Catálogo de proveedor" (`import_catalog`, tandas de 1.000; reconoce Bramco, Andretich y RSF por sus columnas; `src/domain/catalog-import.ts`). Al escanear un código que no es producto, `find_catalog` lo busca: un solo proveedor con EAN igual pasa directo (`adopt_catalog_item`), varios → modal para elegir cuál se carga. El producto queda con `supplier_id`, `cost` y `catalog_item_id`. Actualizar listas y comparar precios queda fuera de alcance por ahora. Tests SQL: `supabase/tests/catalogo.test.sql`.
- (Anterior, ya migrado al catálogo) Catálogo oculto: `products.stocked` (false = solo en catálogo, no aparece en la lista ni en los contadores salvo al buscar/escanear o con el filtro "Catálogo"); pasa a true solo con el primer movimiento de stock. Lo importado desde proveedores entra oculto. Códigos propios para productos sin código de barras: salen siempre del diccionario (CE-001…, Code 39) al clasificarlos (Stock → Etiquetas, ficha o "Clasificar"); la serie MAS (`assign_own_codes`) ya no se ofrece en la app. Stock → Catálogo lista todo `catalog_items` (`list_catalog`, con búsqueda, proveedor y "Cargar al sistema"). El valor del stock se muestra solo a costo y solo cuando hay costos cargados. Etiqueta = solo nombre y código de barras, sin precio. Si un código escaneado no está en ninguna lista, se crea a mano como "Sin proveedor" (botón en el selector de producto).
- Hecho (dic 2026): Depósito (`/deposito`: mapa por pasillo con alertas, contar estantería, mover, etiqueta de estante sin código de barras (“Estantería A-1” + categoría); RPC `shelf_overview`), campana de pendientes, Pedido sugerido (`/stock/pedido`, RPC `reorder_plan`, copiar y WhatsApp con `src/domain/reorder.ts`), buscador global Ctrl/⌘K y "/" (`CommandPalette`), `?ficha=<id>` abre la ficha en Stock.
- Clientes (Etapa 2, tanda 2): `/clientes` con lista + detalle (filtros con deuda / vencidos / excedidos, cuenta corriente, antigüedad FIFO 0-15/16-30/31-60/+60, límite de crédito: 0 = sin límite). Tablas/vistas: `clients`, `client_ledger` (hoy solo saldo inicial; ventas y pagos se suman a esa vista), `client_balance`, `client_open_debits`; RPC `upsert_client`, `list_clients`, `client_aging`. Clientes no se borran, se archivan (`active=false`). El FIFO con pagos reales se testea cuando existan los pagos (tests: `supabase/tests/clientes.test.sql`).
- Ventas y cobranzas (Etapa 2, tanda 3): `/venta` (F2): escaneo con el lector, carrito, cliente con buscador, contado (efectivo/transferencia) o cuenta corriente, descuento 0/3/5/10, barra de crédito, aviso "quedará bajo el mínimo", ganancia estimada, remito imprimible al confirmar. Tablas `sales`, `sale_items` (snapshot de código, nombre, marca, pasillo, precio y costo), `payments`, todas inmutables. RPC `create_sale` (idempotente, bloquea cliente y productos en orden fijo, precio y costo del servidor, total a peso entero half-up, límite de crédito: falla con hint `credit_limit_exceeded` y se reintenta con `p_allow_over_limit` + auditoría `sale_over_limit`), `register_payment` (pago a favor permitido; FIFO sale del libro), lecturas `get_sale`, `client_sales`, `client_products`. `client_ledger` ya suma ventas a cuenta (debe) y pagos (haber). Detalle de cliente con acciones Registrar pago / Nueva venta, pestañas Cuenta corriente / Compras / Qué compra y remito reimprimible. Tests: `supabase/tests/ventas.test.sql`, `src/domain/cart.test.ts`, `e2e/venta.spec.ts` (las ventas no se borran: deja remitos de prueba en el proyecto de desarrollo). El lector puede mandar lecturas más rápido que el re-dibujado de React: el carrito se lee de una ref (`linesRef`).
- Inicio personalizable (Etapa 2, tanda 4): `/` es una grilla de 12 columnas con módulos (`src/domain/dashboard.ts`: catálogo `WIDGETS`, `normalizeLayout`, `addWidget`, `removeWidget`; módulos en `src/features/home/widgets.tsx`, registro `WIDGET_VIEWS`). Con "Personalizar inicio" se arrastran, se redimensionan, se quitan y se agregan (`react-grid-layout` v2, dependencia aprobada por Tomás); en pantallas de menos de 760 px se apilan sin editar. El diseño se guarda por usuario en `dashboard_layouts` (RLS, jsonb validado por `normalizeLayout`; copia en localStorage para no parpadear; guardado con espera de 700 ms). Un módulo nuevo del catálogo NO se agrega solo al diseño guardado: aparece en "Agregar módulo". Lecturas: `dashboard_sales_series(p_days)` y `dashboard_money()` (hoy, por cobrar, quién te debe, lo más pedido, actividad). Para sumar un módulo: entrada en `WIDGETS` + vista en `WIDGET_VIEWS` + test. Tests: `src/domain/dashboard.test.ts`, `e2e/inicio.spec.ts`, `supabase/tests/inicio.test.sql` (escrito, falta correrlo con el conector).
- **Pendiente de Clientes (pedido por Tomás, completar después):** botón y documento "Resumen de cuenta" imprimible/numerado (`create_statement`, vista previa y numerar al emitir), recibo de pago imprimible (hoy el pago solo muestra el número), WhatsApp real del remito/resumen, última compra y filtros "sin comprar hace X días". Cerrar la paridad con el prototipo (`docs/prototype/index.html`, VIEWS.clientes).
- Pendiente Etapa 2: presupuestos (guardar desde el carrito, 7 días, convertir en venta), devoluciones sobre remito (`create_return`), anular pago (`void_payment`). Pendiente Etapa 1: importación de compras desde Excel (falta la planilla del cliente). Etapa 3 sin empezar.
- Registro cerrado a nivel base de datos: trigger `guard_user_signup` + tabla `allowed_emails` (para sumar un usuario, primero insertar su correo ahí). Aun así conviene desactivar el registro público en el panel de Auth.
- Pendiente de configuración (no es código): activar protección de contraseñas filtradas; vaciar los productos de prueba y reiniciar la numeración REP antes de la carga real; probar lector e impresora reales; consultar al cliente si usa código interno.
