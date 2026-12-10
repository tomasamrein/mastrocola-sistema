# Etapa 1 · Qué probar a mano

Lo automático (Vitest, SQL y Playwright) cubre la lógica y los flujos básicos. Esto es lo que solo se puede probar con el hardware y los datos reales.

## Lector de código de barras
- [ ] En **Contar stock**, escanear un código Code 39 propio (ej. CE-001): el guion llega bien y suma 1.
- [ ] Escanear un EAN de envase: lo encuentra, o ofrece vincularlo, o lo busca en el catálogo de proveedores.
- [ ] El campo de escaneo mantiene el foco después de cada lectura y después de cerrar un modal.
- [ ] **Ingreso masivo**: escanear de corrido varias veces y confirmar; el stock sube la cantidad escaneada.
- [ ] **Cargar códigos de barras**: vincular el EAN del fabricante a un producto.

## Impresora
- [ ] **Etiquetas de producto**: nombre y código legibles, el lector las lee impresas; ajustar tamaño de etiqueta.
- [ ] **Etiqueta de estante** (Depósito → elegir estante → "Etiqueta del estante"): dice "Estantería A-1" y la categoría que guarda, sin código de barras.

## Catálogo de proveedores
- [ ] EAN que está en un solo proveedor: pasa directo al sistema.
- [ ] EAN que está en varios proveedores: aparece el aviso para elegir.
- [ ] Artículo de Bramco buscado por nombre.
- [ ] Producto que no está en ninguna lista: alta manual "Sin proveedor".
- [ ] Producto sin código de barras: se clasifica en el diccionario y recibe su código (ej. CE-001) y etiqueta.
- [ ] Recargar costos de los 71 productos de Arcore (hoy en 0).

## Depósito, alertas, pedido y buscador
- [ ] Depósito: asignar estantería a varios productos desde Stock; el mapa se actualiza y colorea según stock.
- [ ] **Contar estantería**: cargar lo contado; solo se ajusta lo que difiere y queda en el historial del producto.
- [ ] **Mover** un producto de estantería; queda auditado.
- [ ] Campana: muestra lo que hay que reponer y cuántos faltan contar.
- [ ] **Pedido sugerido**: cantidades razonables; cargar el teléfono de un proveedor y abrir WhatsApp con el texto.
- [ ] Ctrl/⌘ K y "/" abren el buscador; flechas y Enter; F2 va a Nueva venta.

## Configuración (no es código)
- [ ] Desactivar el registro público en Supabase Auth (el trigger `guard_user_signup` ya lo bloquea en la base).
- [ ] Activar la protección de contraseñas filtradas.
- [ ] Vaciar los productos de prueba antes de la carga real.
- [ ] Usuarios de prueba: `e2e-test@mastrocola.local` es solo para Playwright; borrarlo de Auth y de `allowed_emails` antes de producción.
- [ ] Consultar al cliente si usa código interno y pedirle la planilla de compras (para el ingreso desde Excel).
