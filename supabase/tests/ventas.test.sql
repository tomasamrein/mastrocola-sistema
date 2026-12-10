-- Test de ventas y pagos: totales, stock, límite de crédito, idempotencia, libro, FIFO e inmutabilidad.
-- Se corre con el conector; el "error" TESTS_OK es el éxito y deshace los datos.
do $$
declare
  v_uid uuid; v_cli uuid; v_p1 uuid; v_p2 uuid; v_p0 uuid;
  v_key uuid := gen_random_uuid();
  s1 jsonb; s1b jsonb; s2 jsonb; pay jsonb; r record; v_n int; v_failed boolean;
  v_num1 bigint; v_num2 bigint;
begin
  select id into v_uid from auth.users limit 1;
  perform set_config('request.jwt.claim.sub', v_uid::text, true);

  v_cli := (upsert_client(null, jsonb_build_object('name', 'zqxven Taller', 'credit_limit', 5000, 'opening_balance', 1000,
            'opening_date', (current_date - 40)::text))->>'id')::uuid;

  insert into products (name, price, cost, min_stock) values ('zqxven bujia', 1000.50, 600, 3) returning id into v_p1;
  insert into products (name, price, cost) values ('zqxven filtro', 2000, 1200) returning id into v_p2;
  insert into products (name, price, cost) values ('zqxven sin precio', 0, 0) returning id into v_p0;
  perform adjust_stock(gen_random_uuid(), jsonb_build_array(
    jsonb_build_object('product_id', v_p1, 'new_qty', 10),
    jsonb_build_object('product_id', v_p2, 'new_qty', 5),
    jsonb_build_object('product_id', v_p0, 'new_qty', 5)), 'test');

  -- Contado con 10 % de descuento: 2 x 1000,50 + 1 x 2000 = 4001,00 → 3601 (peso entero)
  s1 := create_sale(v_key, null, 'contado', 'efectivo', 10,
         jsonb_build_array(jsonb_build_object('product_id', v_p1, 'qty', 2), jsonb_build_object('product_id', v_p2, 'qty', 1)));
  assert (s1->>'subtotal')::numeric = 4001.00, 'subtotal ' || (s1->>'subtotal');
  assert (s1->>'total')::numeric = 3601, 'total con descuento ' || (s1->>'total');
  assert (select stock from products where id = v_p1) = 8, 'bajó el stock de la bujía';
  assert (select stock from products where id = v_p2) = 4, 'bajó el stock del filtro';
  assert (select count(*) from stock_movements where ref_id = (s1->>'id')::uuid and type = 'venta') = 2, 'dos movimientos de venta';
  assert s1->>'number' ~ '^\d{4}-\d{8}$', 'formato 0001-00000123';

  -- Idempotencia: la misma clave devuelve la misma venta, sin descontar dos veces ni gastar número
  s1b := create_sale(v_key, null, 'contado', 'efectivo', 10,
         jsonb_build_array(jsonb_build_object('product_id', v_p1, 'qty', 2), jsonb_build_object('product_id', v_p2, 'qty', 1)));
  assert s1b = s1, 'mismo resultado con la misma clave';
  assert (select stock from products where id = v_p1) = 8, 'no descontó dos veces';

  -- Ventas contado no tocan la cuenta corriente
  assert (select balance from client_balance where client_id = v_cli) = 1000, 'saldo intacto';

  -- Stock insuficiente, sin precio, vacío: se rechazan y no gastan numeración
  select last_number into v_num1 from doc_counters where doc_type = 'remito';
  v_failed := false;
  begin
    perform create_sale(gen_random_uuid(), null, 'contado', 'efectivo', 0, jsonb_build_array(jsonb_build_object('product_id', v_p1, 'qty', 99)));
  exception when others then v_failed := sqlerrm like 'No hay stock suficiente%'; end;
  assert v_failed, 'rechaza stock insuficiente';
  v_failed := false;
  begin
    perform create_sale(gen_random_uuid(), null, 'contado', 'efectivo', 0, jsonb_build_array(jsonb_build_object('product_id', v_p0, 'qty', 1)));
  exception when others then v_failed := sqlerrm like '%no tiene precio%'; end;
  assert v_failed, 'rechaza producto sin precio';
  v_failed := false;
  begin
    perform create_sale(gen_random_uuid(), null, 'cuenta', null, 0, jsonb_build_array(jsonb_build_object('product_id', v_p1, 'qty', 1)));
  exception when others then v_failed := sqlerrm like '%elegí el cliente%'; end;
  assert v_failed, 'cuenta corriente exige cliente';
  select last_number into v_num2 from doc_counters where doc_type = 'remito';
  assert v_num1 = v_num2, 'los rechazos no queman números';

  -- Límite de crédito: debe 1000, límite 5000; 4 x 1000,50 = 4002 → quedaría en 5002 (pasa)
  v_failed := false;
  begin
    perform create_sale(gen_random_uuid(), v_cli, 'cuenta', null, 0, jsonb_build_array(jsonb_build_object('product_id', v_p1, 'qty', 4)));
  exception when others then v_failed := sqlerrm like '%pasa su límite%'; end;
  assert v_failed, 'rechaza pasarse del límite';
  assert (select stock from products where id = v_p1) = 8, 'el rechazo no descontó stock';

  -- Con autorización pasa y queda auditado
  s2 := create_sale(gen_random_uuid(), v_cli, 'cuenta', null, 0, jsonb_build_array(jsonb_build_object('product_id', v_p1, 'qty', 4)), true);
  assert (s2->>'balance_after')::numeric = 5002.00, 'saldo luego de la venta ' || (s2->>'balance_after');
  assert (s2->>'over_limit')::boolean, 'marca que pasó el límite';
  assert exists (select 1 from audit_log where action = 'sale_over_limit' and record_id = s2->>'id'), 'queda en la auditoría';
  assert (select balance from client_balance where client_id = v_cli) = 5002.00, 'el libro suma la venta a cuenta';

  -- Pago FIFO: 1500 cubre primero el saldo inicial (1000, de hace 40 días) y 500 de la venta de hoy
  pay := register_payment(gen_random_uuid(), v_cli, 1500, 'transferencia', 'test');
  assert (pay->>'balance_after')::numeric = 3502.00, 'saldo luego del pago ' || (pay->>'balance_after');
  select * into r from client_aging(v_cli);
  assert r.d31_60 = 0, 'el saldo viejo quedó saldado primero (FIFO)';
  assert r.d0_15 = 3502.00, 'queda solo deuda reciente ' || r.d0_15;

  -- Pagar de más: queda saldo a favor
  pay := register_payment(gen_random_uuid(), v_cli, 4000, 'efectivo');
  assert (pay->>'balance_after')::numeric = -498.00 and (pay->>'in_favor')::numeric = 498.00, 'saldo a favor';
  v_failed := false;
  begin perform register_payment(gen_random_uuid(), v_cli, 0, 'efectivo');
  exception when others then v_failed := true; end;
  assert v_failed, 'rechaza pago en cero';

  -- Compras y "qué compra"
  select count(*) into v_n from client_sales(v_cli); assert v_n = 1, 'una compra a cuenta (la contado no tiene cliente)';
  select * into r from client_products(v_cli); assert r.units = 4, 'unidades compradas';
  assert (get_sale((s2->>'id')::uuid)->'items'->0->>'name') = 'zqxven bujia', 'get_sale trae los ítems';

  -- Snapshot: cambiar el precio no altera el remito
  update products set price = 9999 where id = v_p1;
  assert (select unit_price from sale_items where sale_id = (s2->>'id')::uuid) = 1000.50, 'el remito conserva el precio de ese día';

  -- Inmutabilidad
  v_failed := false;
  begin update sales set total = 1 where id = (s2->>'id')::uuid; exception when others then v_failed := true; end;
  assert v_failed, 'los remitos no se modifican';
  v_failed := false;
  begin delete from payments where client_id = v_cli; exception when others then v_failed := true; end;
  assert v_failed, 'los pagos no se borran';

  raise exception 'TESTS_OK ventas';
end $$;
