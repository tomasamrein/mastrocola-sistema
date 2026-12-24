-- Documentos: la lista junta remitos, presupuestos, recibos, devoluciones y resúmenes, con estado, búsqueda, filtro por tipo y conteos.
-- Se corre con el conector o pegándolo en el editor SQL; el "error" TESTS_OK es el éxito y deshace los datos.
do $$
declare
  v_uid uuid; v_cli uuid; v_p uuid; s1 jsonb; s2 jsonb; pay jsonb; q1 jsonb; st jsonb; r1 jsonb; d jsonb; v_item bigint;
begin
  select id into v_uid from auth.users limit 1;
  perform set_config('request.jwt.claim.sub', v_uid::text, true);

  v_cli := (upsert_client(null, jsonb_build_object('name', 'zqxdoc Taller Único', 'credit_limit', 0))->>'id')::uuid;
  insert into products (name, price, cost) values ('zqxdoc bujia', 1000, 600) returning id into v_p;
  perform adjust_stock(gen_random_uuid(), jsonb_build_array(jsonb_build_object('product_id', v_p, 'new_qty', 10)), 'test');

  s1 := create_sale(gen_random_uuid(), v_cli, 'cuenta', null, 0, jsonb_build_array(jsonb_build_object('product_id', v_p, 'qty', 3)));
  s2 := create_sale(gen_random_uuid(), null, 'contado', 'transferencia', 0, jsonb_build_array(jsonb_build_object('product_id', v_p, 'qty', 1)));
  pay := register_payment(gen_random_uuid(), v_cli, 1000, 'efectivo', null);
  perform void_payment(gen_random_uuid(), (pay->>'id')::uuid, 'Se cargó dos veces');
  q1 := create_quote(gen_random_uuid(), v_cli, 0, jsonb_build_array(jsonb_build_object('product_id', v_p, 'qty', 2)));
  select id into v_item from sale_items where sale_id = (s1->>'id')::uuid;
  r1 := create_return(gen_random_uuid(), (s1->>'id')::uuid, jsonb_build_array(jsonb_build_object('sale_item_id', v_item, 'qty', 1)), 'No era');
  st := create_statement(gen_random_uuid(), v_cli);

  -- Búsqueda por cliente (sin tildes ni mayúsculas): los 5 documentos del taller
  d := list_documents('taller unico', 'all', 50, 0);
  assert (d->>'total')::int = 5, 'cinco documentos del cliente: ' || (d->>'total');
  assert (d->'counts'->>'remito')::int = 1 and (d->'counts'->>'presupuesto')::int = 1 and (d->'counts'->>'recibo')::int = 1
     and (d->'counts'->>'devolucion')::int = 1 and (d->'counts'->>'resumen')::int = 1, 'un documento de cada tipo';
  assert d->'rows'->0->>'client_name' = 'zqxdoc Taller Único', 'trae el nombre del cliente';
  assert (d->'rows'->0->>'number') ~ '^\d{4}-\d{8}$', 'número con formato';

  -- Estados
  assert (select r->>'status' from jsonb_array_elements(d->'rows') r where r->>'kind' = 'remito') = 'cuenta', 'remito a cuenta';
  assert (select r->>'status' from jsonb_array_elements(d->'rows') r where r->>'kind' = 'recibo') = 'anulado', 'recibo anulado';
  assert (select r->>'status' from jsonb_array_elements(d->'rows') r where r->>'kind' = 'presupuesto') = 'open', 'presupuesto abierto';
  assert (select (r->>'total')::numeric from jsonb_array_elements(d->'rows') r where r->>'kind' = 'devolucion') = 1000, 'total de la devolución';
  assert (select (r->>'total')::numeric from jsonb_array_elements(d->'rows') r where r->>'kind' = 'resumen') = 2000, 'el resumen muestra el saldo';

  -- Filtro por tipo y paginación
  d := list_documents('taller unico', 'recibo', 50, 0);
  assert (d->>'total')::int = 1 and jsonb_array_length(d->'rows') = 1 and d->'rows'->0->>'id' = pay->>'id', 'filtra por tipo';
  assert (d->'counts'->>'all')::int = 5, 'los conteos no dependen del tipo elegido';
  d := list_documents('taller unico', 'all', 2, 0);
  assert jsonb_array_length(d->'rows') = 2 and (d->>'total')::int = 5, 'pagina';

  -- Búsqueda por número y por tipo; venta sin cliente figura como Mostrador
  d := list_documents(s2->>'number', 'remito', 50, 0);
  assert (d->>'total')::int = 1 and d->'rows'->0->>'status' = 'contado' and d->'rows'->0->>'method' = 'transferencia', 'busca por número';
  assert exists (select 1 from jsonb_array_elements(list_documents('mostrador ' || (s2->>'number'), 'all', 50, 0)->'rows') r where r->>'id' = s2->>'id'), 'mostrador';

  -- Con el rol real de la app
  set local role authenticated;
  assert (list_documents('taller unico', 'all', 50, 0)->>'total')::int = 5, 'lee como authenticated';

  raise exception 'TESTS_OK documentos';
end $$;
