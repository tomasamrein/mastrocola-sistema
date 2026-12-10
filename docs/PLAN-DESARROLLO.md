# Plan de desarrollo · lo que sigue

Base: el prototipo (`docs/prototype/index.html`), `docs/PLAN.md` (con los cambios acordados: un solo usuario, sin roles, devoluciones incluidas) y el estado real del código al 9/12/2026.
Se trabaja en tandas chicas: cada una termina con migraciones aplicadas, tests en verde, un commit y una lista de "qué probar a mano".

## 1. Dónde estamos

| Pantalla del prototipo | Estado |
|---|---|
| Inicio | Hecho a medias: tarjetas de stock. Faltan las de plata (llegan con ventas). |
| Stock (lista, filtros, ficha, alta, edición, importar Excel, etiquetas, eliminar) | **Hecho** |
| Contar stock / Ingreso masivo / Cargar códigos de barras (escaneo) | **Hecho** |
| Catálogo de proveedores (Arcore, Bramco, Andretich, RSF), elegir proveedor al escanear, buscar por nombre | **Hecho** (falta probar con lector y datos reales) |
| Depósito (mapa de estanterías, contar estantería, mover, etiqueta de estante) | Pendiente (hoy es una pantalla vacía) |
| Pedido sugerido por proveedor | Pendiente |
| Buscador global Ctrl/⌘K | Pendiente (hoy solo abre Stock) |
| Campana de alertas | Pendiente (parte de stock; el resto llega con clientes) |
| Nueva venta, Clientes, Presupuestos, Pagos | Etapa 2, sin empezar |
| Documentos, Métricas, Caja, Ajustes | Etapa 3, sin empezar |

Fuera de alcance (acordado): ARCA/AFIP, app nativa, módulo de compras, web catálogo, asistente de WhatsApp, actualizar listas de proveedor y comparar precios.

## 2. Tanda 0 · Cerrar lo del catálogo y dejar la base lista (1 a 2 días)

Casi todo es probar, no programar.

1. **Prueba con lector real** (Code 39 y EAN): escanear en Contar stock, Ingreso masivo y Cargar códigos. Verificar que el lector no cambia guiones ni teclado.
2. **Casos del catálogo a probar a mano:** EAN de un solo proveedor, EAN de varios (aparece el aviso para elegir), artículo de Bramco buscado por nombre, producto que no está en ninguna lista (alta manual), producto sin código de barras (código propio del diccionario, ej. CE-001, y etiqueta).
3. **Precio de venta.** Los catálogos traen costo de lista sin IVA, pero un producto necesita precio para vender. Decidir la regla (ver duda A) antes de la Etapa 2.
4. **Costos de los 71 productos de Arcore:** hoy están en 0. Recargar la lista de Arcore desde "Catálogo de proveedor" o completarlos.
5. **Configuración pendiente (no es código):** desactivar registros públicos en Supabase Auth, crear el usuario único, activar protección de contraseñas filtradas, vaciar productos de prueba antes de la carga real.
6. **Decisión de fondo:** el desarrollo y la carga real usan hoy el proyecto de nube. La carga real de datos conviene hacerla recién en la VPS (ver tanda 7).

## 3. Tanda 1 · Terminar la Etapa 1: Stock y Depósito (1 a 2 semanas)

Orden sugerido, de más a menos útil para arrancar a operar:

1. **Depósito** (`/deposito`): mapa de estanterías por pasillo con color de alerta, lista de la estantería elegida, "Contar estantería" (usa `adjust_stock` en lote), "Mover de estantería" (auditado) y etiqueta de estante para imprimir. Los productos ya tienen `shelf`; falta confirmar si la tabla de estantes y pasillos está cargada.
2. **Alertas** (campana): productos bajo el mínimo y sin stock. Los de deuda y límite de crédito se suman en la Etapa 2.
3. **Pedido sugerido** por proveedor: `reorder_plan()` con cantidad = `max(mínimo × factor − stock, 1)`, copiar al portapapeles y WhatsApp (`wa.me`). Necesita teléfono del proveedor: alta/edición mínima de proveedores.
4. **Ingreso desde Excel de compras:** queda esperando una planilla real del cliente.
5. **Buscador global Ctrl/⌘K:** productos, y clientes cuando existan. Las acciones rápidas del prototipo ("Ir a…").
6. **Inicio:** tarjetas de stock con datos reales (valor del stock a costo, productos sin contar, alertas).

Criterios de "listo": `sum(stock_movements) = products.stock` en todos los productos (test), búsqueda de menos de 150 ms con el catálogo completo, estantería contada ajusta solo lo que difiere.

## 4. Tanda 2 · Etapa 2: Clientes (3 a 5 días)

Clientes primero, porque la venta los necesita y es lo más simple de probar.

- Tablas: `clients` (nombre, ciudad, teléfono, CUIT, límite de crédito, saldo inicial con fecha, notas).
- Pantallas: lista con filtros (con deuda, vencidos, excedidos), nuevo/editar, detalle con cuenta corriente (libro: saldo inicial + ventas a cuenta − pagos).
- Vistas: `client_ledger`, `client_balance`, `client_aging` (FIFO en 4 tramos: 0-15, 16-30, 31-60, +60 días, en zona Buenos Aires).
- Tests: saldo = libro, FIFO con pago parcial, pago mayor a la deuda y saldo inicial viejo.

## 5. Tanda 3 · Nueva venta y remito (1 a 2 semanas)

Es el corazón del sistema.

- `create_sale` (RPC transaccional): bloqueo de productos ordenado por id, el servidor pone precio y costo, descuento (0/3/5/10), contado o cuenta corriente, límite de crédito, número de remito correlativo sin huecos (`doc_counters`), snapshot de código, nombre, marca, estantería, precio y costo, idempotencia.
- Pantalla: escaneo, carrito, cliente, barra de crédito, bloqueo por falta de stock, aviso de "quedará bajo el mínimo", ganancia estimada.
- Remito automático al confirmar.
- Tests: doble clic no duplica; 20 ventas concurrentes con stock 5 venden exactamente 5; numeración sin huecos tras fallos forzados; cambiar el precio no altera remitos viejos.
- **IVA:** ver duda B. Cambia la forma del remito, conviene decidirlo antes de empezar.

## 6. Tanda 4 · Pagos, presupuestos y devoluciones (1 semana)

1. **Registrar pago** (`register_payment`): se imputa al más viejo, recibo numerado, permite saldo a favor.
2. **Presupuestos:** `create_quote` y `convert_quote` (vigencia de 7 días, estado "vencido" derivado, aviso si cambió el total al convertir).
3. **Devoluciones** parcial o total sobre un remito (`create_return`): documento propio numerado, repone stock, baja la cuenta corriente o sale como reintegro de caja, valorada al precio de la venta original. Más anular un pago con motivo. Nada se borra y todo queda en `audit_log`.
4. Completar la campana: deudas vencidas, clientes excedidos, presupuestos sin respuesta.

## 7. Tanda 5 · Etapa 3: Documentos y Ajustes (1 semana)

- **Documentos:** lista con filtros, remito, presupuesto, recibo y resumen de cuenta en A4 (`@media print`), "Imprimir / PDF", WhatsApp con `wa.me`. El resumen se numera recién al emitirlo, no en la vista previa.
- **Ajustes:** datos del negocio, reglas (días de deuda, margen mínimo, factor del pedido sugerido, pie de los documentos), visor de auditoría, "Descargar todo en Excel", estado de las copias de seguridad (se lee de `backup_log`, sin fingir).

## 8. Tanda 6 · Métricas y Caja (1 semana)

Todo calculado en SQL: vendido, costo, ganancia y margen por Hoy / 7 días / 30 días contra el período anterior; ranking de productos; rubros (por pasillo); mejores clientes; plata en la calle; stock parado; gráfico por día. Cierre de caja como reporte imprimible (efectivo, transferencia y cuenta corriente).

## 9. Tanda 7 · Puesta en producción (1 semana, con tiempos de terceros)

VPS con Caddy y Supabase self-hosted, backups diarios fuera del servidor con script de restauración **probado**, migración de la nube a la VPS (todos vuelven a iniciar sesión), carga real de productos y catálogos en la VPS, prueba de impresora y lector reales, pasada de accesibilidad (foco, teclado, contraste), README de puesta en marcha y guía del VPS. Esta tanda depende de que existan el servidor, el dominio y el hardware: conviene pedirlos con anticipación.

## 10. Transversal (en cada tanda)

- Tests con cada cambio: Vitest para la lógica pura, SQL para las RPC y Playwright para los flujos con lector.
- Migraciones solo por archivo en `supabase/migrations`, con `grant execute` a `authenticated` en cada función nueva.
- Actualizar `CLAUDE.md` al cerrar cada tanda.
- Una lista de "qué probar a mano" por etapa en `docs/etapa-N-checklist.md`.

## 11. Dudas para decidir antes de la tanda que las necesita

| | Duda | Propuesta | Antes de |
|---|---|---|---|
| A | **Precio de venta.** Los catálogos traen costo de lista sin IVA. ¿Cómo se arma el precio? | Margen por defecto configurable en Ajustes (por ejemplo, costo × 1,40), editable por producto. Se aplica al pasar un producto del catálogo al sistema. | Tanda 3 |
| B | **IVA en la venta.** Nico agrega el IVA al vender. ¿Cómo se refleja en el remito? | Remito "sin validez fiscal" con subtotal, IVA 21 % y total, y precio guardado sin IVA. ARCA sigue fuera de alcance. | Tanda 3 |
| C | **Costo de una pieza en varios proveedores.** Al pasar un producto al sistema se toma el costo del proveedor elegido. ¿Y si después se compra a otro? | El ingreso de mercadería actualiza el costo al último, como en el prototipo. | Tanda 1 |
| D | **Redondeo.** Totales en pesos enteros, guardados con 2 decimales. | Como en el prototipo (half-up). | Tanda 3 |
| E | **Límite de crédito.** El prototipo deja "Vender igual" a cualquiera. | Con un solo usuario, se permite y queda registrado en `audit_log`. | Tanda 3 |
| F | **Hardware.** Modelo del lector y la impresora, tamaño de etiqueta. | Probar con el lector real en la tanda 0 y definir el CSS de impresión con la impresora. | Tanda 0 / 7 |
| G | **Planilla de compras del cliente** para el ingreso desde Excel. | Pedirla ya: es lo único de la tanda 1 que depende de un tercero. | Tanda 1 |
| H | **Infraestructura:** VPS, dominio y subdominio. | Resolver mientras se desarrollan las tandas 2 a 6. | Tanda 7 |

## 12. Orden resumido

0. Probar el catálogo y la configuración → 1. Depósito, alertas y pedido sugerido → 2. Clientes → 3. Venta y remito → 4. Pagos, presupuestos y devoluciones → 5. Documentos y Ajustes → 6. Métricas y Caja → 7. VPS y salida.

Las tandas 0 y 1 son lo que ya está en marcha y alcanza para empezar a operar el stock. Con la tanda 3 el sistema ya vende. Las tandas 5 y 6 se pueden reordenar según lo que más urgencia tenga Nico.
