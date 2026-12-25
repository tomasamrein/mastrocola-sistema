-- Ingresos con costo: snapshot en el movimiento, último costo al producto (auditado), sin costo no toca nada, validación y compras en Métricas.
-- El "error" TESTS_OK es el éxito y deshace los datos.
do $$
declare
  v_uid uuid; v_p1 uuid; v_p2 uuid; r jsonb; a jsonb; b jsonb; v_failed boolean;
begin
  select id into v_uid from auth.users limit 1;
  perform set_config('request.jwt.claim.sub', v_uid::text, true);
  a := metrics_period(ar_date(now()), ar_date(now()));

  insert into products (name, price, cost) values ('zqxing filtro', 2000, 1000) returning id into v_p1;
  insert into products (name, price, cost) values ('zqxing bujia', 900, 500) returning id into v_p2;

  r := receive_goods(gen_random_uuid(), jsonb_build_array(
         jsonb_build_object('product_id', v_p1, 'qty', 4, 'unit_cost', 1200.456),
         jsonb_build_object('product_id', v_p2, 'qty', 2)), 'Arcore 0001-123');
  assert (r->>'units')::int = 6, 'unidades';
  assert (r->>'total_cost')::numeric = 4 * 1200.46, 'total de la compra: ' || (r->>'total_cost');
  assert (select unit_cost from stock_movements where product_id = v_p1 and type = 'ingreso') = 1200.46, 'snapshot redondeado';
  assert (select unit_cost from stock_movements where product_id = v_p2 and type = 'ingreso') is null, 'sin costo queda null';
  assert (select cost from products where id = v_p1) = 1200.46, 'último costo al producto';
  assert (select cost from products where id = v_p2) = 500, 'sin costo no cambia el producto';
  assert (select stock from products where id = v_p1) = 4, 'stock';
  assert exists (select 1 from audit_log where action = 'price_change' and record_id = v_p1::text and (after->>'cost')::numeric = 1200.46), 'cambio de costo auditado';
  assert (select (e->>'cost_before')::numeric from jsonb_array_elements(r->'items') e where e->>'product_id' = v_p1::text) = 1000, 'devuelve el costo anterior';

  v_failed := false;
  begin perform receive_goods(gen_random_uuid(), jsonb_build_array(jsonb_build_object('product_id', v_p1, 'qty', 1, 'unit_cost', -5)));
  exception when others then v_failed := sqlerrm like '%negativo%'; end;
  assert v_failed, 'rechaza costo negativo';

  b := metrics_period(ar_date(now()), ar_date(now()));
  assert (b->>'compras')::numeric - (a->>'compras')::numeric = 4801.84, 'compras del día: ' || ((b->>'compras')::numeric - (a->>'compras')::numeric);
  assert (b->>'ingreso_sin_costo')::int - (a->>'ingreso_sin_costo')::int = 2, 'unidades sin costo';
  assert (b->>'ingreso_unidades')::int - (a->>'ingreso_unidades')::int = 6, 'unidades ingresadas';

  raise exception 'TESTS_OK ingresos';
end $$;
