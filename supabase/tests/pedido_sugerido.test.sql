-- Test de reorder_plan. Se corre con el conector; el "error" TESTS_OK es el éxito y deshace los datos.
do $$
declare
  v_uid uuid; v_sup uuid; v_a uuid; v_b uuid; v_c uuid; v_d uuid; r record;
begin
  select id into v_uid from auth.users limit 1;
  perform set_config('request.jwt.claim.sub', v_uid::text, true);
  insert into suppliers (name, phone) values ('zqx proveedor', '3425551234') returning id into v_sup;

  insert into products (name, min_stock, supplier_id) values ('zqxped sin stock', 4, v_sup) returning id into v_a;   -- 4*2-0 = 8
  insert into products (name, min_stock, supplier_id) values ('zqxped en minimo', 5, v_sup) returning id into v_b;    -- 5*2-5 = 5
  insert into products (name, min_stock, supplier_id) values ('zqxped bien', 2, v_sup) returning id into v_c;         -- no entra
  insert into products (name, min_stock) values ('zqxped sin proveedor', 0) returning id into v_d;                    -- max(0-0,1) = 1

  perform adjust_stock(gen_random_uuid(),
    jsonb_build_array(
      jsonb_build_object('product_id', v_a, 'new_qty', 0),
      jsonb_build_object('product_id', v_b, 'new_qty', 5),
      jsonb_build_object('product_id', v_c, 'new_qty', 10),
      jsonb_build_object('product_id', v_d, 'new_qty', 0)),
    'test');

  select * into r from reorder_plan() where product_id = v_a;
  assert r.suggested = 8, 'sin stock: 4*2-0 = 8, fue ' || coalesce(r.suggested::text, 'null');
  assert r.supplier = 'zqx proveedor' and r.phone = '3425551234', 'trae proveedor y teléfono';

  select * into r from reorder_plan() where product_id = v_b;
  assert r.suggested = 5, 'en el mínimo: 5*2-5 = 5, fue ' || coalesce(r.suggested::text, 'null');

  assert not exists (select 1 from reorder_plan() where product_id = v_c), 'el que está bien no se pide';

  select * into r from reorder_plan() where product_id = v_d;
  assert r.suggested = 1 and r.supplier is null, 'mínimo cero: pide al menos 1 y sin proveedor';

  raise exception 'TESTS_OK pedido_sugerido';
end $$;
