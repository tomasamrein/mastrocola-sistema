-- Ingreso de mercadería: suma unidades al stock (escaneo masivo o planilla de compras).
-- p_items: [{"product_id": "...", "qty": 6}]. Numeración correlativa 0001-00000001, idempotente.
create function receive_goods(p_key uuid, p_items jsonb, p_note text default null) returns jsonb
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_inserted integer;
  v_res jsonb;
  v_batch uuid := gen_random_uuid();
  v_item jsonb;
  v_p products;
  v_qty numeric;
  v_ids uuid[];
  v_num bigint;
  v_label text;
  v_reason text;
  v_out jsonb := '[]'::jsonb;
  v_units integer := 0;
begin
  insert into idempotency_keys (key, kind) values (p_key, 'receive_goods') on conflict do nothing;
  get diagnostics v_inserted = row_count;
  if v_inserted = 0 then
    select result into v_res from idempotency_keys where key = p_key;
    if v_res is not null then return v_res; end if;
    raise exception 'Esta operación ya se está procesando';
  end if;

  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'No hay productos para ingresar';
  end if;

  select array_agg((e->>'product_id')::uuid order by (e->>'product_id')::uuid) into v_ids
    from jsonb_array_elements(p_items) e;
  if (select count(distinct x) from unnest(v_ids) x) <> array_length(v_ids, 1) then
    raise exception 'Hay un producto repetido en el ingreso';
  end if;
  perform 1 from products where id = any (v_ids) order by id for update;

  v_num := next_doc_number('ingreso');
  v_label := (select pos_number from business where id = 1) || '-' || lpad(v_num::text, 8, '0');
  v_reason := 'Ingreso ' || v_label || coalesce(' · ' || nullif(btrim(p_note), ''), '');

  for v_item in select * from jsonb_array_elements(p_items) loop
    select * into v_p from products where id = (v_item->>'product_id')::uuid;
    if not found then raise exception 'Producto inexistente en el ingreso'; end if;
    v_qty := (v_item->>'qty')::numeric;
    if v_qty is null or v_qty < 1 or v_qty <> trunc(v_qty) then
      raise exception 'La cantidad de "%" tiene que ser un entero mayor a 0', v_p.name;
    end if;
    insert into stock_movements (product_id, qty, type, reason, ref_type, ref_id)
    values (v_p.id, v_qty::integer, 'ingreso', v_reason, 'goods_receipt', v_batch);
    v_units := v_units + v_qty::integer;
    v_out := v_out || jsonb_build_array(jsonb_build_object(
      'product_id', v_p.id, 'code', v_p.code, 'name', v_p.name,
      'before', v_p.stock, 'after', v_p.stock + v_qty::integer));
  end loop;

  v_res := jsonb_build_object('number', v_label, 'products', jsonb_array_length(p_items), 'units', v_units, 'items', v_out);
  update idempotency_keys set result = v_res where key = p_key;
  return v_res;
end $$;

revoke execute on function receive_goods(uuid, jsonb, text) from public, anon;
grant execute on function receive_goods(uuid, jsonb, text) to authenticated;
