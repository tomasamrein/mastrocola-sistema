-- Métricas: vendido, ganancia y margen netos de devoluciones, entra (contado + cobros − reintegros), ranking por producto,
-- mejores clientes, rubros, stock parado y período anterior. El "error" TESTS_OK es el éxito y deshace los datos.
do $$
declare
  v_uid uuid; v_cli uuid; v_p1 uuid; v_p2 uuid; v_idle uuid; s1 jsonb; a jsonb; b jsonb; c jsonb; m jsonb; v_item bigint; x jsonb;
begin
  select id into v_uid from auth.users limit 1;
  perform set_config('request.jwt.claim.sub', v_uid::text, true);
  a := metrics(1)->'current';

  v_cli := (upsert_client(null, jsonb_build_object('name', 'zqxmet Taller', 'credit_limit', 0))->>'id')::uuid;
  insert into products (name, price, cost) values ('zqxmet bujia', 1000, 600) returning id into v_p1;
  insert into products (name, price, cost) values ('zqxmet filtro', 2000, 1500) returning id into v_p2;
  insert into products (name, price, cost) values ('zqxmet parado', 500, 300) returning id into v_idle;
  perform adjust_stock(gen_random_uuid(), jsonb_build_array(
    jsonb_build_object('product_id', v_p1, 'new_qty', 20), jsonb_build_object('product_id', v_p2, 'new_qty', 10),
    jsonb_build_object('product_id', v_idle, 'new_qty', 7)), 'test');
  perform receive_goods(gen_random_uuid(), jsonb_build_array(jsonb_build_object('product_id', v_idle, 'qty', 3)), 'test');

  -- 10 % de descuento: 4 bujías (4000) + 1 filtro (2000) = 6000 → 5400; costo 2400 + 1500 = 3900
  s1 := create_sale(gen_random_uuid(), v_cli, 'cuenta', null, 10,
          jsonb_build_array(jsonb_build_object('product_id', v_p1, 'qty', 4), jsonb_build_object('product_id', v_p2, 'qty', 1)));
  perform create_sale(gen_random_uuid(), null, 'contado', 'efectivo', 0, jsonb_build_array(jsonb_build_object('product_id', v_p1, 'qty', 1))); -- 1000 / 600
  perform register_payment(gen_random_uuid(), v_cli, 2000, 'transferencia', null);
  -- Devuelve 1 bujía del remito a cuenta: round(1000 × 0,9) = 900, costo 600
  select id into v_item from sale_items where sale_id = (s1->>'id')::uuid and product_id = v_p1;
  perform create_return(gen_random_uuid(), (s1->>'id')::uuid, jsonb_build_array(jsonb_build_object('sale_item_id', v_item, 'qty', 1)), 'No era');

  m := metrics(1);
  b := m->'current';
  assert (b->>'ventas')::numeric - (a->>'ventas')::numeric = 5400 + 1000 - 900, 'vendido neto: ' || ((b->>'ventas')::numeric - (a->>'ventas')::numeric);
  assert (b->>'costo')::numeric - (a->>'costo')::numeric = 3900 + 600 - 600, 'costo neto';
  assert (b->>'ganancia')::numeric - (a->>'ganancia')::numeric = 5500 - 3900, 'ganancia';
  assert (b->>'n')::int - (a->>'n')::int = 2, 'dos ventas';
  assert (b->>'cobros')::numeric - (a->>'cobros')::numeric = 2000, 'cobros';
  assert (b->>'entra')::numeric - (a->>'entra')::numeric = 1000 + 2000, 'entra: contado + cobros (el reintegro fue a cuenta)';
  assert (b->>'cuenta')::numeric - (a->>'cuenta')::numeric = 5400, 'vendido a cuenta';
  assert (b->>'ingreso_unidades')::int - (a->>'ingreso_unidades')::int = 3, 'unidades ingresadas';

  -- Ranking por producto, neto: bujía 4 + 1 − 1 = 4 u., importe 3600 + 1000 − 900 = 3700, ganancia 3700 − 2400 = 1300
  select e into x from jsonb_array_elements(m->'products') e where e->>'product_id' = v_p1::text;
  assert (x->>'units')::int = 4, 'unidades netas de la bujía: ' || (x->>'units');
  assert (x->>'rev')::numeric = 3700 and (x->>'profit')::numeric = 1300, 'importe y ganancia de la bujía: ' || x::text;

  -- Mejores clientes: el taller compró 5400 y devolvió 900
  select e into x from jsonb_array_elements(m->'clients') e where e->>'client_id' = v_cli::text;
  assert x is not null and (x->>'rev')::numeric = 4500 and (x->>'n')::int = 1, 'mejor cliente neto: ' || coalesce(x::text, 'null');

  -- Rubros: productos sin estantería caen en "Sin ubicación"
  assert exists (select 1 from jsonb_array_elements(m->'categories') e where e->>'name' = 'Sin ubicación'), 'rubro sin ubicación';

  -- Stock parado: el que no se vendió aparece, valorizado a costo (10 × 300); los vendidos no
  assert exists (select 1 from products where id = v_idle and stocked), 'el producto está en el depósito';
  assert (m->'idle'->>'value')::numeric >= 3000, 'plata dormida incluye el parado';
  assert not exists (select 1 from products p where p.id = v_p1 and p.id::text in (select e->>'id' from jsonb_array_elements(m->'idle'->'top') e)), 'lo vendido no está parado';

  -- Período anterior: hoy no toca a ayer; 7 días incluye lo de hoy
  assert (m->'previous') = metrics_period(ar_date(now()) - 1, ar_date(now()) - 1), 'anterior = ayer';
  c := metrics(7);
  assert jsonb_array_length(c->'series') = 7 and (c->>'days')::int = 7, 'serie de 7 días';
  assert (c->'current'->>'ventas')::numeric >= (b->>'ventas')::numeric, '7 días incluye hoy';

  set local role authenticated;
  assert (metrics(30)->>'days')::int = 30, 'lee como authenticated';

  raise exception 'TESTS_OK metricas';
end $$;
