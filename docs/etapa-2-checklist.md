# Etapa 2 · lo que falta probar a mano

- [ ] **Venta con lector** (F2): escanear el mismo repuesto dos veces suma 2; escanear uno sin stock avisa y no lo agrega.
- [ ] **Venta a cuenta corriente** a un taller con límite: la barra de crédito cambia y, si pasa el límite, pide confirmar ("Vender igual").
- [ ] **Remito impreso**: se ve el encabezado del negocio (completar dirección, teléfono y CUIT en la tabla `business`), el sello "A cuenta corriente" o "Pagado" y el saldo luego de la venta.
- [ ] **Registrar pago** parcial y total: el saldo baja y el pago cubre primero la deuda más vieja (pestaña Cuenta corriente y antigüedad).
- [ ] **Pagar de más**: avisa y queda saldo a favor.
- [ ] Cambiar el precio de un producto no cambia los remitos viejos.
- [ ] Los remitos y pagos de prueba de desarrollo se vacían antes de la carga real (son inmutables: se limpian desde la base).

## Inicio personalizable
- [ ] "Personalizar inicio": arrastrar y agrandar módulos, recargar y comprobar que queda igual (también desde otra PC con el mismo usuario).
- [ ] "Agregar módulo" muestra la galería con vista previa; "Restablecer" vuelve al diseño de fábrica.
- [ ] En el celular los módulos se apilan en una columna.

## Presupuestos
- [ ] Guardar un presupuesto desde el carrito (con y sin cliente) y verlo en `/presupuestos`; imprimirlo ("Válido hasta" a 7 días).
- [ ] Convertir en venta: el carrito se arma con los precios de hoy y avisa si el total cambió; confirmar y ver que el presupuesto queda "Convertido" y no se puede convertir de nuevo.
- [ ] Un presupuesto con 3 días o más sin respuesta aparece en Pendientes del Inicio.

## Devoluciones y anulación de pagos
- [ ] Devolver parte de un remito a cuenta: el stock vuelve, el saldo baja, se puede imprimir el documento y no deja devolver más de lo vendido.
- [ ] Devolver un remito de contado: pide cómo se reintegra (efectivo o transferencia) y no toca ninguna cuenta.
- [ ] Anular un pago con motivo: la deuda vuelve con su antigüedad y el pago queda tachado en la cuenta corriente.
- [ ] Vendido hoy y Ganancia de hoy descuentan lo devuelto.
