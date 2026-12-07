-- Diccionario, proveedores y catálogo grande (ej. lista de Arcore, ~27.000 productos).
--  * Diccionario: lista de tipos de producto que arma el negocio (ej. "Correa elástica" = CE). El código del
--    producto es prefijo + número propio de cada entrada (CE-001, CE-002…) y se asigna al clasificarlo.
--    Reemplaza al REP-0001. Un producto sin clasificar todavía no tiene código/etiqueta, pero se encuentra
--    por el código del proveedor, el del fabricante o el nombre.
--  * Proveedores: ensure_supplier / list_suppliers; la importación asigna el proveedor y reconoce un producto
--    del mismo proveedor por su código (así se puede volver a importar la lista para actualizar costos).
--  * search_products: filtros por proveedor y por diccionario, y sus nombres en cada fila.

-- ---------------------------------------------------------------- diccionario
create table dictionary (
  id uuid primary key default gen_random_uuid(),
  name text not null check (btrim(name) <> ''),
  prefix text not null check (prefix ~ '^[A-Z]{2,5}$'),
  next_num integer not null default 1 check (next_num >= 1),
  active boolean not null default true,
  created_at timestamptz not null default now()
);
create unique index dictionary_name_key on dictionary (lower(btrim(name)));
create unique index dictionary_prefix_key on dictionary (prefix);
alter table dictionary enable row level security;
create policy auth_read on dictionary for select to authenticated using (true);
grant select on dictionary to authenticated;

alter table products add column dictionary_id uuid references dictionary (id);
create index products_dictionary_idx on products (dictionary_id) where dictionary_id is not null;

-- El código deja de ser REP-<seq>: pasa a ser una columna común, vacía hasta clasificar el producto.
alter table products alter column code drop expression;
alter table products alter column code drop not null;
drop index products_code_key;
create unique index products_code_key on products (code) where code is not null;

-- Siguiente código de una entrada (CE-001). Bloquea la fila de la entrada: dos cargas a la vez no repiten número.
create function dictionary_next_code(p_id uuid) returns text
language plpgsql set search_path = public, pg_temp
as $$
declare
  v_prefix text;
  v_n integer;
begin
  update dictionary set next_num = next_num + 1 where id = p_id and active
  returning prefix, next_num - 1 into v_prefix, v_n;
  if not found then raise exception 'La entrada del diccionario no existe o está desactivada'; end if;
  return v_prefix || '-' || case when v_n < 1000 then lpad(v_n::text, 3, '0') else v_n::text end;
end $$;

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

  -- El código solo se genera al asignar el diccionario, y después no cambia (ya puede estar impreso en una etiqueta).
  if tg_op = 'INSERT' then
    new.code := null;
    if new.dictionary_id is not null then new.code := dictionary_next_code(new.dictionary_id); end if;
  else
    new.code := old.code;
    if new.dictionary_id is distinct from old.dictionary_id then
      if old.code is not null then
        raise exception 'Este producto ya tiene su código (%): no se puede cambiar de diccionario', old.code;
      end if;
      if new.dictionary_id is not null then new.code := dictionary_next_code(new.dictionary_id); end if;
    end if;
  end if;

  new.name_key := norm_text(new.name) || '|' || norm_text(new.brand);
  new.search_text := norm_text(concat_ws(' ', new.code, new.name, new.brand, new.shelf, new.ean, new.internal_ref,
    new.part_type, new.vehicle, new.equiv_code,
    case when new.measure_mm is null then null when new.measure_mm = 0 then 'std'
         else replace(to_char(new.measure_mm, 'FM0.00'), '.', ',') end));
  new.updated_at := now();
  if tg_op = 'UPDATE' then
    if new.seq is distinct from old.seq then
      raise exception 'El número interno del producto no se puede cambiar';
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

drop function product_code(bigint);

create function list_dictionary() returns table (id uuid, name text, prefix text, products bigint, coded bigint)
language sql stable set search_path = public, extensions, pg_temp
as $$
  select d.id, d.name, d.prefix, count(p.id) filter (where p.active), count(p.id) filter (where p.active and p.code is not null)
    from dictionary d left join products p on p.dictionary_id = d.id
   where d.active
   group by d.id, d.name, d.prefix
   order by lower(d.name)
$$;

-- Crea (p_id null) o edita una entrada. El prefijo no se puede cambiar si ya hay códigos generados con él.
create function save_dictionary_entry(p_id uuid, p_name text, p_prefix text) returns uuid
language plpgsql security definer set search_path = public, extensions, pg_temp
as $$
declare
  v_name text := regexp_replace(btrim(coalesce(p_name, '')), '\s+', ' ', 'g');
  v_prefix text := upper(btrim(coalesce(p_prefix, '')));
  v_id uuid;
  v_old dictionary;
begin
  if v_name = '' then raise exception 'Falta el nombre de la entrada'; end if;
  if v_prefix !~ '^[A-Z]{2,5}$' then raise exception 'El prefijo son de 2 a 5 letras, sin números ni símbolos (ej.: CE)'; end if;
  if p_id is null then
    insert into dictionary (name, prefix) values (v_name, v_prefix) returning id into v_id;
  else
    select * into v_old from dictionary where id = p_id for update;
    if not found then raise exception 'No encontramos la entrada'; end if;
    if v_old.prefix <> v_prefix and exists (select 1 from products where dictionary_id = p_id and code is not null) then
      raise exception 'No se puede cambiar el prefijo: ya hay productos con código %-…', v_old.prefix;
    end if;
    update dictionary set name = v_name, prefix = v_prefix where id = p_id;
    v_id := p_id;
  end if;
  return v_id;
exception when unique_violation then
  if exists (select 1 from dictionary where prefix = v_prefix and id is distinct from p_id) then
    raise exception 'Ese prefijo ya lo usa otra entrada' using errcode = '23505';
  end if;
  raise exception 'Ya existe una entrada con ese nombre' using errcode = '23505';
end $$;

-- Clasifica productos sin código: cada uno recibe el siguiente número de la entrada (en orden alfabético).
create function assign_dictionary(p_ids uuid[], p_dictionary uuid) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp
as $$
declare
  v_id uuid;
  v_done integer := 0;
  v_skipped integer := 0;
begin
  if coalesce(array_length(p_ids, 1), 0) > 1000 then raise exception 'Máximo 1000 productos por vez'; end if;
  if not exists (select 1 from dictionary where id = p_dictionary and active) then
    raise exception 'La entrada del diccionario no existe';
  end if;
  for v_id in select id from products where id = any(p_ids) and active and code is null order by name_key, seq loop
    update products set dictionary_id = p_dictionary where id = v_id;
    v_done := v_done + 1;
  end loop;
  v_skipped := coalesce(array_length(p_ids, 1), 0) - v_done;
  return jsonb_build_object('assigned', v_done, 'skipped', v_skipped);
end $$;

-- ---------------------------------------------------------------- proveedores
create index products_supplier_ref_idx on products (supplier_id, lower(internal_ref))
  where supplier_id is not null and internal_ref is not null;
create index products_supplier_idx on products (supplier_id) where supplier_id is not null;

-- Devuelve el proveedor con ese nombre (sin distinguir mayúsculas) o lo crea. Si estaba desactivado, lo reactiva.
create function ensure_supplier(p_name text) returns uuid
language plpgsql security definer set search_path = public, extensions, pg_temp
as $$
declare
  v_name text := regexp_replace(btrim(coalesce(p_name, '')), '\s+', ' ', 'g');
  v_id uuid;
begin
  if v_name = '' then raise exception 'Falta el nombre del proveedor'; end if;
  insert into suppliers (name) values (v_name)
  on conflict (lower(btrim(name))) do update set active = true
  returning id into v_id;
  return v_id;
end $$;

create function list_suppliers() returns table (id uuid, name text, products bigint)
language sql stable set search_path = public, extensions, pg_temp
as $$
  select s.id, s.name, count(p.id) filter (where p.active)
    from suppliers s left join products p on p.supplier_id = s.id
   where s.active
   group by s.id, s.name
   order by lower(s.name)
$$;

-- ---------------------------------------------------------------- búsqueda con filtro por proveedor
drop function search_products(text, text, text, text, text, integer, integer, boolean);
create function search_products(
  p_q text default '',
  p_status text default 'all',
  p_shelf text default null,
  p_sort text default 'name',
  p_dir text default 'asc',
  p_limit integer default 100,
  p_offset integer default 0,
  p_include_inactive boolean default false,
  p_supplier text default null,           -- uuid del proveedor, '-' = sin proveedor
  p_dictionary text default null          -- uuid de la entrada del diccionario, '-' = sin clasificar
) returns table (
  id uuid, code text, ean text, internal_ref text, name text, brand text, shelf text,
  min_stock integer, cost numeric, price numeric, stock integer, counted boolean, status text,
  active boolean, exact boolean, total_count bigint, supplier text, dictionary text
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
  v_exact_order text := '';
  v_status text := $s$(case when p.counted_at is null then 'uncounted' when p.stock <= 0 then 'out' when p.stock <= p.min_stock then 'low' else 'ok' end)$s$;
begin
  p_limit := least(greatest(coalesce(p_limit, 100), 1), 500);
  p_offset := greatest(coalesce(p_offset, 0), 0);

  -- 'archived' muestra solo los archivados; el resto, solo los activos (salvo p_include_inactive)
  if coalesce(p_status, 'all') = 'archived' then v_where := v_where || ' and not p.active';
  elsif not p_include_inactive then v_where := v_where || ' and p.active'; end if;

  if p_shelf = '-' then
    v_where := v_where || ' and p.shelf is null';
  elsif coalesce(p_shelf, '') <> '' then
    v_where := v_where || format(' and p.shelf = %L', p_shelf);
  end if;

  if p_supplier = '-' then
    v_where := v_where || ' and p.supplier_id is null';
  elsif coalesce(p_supplier, '') <> '' then
    v_where := v_where || format(' and p.supplier_id = %L::uuid', p_supplier);
  end if;

  if p_dictionary = '-' then
    v_where := v_where || ' and p.dictionary_id is null';
  elsif coalesce(p_dictionary, '') <> '' then
    v_where := v_where || format(' and p.dictionary_id = %L::uuid', p_dictionary);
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
    v_exact_order := v_exact || ' desc, ';
  end if;

  return query execute format($f$
    select p.id, p.code, p.ean, p.internal_ref, p.name, p.brand, p.shelf, p.min_stock, p.cost, p.price,
           p.stock, (p.counted_at is not null), %s, p.active, %s, count(*) over (), s.name, d.name
      from products p
      left join suppliers s on s.id = p.supplier_id
      left join dictionary d on d.id = p.dictionary_id
     where %s
     order by %s%s %s nulls last, p.seq
     limit %s offset %s
  $f$, v_status, v_exact, v_where, v_exact_order, v_order, v_dir, p_limit, p_offset);
end $$;

-- ---------------------------------------------------------------- importación con proveedor
-- Un producto existente se reconoce, en este orden, por: código de barras · código interno + medida ·
-- proveedor + código interno + marca · nombre + marca. Cada consulta usa su índice (la lista tiene decenas de miles).
drop function import_products(uuid, jsonb, boolean);
create function import_products(p_key uuid, p_rows jsonb, p_update_prices boolean default true, p_supplier_id uuid default null)
returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp
as $$
declare
  v_inserted integer;
  v_res jsonb;
  v_row jsonb;
  v_n integer;
  v_name text; v_brand text; v_ean text; v_ref text; v_shelf text;
  v_price numeric; v_cost numeric; v_min integer; v_stock integer;
  v_type text; v_vehicle text; v_measure numeric; v_equiv text; v_dict_name text; v_dict uuid;
  v_key text;
  v_p products;
  v_new products;
  v_found boolean;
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
  if p_supplier_id is not null and not exists (select 1 from suppliers where id = p_supplier_id) then
    raise exception 'El proveedor no existe';
  end if;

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

      v_dict_name := nullif(btrim(coalesce(v_row->>'dictionary', '')), '');
      v_dict := null;
      if v_dict_name is not null then
        select id into v_dict from dictionary where lower(btrim(name)) = lower(v_dict_name) and active;
      end if;

      v_key := norm_text(v_name) || '|' || norm_text(v_brand);
      v_found := false;
      if v_ean is not null then
        select * into v_p from products where ean = v_ean;
        v_found := found;
      end if;
      if not v_found and v_ref is not null and v_measure is not null then
        select * into v_p from products where lower(internal_ref) = lower(v_ref) and measure_mm = v_measure limit 1;
        v_found := found;
      end if;
      if not v_found and p_supplier_id is not null and v_ref is not null then
        select * into v_p from products
         where supplier_id = p_supplier_id and lower(internal_ref) = lower(v_ref) and brand is not distinct from v_brand
         limit 1;
        v_found := found;
      end if;
      if not v_found then
        select * into v_p from products where name_key = v_key;
        v_found := found;
      end if;

      if v_found then
        v_changed := false;
        if p_update_prices and v_price is not null and v_price <> v_p.price then
          update products set price = v_price where id = v_p.id; v_changed := true;
        end if;
        if v_cost is not null and v_cost <> v_p.cost then
          update products set cost = v_cost where id = v_p.id; v_changed := true;
        end if;
        if p_supplier_id is not null and v_p.supplier_id is null then
          update products set supplier_id = p_supplier_id where id = v_p.id; v_changed := true;
        end if;
        if v_dict is not null and v_p.dictionary_id is null then
          update products set dictionary_id = v_dict where id = v_p.id; v_changed := true;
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
        insert into products (name, brand, shelf, ean, internal_ref, min_stock, cost, price, part_type, vehicle, measure_mm, equiv_code, supplier_id, dictionary_id)
        values (v_name, v_brand, v_shelf, v_ean, v_ref, coalesce(v_min, 0), coalesce(v_cost, 0), coalesce(v_price, 0),
                v_type, v_vehicle, v_measure, v_equiv, p_supplier_id, v_dict)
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

revoke execute on function dictionary_next_code(uuid) from public, anon, authenticated;
revoke execute on function ensure_supplier(text), list_suppliers(), list_dictionary(),
  save_dictionary_entry(uuid, text, text), assign_dictionary(uuid[], uuid) from public, anon;
grant execute on function ensure_supplier(text), list_suppliers(), list_dictionary(),
  save_dictionary_entry(uuid, text, text), assign_dictionary(uuid[], uuid) to authenticated;
revoke execute on function search_products(text, text, text, text, text, integer, integer, boolean, text, text) from public, anon;
grant execute on function search_products(text, text, text, text, text, integer, integer, boolean, text, text) to authenticated;
revoke execute on function import_products(uuid, jsonb, boolean, uuid) from public, anon;
grant execute on function import_products(uuid, jsonb, boolean, uuid) to authenticated;
