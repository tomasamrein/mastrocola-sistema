-- Ajustes: guardar datos del negocio y reglas (validado, auditado, sin escritura directa) e historial de cambios legible.
-- El "error" TESTS_OK es el éxito y deshace los datos.
do $$
declare
  v_uid uuid; b0 business; r jsonb; v_failed boolean; v_p uuid; a record;
begin
  select id into v_uid from auth.users limit 1;
  perform set_config('request.jwt.claim.sub', v_uid::text, true);
  select * into b0 from business where id = 1;

  -- Guarda, limpia espacios y deja el CUIT solo con números
  r := update_business(jsonb_build_object('name', '  zqx Repuestos ', 'owner_name', 'Nico', 'cuit', '20-12345678-9', 'tax_condition', 'Responsable inscripto',
         'address', 'San Martín 123', 'phone', '342 555-0000', 'email', '', 'debt_days', 45, 'reorder_factor', 3, 'doc_footer', ' Gracias por su compra '));
  assert r->>'name' = 'zqx Repuestos', 'nombre sin espacios';
  assert r->>'cuit' = '20123456789', 'CUIT solo números';
  assert r->>'email' is null, 'vacío queda en null';
  assert (r->'settings'->>'debt_days')::int = 45 and (r->'settings'->>'reorder_factor')::numeric = 3, 'reglas';
  assert r->'settings'->>'doc_footer' = 'Gracias por su compra', 'leyenda del pie';
  assert (r->'settings') ? 'quote_valid_days', 'conserva las otras claves de settings';
  assert (select pos_number from business) = b0.pos_number, 'no toca el punto de venta';

  -- Las reglas se usan: la deuda vence a los 45 días
  assert coalesce(nullif((select settings->>'debt_days' from business limit 1), '')::int, 30) = 45, 'debt_days leído por las alertas';

  -- Auditado (y no audita si no cambió nada)
  assert exists (select 1 from audit_log where action = 'business_update' and after->>'name' = 'zqx Repuestos' and before->>'name' = b0.name), 'auditado';
  perform update_business(r || jsonb_build_object('debt_days', 45, 'reorder_factor', 3, 'doc_footer', 'Gracias por su compra'));
  assert (select count(*) from audit_log where action = 'business_update' and after->>'name' = 'zqx Repuestos') = 1, 'sin cambios no audita';

  -- Validaciones
  v_failed := false; begin perform update_business(jsonb_build_object('name', ' ')); exception when others then v_failed := sqlerrm like '%vacío%'; end;
  assert v_failed, 'nombre obligatorio';
  v_failed := false; begin perform update_business(jsonb_build_object('name', 'x', 'cuit', '123')); exception when others then v_failed := sqlerrm like '%11 números%'; end;
  assert v_failed, 'CUIT de 11 dígitos';
  v_failed := false; begin perform update_business(jsonb_build_object('name', 'x', 'debt_days', 0)); exception when others then v_failed := sqlerrm like '%1 a 365%'; end;
  assert v_failed, 'días de deuda';
  v_failed := false; begin perform update_business(jsonb_build_object('name', 'x', 'reorder_factor', 'abc')); exception when others then v_failed := sqlerrm like '%números%'; end;
  assert v_failed, 'factor no numérico';

  -- Historial: un cambio de precio se lee con el nombre del producto
  insert into products (name, price, cost) values ('zqxaj filtro', 1000, 600) returning id into v_p;
  update products set price = 1200 where id = v_p;
  select * into a from list_audit('prices', 50, 0) limit 1;
  assert a.action = 'price_change' and a.subject = 'zqxaj filtro', 'historial con el nombre: ' || coalesce(a.subject, 'null');
  assert (a.before->>'price')::numeric = 1000 and (a.after->>'price')::numeric = 1200, 'antes y después';
  assert (select count(*) from list_audit('business', 50, 0)) >= 1, 'filtro negocio';

  -- Con el rol real de la app: lee el historial, guarda por la función, pero no puede escribir la tabla directo
  set local role authenticated;
  assert (select count(*) from list_audit('all', 5, 0)) > 0, 'lee el historial';
  r := update_business(r || jsonb_build_object('phone', '342 555-1111'));
  assert r->>'phone' = '342 555-1111', 'guarda como authenticated';
  v_failed := false; begin update business set name = 'hack' where id = 1; exception when others then v_failed := true; end;
  assert v_failed, 'sin escritura directa';

  raise exception 'TESTS_OK ajustes';
end $$;
