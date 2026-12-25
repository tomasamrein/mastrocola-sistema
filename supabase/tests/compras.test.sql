-- Importar compras: reconoce por código de barras, código propio y código del proveedor; ambiguos; ignora archivados y vacíos.
-- El "error" TESTS_OK es el éxito y deshace los datos.
do $$
declare v_uid uuid; v_s1 uuid; v_s2 uuid; v_a uuid; v_b uuid; v_c uuid; v_n int;
begin
  select id into v_uid from auth.users limit 1;
  perform set_config('request.jwt.claim.sub', v_uid::text, true);
  insert into suppliers (name) values ('zqxcom Prov Uno') returning id into v_s1;
  insert into suppliers (name) values ('zqxcom Prov Dos') returning id into v_s2;
  insert into products (name, ean, internal_ref, supplier_id) values ('zqxcom filtro', '7790000000017', 'AR-1001', v_s1) returning id into v_a;
  insert into products (name, internal_ref, supplier_id) values ('zqxcom bujia uno', 'ZQX-77', v_s1) returning id into v_b;
  insert into products (name, internal_ref, supplier_id) values ('zqxcom bujia dos', 'zqx-77', v_s2) returning id into v_c;

  assert (select id from match_purchase_codes(array['7790000000017']) where query = '7790000000017') = v_a, 'por código de barras';
  assert (select matched from match_purchase_codes(array['ar-1001'])) = 'ref', 'por código del proveedor sin mayúsculas';
  select count(*) into v_n from match_purchase_codes(array['ZQX-77']); assert v_n = 2, 'mismo código en dos proveedores = ambiguo';
  select count(*) into v_n from match_purchase_codes(array['', '  ', null, 'NO-EXISTE']); assert v_n = 0, 'vacíos y desconocidos';
  update products set active = false where id = v_b;
  select count(*) into v_n from match_purchase_codes(array['ZQX-77']); assert v_n = 1, 'ignora archivados';
  assert (select supplier from match_purchase_codes(array['AR-1001'])) = 'zqxcom Prov Uno', 'trae el proveedor';

  set local role authenticated;
  select count(*) into v_n from match_purchase_codes(array['AR-1001']); assert v_n = 1, 'como authenticated';
  raise exception 'TESTS_OK compras';
end $$;
