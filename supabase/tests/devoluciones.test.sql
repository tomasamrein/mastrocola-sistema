-- Devoluciones y anulación de pagos: stock, cuenta corriente, redondeo acumulado, límites, idempotencia, auditoría e inmutabilidad.
-- Se corre con el conector o pegándolo en el editor SQL; el "error" TESTS_OK es el éxito y deshace los datos.
do $$
declare
  v_uid uuid; v_cli uuid; v_cli2 uuid; v_p1 uuid; v_p2 uuid;
  s1 jsonb; s2 jsonb; r1 jsonb; r1b jsonb; r2 jsonb; r3 jsonb; pay jsonb; vd jsonb; g jsonb;
  v_i1 bigint; v_i2 bigint; v_failed boolean; v_n1 bigint; v_n2 bigint; v_key uuid := gen_random_uuid(); a record;
begin
  select id into v_uid from auth.users limit 1;
  perform set_config('request.jwt.claim.sub', v_uid::text, true);

  v_cli := (upsert_client(null, jsonb_build_object('name', 'zqxdev Taller', 'credit_limit', 0))->>'id')::uuid;
  insert into products (name, price, cost) values ('zqxdev bujia', 1000.50, 600) returning id into v_p1;
  insert into products (name, price, cost) values ('zqxdev filtro', 2000, 1200) returning id into v_p2;
  perform adjust_stock(gen_random_uuid(), jsonb_build_array(jsonb_build_object('product_id', v_p1, 'new_qty', 10), jsonb_build_object('product_id', v_p2, 'new_qty', 5)), 'test');

  -- Venta a cuenta con 10 %: 2 x 1000,50 + 1 x 2000 = 4001,00 → 3601
  s1 := create_sale(gen_random_uuid(), v_cli, 'cuenta', null, 10,
          jsonb_build_array(jsonb_build_object('product_id', v_p1, 'qty', 2), jsonb_build_object('product_id', v_p2, 'qty', 1)));
  assert (select balance from client_balance where client_id = v_cli) = 3601, 'saldo tras la venta';
  select id into v_i1 from sale_items where sale_id = (s1->>'id')::uuid and product_id = v_p1;
  select id into v_i2 from sale_items where sale_id = (s1->>'id')::uuid and product_id = v_p2;

  -- Devolución parcial: 1 bujía → round(1000,50 x 0,9) = 900; vuelve al stock y baja la cuenta
  r1 := create_return(v_key, (s1->>'id')::uuid, jsonb_build_array(jsonb_build_object('sale_item_id', v_i1, 'qty', 1)), 'Producto equivocado');
  assert (r1->>'total')::numeric = 900, 'total de la primera devolución ' || (r1->>'total');
  assert r1->>'refund_type' = 'cuenta', 'a cuenta';
  assert (r1->>'number') ~ '^\d{4}-\d{8}$', 'formato de número';
  assert (select stock from products where id = v_p1) = 9, 'la bujía volvió al stock (8 + 1)';
  assert (select balance from client_balance where client_id = v_cli) = 2701, 'la cuenta bajó 900';
  assert (r1->>'balance_after')::numeric = 2701, 'balance_after';
  assert exists (select 1 from stock_movements where type = 'devolucion' and ref_id = (r1->>'id')::uuid and qty = 1), 'movimiento devolucion';
  assert exists (select 1 from audit_log where action = 'return_created' and record_id = r1->>'id'), 'auditada';

  -- Idempotencia
  r1b := create_return(v_key, (s1->>'id')::uuid, jsonb_build_array(jsonb_build_object('sale_item_id', v_i1, 'qty', 1)), 'Producto equivocado');
  assert r1b = r1, 'misma clave, misma devolución';
  assert (select stock from products where id = v_p1) = 9, 'no repuso dos veces';

  -- Rechazos sin quemar numeración: de más, ítem ajeno, sin motivo, vacío
  select last_number into v_n1 from doc_counters where doc_type = 'devolucion';
  v_failed := false;
  begin perform create_return(gen_random_uuid(), (s1->>'id')::uuid, jsonb_build_array(jsonb_build_object('sale_item_id', v_i1, 'qty', 2)), 'x');
  exception when others then v_failed := sqlerrm like '%no se pueden devolver%'; end;
  assert v_failed, 'no deja devolver más de lo vendido';
  v_failed := false;
  begin perform create_return(gen_random_uuid(), (s1->>'id')::uuid, jsonb_build_array(jsonb_build_object('sale_item_id', 999999999, 'qty', 1)), 'x');
  exception when others then v_failed := sqlerrm like '%no pertenece%'; end;
  assert v_failed, 'rechaza un ítem de otro remito';
  v_failed := false;
  begin perform create_return(gen_random_uuid(), (s1->>'id')::uuid, jsonb_build_array(jsonb_build_object('sale_item_id', v_i2, 'qty', 1)), '  ');
  exception when others then v_failed := sqlerrm like '%motivo%'; end;
  assert v_failed, 'exige motivo';
  v_failed := false;
  begin perform create_return(gen_random_uuid(), (s1->>'id')::uuid, '[]'::jsonb, 'x');
  exception when others then v_failed := true; end;
  assert v_failed, 'rechaza vacío';
  select last_number into v_n2 from doc_counters where doc_type = 'devolucion';
  assert v_n1 = v_n2, 'los rechazos no gastan numeración';

  -- Devolver el resto: lo acumulado suma exactamente el total de la venta (3601)
  r2 := create_return(gen_random_uuid(), (s1->>'id')::uuid,
          jsonb_build_array(jsonb_build_object('sale_item_id', v_i1, 'qty', 1), jsonb_build_object('sale_item_id', v_i2, 'qty', 1)), 'Error al armar la venta');
  assert (r1->>'total')::numeric + (r2->>'total')::numeric = 3601, 'las partes suman el total de la venta: ' || (r2->>'total');
  assert (select balance from client_balance where client_id = v_cli) = 0, 'la cuenta quedó en cero';
  assert (select stock from products where id = v_p1) = 10 and (select stock from products where id = v_p2) = 5, 'stock completo';
  v_failed := false;
  begin perform create_return(gen_random_uuid(), (s1->>'id')::uuid, jsonb_build_array(jsonb_build_object('sale_item_id', v_i2, 'qty', 1)), 'otra vez');
  exception when others then v_failed := true; end;
  assert v_failed, 'ya no queda nada por devolver';

  -- Lecturas
  g := get_sale((s1->>'id')::uuid);
  assert jsonb_array_length(g->'returns') = 2, 'el remito lista sus dos devoluciones';
  assert (g->'items'->0->>'returned')::int = 2, 'devuelto del primer ítem';
  g := get_return((r1->>'id')::uuid);
  assert g->>'reason' = 'Producto equivocado' and jsonb_array_length(g->'items') = 1, 'get_return';
  assert (select count(*) from client_ledger where client_id = v_cli and kind = 'return') = 2, 'el libro muestra las devoluciones';

  -- Venta de contado: la devolución es un reintegro y no toca ninguna cuenta
  s2 := create_sale(gen_random_uuid(), null, 'contado', 'efectivo', 0, jsonb_build_array(jsonb_build_object('product_id', v_p2, 'qty', 2)));
  select id into v_i2 from sale_items where sale_id = (s2->>'id')::uuid;
  r3 := create_return(gen_random_uuid(), (s2->>'id')::uuid, jsonb_build_array(jsonb_build_object('sale_item_id', v_i2, 'qty', 1)), 'Falla de fábrica', 'transferencia');
  assert r3->>'refund_type' = 'contado' and r3->>'refund_method' = 'transferencia' and (r3->>'total')::numeric = 2000, 'reintegro por transferencia';
  assert (select stock from products where id = v_p2) = 4, 'stock repuesto (5 - 2 + 1)';
  assert (select count(*) from returns where refund_type = 'contado' and client_id is null) >= 1, 'sin cliente';

  -- Inicio: la serie del día descuenta lo devuelto
  assert (select ventas from dashboard_sales_series(1)) =
         (select coalesce(sum(total), 0) from sales where ar_date(created_at) = ar_date(now()))
       - (select coalesce(sum(total), 0) from returns where ar_date(created_at) = ar_date(now())), 'ventas netas de devoluciones';

  -- Anular un pago: la deuda vuelve, con su antigüedad
  v_cli2 := (upsert_client(null, jsonb_build_object('name', 'zqxdev Anula', 'credit_limit', 0, 'opening_balance', 1000, 'opening_date', (current_date - 40)::text))->>'id')::uuid;
  pay := register_payment(gen_random_uuid(), v_cli2, 1000, 'efectivo', null);
  assert (select balance from client_balance where client_id = v_cli2) = 0, 'pagó todo';
  v_failed := false;
  begin perform void_payment(gen_random_uuid(), (pay->>'id')::uuid, ''); exception when others then v_failed := sqlerrm like '%motivo%'; end;
  assert v_failed, 'anular exige motivo';
  vd := void_payment(gen_random_uuid(), (pay->>'id')::uuid, 'Se cargó dos veces');
  assert (vd->>'balance_after')::numeric = 1000, 'la deuda volvió';
  assert (select balance from client_balance where client_id = v_cli2) = 1000, 'saldo restaurado';
  select * into a from client_aging(v_cli2);
  assert a.d31_60 = 1000, 'la deuda conserva su antigüedad (31 a 60 días)';
  assert (select count(*) from client_ledger where client_id = v_cli2 and kind = 'payment_void') = 1, 'el libro muestra el pago anulado';
  assert (get_payment((pay->>'id')::uuid)->'voided'->>'reason') = 'Se cargó dos veces', 'get_payment trae el motivo';
  assert exists (select 1 from audit_log where action = 'payment_voided' and record_id = pay->>'id'), 'anulación auditada';
  v_failed := false;
  begin perform void_payment(gen_random_uuid(), (pay->>'id')::uuid, 'otra vez'); exception when others then v_failed := sqlerrm like '%ya está anulado%'; end;
  assert v_failed, 'no se anula dos veces';

  -- Inmutabilidad
  v_failed := false;
  begin update returns set total = 1 where id = (r1->>'id')::uuid; exception when others then v_failed := true; end;
  assert v_failed, 'returns es inmutable';
  v_failed := false;
  begin delete from payment_voids where payment_id = (pay->>'id')::uuid; exception when others then v_failed := true; end;
  assert v_failed, 'payment_voids es inmutable';
  v_failed := false;
  begin delete from return_items where return_id = (r1->>'id')::uuid; exception when others then v_failed := true; end;
  assert v_failed, 'return_items es inmutable';

  raise exception 'TESTS_OK devoluciones';
end $$;
