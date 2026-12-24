-- Cierre de caja: ventas de contado por medio, cobros sin los anulados, reintegros, ventas a cuenta aparte y días separados.
-- Compara contra lo que ya había hoy (la base de desarrollo tiene datos). El "error" TESTS_OK es el éxito y deshace los datos.
do $$
declare
  v_uid uuid; v_cli uuid; v_p uuid; s1 jsonb; s2 jsonb; pay jsonb; a jsonb; b jsonb; y0 jsonb; v_item bigint;
begin
  select id into v_uid from auth.users limit 1;
  perform set_config('request.jwt.claim.sub', v_uid::text, true);

  a := cash_day(null);
  y0 := cash_day(ar_date(now()) - 1);
  assert (a->>'date')::date = ar_date(now()), 'sin fecha es hoy (hora AR)';

  v_cli := (upsert_client(null, jsonb_build_object('name', 'zqxcaja Taller', 'credit_limit', 0))->>'id')::uuid;
  insert into products (name, price, cost) values ('zqxcaja bujia', 1000, 600) returning id into v_p;
  perform adjust_stock(gen_random_uuid(), jsonb_build_array(jsonb_build_object('product_id', v_p, 'new_qty', 20)), 'test');

  s1 := create_sale(gen_random_uuid(), null, 'contado', 'efectivo', 0, jsonb_build_array(jsonb_build_object('product_id', v_p, 'qty', 3)));   -- 3000 efectivo
  s2 := create_sale(gen_random_uuid(), null, 'contado', 'transferencia', 0, jsonb_build_array(jsonb_build_object('product_id', v_p, 'qty', 2))); -- 2000 transf.
  perform create_sale(gen_random_uuid(), v_cli, 'cuenta', null, 0, jsonb_build_array(jsonb_build_object('product_id', v_p, 'qty', 5)));           -- 5000 a cuenta
  perform register_payment(gen_random_uuid(), v_cli, 1500, 'efectivo', null);
  perform register_payment(gen_random_uuid(), v_cli, 700, 'transferencia', null);
  pay := register_payment(gen_random_uuid(), v_cli, 999, 'efectivo', null);
  perform void_payment(gen_random_uuid(), (pay->>'id')::uuid, 'Error de carga');                                                              -- no cuenta
  select id into v_item from sale_items where sale_id = (s1->>'id')::uuid;
  perform create_return(gen_random_uuid(), (s1->>'id')::uuid, jsonb_build_array(jsonb_build_object('sale_item_id', v_item, 'qty', 1)), 'No era', 'efectivo'); -- −1000 efectivo

  b := cash_day(null);
  assert (b->>'sales_cash')::numeric - (a->>'sales_cash')::numeric = 3000, 'ventas en efectivo';
  assert (b->>'sales_transfer')::numeric - (a->>'sales_transfer')::numeric = 2000, 'ventas por transferencia';
  assert (b->>'sales_account')::numeric - (a->>'sales_account')::numeric = 5000, 'ventas a cuenta aparte';
  assert (b->>'sales_total')::numeric - (a->>'sales_total')::numeric = 10000, 'total vendido';
  assert (b->>'sales_count')::int - (a->>'sales_count')::int = 3, 'cantidad de ventas';
  assert (b->>'payments_cash')::numeric - (a->>'payments_cash')::numeric = 1500, 'cobros en efectivo sin el anulado';
  assert (b->>'payments_transfer')::numeric - (a->>'payments_transfer')::numeric = 700, 'cobros por transferencia';
  assert (b->>'payments_count')::int - (a->>'payments_count')::int = 2, 'el pago anulado no cuenta';
  assert (b->>'refunds_cash')::numeric - (a->>'refunds_cash')::numeric = 1000, 'reintegro en efectivo';
  assert (b->>'returns_count')::int - (a->>'returns_count')::int = 1, 'una devolución';

  -- Otro día no se entera
  assert cash_day(ar_date(now()) - 1) = y0, 'ayer no cambió';

  -- Con el rol real de la app
  set local role authenticated;
  assert (cash_day(null)->>'sales_total')::numeric = (b->>'sales_total')::numeric, 'lee como authenticated';

  raise exception 'TESTS_OK caja';
end $$;
