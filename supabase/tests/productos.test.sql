-- Tests de productos y stock. Se ejecutan en el proyecto de desarrollo (SQL editor o conector).
-- Todo corre dentro de un bloque que termina con una excepción: se deshace todo y no deja datos.
-- Resultado esperado: error "TESTS_OK: ..." (es el éxito). Cualquier otro mensaje es una falla.
do $test$
declare
  r jsonb;
  v_id uuid;
  v_id2 uuid;
  n integer;
  t text;
  k uuid;
  d1 uuid;
begin
  -- 1. alta de producto: sin clasificar no tiene código; stock 0 y "sin contar"
  r := upsert_product(null, '{"name":"Bujía NGK BKR6E","brand":"NGK","price":5400,"cost":3100,"shelf":"C-1"}');
  v_id := (r->>'id')::uuid;
  assert r->>'code' is null, 'sin diccionario todavía no hay código';
  d1 := save_dictionary_entry(null, 'Bujías', 'BU');
  perform assign_dictionary(array[v_id], d1);
  r := to_jsonb((select p from products p where id = v_id));
  assert r->>'code' = 'BU-001', 'el primer código de la entrada es BU-001: ' || coalesce(r->>'code', 'null');
  assert (r->>'stock')::int = 0, 'el stock inicial es 0';
  assert (r->>'counted_at') is null, 'el producto nuevo está sin contar';

  -- 2. búsqueda: sin tildes, por código, por varias palabras, por estantería
  select count(*) into n from search_products('bujia'); assert n = 1, 'busca sin tildes';
  select count(*) into n from search_products('BUJÍA ngk c-1'); assert n = 1, 'busca varias palabras';
  select count(*) into n from search_products(r->>'code') where exact; assert n = 1, 'código exacto marcado como exact';
  select count(*) into n from search_products(lower(r->>'code')) ; assert n = 1, 'busca el código en minúsculas';
  select count(*) into n from search_products('zzzz'); assert n = 0, 'sin resultados';
  select count(*) into n from search_products('', 'uncounted'); assert n >= 1, 'filtra sin contar';

  -- 3. duplicado por nombre y marca
  begin
    perform upsert_product(null, '{"name":"  bujia   ngk bkr6e ","brand":"ngk","price":1}');
    raise exception 'debió fallar por duplicado';
  exception when unique_violation then null; end;

  -- 4. el stock no se edita directo
  begin
    update products set stock = 5 where id = v_id;
    raise exception 'debió fallar la edición directa del stock';
  exception when others then
    assert sqlerrm like 'El stock no se edita directo%', 'mensaje de stock directo: ' || sqlerrm;
  end;

  -- 5. ajuste: fija 10, queda contado y el libro cuadra
  k := gen_random_uuid();
  r := adjust_stock(k, jsonb_build_array(jsonb_build_object('product_id', v_id, 'new_qty', 10)), 'Conteo inicial');
  assert (r->>'changed')::int = 1, 'un producto cambió';
  assert (select stock from products where id = v_id) = 10, 'stock 10';
  assert (select counted_at from products where id = v_id) is not null, 'quedó contado';
  assert (select count(*) from verify_stock()) = 0, 'el libro cuadra con el stock';

  -- 6. idempotencia: repetir la misma clave no duplica nada
  r := adjust_stock(k, jsonb_build_array(jsonb_build_object('product_id', v_id, 'new_qty', 10)), 'Conteo inicial');
  assert (r->>'changed')::int = 1, 'devuelve el resultado guardado';
  assert (select count(*) from stock_movements where product_id = v_id) = 1, 'un solo movimiento';
  assert (select stock from products where id = v_id) = 10, 'stock sigue en 10';

  -- 7. estados: ok → bajo → sin stock
  perform upsert_product(v_id, '{"min_stock":5}');
  select count(*) into n from search_products('', 'ok') where id = v_id; assert n = 1, 'estado ok';
  perform adjust_stock(gen_random_uuid(), jsonb_build_array(jsonb_build_object('product_id', v_id, 'new_qty', 3)), 'Rotura');
  select count(*) into n from search_products('', 'low') where id = v_id; assert n = 1, 'estado stock bajo';
  select count(*) into n from search_products('', 'alert') where id = v_id; assert n = 1, 'alerta incluye bajo';
  perform adjust_stock(gen_random_uuid(), jsonb_build_array(jsonb_build_object('product_id', v_id, 'new_qty', 0)), 'Faltante');
  select count(*) into n from search_products('', 'out') where id = v_id; assert n = 1, 'estado sin stock';
  assert (select count(*) from stock_movements where product_id = v_id) = 3, 'tres movimientos';
  assert (select sum(qty) from stock_movements where product_id = v_id) = 0, 'el libro suma 0';

  -- 8. cantidades inválidas
  begin
    perform adjust_stock(gen_random_uuid(), jsonb_build_array(jsonb_build_object('product_id', v_id, 'new_qty', -1)), 'x');
    raise exception 'debió fallar con cantidad negativa';
  exception when others then
    assert sqlerrm like '%tiene que ser un entero desde 0', 'mensaje cantidad inválida: ' || sqlerrm;
  end;
  begin
    perform adjust_stock(gen_random_uuid(), jsonb_build_array(jsonb_build_object('product_id', v_id, 'new_qty', 1.5)), 'x');
    raise exception 'debió fallar con cantidad decimal';
  exception when others then
    assert sqlerrm like '%tiene que ser un entero desde 0', 'mensaje cantidad decimal: ' || sqlerrm;
  end;

  -- 9. contar sin diferencia igual marca como contado (no genera movimiento)
  r := upsert_product(null, '{"name":"Filtro sin movimientos","price":1000}');
  v_id2 := (r->>'id')::uuid;
  r := adjust_stock(gen_random_uuid(), jsonb_build_array(jsonb_build_object('product_id', v_id2, 'new_qty', 0)), 'Conteo');
  assert (r->>'unchanged')::int = 1, 'sin diferencia';
  assert (select counted_at from products where id = v_id2) is not null, 'contado sin movimiento';
  assert (select count(*) from stock_movements where product_id = v_id2) = 0, 'sin movimientos';

  -- 10. importación
  r := import_products(gen_random_uuid(), '[
    {"row":2,"name":"Filtro de aceite Palio","price":8900},
    {"row":3,"name":"Filtro de AIRE Gol","brand":"Fram","price":"11800"},
    {"row":4,"name":"Amortiguador Gol","price":69500,"shelf":"Z-9"},
    {"row":5,"name":"","price":100},
    {"row":6,"name":"filtro  de aceite PALIO","price":9500},
    {"row":7,"name":"Pastillas Clio","price":25600,"stock":4,"shelf":"B-1"}
  ]'::jsonb);
  assert (r->>'created')::int = 3, 'creó 3: ' || r::text;
  assert (r->>'updated')::int = 1, 'actualizó 1 (precio): ' || r::text;
  assert jsonb_array_length(r->'errors') = 2, 'dos errores (estantería y nombre): ' || r::text;
  assert (select price from products where name = 'Filtro de aceite Palio') = 9500, 'precio actualizado';
  assert (select stock from products where name = 'Pastillas Clio') = 4, 'stock inicial cargado';
  assert (select counted_at from products where name = 'Pastillas Clio') is not null, 'con stock inicial queda contado';
  assert (select counted_at from products where name = 'Filtro de aceite Palio') is null, 'sin stock queda sin contar';

  -- 10b. repetir con otra clave no duplica
  r := import_products(gen_random_uuid(), '[
    {"row":3,"name":"Filtro de AIRE Gol","brand":"Fram","price":11800},
    {"row":7,"name":"Pastillas Clio","price":25600,"stock":4,"shelf":"B-1"}
  ]'::jsonb);
  assert (r->>'created')::int = 0 and (r->>'unchanged')::int = 2, 'repetible: ' || r::text;
  assert (select count(*) from products where norm_text(name) = 'pastillas clio') = 1, 'sin duplicados';
  r := import_products(gen_random_uuid(), '[{"row":2,"name":"Filtro de aceite Palio","price":1}]'::jsonb, false);
  assert (r->>'unchanged')::int = 1, 'sin actualizar precios: ' || r::text;
  assert (select price from products where name = 'Filtro de aceite Palio') = 9500, 'el precio no cambió';

  -- 11. auditoría de precio y de stock
  assert exists (select 1 from audit_log where action = 'price_change' and (after->>'price')::numeric = 9500), 'auditó el cambio de precio';
  assert exists (select 1 from audit_log where action = 'stock_adjust' and record_id = v_id::text), 'auditó el ajuste de stock';

  -- 12. el libro no se modifica ni se borra
  begin
    delete from stock_movements where product_id = v_id;
    raise exception 'debió fallar el borrado';
  exception when restrict_violation then null; end;

  -- 13. resumen
  select count(*) into n from stock_summary() where total >= 5 and uncounted >= 2; assert n = 1, 'resumen';

  -- 14. el stock siempre se puede reconstruir
  assert (select count(*) from verify_stock()) = 0, 'verify_stock sin diferencias';

  raise exception 'TESTS_OK: todo en orden (se deshace la transacción)';
end
$test$;

-- ---------------------------------------------------------------- ingreso de mercadería (migración 5)
do $test$
declare r jsonb; v uuid; k uuid := gen_random_uuid();
begin
  v := (upsert_product(null, '{"name":"Producto ingreso","price":100}'::jsonb)->>'id')::uuid;
  perform adjust_stock(gen_random_uuid(), jsonb_build_array(jsonb_build_object('product_id', v, 'new_qty', 4)), 'Conteo inicial');
  r := receive_goods(k, jsonb_build_array(jsonb_build_object('product_id', v, 'qty', 6)), 'Proveedor X');
  assert (select stock from products where id = v) = 10, 'sumó 6 al stock';
  assert r->>'number' ~ '^[0-9]{4}-[0-9]{8}$', 'numeración: ' || (r->>'number');
  r := receive_goods(k, jsonb_build_array(jsonb_build_object('product_id', v, 'qty', 6)), 'Proveedor X');
  assert (select stock from products where id = v) = 10, 'idempotente';
  begin
    perform receive_goods(gen_random_uuid(), jsonb_build_array(jsonb_build_object('product_id', v, 'qty', 0)));
    raise exception 'debió fallar con cantidad 0';
  exception when others then assert sqlerrm like '%entero mayor a 0', sqlerrm; end;
  assert (select count(*) from verify_stock()) = 0, 'el libro cuadra';
  raise exception 'TESTS_OK: ingreso';
end $test$;

-- ---------------------------------------------------------------- eliminar productos (migración 20261207000001)
do $test$
declare a uuid; b uuid; r jsonb;
begin
  perform set_config('request.jwt.claim.sub', gen_random_uuid()::text, true);
  a := (upsert_product(null, '{"name":"Test borrar A","price":1}')->>'id')::uuid;
  b := (upsert_product(null, '{"name":"Test borrar B","price":1}')->>'id')::uuid;
  perform adjust_stock(gen_random_uuid(), jsonb_build_array(jsonb_build_object('product_id', b, 'new_qty', 3)), 'x');
  r := delete_products(array[a, b, a]);
  assert (r->>'deleted')::int = 1 and (r->>'archived')::int = 1, r::text;
  assert not exists (select 1 from products where id = a), 'sin historia: se borra';
  assert (select active from products where id = b) = false, 'con historia: se archiva';
  assert (select count(*) from stock_movements where product_id = b) = 1, 'historial intacto';
  assert (select count(*) from search_products('Test borrar')) = 0, 'no aparece en la lista';
  assert (select count(*) from verify_stock()) = 0;
  raise exception 'TESTS_OK: eliminar';
end $test$;

-- ---------------------------------------------------------------- archivados y restaurar (migración 20261207000002)
do $test$
declare b uuid; n int;
begin
  perform set_config('request.jwt.claim.sub', gen_random_uuid()::text, true);
  b := (upsert_product(null, '{"name":"Test archivado Z","price":1}')->>'id')::uuid;
  perform adjust_stock(gen_random_uuid(), jsonb_build_array(jsonb_build_object('product_id', b, 'new_qty', 2)), 'x');
  perform delete_products(array[b]);
  select count(*) into n from search_products('Test archivado'); assert n = 0, 'oculto en la lista';
  select count(*) into n from search_products('Test archivado','archived'); assert n = 1, 'visible en archivados';
  perform upsert_product(b, '{"active":true}');
  select count(*) into n from search_products('Test archivado'); assert n = 1, 'restaurado';
  assert (select stock from products where id=b) = 2, 'stock intacto';
  raise exception 'TESTS_OK: archivados';
end $test$;

-- ---------------------------------------------------------------- medida y equivalencias (migración 20261207000003)
do $test$
declare r jsonb; a uuid; b uuid; c uuid; n int; k uuid;
begin
  perform set_config('request.jwt.claim.sub', gen_random_uuid()::text, true);
  r := import_products(gen_random_uuid(), '[
    {"row":2,"name":"10-873 · Biela · K4M · STD","internal_ref":"10-873","part_type":"Biela","vehicle":"Renault  1.6 K4M","measure_mm":0,"brand":"Sintermetal"},
    {"row":3,"name":"10-873 · Biela · K4M · 0,25 mm","internal_ref":"10-873","part_type":"biela","vehicle":"Renault 1.6 K4M","measure_mm":0.25,"brand":"Sintermetal"},
    {"row":4,"name":"R951 · Biela · K4M · 0,50 mm","internal_ref":"R951","part_type":"biela","vehicle":"Renault 1.6 K4M","measure_mm":0.5,"equiv_code":"10-873","brand":"SGB"},
    {"row":5,"name":"BI18350A · Biela · K4M · 0,25 mm","internal_ref":"BI18350A","part_type":"biela","vehicle":"Renault 1.6 K4M","measure_mm":0.25,"equiv_code":"10-873","brand":"STH"},
    {"row":6,"name":"M18676 · Bancada · K4M · STD","internal_ref":"M18676","part_type":"bancada","measure_mm":0,"equiv_code":"20-371/5","brand":"Mahle"},
    {"row":7,"name":"20-371 · Bancada · K4M · STD","internal_ref":"20-371/5","part_type":"bancada","measure_mm":0,"brand":"Sintermetal"}
  ]'::jsonb);
  assert (r->>'created')::int = 6 and jsonb_array_length(r->'errors') = 0, r::text;

  -- tipo y vehículo normalizados (minúsculas, espacios colapsados)
  assert (select part_type from products where internal_ref = '10-873' and measure_mm = 0) = 'biela';
  assert (select vehicle from products where internal_ref = '10-873' and measure_mm = 0) = 'Renault 1.6 K4M';

  -- mismo código en otra medida es otro producto; la segunda corrida no duplica
  assert (select count(*) from products where internal_ref = '10-873') = 2;
  r := import_products(gen_random_uuid(), '[{"row":2,"name":"otro nombre","internal_ref":"10-873","measure_mm":0,"price":1000}]'::jsonb);
  assert (r->>'created')::int = 0 and (r->>'updated')::int = 1, r::text;
  assert (select count(*) from products where internal_ref = '10-873') = 2, 'no duplica por código + medida';

  -- el índice único frena un alta manual repetida
  begin
    perform upsert_product(null, '{"name":"Duplicado","internal_ref":"10-873","measure_mm":0}');
    raise exception 'debió fallar';
  exception when unique_violation then
    assert sqlerrm like '%código interno y esa medida%', sqlerrm;
  end;

  -- búsqueda por vehículo, tipo y medida
  select count(*) into n from search_products('k4m biela 0,25'); assert n = 2, 'busca por vehículo, tipo y medida: ' || n;
  select count(*) into n from search_products('std bancada'); assert n = 2, 'busca STD: ' || n;

  -- equivalentes: misma medida y mismo grupo
  select id into a from products where internal_ref = 'R951';              -- 0,50 → no hay otro en 0,50
  assert (select count(*) from product_equivalents(a)) = 0, 'R951 0,50 no tiene equivalentes';
  select id into b from products where internal_ref = '10-873' and measure_mm = 0.25;
  assert (select count(*) from product_equivalents(b)) = 1, 'la referencia 0,25 ve a BI18350A';
  assert (select internal_ref from product_equivalents(b)) = 'BI18350A';
  select id into c from products where internal_ref = 'M18676';            -- equiv 20-371/5 ≡ 20-371/5 (código 20-371/5)
  assert (select count(*) from product_equivalents(c)) = 1, 'sufijo /5 se ignora';

  -- el stock de equivalentes: los que tienen stock salen primero
  select id into a from products where internal_ref = 'BI18350A';
  perform adjust_stock(gen_random_uuid(), jsonb_build_array(jsonb_build_object('product_id', a, 'new_qty', 3)), 'x');
  assert (select stock from product_equivalents(b) limit 1) = 3;

  -- medida fuera de rango
  r := import_products(gen_random_uuid(), '[{"row":9,"name":"X","measure_mm":12}]'::jsonb);
  assert jsonb_array_length(r->'errors') = 1, r::text;

  assert (select count(*) from verify_stock()) = 0;
  raise exception 'TESTS_OK: medida y equivalencias';
end $test$;

-- Diccionario, proveedores e importación de catálogos grandes.
do $test$
declare
  r jsonb;
  d1 uuid; d2 uuid; sup uuid; sup2 uuid;
  n integer;
  v_p products;
  v_t0 timestamptz;
begin
  -- diccionario: prefijo + número propio de cada entrada, sin tope de 3 dígitos
  d1 := save_dictionary_entry(null, 'Correa elástica', 'ce');
  d2 := save_dictionary_entry(null, 'Amortiguadores', 'AMO');
  begin perform save_dictionary_entry(null, 'otra', 'CE'); raise exception 'debió fallar prefijo repetido';
  exception when unique_violation then assert sqlerrm like 'Ese prefijo%', sqlerrm; end;
  begin perform save_dictionary_entry(null, 'correa ELÁSTICA'::text, 'XX'); exception when unique_violation then null; end;
  begin perform save_dictionary_entry(null, 'Malo', 'A'); raise exception 'debió fallar prefijo corto';
  exception when others then assert sqlerrm like 'El prefijo%', sqlerrm; end;

  -- proveedor: se crea una vez (sin distinguir mayúsculas)
  sup := ensure_supplier('Arcore');
  assert ensure_supplier('  arcore ') = sup, 'mismo proveedor';
  sup2 := ensure_supplier('Otro');

  -- importación de una lista de proveedor: costo, proveedor, tipo y misma descripción con otro código
  r := import_products(gen_random_uuid(), '[
    {"row":2,"name":"DEP.REFRIG.REN.K4M","brand":"Calorstat","internal_ref":"ET0132C1","cost":34069.4,"part_type":"Deposito refrigerante"},
    {"row":3,"name":"DEP.REFRIG.REN.K4M · ET0132C2","brand":"Calorstat","internal_ref":"ET0132C2","cost":33317.66,"part_type":"Deposito refrigerante"},
    {"row":4,"name":"Correa A","brand":"Dayco","internal_ref":"K1","cost":100,"dictionary":"correa elastica"},
    {"row":5,"name":"Correa B","brand":"Dayco","internal_ref":"K2","cost":200,"dictionary":"correa elastica"},
    {"row":6,"name":"Correa C","brand":"Dayco","internal_ref":"K3","cost":300,"dictionary":"no existe"}
  ]'::jsonb, true, sup);
  assert (r->>'created')::int = 5 and jsonb_array_length(r->'errors') = 0, 'se crean 5: ' || r::text;
  assert (select count(*) from products where supplier_id = sup) = 5, 'todos con proveedor';
  assert (select code from products where internal_ref = 'K1') = 'CE-001', 'primer código del diccionario';
  assert (select code from products where internal_ref = 'K2') = 'CE-002', 'segundo código';
  assert (select code from products where internal_ref = 'K3') is null, 'entrada inexistente: queda sin clasificar';
  assert (select code from products where internal_ref = 'ET0132C1') is null, 'sin diccionario no hay código';

  -- volver a importar: se reconoce por proveedor + código (aunque cambie la descripción) y actualiza el costo
  r := import_products(gen_random_uuid(), '[
    {"row":2,"name":"DEP.REFRIG.REN.K4M NUEVO NOMBRE","brand":"Calorstat","internal_ref":"et0132c1","cost":40000},
    {"row":3,"name":"DEP.REFRIG.REN.K4M · ET0132C2","brand":"Calorstat","internal_ref":"ET0132C2","cost":33317.66}
  ]'::jsonb, true, sup);
  assert (r->>'created')::int = 0 and (r->>'updated')::int = 1 and (r->>'unchanged')::int = 1, 'reimportar: ' || r::text;
  assert (select cost from products where internal_ref ilike 'ET0132C1') = 40000, 'costo actualizado';
  assert (select count(*) from products where internal_ref ilike 'ET0132C1') = 1, 'no duplica';

  -- un producto que ya tiene proveedor no se lo saca otra lista
  r := import_products(gen_random_uuid(), '[{"row":2,"name":"Correa A","brand":"Dayco","cost":150}]'::jsonb, true, sup2);
  assert (select supplier_id from products where internal_ref = 'K1') = sup, 'sigue con su proveedor';

  -- una clasificación posterior no se puede cambiar (la etiqueta ya puede estar impresa)
  begin
    update products set dictionary_id = d2 where internal_ref = 'K1';
    raise exception 'debió fallar el cambio de diccionario';
  exception when others then assert sqlerrm like 'Este producto ya tiene su código%', sqlerrm; end;
  begin
    update products set code = 'ZZ-999' where internal_ref = 'K1';
  exception when others then null; end;
  assert (select code from products where internal_ref = 'K1') = 'CE-001', 'el código no se pisa';
  begin perform save_dictionary_entry(d1, 'Correa elástica', 'XY'); raise exception 'debió fallar cambio de prefijo';
  exception when others then assert sqlerrm like 'No se puede cambiar el prefijo%', sqlerrm; end;

  -- clasificar de a varios: los que ya tienen código se saltean
  r := assign_dictionary((select array_agg(id) from products where supplier_id = sup), d2);
  assert (r->>'assigned')::int = 3 and (r->>'skipped')::int = 2, 'clasificación en lote: ' || r::text;
  assert (select string_agg(code, ',' order by code) from products where code like 'AMO-%') = 'AMO-001,AMO-002,AMO-003', 'numeración correlativa';

  -- filtros de la lista
  select count(*) into n from search_products('', 'all', null, 'name', 'asc', 100, 0, false, sup::text, null); assert n = 5, 'filtra por proveedor: ' || n;
  select count(*) into n from search_products('', 'all', null, 'name', 'asc', 100, 0, false, '-', null); assert n = 0, 'sin proveedor';
  select count(*) into n from search_products('', 'all', null, 'name', 'asc', 100, 0, false, null, d1::text); assert n = 2, 'filtra por diccionario: ' || n;
  select count(*) into n from search_products('', 'all', null, 'name', 'asc', 100, 0, false, null, '-'); assert n = 0, 'sin clasificar';
  assert (select supplier from search_products('k1') limit 1) = 'Arcore', 'trae el nombre del proveedor';
  select count(*) into n from search_products('et0132c1') where exact; assert n = 1, 'busca por código del proveedor (exacto)';

  -- rendimiento: una tanda de 300 filas nuevas tiene que entrar bien por debajo del límite de 8 s de la API
  v_t0 := clock_timestamp();
  r := import_products(gen_random_uuid(), (
    select jsonb_agg(jsonb_build_object('row', g, 'name', 'PRODUCTO DE PRUEBA ' || g, 'brand', 'Mahle', 'internal_ref', 'T' || g, 'cost', g))
      from generate_series(1, 300) g), true, sup);
  assert (r->>'created')::int = 300, 'tanda de 300: ' || r::text;
  assert clock_timestamp() - v_t0 < interval '5 seconds', 'la tanda tardó ' || (clock_timestamp() - v_t0)::text;

  raise exception 'TESTS_OK: diccionario y proveedores';
end
$test$;
