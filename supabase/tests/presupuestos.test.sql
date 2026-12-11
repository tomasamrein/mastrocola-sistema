-- Presupuestos: totales, idempotencia, rechazos sin quemar numeración, estados, conversión en venta (una sola vez) e inmutabilidad.
-- Se corre con el conector o pegándolo en el editor SQL; el "error" TESTS_OK es el éxito y deshace los datos.
do $$
declare
  v_uid uuid; v_cli uuid; v_p1 uuid; v_p2 uuid; v_p0 uuid;
  v_key uuid := gen_random_uuid();
  q1 jsonb; q1b jsonb; q2 jsonb; s1 jsonb; g jsonb; r record; v_failed boolean; v_n1 bigint; v_n2 bigint; v_open0 int; v_sales0 bigint;
begin
  select id into v_uid from auth.users limit 1;
  perform set_config('request.jwt.claim.sub', v_uid::text, true);

  v_cli := (upsert_client(null, jsonb_build_object('name', 'zqxpre Taller', 'credit_limit', 0))->>'id')::uuid;
  insert into products (name, price, cost, min_stock) values ('zqxpre bujia', 1000.50, 600, 1) returning id into v_p1;
  insert into products (name, price, cost) values ('zqxpre filtro', 2000, 1200) returning id into v_p2;
  insert into products (name, price, cost) values ('zqxpre sin precio', 0, 0) returning id into v_p0;
  perform adjust_stock(gen_random_uuid(), jsonb_build_array(jsonb_build_object('product_id', v_p1, 'new_qty', 10), jsonb_build_object('product_id', v_p2, 'new_qty', 5)), 'test');

  select (quotes_summary()->>'open_count')::int into v_open0;

  -- Crear con 10 % de descuento: 2 x 1000,50 + 1 x 2000 = 4001,00 → 3601. No toca el stock.
  q1 := create_quote(v_key, v_cli, 10, jsonb_build_array(jsonb_build_object('product_id', v_p1, 'qty', 2), jsonb_build_object('product_id', v_p2, 'qty', 1)));
  assert (q1->>'subtotal')::numeric = 4001.00, 'subtotal';
  assert (q1->>'total')::numeric = 3601, 'total con descuento ' || (q1->>'total');
  assert q1->>'number' ~ '^\d{4}-\d{8}$', 'formato de número';
  assert (select stock from products where id = v_p1) = 10, 'un presupuesto no descuenta stock';

  -- Idempotencia
  q1b := create_quote(v_key, v_cli, 10, jsonb_build_array(jsonb_build_object('product_id', v_p1, 'qty', 2), jsonb_build_object('product_id', v_p2, 'qty', 1)));
  assert q1b = q1, 'misma clave, mismo presupuesto';
  assert (select count(*) from quotes where id = (q1->>'id')::uuid) = 1, 'no duplicó';

  -- Rechazos que no queman numeración
  select last_number into v_n1 from doc_counters where doc_type = 'presupuesto';
  v_failed := false;
  begin perform create_quote(gen_random_uuid(), null, 0, '[]'::jsonb);
  exception when others then v_failed := sqlerrm like '%vacío%'; end;
  assert v_failed, 'rechaza vacío';
  v_failed := false;
  begin perform create_quote(gen_random_uuid(), null, 0, jsonb_build_array(jsonb_build_object('product_id', v_p0, 'qty', 1)));
  exception when others then v_failed := sqlerrm like '%no tiene precio%'; end;
  assert v_failed, 'rechaza producto sin precio';
  v_failed := false;
  begin perform create_quote(gen_random_uuid(), null, 0, jsonb_build_array(jsonb_build_object('product_id', v_p1, 'qty', 1), jsonb_build_object('product_id', v_p1, 'qty', 2)));
  exception when others then v_failed := sqlerrm like '%repetido%'; end;
  assert v_failed, 'rechaza repetidos';
  select last_number into v_n2 from doc_counters where doc_type = 'presupuesto';
  assert v_n1 = v_n2, 'los rechazos no gastan numeración';

  -- Se puede presupuestar sin tener stock (pide 50 y hay 10)
  q2 := create_quote(gen_random_uuid(), null, 0, jsonb_build_array(jsonb_build_object('product_id', v_p1, 'qty', 50)));
  assert (q2->>'total')::numeric = 50025, 'presupuesto sin stock suficiente ' || (q2->>'total');

  -- Estado y lecturas
  g := get_quote((q1->>'id')::uuid);
  assert g->>'status' = 'open', 'abierto';
  assert jsonb_array_length(g->'items') = 2, 'dos ítems';
  assert (g->'items'->0->>'current_price')::numeric > 0, 'trae el precio de hoy';
  assert (select count(*) from list_quotes('zqxpre', 'open')) = 1, 'filtra por cliente y estado (el de Taller)';
  assert (quotes_summary()->>'open_count')::int = v_open0 + 2, 'el resumen cuenta los abiertos';

  -- Vigencia: pasados los días figura vencido (se simula con created_at; el documento real no se puede tocar)
  alter table quotes disable trigger quotes_immutable;
  update quotes set created_at = now() - interval '9 days' where id = (q1->>'id')::uuid;
  alter table quotes enable trigger quotes_immutable;
  assert get_quote((q1->>'id')::uuid)->>'status' = 'expired', 'vencido a los 9 días';
  assert (select count(*) from list_quotes('', 'expired') where id = (q1->>'id')::uuid) = 1, 'aparece en vencidos';
  assert exists (select 1 from jsonb_array_elements(quotes_summary()->'stale') e where e->>'id' = q1->>'id'), 'sin respuesta en el resumen';

  -- Convertir en venta: marca el presupuesto, descuenta stock y no se puede convertir dos veces
  s1 := create_sale(gen_random_uuid(), v_cli, 'cuenta', null, 10,
          jsonb_build_array(jsonb_build_object('product_id', v_p1, 'qty', 2), jsonb_build_object('product_id', v_p2, 'qty', 1)), false, (q1->>'id')::uuid);
  g := get_quote((q1->>'id')::uuid);
  assert g->>'status' = 'converted', 'convertido';
  assert g->'sale'->>'number' = s1->>'number', 'apunta al remito';
  assert (select stock from products where id = v_p1) = 8, 'la venta sí descontó stock';
  select count(*) into v_sales0 from sales;
  v_failed := false;
  begin
    perform create_sale(gen_random_uuid(), v_cli, 'cuenta', null, 10, jsonb_build_array(jsonb_build_object('product_id', v_p1, 'qty', 1)), false, (q1->>'id')::uuid);
  exception when others then v_failed := sqlerrm like '%ya se convirtió%'; end;
  assert v_failed, 'no se convierte dos veces';
  assert (select count(*) from sales) = v_sales0, 'el rechazo no creó otra venta';
  assert (select count(*) from list_quotes('', 'converted') where id = (q1->>'id')::uuid and sale_number is not null) = 1, 'figura convertido en la lista';

  -- Inmutabilidad
  v_failed := false;
  begin update quotes set total = 1 where id = (q2->>'id')::uuid; exception when others then v_failed := true; end;
  assert v_failed, 'quotes es inmutable';
  v_failed := false;
  begin delete from quote_items where quote_id = (q2->>'id')::uuid; exception when others then v_failed := true; end;
  assert v_failed, 'quote_items es inmutable';

  raise exception 'TESTS_OK presupuestos';
end $$;
