-- Tests del catálogo de proveedores. Se corren con el conector de Supabase; el bloque termina en una excepción
-- "TESTS_OK" (es el éxito) y deshace todo. Requiere la migración 20261209000003_catalogo_proveedores.
do $test$
declare
  s_rsf uuid; s_and uuid; s_bra uuid;
  r jsonb; n integer; h record; v_id uuid; v_prod uuid; v_prod2 uuid;
begin
  perform set_config('request.jwt.claim.sub', gen_random_uuid()::text, true);
  s_rsf := ensure_supplier('RSF test'); s_and := ensure_supplier('Andretich test'); s_bra := ensure_supplier('Bramco test');

  -- 1. carga: lo inválido se informa por fila, los repetidos (proveedor+código+marca) valen una vez, precio 0 = sin precio
  r := import_catalog(gen_random_uuid(), s_rsf, '[
    {"row":2,"code":"A-100","brand":"ACDEL","name":"Filtro de aceite Cruze","ean":"7790000000017","cost":9571.30},
    {"row":3,"code":"A-200","brand":"ACDEL","name":"Cable embrague","ean":"1234","cost":0},
    {"row":4,"code":"","brand":"ACDEL","name":"Sin código","cost":1},
    {"row":5,"code":"A-300","brand":"ACDEL","name":"","cost":1},
    {"row":6,"code":"a-100 ","brand":"acdel","name":"Filtro de aceite Cruze v2","ean":"7790000000017","cost":9600}]');
  assert (r->>'created')::int = 2, 'crea 2 (A-100 y A-200): ' || r::text;
  assert jsonb_array_length(r->'errors') = 2, 'dos filas con error';
  select count(*) into n from catalog_items where supplier_id = s_rsf; assert n = 2, 'sin duplicados';
  assert (select name from catalog_items where supplier_id = s_rsf and code_key = 'a-100') = 'Filtro de aceite Cruze v2', 'vale la última fila repetida';
  assert (select cost from catalog_items where supplier_id = s_rsf and code = 'A-200') is null, 'precio 0 = sin precio';
  assert (select ean from catalog_items where supplier_id = s_rsf and code = 'A-200') is null, 'un código corto no es código de barras';

  -- 2. idempotencia: la misma tanda con la misma clave devuelve lo mismo; volver a cargar la lista no cambia nada
  r := import_catalog(gen_random_uuid(), s_rsf, '[{"row":2,"code":"A-100","brand":"ACDEL","name":"Filtro de aceite Cruze v2","ean":"7790000000017","cost":9600}]');
  assert (r->>'unchanged')::int = 1 and (r->>'created')::int = 0, 'recargar no cambia nada: ' || r::text;

  -- 3. la misma pieza en otro proveedor
  perform import_catalog(gen_random_uuid(), s_and, '[{"row":2,"code":"0001","brand":"ACDEL","name":"FILTRO ACEITE CRUZE","ean":"7790000000017","cost":8000}]');
  perform import_catalog(gen_random_uuid(), s_bra, '[{"row":2,"code":"A-100","brand":"ACDEL","name":"Filtro","cost":null}]');

  -- 4. búsqueda: por código de barras salen los dos proveedores, ordenados por nombre de proveedor ; por código del proveedor también
  select count(*) into n from find_catalog('7790000000017'); assert n = 2, 'dos proveedores con ese código de barras';
  select * into h from find_catalog('7790000000017') limit 1;
  assert h.supplier = 'Andretich test' and h.matched = 'ean', 'orden por proveedor, no por precio';
  select count(*) into n from find_catalog('a-100'); assert n = 2, 'por código del proveedor (RSF y Bramco)';
  select count(*) into n from find_catalog('zzz'); assert n = 0, 'sin resultados';
  select count(*) into n from find_catalog('  '); assert n = 0, 'vacío no busca';

  -- 5. elegir proveedor: el producto queda con su etiqueta y su costo; oculto hasta tener stock
  select id into v_id from catalog_items where supplier_id = s_rsf and code_key = 'a-100';
  r := adopt_catalog_item(v_id);
  v_prod := (r->>'id')::uuid;
  assert (r->>'created')::boolean and r->>'supplier' = 'RSF test', 'se crea con el proveedor elegido';
  assert (select supplier_id from products where id = v_prod) = s_rsf, 'supplier_id guardado';
  assert (select cost from products where id = v_prod) = 9600, 'costo de lista';
  assert (select ean from products where id = v_prod) = '7790000000017', 'queda el código de barras';
  assert not (select stocked from products where id = v_prod), 'oculto hasta el primer movimiento';
  assert (select count(*) from find_catalog('7790000000017') where product_id = v_prod) = 1, 'el catálogo marca cuál ya es producto';

  -- 6. elegir de nuevo (u otro proveedor con el mismo código de barras) no duplica el producto
  r := adopt_catalog_item(v_id);
  assert not (r->>'created')::boolean and (r->>'id')::uuid = v_prod, 'mismo producto';
  select id into v_id from catalog_items where supplier_id = s_and;
  r := adopt_catalog_item(v_id);
  assert (r->>'id')::uuid = v_prod and r->>'supplier' = 'RSF test', 'el producto sigue con el proveedor que se eligió primero';

  -- 7. sin código de barras: un producto con mismo nombre y marca no choca
  perform upsert_product(null, '{"name":"Filtro","brand":"ACDEL","price":1}');
  select id into v_id from catalog_items where supplier_id = s_bra;
  r := adopt_catalog_item(v_id);
  v_prod2 := (r->>'id')::uuid;
  assert v_prod2 <> v_prod and (select name from products where id = v_prod2) ilike 'Filtro · a-100', 'nombre repetido: se distingue con el código';

  -- 8. al primer ingreso entra al depósito
  perform adjust_stock(gen_random_uuid(), jsonb_build_array(jsonb_build_object('product_id', v_prod, 'new_qty', 3)), 'Conteo inicial');
  assert (select stocked from products where id = v_prod), 'con stock aparece en el listado';

  -- 9. Bramco sin código de barras: se busca por nombre/código y al elegirlo queda con el código del envase escaneado
  perform import_catalog(gen_random_uuid(), s_bra, '[{"row":2,"code":"ZQ-77","brand":"Bosch","name":"Bujía zqxplatino Gol Trend","cost":5000}]');
  select count(*) into n from search_catalog('bujia zqxplatino'); assert n = 0, 'sin acento no encuentra "bujía" (se busca tal cual se escribe)';
  select count(*) into n from search_catalog('zqxplatino bujía'); assert n = 1, 'todas las palabras, en cualquier orden';
  select count(*) into n from search_catalog('gol zqxplatino bosch'); assert n = 1, 'nombre + marca';
  select count(*) into n from search_catalog('zq-77'); assert n = 1, 'por código del proveedor';
  select count(*) into n from search_catalog('bu'); assert n = 0, 'menos de 3 letras no busca';
  select id into v_id from catalog_items where supplier_id = s_bra and code_key = 'zq-77';
  r := adopt_catalog_item(v_id, '7791234567890');
  assert (select ean from products where id = (r->>'id')::uuid) = '7791234567890', 'queda el código de barras del envase';
  assert (select supplier_id from products where id = (r->>'id')::uuid) = s_bra, 'con el proveedor del catálogo';
  select count(*) into n from search_catalog('zqxplatino bujía') where product_id is not null; assert n = 1, 'el catálogo marca que ya es producto';
  begin
    perform adopt_catalog_item(v_id, '123');
    raise exception 'debía fallar un código corto';
  exception when others then
    assert sqlerrm like '%entre 8 y 14%', 'código inválido: ' || sqlerrm;
  end;
  -- un código de barras que ya es de otro producto no se pisa
  perform import_catalog(gen_random_uuid(), s_bra, '[{"row":3,"code":"ZQ-78","brand":"Bosch","name":"Bujía zqxplatino Palio","cost":5100}]');
  select id into v_id from catalog_items where supplier_id = s_bra and code_key = 'zq-78';
  begin
    perform adopt_catalog_item(v_id, '7791234567890');
    raise exception 'debía fallar por código repetido';
  exception when others then
    assert sqlerrm like '%ya pertenece%', 'código repetido: ' || sqlerrm;
  end;

  raise exception 'TESTS_OK: catálogo de proveedores';
end $test$;
