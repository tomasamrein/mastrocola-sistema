-- Test de move_products_to_shelf. Se corre con el conector; el "error" TESTS_OK es el éxito y deshace los datos.
do $$
declare
  v_uid uuid;
  v_a uuid; v_b uuid; v_r jsonb; v_shelf text; v_n int;
begin
  select id into v_uid from auth.users limit 1;
  perform set_config('request.jwt.claim.sub', v_uid::text, true);
  select code into v_shelf from shelves order by code limit 1;
  if v_shelf is null then insert into shelves (code, name) values ('ZZ-1', 'Prueba') ; v_shelf := 'ZZ-1'; end if;

  insert into products (name) values ('zqxmover uno') returning id into v_a;
  insert into products (name) values ('zqxmover dos') returning id into v_b;

  v_r := move_products_to_shelf(array[v_a, v_b], lower(v_shelf));
  assert (v_r->>'moved')::int = 2, 'mueve los dos';
  assert (select count(*) from products where id in (v_a, v_b) and shelf = v_shelf) = 2, 'quedan en la estantería';

  v_r := move_products_to_shelf(array[v_a, v_b], v_shelf);
  assert (v_r->>'moved')::int = 0 and (v_r->>'unchanged')::int = 2, 'repetir no cambia nada';

  select count(*) into v_n from audit_log where action = 'shelf_move' and record_id in (v_a::text, v_b::text);
  assert v_n = 2, 'queda auditado cada movimiento';

  v_r := move_products_to_shelf(array[v_a], null);
  assert (v_r->>'moved')::int = 1 and (select shelf from products where id = v_a) is null, 'sin ubicación';

  begin
    perform move_products_to_shelf(array[v_a], 'NO-EXISTE');
    raise exception 'NO_FALLO';
  exception when others then
    assert sqlerrm like 'La estantería % no existe', 'error inesperado: ' || sqlerrm;
  end;

  raise exception 'TESTS_OK mover_estanteria';
end $$;
