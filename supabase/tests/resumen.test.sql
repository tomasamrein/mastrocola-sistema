-- Resumen de cuenta: vista previa sin número, numeración correlativa, snapshot inmutable, idempotencia y saldo.
-- Se corre con el conector o pegándolo en el editor SQL; el "error" TESTS_OK es el éxito y deshace los datos.
do $$
declare
  v_uid uuid; v_cli uuid; v_p uuid; s1 jsonb; pv jsonb; st jsonb; st2 jsonb; stb jsonb; g jsonb;
  v_key uuid := gen_random_uuid(); v_n1 bigint; v_n2 bigint; v_failed boolean;
begin
  select id into v_uid from auth.users limit 1;
  perform set_config('request.jwt.claim.sub', v_uid::text, true);

  v_cli := (upsert_client(null, jsonb_build_object('name', 'zqxdev Resumen', 'credit_limit', 0))->>'id')::uuid;
  insert into products (name, price, cost) values ('zqxdev resumen', 1000, 600) returning id into v_p;
  perform adjust_stock(gen_random_uuid(), jsonb_build_array(jsonb_build_object('product_id', v_p, 'new_qty', 10)), 'test');
  s1 := create_sale(gen_random_uuid(), v_cli, 'cuenta', null, 0, jsonb_build_array(jsonb_build_object('product_id', v_p, 'qty', 3)));
  perform register_payment(gen_random_uuid(), v_cli, 1000, 'efectivo', null);

  -- Vista previa: no gasta número y trae saldo, tramos y movimientos
  select last_number into v_n1 from doc_counters where doc_type = 'resumen';
  pv := preview_statement(v_cli);
  assert (pv->>'balance')::numeric = 2000, 'saldo de la vista previa ' || (pv->>'balance');
  assert jsonb_array_length(pv->'rows') = 2, 'dos movimientos';
  assert (pv->'rows'->1->>'balance')::numeric = 2000, 'saldo corrido en el último movimiento';
  assert (pv->'buckets'->>'d0_15')::numeric = 2000, 'la deuda restante es de hoy (FIFO)';
  assert pv->'client'->>'name' = 'zqxdev Resumen', 'datos del cliente';
  select last_number into v_n2 from doc_counters where doc_type = 'resumen';
  assert v_n1 = v_n2, 'la vista previa no consume número';

  -- Emitir: numera, formato y snapshot
  st := create_statement(v_key, v_cli);
  assert (st->>'number') ~ '^\d{4}-\d{8}$', 'formato de número';
  select last_number into v_n2 from doc_counters where doc_type = 'resumen';
  assert v_n2 = v_n1 + 1, 'consumió un solo número';
  stb := get_statement((st->>'id')::uuid);
  assert (stb->>'balance')::numeric = 2000, 'saldo guardado';
  assert jsonb_array_length(stb->'rows') = 2, 'movimientos guardados';

  -- Idempotencia
  assert create_statement(v_key, v_cli) = st, 'misma clave, mismo resumen';
  select last_number into v_n2 from doc_counters where doc_type = 'resumen';
  assert v_n2 = v_n1 + 1, 'el reintento no gastó número';

  -- El resumen emitido no cambia aunque la cuenta cambie
  perform register_payment(gen_random_uuid(), v_cli, 500, 'transferencia', null);
  assert (get_statement((st->>'id')::uuid)->>'balance')::numeric = 2000, 'snapshot inmutable';
  st2 := create_statement(gen_random_uuid(), v_cli);
  assert (get_statement((st2->>'id')::uuid)->>'balance')::numeric = 1500, 'el siguiente refleja el pago nuevo';
  select last_number into v_n2 from doc_counters where doc_type = 'resumen';
  assert v_n2 = v_n1 + 2, 'correlativo';
  assert (select count(*) from client_statements(v_cli)) = 2, 'lista de emitidos';

  -- Inmutable
  v_failed := false;
  begin update statements set balance = 1 where id = (st->>'id')::uuid;
  exception when others then v_failed := true; end;
  assert v_failed, 'no se puede modificar';
  v_failed := false;
  begin delete from statements where id = (st->>'id')::uuid;
  exception when others then v_failed := true; end;
  assert v_failed, 'no se puede borrar';

  -- Cliente inexistente: falla sin quemar número
  select last_number into v_n1 from doc_counters where doc_type = 'resumen';
  v_failed := false;
  begin perform create_statement(gen_random_uuid(), gen_random_uuid());
  exception when others then v_failed := sqlerrm like '%no existe%'; end;
  assert v_failed, 'cliente inexistente';

  -- Con el rol real de la app (no el dueño): tiene que poder emitir y leer
  set local role authenticated;
  st := create_statement(gen_random_uuid(), v_cli);
  assert (st->>'number') ~ '^\d{4}-\d{8}$', 'emite como authenticated';
  assert (get_statement((st->>'id')::uuid)->>'balance')::numeric = 1500, 'lee como authenticated';

  raise exception 'TESTS_OK resumen';
end $$;
