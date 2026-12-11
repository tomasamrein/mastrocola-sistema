-- Inicio personalizable: el diseño es de cada usuario (RLS) y las lecturas de plata devuelven la forma esperada.
-- Se corre con el conector o con npm run test:sql. Termina en raise exception 'TESTS_OK…' (eso es el éxito y deshace todo).
do $$
declare
  v_uid uuid;
  v_other uuid := gen_random_uuid();
  v_n integer;
  v_json jsonb;
  v_days integer;
begin
  select id into v_uid from auth.users limit 1;
  if v_uid is null then raise exception 'Hace falta al menos un usuario para este test'; end if;
  delete from dashboard_layouts where user_id = v_uid;

  -- como el usuario: puede guardar y leer lo suyo
  perform set_config('request.jwt.claims', json_build_object('sub', v_uid, 'role', 'authenticated')::text, true);
  set local role authenticated;
  insert into dashboard_layouts (user_id, layout) values (v_uid, '{"v":1,"items":[{"i":"acciones","x":0,"y":0,"w":12,"h":2}]}');
  select count(*) into v_n from dashboard_layouts;
  if v_n <> 1 then raise exception 'No ve su propio diseño (%).', v_n; end if;

  -- no puede guardar a nombre de otro
  begin
    insert into dashboard_layouts (user_id, layout) values (v_other, '{"items":[]}');
    raise exception 'Pudo guardar un diseño a nombre de otro usuario';
  exception when others then
    if sqlerrm like 'Pudo guardar%' then raise; end if;
  end;

  -- el layout tiene que ser un objeto
  begin
    update dashboard_layouts set layout = '[1,2]'::jsonb where user_id = v_uid;
    raise exception 'Aceptó un diseño que no es un objeto';
  exception when check_violation then null;
  end;

  -- otro usuario no ve ni toca el diseño ajeno
  perform set_config('request.jwt.claims', json_build_object('sub', v_other, 'role', 'authenticated')::text, true);
  select count(*) into v_n from dashboard_layouts;
  if v_n <> 0 then raise exception 'Otro usuario ve diseños ajenos (%).', v_n; end if;
  update dashboard_layouts set layout = '{"items":[]}' where user_id = v_uid;
  get diagnostics v_n = row_count;
  if v_n <> 0 then raise exception 'Otro usuario pudo modificar un diseño ajeno'; end if;
  delete from dashboard_layouts where user_id = v_uid;
  get diagnostics v_n = row_count;
  if v_n <> 0 then raise exception 'Otro usuario pudo borrar un diseño ajeno'; end if;

  -- lecturas de plata
  perform set_config('request.jwt.claims', json_build_object('sub', v_uid, 'role', 'authenticated')::text, true);
  select count(*) into v_days from dashboard_sales_series(7);
  if v_days <> 7 then raise exception 'La serie de 7 días trajo % filas', v_days; end if;
  select count(*) into v_days from dashboard_sales_series(30);
  if v_days <> 30 then raise exception 'La serie de 30 días trajo % filas', v_days; end if;
  select count(*) into v_days from dashboard_sales_series(9999);
  if v_days <> 90 then raise exception 'La serie no se acota a 90 días (%).', v_days; end if;

  v_json := dashboard_money();
  if not (v_json ? 'today' and v_json ? 'receivable' and v_json ? 'debtors' and v_json ? 'top_products' and v_json ? 'activity') then
    raise exception 'dashboard_money no trae todas las secciones: %', v_json;
  end if;
  if jsonb_typeof(v_json->'debtors') <> 'array' or jsonb_typeof(v_json->'activity') <> 'array' then
    raise exception 'debtors y activity tienen que ser listas';
  end if;

  reset role;
  raise exception 'TESTS_OK inicio';
end $$;
