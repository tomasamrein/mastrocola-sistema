-- Sistema Mastrocola · migración 2: funciones (RPC) de productos y stock.
-- Todas validan, son transaccionales e idempotentes cuando modifican datos.

-- ---------------------------------------------------------------- búsqueda
-- Busca por código de barras (REP-0001), EAN, código interno, nombre, marca o estantería.
-- Cada palabra tiene que aparecer (sin importar tildes ni mayúsculas). Los códigos exactos van primero.
create function search_products(
  p_q text default '',
  p_status text default 'all',          -- all | uncounted | out | low | alert | ok
  p_shelf text default null,            -- código de estantería, '-' = sin ubicación
  p_sort text default 'name',           -- name | code | shelf | stock | price | margin | status
  p_dir text default 'asc',
  p_limit integer default 100,
  p_offset integer default 0,
  p_include_inactive boolean default false
) returns table (
  id uuid, code text, ean text, internal_ref text, name text, brand text, shelf text,
  min_stock integer, cost numeric, price numeric, stock integer, counted boolean, status text,
  active boolean, exact boolean, total_count bigint
)
language plpgsql stable set search_path = public, extensions, pg_temp
as $$
declare
  v_q text := norm_text(p_q);
  v_raw text := btrim(coalesce(p_q, ''));
  v_where text := 'true';
  v_tok text;
  v_order text;
  v_dir text := case when lower(coalesce(p_dir, 'asc')) = 'desc' then 'desc' else 'asc' end;
  v_exact text := 'false';
  v_status text := $s$(case when p.counted_at is null then 'uncounted' when p.stock <= 0 then 'out' when p.stock <= p.min_stock then 'low' else 'ok' end)$s$;
begin
  p_limit := least(greatest(coalesce(p_limit, 100), 1), 500);
  p_offset := greatest(coalesce(p_offset, 0), 0);

  if not p_include_inactive then v_where := v_where || ' and p.active'; end if;

  if p_shelf = '-' then
    v_where := v_where || ' and p.shelf is null';
  elsif coalesce(p_shelf, '') <> '' then
    v_where := v_where || format(' and p.shelf = %L', p_shelf);
  end if;

  for v_tok in select t from unnest(string_to_array(v_q, ' ')) as t where t <> '' loop
    v_where := v_where || format(
      ' and p.search_text like %L',
      '%' || replace(replace(replace(v_tok, '\', '\\'), '%', '\%'), '_', '\_') || '%');
  end loop;

  v_where := v_where || case coalesce(p_status, 'all')
    when 'uncounted' then ' and p.counted_at is null'
    when 'out'   then ' and p.counted_at is not null and p.stock <= 0'
    when 'low'   then ' and p.counted_at is not null and p.stock > 0 and p.stock <= p.min_stock'
    when 'alert' then ' and p.counted_at is not null and p.stock <= p.min_stock'
    when 'ok'    then ' and p.counted_at is not null and p.stock > p.min_stock'
    else '' end;

  v_order := case coalesce(p_sort, 'name')
    when 'code' then 'p.seq'
    when 'shelf' then 'p.shelf'
    when 'stock' then 'p.stock'
    when 'price' then 'p.price'
    when 'margin' then '(case when p.price > 0 then (p.price - p.cost) / p.price end)'
    when 'status' then '(case when p.counted_at is null then 3 when p.stock <= 0 then 0 when p.stock <= p.min_stock then 1 else 2 end)'
    else 'p.name_key' end;

  if v_raw <> '' then
    v_exact := format('(p.code = %L or p.ean = %L or p.internal_ref = %L)', upper(v_raw), v_raw, v_raw);
  end if;

  return query execute format($f$
    select p.id, p.code, p.ean, p.internal_ref, p.name, p.brand, p.shelf, p.min_stock, p.cost, p.price,
           p.stock, (p.counted_at is not null), %s, p.active, %s, count(*) over ()
      from products p
     where %s
     order by %s desc, %s %s nulls last, p.seq
     limit %s offset %s
  $f$, v_status, v_exact, v_where, v_exact, v_order, v_dir, p_limit, p_offset);
end $$;

-- Resumen para las fichas de arriba de Stock.
create function stock_summary() returns table (
  total bigint, uncounted bigint, out_count bigint, low_count bigint, ok_count bigint,
  units bigint, value_cost numeric, value_price numeric
)
language sql stable set search_path = public, pg_temp
as $$
  select count(*),
         count(*) filter (where counted_at is null),
         count(*) filter (where counted_at is not null and stock <= 0),
         count(*) filter (where counted_at is not null and stock > 0 and stock <= min_stock),
         count(*) filter (where counted_at is not null and stock > min_stock),
         coalesce(sum(stock), 0)::bigint,
         coalesce(sum(stock * cost), 0),
         coalesce(sum(stock * price), 0)
    from products where active
$$;

-- ---------------------------------------------------------------- alta y edición
-- p_id null = crea. En edición solo cambian los campos que vienen en p_data.
create function upsert_product(p_id uuid, p_data jsonb) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp
as $$
declare
  v_row products;
  v_constraint text;
  v_shelf text;
begin
  if p_data ? 'shelf' then
    v_shelf := nullif(upper(btrim(coalesce(p_data->>'shelf', ''))), '');
    if v_shelf is not null and not exists (select 1 from shelves where code = v_shelf) then
      raise exception 'La estantería % no existe', v_shelf;
    end if;
  end if;

  if p_id is null then
    if btrim(coalesce(p_data->>'name', '')) = '' then
      raise exception 'Falta el nombre del repuesto';
    end if;
    insert into products (name, brand, shelf, ean, internal_ref, min_stock, cost, price, supplier_id, active)
    values (
      p_data->>'name', p_data->>'brand', v_shelf, p_data->>'ean', p_data->>'internal_ref',
      coalesce(nullif(p_data->>'min_stock', '')::integer, 0),
      coalesce(nullif(p_data->>'cost', '')::numeric, 0),
      coalesce(nullif(p_data->>'price', '')::numeric, 0),
      nullif(p_data->>'supplier_id', '')::uuid,
      coalesce((p_data->>'active')::boolean, true))
    returning * into v_row;
  else
    if p_data ? 'name' and btrim(coalesce(p_data->>'name', '')) = '' then
      raise exception 'Falta el nombre del repuesto';
    end if;
    update products set
      name = case when p_data ? 'name' then p_data->>'name' else name end,
      brand = case when p_data ? 'brand' then p_data->>'brand' else brand end,
      shelf = case when p_data ? 'shelf' then v_shelf else shelf end,
      ean = case when p_data ? 'ean' then p_data->>'ean' else ean end,
      internal_ref = case when p_data ? 'internal_ref' then p_data->>'internal_ref' else internal_ref end,
      min_stock = case when p_data ? 'min_stock' then coalesce(nullif(p_data->>'min_stock', '')::integer, 0) else min_stock end,
      cost = case when p_data ? 'cost' then coalesce(nullif(p_data->>'cost', '')::numeric, 0) else cost end,
      price = case when p_data ? 'price' then coalesce(nullif(p_data->>'price', '')::numeric, 0) else price end,
      supplier_id = case when p_data ? 'supplier_id' then nullif(p_data->>'supplier_id', '')::uuid else supplier_id end,
      active = case when p_data ? 'active' then (p_data->>'active')::boolean else active end
    where id = p_id
    returning * into v_row;
    if not found then raise exception 'No encontramos el producto'; end if;
  end if;

  return to_jsonb(v_row) - 'search_text' - 'name_key';
exception when unique_violation then
  get stacked diagnostics v_constraint = constraint_name;
  if v_constraint = 'products_ean_key' then
    raise exception 'Ya existe otro producto con ese código del fabricante' using errcode = '23505';
  end if;
  raise exception 'Ya existe un producto con ese nombre y marca' using errcode = '23505';
end $$;

-- ---------------------------------------------------------------- ajuste de stock / conteo
-- p_items: [{"product_id": "...", "new_qty": 12}]. Fija la cantidad contada; la diferencia queda como movimiento.
-- Contar un producto (aunque no cambie) lo marca como "contado" y entra al control de stock.
create function adjust_stock(p_key uuid, p_items jsonb, p_reason text default 'Ajuste manual') returns jsonb
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_inserted integer;
  v_res jsonb;
  v_batch uuid := gen_random_uuid();
  v_reason text := coalesce(nullif(btrim(p_reason), ''), 'Ajuste manual');
  v_item jsonb;
  v_p products;
  v_new numeric;
  v_diff integer;
  v_changed integer := 0;
  v_same integer := 0;
  v_out jsonb := '[]'::jsonb;
  v_ids uuid[];
begin
  insert into idempotency_keys (key, kind) values (p_key, 'adjust_stock') on conflict do nothing;
  get diagnostics v_inserted = row_count;
  if v_inserted = 0 then
    select result into v_res from idempotency_keys where key = p_key;
    if v_res is not null then return v_res; end if;
    raise exception 'Esta operación ya se está procesando';
  end if;

  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'No hay productos para ajustar';
  end if;

  select array_agg((e->>'product_id')::uuid order by (e->>'product_id')::uuid) into v_ids
    from jsonb_array_elements(p_items) e;
  if (select count(distinct x) from unnest(v_ids) x) <> array_length(v_ids, 1) then
    raise exception 'Hay un producto repetido en el ajuste';
  end if;
  perform 1 from products where id = any (v_ids) order by id for update;

  for v_item in select * from jsonb_array_elements(p_items) loop
    select * into v_p from products where id = (v_item->>'product_id')::uuid;
    if not found then raise exception 'Producto inexistente en el ajuste'; end if;
    v_new := (v_item->>'new_qty')::numeric;
    if v_new is null or v_new < 0 or v_new <> trunc(v_new) then
      raise exception 'La cantidad de "%" tiene que ser un entero desde 0', v_p.name;
    end if;
    v_diff := v_new::integer - v_p.stock;
    if v_diff <> 0 then
      insert into stock_movements (product_id, qty, type, reason, ref_type, ref_id)
      values (v_p.id, v_diff, 'ajuste', v_reason, 'adjustment', v_batch);
      insert into audit_log (action, table_name, record_id, before, after)
      values ('stock_adjust', 'products', v_p.id::text,
              jsonb_build_object('code', v_p.code, 'stock', v_p.stock),
              jsonb_build_object('stock', v_new::integer, 'reason', v_reason));
      v_changed := v_changed + 1;
    else
      if v_p.counted_at is null then
        update products set counted_at = now() where id = v_p.id;
      end if;
      v_same := v_same + 1;
    end if;
    v_out := v_out || jsonb_build_array(jsonb_build_object(
      'product_id', v_p.id, 'code', v_p.code, 'name', v_p.name,
      'before', v_p.stock, 'after', v_new::integer, 'diff', v_diff));
  end loop;

  v_res := jsonb_build_object('changed', v_changed, 'unchanged', v_same, 'items', v_out);
  update idempotency_keys set result = v_res where key = p_key;
  return v_res;
end $$;

-- ---------------------------------------------------------------- importación masiva
-- p_rows: [{"row":2,"name":"...","brand":"...","price":8900,"cost":null,"shelf":"A-1","ean":null,
--           "internal_ref":null,"min_stock":null,"stock":null}]
-- Clave de coincidencia: EAN si viene; si no, nombre+marca normalizados. Repetible: la segunda corrida
-- actualiza precios (si p_update_prices) y no duplica. Las filas con error se informan y se saltean.
create function import_products(p_key uuid, p_rows jsonb, p_update_prices boolean default true) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp
as $$
declare
  v_inserted integer;
  v_res jsonb;
  v_row jsonb;
  v_n integer;
  v_name text; v_brand text; v_ean text; v_ref text; v_shelf text;
  v_price numeric; v_cost numeric; v_min integer; v_stock integer;
  v_key text;
  v_p products;
  v_new products;
  v_changed boolean;
  v_created integer := 0;
  v_updated integer := 0;
  v_unchanged integer := 0;
  v_noprice integer := 0;
  v_errors jsonb := '[]'::jsonb;
  v_constraint text;
  v_msg text;
begin
  insert into idempotency_keys (key, kind) values (p_key, 'import_products') on conflict do nothing;
  get diagnostics v_inserted = row_count;
  if v_inserted = 0 then
    select result into v_res from idempotency_keys where key = p_key;
    if v_res is not null then return v_res; end if;
    raise exception 'Esta operación ya se está procesando';
  end if;
  if jsonb_typeof(p_rows) <> 'array' then raise exception 'Las filas tienen que ser una lista'; end if;
  if jsonb_array_length(p_rows) > 1000 then raise exception 'Máximo 1000 filas por tanda'; end if;

  for v_row in select * from jsonb_array_elements(p_rows) loop
    v_n := coalesce(nullif(v_row->>'row', '')::integer, 0);
    begin
      v_name := regexp_replace(btrim(coalesce(v_row->>'name', '')), '\s+', ' ', 'g');
      if v_name = '' then raise exception 'Falta el nombre del producto'; end if;
      v_brand := nullif(btrim(coalesce(v_row->>'brand', '')), '');
      v_ean := nullif(btrim(coalesce(v_row->>'ean', '')), '');
      v_ref := nullif(btrim(coalesce(v_row->>'internal_ref', '')), '');
      v_shelf := nullif(upper(btrim(coalesce(v_row->>'shelf', ''))), '');
      if v_shelf is not null and not exists (select 1 from shelves where code = v_shelf) then
        raise exception 'La estantería % no existe', v_shelf;
      end if;
      v_price := nullif(v_row->>'price', '')::numeric;
      v_cost := nullif(v_row->>'cost', '')::numeric;
      v_min := nullif(v_row->>'min_stock', '')::integer;
      v_stock := nullif(v_row->>'stock', '')::integer;
      if v_price < 0 or v_cost < 0 or v_min < 0 or v_stock < 0 then
        raise exception 'No puede haber valores negativos';
      end if;

      v_key := norm_text(v_name) || '|' || norm_text(v_brand);
      select * into v_p from products
       where (v_ean is not null and ean = v_ean) or name_key = v_key
       order by (ean is not distinct from v_ean) desc
       limit 1;

      if found then
        v_changed := false;
        if p_update_prices and v_price is not null and v_price <> v_p.price then
          update products set price = v_price where id = v_p.id; v_changed := true;
        end if;
        if v_cost is not null and v_cost <> v_p.cost then
          update products set cost = v_cost where id = v_p.id; v_changed := true;
        end if;
        if v_shelf is not null and v_shelf is distinct from v_p.shelf then
          update products set shelf = v_shelf where id = v_p.id; v_changed := true;
        end if;
        if v_ean is not null and v_ean is distinct from v_p.ean then
          update products set ean = v_ean where id = v_p.id; v_changed := true;
        end if;
        if v_ref is not null and v_ref is distinct from v_p.internal_ref then
          update products set internal_ref = v_ref where id = v_p.id; v_changed := true;
        end if;
        if v_min is not null and v_min <> v_p.min_stock then
          update products set min_stock = v_min where id = v_p.id; v_changed := true;
        end if;
        if v_changed then v_updated := v_updated + 1; else v_unchanged := v_unchanged + 1; end if;
      else
        insert into products (name, brand, shelf, ean, internal_ref, min_stock, cost, price)
        values (v_name, v_brand, v_shelf, v_ean, v_ref, coalesce(v_min, 0), coalesce(v_cost, 0), coalesce(v_price, 0))
        returning * into v_new;
        if coalesce(v_price, 0) = 0 then v_noprice := v_noprice + 1; end if;
        if coalesce(v_stock, 0) > 0 then
          insert into stock_movements (product_id, qty, type, reason, ref_type)
          values (v_new.id, v_stock, 'ajuste', 'Carga inicial', 'adjustment');
        end if;
        v_created := v_created + 1;
      end if;
    exception
      when unique_violation then
        get stacked diagnostics v_constraint = constraint_name;
        v_msg := case when v_constraint = 'products_ean_key'
                      then 'Ese código del fabricante ya lo tiene otro producto'
                      else 'Ya existe un producto con ese nombre y marca' end;
        v_errors := v_errors || jsonb_build_array(jsonb_build_object('row', v_n, 'message', v_msg));
      when others then
        get stacked diagnostics v_msg = message_text;
        v_errors := v_errors || jsonb_build_array(jsonb_build_object('row', v_n, 'message', v_msg));
    end;
  end loop;

  v_res := jsonb_build_object('created', v_created, 'updated', v_updated, 'unchanged', v_unchanged,
                              'without_price', v_noprice, 'errors', v_errors);
  update idempotency_keys set result = v_res where key = p_key;
  return v_res;
end $$;

-- ---------------------------------------------------------------- control
-- Productos cuyo stock no coincide con la suma de sus movimientos (debe devolver 0 filas).
create function verify_stock() returns table (product_id uuid, code text, stock integer, ledger_sum bigint)
language sql stable set search_path = public, pg_temp
as $$
  select p.id, p.code, p.stock, coalesce(sum(m.qty), 0)::bigint
    from products p left join stock_movements m on m.product_id = p.id
   group by p.id, p.code, p.stock
  having p.stock <> coalesce(sum(m.qty), 0)
$$;

-- ---------------------------------------------------------------- permisos
revoke execute on all functions in schema public from public, anon;
grant execute on function
  search_products(text, text, text, text, text, integer, integer, boolean),
  stock_summary(),
  upsert_product(uuid, jsonb),
  adjust_stock(uuid, jsonb, text),
  import_products(uuid, jsonb, boolean),
  verify_stock()
to authenticated;
