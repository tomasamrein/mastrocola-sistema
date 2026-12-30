-- Test de clientes: alta, validaciones, saldo, antigüedad, lista con filtros y auditoría.
-- Se corre con el conector; el "error" TESTS_OK es el éxito y deshace los datos.
-- (El FIFO con pagos se prueba cuando existan los pagos, en la etapa de cobranzas.)
do $$
declare
  v_uid uuid; v_a jsonb; v_b jsonb; v_c jsonb; v_id_a uuid; v_id_b uuid; v_id_c uuid; r record; v_n int; v_prod uuid; v_id uuid; v_d jsonb; v_msg text; v_hint text;
begin
  select id into v_uid from auth.users limit 1;
  perform set_config('request.jwt.claim.sub', v_uid::text, true);

  -- A: debe 10.000 desde hace 70 días, límite 8.000 (pasado del límite y vencido)
  v_a := upsert_client(null, jsonb_build_object('name', 'zqxcli Taller Uno', 'city', 'Santa Fe', 'cuit', '20-12345678-6',
          'credit_limit', 8000, 'opening_balance', 10000, 'opening_date', (current_date - 70)::text));
  v_id_a := (v_a->>'id')::uuid;
  assert v_a->>'cuit' = '20123456786', 'el CUIT se guarda solo con números';

  -- B: debe 500 desde hoy, límite 5.000 (con deuda, al día)
  v_b := upsert_client(null, jsonb_build_object('name', 'zqxcli Taller Dos', 'credit_limit', 5000, 'opening_balance', 500));
  v_id_b := (v_b->>'id')::uuid;

  -- C: sin deuda
  v_c := upsert_client(null, jsonb_build_object('name', 'zqxcli Taller Tres'));
  v_id_c := (v_c->>'id')::uuid;

  -- Saldo del libro
  assert (select balance from client_balance where client_id = v_id_a) = 10000, 'saldo A';
  assert (select balance from client_balance where client_id = v_id_c) = 0, 'saldo C en cero';

  -- Antigüedad: A cae en +60 días, B en 0-15
  select * into r from client_aging(v_id_a);
  assert r.d60_plus = 10000 and r.d0_15 = 0, 'A tiene toda la deuda en más de 60 días';
  select * into r from client_aging(v_id_b);
  assert r.d0_15 = 500, 'B tiene la deuda en 0-15 días';

  -- Lista y filtros
  select count(*) into v_n from list_clients('zqxcli', 'all');       assert v_n = 3, 'todos: 3';
  select count(*) into v_n from list_clients('zqxcli', 'debt');      assert v_n = 2, 'con deuda: 2';
  select count(*) into v_n from list_clients('zqxcli', 'overdue');   assert v_n = 1, 'vencidos: 1 (A)';
  select count(*) into v_n from list_clients('zqxcli', 'over');      assert v_n = 1, 'excedidos: 1 (A)';
  select count(*) into v_n from list_clients('taller uno', 'all');   assert v_n = 1, 'busca por nombre';
  select count(*) into v_n from list_clients('santa fe', 'all');     assert v_n >= 1, 'busca por ciudad';
  assert (select name from list_clients('zqxcli', 'all') limit 1) = 'zqxcli Taller Uno', 'ordena por saldo descendente';

  -- Última compra y "sin comprar": A compra hoy; B y C nunca compraron
  insert into products (name, price, cost) values ('zqxcli bujia', 1000, 600) returning id into v_prod;
  perform adjust_stock(gen_random_uuid(), jsonb_build_array(jsonb_build_object('product_id', v_prod, 'new_qty', 5)), 'test');
  perform create_sale(gen_random_uuid(), v_id_a, 'cuenta', null, 0, jsonb_build_array(jsonb_build_object('product_id', v_prod, 'qty', 1)), true);
  assert (select last_purchase_days from list_clients('taller uno', 'all')) = 0, 'compró hoy';
  assert (select last_purchase_days from list_clients('taller dos', 'all')) is null, 'nunca compró';
  select count(*) into v_n from list_clients('zqxcli', 'idle');      assert v_n = 2, 'sin comprar: B y C';
  assert not exists (select 1 from list_clients('zqxcli', 'idle') where id = v_id_a), 'el que compró hoy no está';
  select count(*) into v_n from list_clients('zqxcli', 'idle', 100, 0, 1); assert v_n = 2, 'umbral configurable';

  -- Auditoría del límite de crédito
  perform upsert_client(v_id_b, jsonb_build_object('credit_limit', 7000));
  assert exists (select 1 from audit_log where action = 'credit_limit_change' and record_id = v_id_b::text), 'queda auditado el límite';
  perform upsert_client(v_id_b, jsonb_build_object('city', 'Rafaela'));
  select count(*) into v_n from audit_log where action = 'credit_limit_change' and record_id = v_id_b::text;
  assert v_n = 1, 'cambiar otro dato no audita el límite';

  -- Validaciones
  begin perform upsert_client(null, jsonb_build_object('name', 'zqxcli taller uno')); raise exception 'NO_FALLO_DUP';
  exception when others then assert sqlerrm = 'Ya existe un cliente con ese nombre', 'duplicado: ' || sqlerrm; end;
  begin perform upsert_client(null, jsonb_build_object('name', ' ')); raise exception 'NO_FALLO_NOMBRE';
  exception when others then assert sqlerrm = 'Falta el nombre del cliente', 'nombre: ' || sqlerrm; end;
  begin perform upsert_client(null, jsonb_build_object('name', 'zqxcli x', 'cuit', '123')); raise exception 'NO_FALLO_CUIT';
  exception when others then assert sqlerrm like 'El CUIT%', 'cuit: ' || sqlerrm; end;
  begin perform upsert_client(null, jsonb_build_object('name', 'zqxcli y', 'credit_limit', -1)); raise exception 'NO_FALLO_LIMITE';
  exception when others then assert sqlerrm like 'El límite%', 'límite: ' || sqlerrm; end;

  -- Archivar: sale de la lista
  perform upsert_client(v_id_c, jsonb_build_object('active', false));
  select count(*) into v_n from list_clients('zqxcli', 'all'); assert v_n = 2, 'el archivado no aparece';

  select count(*) into v_n from list_clients('zqxcli', 'archived'); assert v_n = 1, 'aparece en Archivados';
  assert (select active from list_clients('zqxcli', 'archived')) = false, 'figura como archivado';
  assert exists (select 1 from audit_log where action = 'client_archive' and record_id = v_id_c::text), 'archivar queda auditado';

  -- El nombre de un archivado: el aviso dice dónde está
  begin perform upsert_client(null, jsonb_build_object('name', 'ZQXCLI taller tres')); raise exception 'NO_FALLO_ARCHIVADO';
  exception when others then assert sqlerrm like 'Ya hay un cliente archivado con ese nombre%', 'nombre archivado: ' || sqlerrm; end;

  -- Restaurar: vuelve a la lista
  perform upsert_client(v_id_c, jsonb_build_object('active', true));
  select count(*) into v_n from list_clients('zqxcli', 'all'); assert v_n = 3, 'el restaurado vuelve';
  assert exists (select 1 from audit_log where action = 'client_restore' and record_id = v_id_c::text), 'restaurar queda auditado';

  -- Eliminar sin historial: se borra, queda auditado con el nombre y el nombre se puede volver a usar
  v_d := delete_client(v_id_c);
  assert v_d->>'result' = 'deleted', 'sin historial se borra';
  assert not exists (select 1 from clients where id = v_id_c), 'ya no existe';
  assert (select subject from list_audit('clients', 500) where action = 'client_delete' and record_id = v_id_c::text) = 'zqxcli Taller Tres', 'el historial muestra el nombre';
  perform upsert_client(null, jsonb_build_object('name', 'zqxcli Taller Tres'));

  -- Con saldo hay que confirmarlo, y sin confirmar no cambia nada
  begin
    perform delete_client(v_id_a); raise exception 'NO_FALLO_SALDO';
  exception when others then
    get stacked diagnostics v_msg = message_text, v_hint = pg_exception_hint;
    assert v_hint = 'client_has_balance', 'saldo sin confirmar: ' || v_msg;
  end;
  assert (select active from clients where id = v_id_a), 'sigue activo';

  -- Con ventas y deuda: se archiva, la cuenta queda igual y deja de sumar en lo que te deben
  v_d := delete_client(v_id_a, true);
  assert v_d->>'result' = 'archived', 'con historial se archiva';
  assert (select balance from client_balance where client_id = v_id_a) = 11000, 'la deuda se conserva';
  assert (select count(*) from sales where client_id = v_id_a) = 1, 'la venta se conserva';
  assert (select count(*) from list_clients('taller uno', 'all')) = 0, 'no está en la lista';
  assert (select balance from list_clients('taller uno', 'archived')) = 11000, 'en Archivados se ve lo que debe';
  begin perform create_sale(gen_random_uuid(), v_id_a, 'cuenta', null, 0, jsonb_build_array(jsonb_build_object('product_id', v_prod, 'qty', 1)), true); raise exception 'NO_FALLO_VENTA';
  exception when others then assert sqlerrm = 'El cliente está archivado', 'venta a archivado: ' || sqlerrm; end;
  perform register_payment(gen_random_uuid(), v_id_a, 11000, 'efectivo');
  assert (select balance from client_balance where client_id = v_id_a) = 0, 'a un archivado se le puede cobrar';
  assert delete_client(v_id_a)->>'result' = 'archived', 'eliminar dos veces no rompe';
  select count(*) into v_n from audit_log where action = 'client_archive' and record_id = v_id_a::text; assert v_n = 1, 'se audita una sola vez';

  -- Solo saldo inicial (B): es parte del libro, se archiva
  assert delete_client(v_id_b, true)->>'result' = 'archived', 'con saldo inicial se archiva';

  -- Solo un presupuesto, sin saldo: también es historial
  v_id := (upsert_client(null, jsonb_build_object('name', 'zqxcli Taller Cuatro'))->>'id')::uuid;
  perform create_quote(gen_random_uuid(), v_id, 0, jsonb_build_array(jsonb_build_object('product_id', v_prod, 'qty', 1)));
  assert delete_client(v_id)->>'result' = 'archived', 'con presupuesto se archiva';

  begin perform delete_client(gen_random_uuid()); raise exception 'NO_FALLO_INEXISTENTE';
  exception when others then assert sqlerrm = 'El cliente no existe', 'inexistente: ' || sqlerrm; end;
  assert not has_function_privilege('anon', 'delete_client(uuid, boolean)', 'execute'), 'sin sesión no se puede eliminar';

  raise exception 'TESTS_OK clientes';
end $$;
