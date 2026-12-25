-- Rubros: alta, nombre único sin importar mayúsculas, asignación masiva, borrar libera productos, métricas por rubro y auditoría.
-- El "error" TESTS_OK es el éxito y deshace los datos.
do $$
declare v_uid uuid; c1 jsonb; c2 jsonb; v_p1 uuid; v_p2 uuid; r jsonb; m jsonb; v_failed boolean;
begin
  select id into v_uid from auth.users limit 1;
  perform set_config('request.jwt.claim.sub', v_uid::text, true);

  c1 := save_category(null, '  zqx   Frenos ');
  assert c1->>'name' = 'zqx Frenos', 'nombre limpio';
  v_failed := false; begin perform save_category(null, 'ZQX FRENOS'); exception when others then v_failed := sqlerrm like '%Ya existe%'; end;
  assert v_failed, 'nombre único sin importar mayúsculas';
  v_failed := false; begin perform save_category(null, ' '); exception when others then v_failed := sqlerrm like '%Falta%'; end;
  assert v_failed, 'nombre obligatorio';
  c2 := save_category(null, 'zqx Embrague');

  insert into products (name, price, cost) values ('zqxrub pastilla', 1000, 600) returning id into v_p1;
  insert into products (name, price, cost) values ('zqxrub disco', 2000, 1200) returning id into v_p2;
  r := set_product_category(array[v_p1, v_p2], (c1->>'id')::uuid);
  assert (r->>'changed')::int = 2, 'asigna a los dos';
  r := set_product_category(array[v_p1], (c1->>'id')::uuid);
  assert (r->>'changed')::int = 0 and (r->>'unchanged')::int = 1, 'sin cambios';
  assert (select products from list_categories() where id = (c1->>'id')::uuid) = 2, 'cuenta productos';

  -- Métricas agrupan por rubro
  perform adjust_stock(gen_random_uuid(), jsonb_build_array(jsonb_build_object('product_id', v_p1, 'new_qty', 5)), 'test');
  perform create_sale(gen_random_uuid(), null, 'contado', 'efectivo', 0, jsonb_build_array(jsonb_build_object('product_id', v_p1, 'qty', 2)));
  m := metrics(1);
  assert exists (select 1 from jsonb_array_elements(m->'categories') e where e->>'name' = 'zqx Frenos' and (e->>'rev')::numeric >= 2000), 'métricas por rubro';

  -- Renombrar y borrar
  perform save_category((c1->>'id')::uuid, 'zqx Frenos y ABS');
  assert exists (select 1 from audit_log where action = 'category_rename' and after->>'name' = 'zqx Frenos y ABS'), 'renombre auditado';
  r := delete_category((c1->>'id')::uuid);
  assert (r->>'released')::int = 2, 'libera productos';
  assert (select category_id from products where id = v_p1) is null, 'producto sin rubro';
  assert exists (select 1 from list_audit('stock', 50, 0) where action = 'category_delete' and subject = 'zqx Frenos y ABS'), 'en el historial';

  v_failed := false; begin perform set_product_category(array[v_p1], gen_random_uuid()); exception when others then v_failed := sqlerrm like '%no existe%'; end;
  assert v_failed, 'rubro inexistente';

  set local role authenticated;
  assert (select count(*) from list_categories() where id = (c2->>'id')::uuid) = 1, 'lee como authenticated';
  v_failed := false; begin insert into categories (name) values ('hack'); exception when others then v_failed := true; end;
  assert v_failed, 'sin escritura directa';
  raise exception 'TESTS_OK rubros';
end $$;
