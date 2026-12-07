-- Atributos para repuestos con variantes (primer caso: cojinetes de motor con sobremedida).
--  * part_type  : biela / bancada / axiales (texto libre en minúsculas)
--  * vehicle    : modelo o motor al que corresponde (texto libre)
--  * measure_mm : sobremedida en milímetros. null = no aplica, 0 = estándar (STD)
--  * equiv_code : código de referencia al que equivale (ej. el Sintermetal 10-873)
-- Un producto con medida es código interno + medida: mismo código en otra medida es otro producto.
-- La equivalencia no es una tabla: se calcula (product_equivalents) con el mismo código de
-- referencia, la misma medida y el mismo tipo.

alter table products
  add column part_type text,
  add column vehicle text,
  add column measure_mm numeric(4, 2) check (measure_mm >= 0 and measure_mm < 10),
  add column equiv_code text;

create unique index products_ref_measure_key on products (lower(internal_ref), measure_mm)
  where internal_ref is not null and measure_mm is not null;

-- Clave de equivalencia: el código al que equivale (o el propio si es la referencia), en minúsculas
-- y sin el sufijo "/5" de las bancadas (20-371/5 ≡ 20-371).
create function product_equiv_key(p_equiv text, p_ref text) returns text
language sql immutable set search_path = pg_catalog
as $$
  select nullif(regexp_replace(lower(regexp_replace(btrim(coalesce(nullif(btrim(p_equiv), ''), p_ref, '')), '\s+', ' ', 'g')), '/\d+$', ''), '')
$$;
create index products_equiv_key_idx on products (product_equiv_key(equiv_code, internal_ref))
  where equiv_code is not null or measure_mm is not null;

-- El trigger normaliza los atributos nuevos y los suma a la búsqueda (tipo, vehículo, medida, equivalencia).
create or replace function products_before_write() returns trigger
language plpgsql set search_path = public, extensions, pg_temp
as $$
begin
  new.name := regexp_replace(btrim(new.name), '\s+', ' ', 'g');
  new.brand := nullif(btrim(coalesce(new.brand, '')), '');
  new.ean := nullif(btrim(coalesce(new.ean, '')), '');
  new.internal_ref := nullif(btrim(coalesce(new.internal_ref, '')), '');
  new.part_type := lower(nullif(regexp_replace(btrim(coalesce(new.part_type, '')), '\s+', ' ', 'g'), ''));
  new.vehicle := nullif(regexp_replace(btrim(coalesce(new.vehicle, '')), '\s+', ' ', 'g'), '');
  new.equiv_code := nullif(regexp_replace(btrim(coalesce(new.equiv_code, '')), '\s+', ' ', 'g'), '');
  new.name_key := norm_text(new.name) || '|' || norm_text(new.brand);
  new.search_text := norm_text(concat_ws(' ', product_code(new.seq), new.name, new.brand, new.shelf, new.ean, new.internal_ref,
    new.part_type, new.vehicle, new.equiv_code,
    case when new.measure_mm is null then null when new.measure_mm = 0 then 'std'
         else replace(to_char(new.measure_mm, 'FM0.00'), '.', ',') end));
  new.updated_at := now();
  if tg_op = 'UPDATE' then
    if new.seq is distinct from old.seq then
      raise exception 'El código del producto no se puede cambiar';
    end if;
    if new.stock is distinct from old.stock
       and coalesce(current_setting('app.allow_stock_write', true), 'off') <> 'on' then
      raise exception 'El stock no se edita directo: se cambia con un ingreso, una venta o un ajuste';
    end if;
  elsif new.stock <> 0 then
    raise exception 'El stock inicial se carga con un ajuste, no al crear el producto';
  end if;
  return new;
end $$;

-- Reconstruye la búsqueda de lo que ya existe (el trigger recalcula search_text).
update products set updated_at = updated_at;

-- ---------------------------------------------------------------- equivalentes de un producto
create function product_equivalents(p_id uuid)
returns table (id uuid, code text, name text, brand text, internal_ref text, shelf text,
               stock integer, counted boolean, price numeric, measure_mm numeric)
language sql stable set search_path = public, extensions, pg_temp
as $$
  select o.id, o.code, o.name, o.brand, o.internal_ref, o.shelf, o.stock, (o.counted_at is not null), o.price, o.measure_mm
    from products p
    join products o on o.id <> p.id and o.active
     and product_equiv_key(o.equiv_code, o.internal_ref) = product_equiv_key(p.equiv_code, p.internal_ref)
     and o.measure_mm is not distinct from p.measure_mm
     and o.part_type is not distinct from p.part_type
   where p.id = p_id
     and (p.equiv_code is not null or p.measure_mm is not null)
   order by (o.counted_at is not null and o.stock > 0) desc, o.stock desc, o.brand nulls last, o.seq
$$;

-- ---------------------------------------------------------------- alta/edición e importación con los atributos
create or replace function upsert_product(p_id uuid, p_data jsonb) returns jsonb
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
    insert into products (name, brand, shelf, ean, internal_ref, min_stock, cost, price, supplier_id, active,
                          part_type, vehicle, measure_mm, equiv_code)
    values (
      p_data->>'name', p_data->>'brand', v_shelf, p_data->>'ean', p_data->>'internal_ref',
      coalesce(nullif(p_data->>'min_stock', '')::integer, 0),
      coalesce(nullif(p_data->>'cost', '')::numeric, 0),
      coalesce(nullif(p_data->>'price', '')::numeric, 0),
      nullif(p_data->>'supplier_id', '')::uuid,
      coalesce((p_data->>'active')::boolean, true),
      lower(nullif(btrim(p_data->>'part_type'), '')), nullif(btrim(p_data->>'vehicle'), ''),
      nullif(p_data->>'measure_mm', '')::numeric, nullif(btrim(p_data->>'equiv_code'), ''))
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
      active = case when p_data ? 'active' then (p_data->>'active')::boolean else active end,
      part_type = case when p_data ? 'part_type' then lower(nullif(btrim(p_data->>'part_type'), '')) else part_type end,
      vehicle = case when p_data ? 'vehicle' then nullif(btrim(p_data->>'vehicle'), '') else vehicle end,
      measure_mm = case when p_data ? 'measure_mm' then nullif(p_data->>'measure_mm', '')::numeric else measure_mm end,
      equiv_code = case when p_data ? 'equiv_code' then nullif(btrim(p_data->>'equiv_code'), '') else equiv_code end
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
  if v_constraint = 'products_ref_measure_key' then
    raise exception 'Ya existe un producto con ese código interno y esa medida' using errcode = '23505';
  end if;
  raise exception 'Ya existe un producto con ese nombre y marca' using errcode = '23505';
end $$;

create or replace function import_products(p_key uuid, p_rows jsonb, p_update_prices boolean default true) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp
as $$
declare
  v_inserted integer;
  v_res jsonb;
  v_row jsonb;
  v_n integer;
  v_name text; v_brand text; v_ean text; v_ref text; v_shelf text;
  v_price numeric; v_cost numeric; v_min integer; v_stock integer;
  v_type text; v_vehicle text; v_measure numeric; v_equiv text;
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
      v_type := lower(nullif(regexp_replace(btrim(coalesce(v_row->>'part_type', '')), '\s+', ' ', 'g'), ''));
      v_vehicle := nullif(regexp_replace(btrim(coalesce(v_row->>'vehicle', '')), '\s+', ' ', 'g'), '');
      v_equiv := nullif(regexp_replace(btrim(coalesce(v_row->>'equiv_code', '')), '\s+', ' ', 'g'), '');
      v_measure := nullif(v_row->>'measure_mm', '')::numeric;
      if v_measure < 0 or v_measure >= 10 then raise exception 'La medida tiene que estar entre 0 y 10 mm'; end if;
      v_price := nullif(v_row->>'price', '')::numeric;
      v_cost := nullif(v_row->>'cost', '')::numeric;
      v_min := nullif(v_row->>'min_stock', '')::integer;
      v_stock := nullif(v_row->>'stock', '')::integer;
      if v_price < 0 or v_cost < 0 or v_min < 0 or v_stock < 0 then
        raise exception 'No puede haber valores negativos';
      end if;

      v_key := norm_text(v_name) || '|' || norm_text(v_brand);
      select * into v_p from products
       where (v_ean is not null and ean = v_ean)
          or (v_ref is not null and v_measure is not null and lower(internal_ref) = lower(v_ref) and measure_mm = v_measure)
          or name_key = v_key
       order by (v_ean is not null and ean = v_ean) desc,
                (v_ref is not null and v_measure is not null and lower(internal_ref) = lower(v_ref) and measure_mm = v_measure) desc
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
        if (v_type is not null and v_type is distinct from v_p.part_type)
           or (v_vehicle is not null and v_vehicle is distinct from v_p.vehicle)
           or (v_measure is not null and v_measure is distinct from v_p.measure_mm)
           or (v_equiv is not null and v_equiv is distinct from v_p.equiv_code) then
          update products set part_type = coalesce(v_type, part_type), vehicle = coalesce(v_vehicle, vehicle),
                              measure_mm = coalesce(v_measure, measure_mm), equiv_code = coalesce(v_equiv, equiv_code)
           where id = v_p.id;
          v_changed := true;
        end if;
        if v_min is not null and v_min <> v_p.min_stock then
          update products set min_stock = v_min where id = v_p.id; v_changed := true;
        end if;
        if v_changed then v_updated := v_updated + 1; else v_unchanged := v_unchanged + 1; end if;
      else
        insert into products (name, brand, shelf, ean, internal_ref, min_stock, cost, price, part_type, vehicle, measure_mm, equiv_code)
        values (v_name, v_brand, v_shelf, v_ean, v_ref, coalesce(v_min, 0), coalesce(v_cost, 0), coalesce(v_price, 0),
                v_type, v_vehicle, v_measure, v_equiv)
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
                      when v_constraint = 'products_ref_measure_key'
                      then 'Ya existe un producto con ese código y esa medida'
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

revoke execute on function product_equiv_key(text, text), product_equivalents(uuid) from public, anon;
grant execute on function product_equiv_key(text, text), product_equivalents(uuid) to authenticated;
revoke execute on function upsert_product(uuid, jsonb), import_products(uuid, jsonb, boolean) from public, anon;
grant execute on function upsert_product(uuid, jsonb), import_products(uuid, jsonb, boolean) to authenticated;
