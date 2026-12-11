# Sistema Mastrocola · Avance de esta etapa

Ya se puede vender, cobrar y llevar la cuenta de cada cliente dentro del sistema, además de todo lo de stock que estaba listo. Esto es lo que se sumó.

## Vender (Nueva venta, tecla F2)
- Se escanea el repuesto con el lector (cada lectura suma una unidad) o se busca por nombre.
- Se elige el cliente, contado (efectivo o transferencia) o cuenta corriente, y un descuento del 0, 3, 5 o 10 %.
- Antes de confirmar se ve cuánto debe el cliente, cuánto queda disponible de su límite, qué repuestos quedan bajo el mínimo y cuánta ganancia deja la venta.
- Si la venta pasa el límite de crédito, el sistema avisa y pide confirmar. Queda registrado.
- Al confirmar, el stock baja solo y sale el remito para imprimir. Si algo falla o se toca dos veces el botón, no se duplica nada.

## Cobrar y cuenta corriente
- **Registrar un pago:** total, la mitad o el monto que sea. El pago cubre primero la deuda más vieja. Si pagan de más, queda saldo a favor.
- **Ficha del cliente:** saldo, límite, disponible, última compra, deuda por antigüedad (0-15, 16-30, 31-60 y más de 60 días), cuenta corriente movimiento por movimiento, compras recientes y qué repuestos se lleva más.
- **Anular un pago** (con motivo): la deuda vuelve como estaba y el pago queda tachado en el historial. Nada se borra.

## Presupuestos
- Se guardan desde el carrito, valen 7 días y se pueden imprimir.
- Un presupuesto se convierte en venta con un toque, con los precios de ese día, y avisa si el total cambió. No se puede convertir dos veces.

## Devoluciones
- Desde el remito se devuelven los repuestos que vuelven, en parte o todos, con un motivo.
- Los repuestos vuelven al stock y la plata baja la cuenta del cliente, o sale como reintegro si había sido contado.
- La devolución es un documento propio con número, listo para imprimir.

## Inicio personalizable
- Es un tablero con módulos: ventas de hoy, ganancia, lo que hay para cobrar, quién debe, lo más pedido, actividad reciente, presupuestos abiertos, pendientes y lo que hay que reponer.
- Nico puede arrastrar cada módulo, cambiarle el tamaño, sacarlo o agregar otros desde una galería con vista previa. El acomodo queda guardado en su usuario.

## Otras mejoras
- La etiqueta de estantería ahora dice solo "Estantería A-1" y la categoría, sin código de barras.
- Todos los documentos (remitos, presupuestos, devoluciones) guardan los precios del día en que se hicieron: cambiar un precio después no los modifica.

## Qué necesitamos de ustedes
- Probar con el lector de códigos y la impresora reales en el local (todavía no se probaron).
- Definir la lista de estanterías y las categorías que guarda cada una.
- Los datos del negocio para el encabezado de los remitos: dirección, teléfono y CUIT.
- La planilla de compras que usan hoy, para poder cargar los ingresos desde Excel.

## Lo que sigue
1. Resumen de cuenta imprimible para mandar a cada cliente, recibo de pago y envío por WhatsApp.
2. Pantalla de documentos con todo lo emitido y búsqueda.
3. Cierre de caja del día.
4. Métricas (cuánto se vende, cuánto se gana, qué se mueve) y ajustes del negocio, con copias de seguridad.
5. Limpieza de los datos de prueba y puesta en marcha.
