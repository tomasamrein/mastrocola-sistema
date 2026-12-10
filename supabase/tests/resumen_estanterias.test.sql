-- Test de shelf_overview. Se corre con el conector; el "error" TESTS_OK es el éxito y deshace los datos.
do $$
declare
  v_uid uuid; v_shelf text := 'Z-9'; v_a uuid; v_b uuid; v_c uuid; v_d uuid; r record;
begin
  select id into v_uid from auth.users limit 1;
  perform set_config('request.jwt.claim.sub', v_uid::text, true);
  insert into aisles (letter, name) values ('Z', 'Prueba') on conflict do nothing;
  insert into shelves (code, aisle, name) values (v_shelf, 'Z', 'Prueba') on conflict do nothing;

  insert into products (name, shelf, min_stock) values ('zqxdep ok', v_shelf, 2) returning id into v_a;
  insert into products (name, shelf, min_stock) values ('zqxdep bajo', v_shelf, 5) returning id into v_b;
  insert into products (name, shelf, min_stock) values ('zqxdep vacio', v_shelf, 1) returning id into v_c;
  insert into products (name, shelf, min_stock) values ('zqxdep sin contar', v_shelf, 1) returning id into v_d;

  -- Contar por la vía oficial (libro de movimientos): 10, 3 y 0 unidades; el cuarto queda sin contar.
  perform adjust_stock(gen_random_uuid(),
    jsonb_build_array(
      jsonb_build_object('product_id', v_a, 'new_qty', 10),
      jsonb_build_object('product_id', v_b, 'new_qty', 3),
      jsonb_build_object('product_id', v_c, 'new_qty', 0)),
    'test');
  update products set stocked = true where id = v_d;

  select * into r from shelf_overview() where code = v_shelf;
  assert r.products = 4, 'cuenta los 4 productos, fue ' || r.products;
  assert r.units = 13, 'suma las unidades, fue ' || r.units;
  assert r.low_count = 1, 'uno bajo el mínimo';
  assert r.out_count = 1, 'uno sin stock';
  assert r.uncounted = 1, 'uno sin contar';

  assert exists (select 1 from shelf_overview() where code is null), 'incluye la fila sin ubicación';

  raise exception 'TESTS_OK resumen_estanterias';
end $$;
