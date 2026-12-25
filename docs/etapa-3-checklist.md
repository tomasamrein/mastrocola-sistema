# Etapa 3 · lo que falta probar a mano

## Documentos
- [ ] `/documentos` lista remitos, presupuestos, recibos, devoluciones y resúmenes, el más nuevo arriba; los chips muestran cuántos hay de cada tipo.
- [ ] Buscar por cliente ("taller juan") o por número ("00000123"): las palabras valen en cualquier orden, sin tildes.
- [ ] Tocar una fila abre el documento correcto (remito, presupuesto, recibo, devolución o resumen) y se puede imprimir.
- [ ] Un recibo anulado figura "Anulado" con el importe tachado.
- [ ] "Resumen de cuenta" → elegir cliente → vista previa → Emitir: aparece arriba en la lista.
- [ ] Con más de 50 documentos aparece "Ver más".

## Cierre de caja
- [ ] `/caja` (también en el menú, en Accesos rápidos del Inicio y en Ctrl/⌘K "cierre de caja"): Hoy, Ayer u otro día con el calendario.
- [ ] Efectivo en caja = ventas de contado en efectivo + cobros en efectivo − reintegros en efectivo. Lo mismo para transferencias.
- [ ] Las ventas a cuenta corriente se informan, pero no suman a la caja. Un pago anulado no cuenta.
- [ ] "Imprimir cierre" sale prolijo en una hoja.
- [ ] En el celular: menú "Más" → Documentos abre Documentos (antes abría Presupuestos) y aparece "Cierre de caja".

## Ajustes
- [ ] Completar los datos reales del negocio con Nico (nombre, CUIT, condición de IVA, dirección, teléfono): salen en el encabezado de remitos, recibos, presupuestos, devoluciones y resúmenes. El CUIT inválido no se guarda.
- [ ] Cambiar los días para marcar deuda vencida (p. ej. 45) y ver que cambian los vencidos en Clientes y en el Inicio.
- [ ] Cambiar el factor del pedido sugerido y ver que cambian las cantidades en Stock → Pedido sugerido.
- [ ] Leyenda al pie: escribir una y ver que sale en un remito impreso; vacía vuelve a "Documento interno, sin validez fiscal."
- [ ] Historial de cambios: cambiar un precio y verlo arriba con antes → después; filtros por tipo.
- [ ] Descargar Productos, Clientes y Movimientos: abren en Excel con tildes y comas decimales bien.
- [ ] Claro / Oscuro.

## Métricas
- [ ] Hoy / 7 días / 30 días: Vendido, Ganancia (con margen) y Ticket promedio, con la flecha contra el período anterior.
- [ ] Todo es neto de devoluciones: devolver un repuesto baja lo vendido, la ganancia y el ranking.
- [ ] Ventas por día: barras con costo y ganancia; "hoy" resaltado.
- [ ] Entra: ventas de contado + cobros − reintegros. Se aclara lo vendido a cuenta y las unidades ingresadas (no hay costo de compra: el módulo de compras está fuera de alcance).
- [ ] Ranking por unidades, ganancia o ventas; tocar un producto abre su ficha.
- [ ] Rubros = pasillo de la estantería (completar estanterías y pasillos con Nico para que tenga sentido).
- [ ] Mejores clientes (abre el cliente), plata en la calle por antigüedad y stock parado (sin ventas en 30 días, a costo).

## WhatsApp
- [ ] Remito, presupuesto, recibo y resumen emitido tienen botón "WhatsApp": abre el chat del cliente con el detalle escrito (artículos, total, saldo o vigencia).
- [ ] Cliente sin teléfono o con un fijo: el botón queda gris y explica por qué. Cargar el celular con característica (342 555-1234).

## Clientes e Inicio
- [ ] La lista muestra cuándo compró cada uno ("compró hace 12 días", "sin compras").
- [ ] Filtro "Sin comprar hace 30 días": los que no compran hace más de 30 días o nunca compraron, el más viejo arriba.
- [ ] Inicio → Personalizar → Agregar módulo: "Caja del día" (abre el cierre de caja) y "Clientes sin comprar".

## Ingresos con costo e importación de compras (25/12)
- [ ] Ingreso de mercadería: cada renglón trae el costo actual; cambiarlo actualiza el costo del producto al confirmar (queda en el historial). Si sube más de 8 % avisa con el margen que queda.
- [ ] "Desde Excel": subir la factura del proveedor (.xlsx o .csv con Código / Cantidad / Costo): los productos reconocidos se suman a la lista; los que no, aparecen en el resumen con el motivo.
- [ ] "Bajar planilla modelo" descarga el formato esperado.
- [ ] Métricas → Entra y sale: la compra de mercadería suma lo ingresado con costo.

## Presupuestar sin stock
- [ ] En Nueva venta se puede agregar un repuesto sin stock (o más de lo que hay): avisa, marca "Sin stock" / "Solo hay N", no deja confirmar la venta pero sí "Guardar presupuesto" (también con F4).

## Rubros
- [ ] Ajustes → Rubros: crear (Frenos, Embrague, Motor…), renombrar y borrar (los productos quedan "Sin rubro").
- [ ] Stock: elegir productos → "Rubro" → asignar uno existente o crear uno nuevo ahí mismo. En la ficha del producto también se elige.
- [ ] Métricas → "Qué rubro mueve el negocio" agrupa por rubro (ya no por pasillo).
