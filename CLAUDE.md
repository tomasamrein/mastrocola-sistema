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
- `npm run dev` · `npm run build` · `npm run typecheck` · `npm test` (Vitest).
- Base de datos, seed e importación: se agregan al armar Supabase.

## Estado y decisiones
- Plan completo y cambios acordados: `docs/PLAN.md`.
- Sin Docker en la PC de desarrollo: se trabaja contra un proyecto Supabase de desarrollo en la nube.
- Prioridad actual: cargar productos y contabilizar el stock actual del depósito.
