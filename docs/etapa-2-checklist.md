# Etapa 2 · lo que falta probar a mano

- [ ] **Venta con lector** (F2): escanear el mismo repuesto dos veces suma 2; escanear uno sin stock avisa y no lo agrega.
- [ ] **Venta a cuenta corriente** a un taller con límite: la barra de crédito cambia y, si pasa el límite, pide confirmar ("Vender igual").
- [ ] **Remito impreso**: se ve el encabezado del negocio (completar dirección, teléfono y CUIT en la tabla `business`), el sello "A cuenta corriente" o "Pagado" y el saldo luego de la venta.
- [ ] **Registrar pago** parcial y total: el saldo baja y el pago cubre primero la deuda más vieja (pestaña Cuenta corriente y antigüedad).
- [ ] **Pagar de más**: avisa y queda saldo a favor.
- [ ] Cambiar el precio de un producto no cambia los remitos viejos.
- [ ] Los remitos y pagos de prueba de desarrollo se vacían antes de la carga real (son inmutables: se limpian desde la base).
