-- Catálogo de proveedores: las listas completas (Arcore, Bramco, Andretich, RSF…) viven en su propia tabla.
-- Una misma pieza puede estar en varios proveedores: al escanear, si hay más de una opción se elige cuál
-- pasa a ser producto del depósito (queda con la etiqueta de ese proveedor y su costo de lista, sin IVA).
--  * catalog_items      : una fila por proveedor + código + marca. No es stock ni se cuenta.
--  * import_catalog     : carga por tandas (idempotente). Volver a cargar la misma lista no duplica.
--  * find_catalog       : busca por código de barras (EAN) o por código del proveedor.
--  * adopt_catalog_item : crea el producto del depósito a partir de una fila del catálogo.
--  * products.catalog_item_id recuerda de qué fila salió.
-- Lo que antes entraba "oculto" en products (stocked = false) se mueve al catálogo.

create table catalog_items (
  id uuid primary key default gen_random_uuid(),
  supplier_id uuid not null references suppliers (id),
  code text not null check (btrim(code) <> ''),
  brand text,
  name text not null check (btrim(name) <> ''),
  ean text check (ean ~ '^[0-9]{8,14}$'),
  cost numeric(14, 2) check (cost > 0),          -- precio de lista sin IVA; null = el proveedor no lo informa
  code_key text generated always as (lower(btrim(code))) stored,
  brand_key text generated always as (lower(btrim(coalesce(brand, '')))) stored,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index catalog_items_key on catalog_items (supplier_id, code_key, brand_key);
create index catalog_items_ean_idx on catalog_items (ean) where ean is not null;
create index catalog_items_code_idx on catalog_items (code_key);

alter table catalog_items enable row level security;
create policy auth_read on catalog_items for select to authenticated using (true);
grant select on catalog_items to authenticated;

alter table products add column catalog_item_id uuid references catalog_items (id);
create index products_catalog_item_idx on products (catalog_item_id) where catalog_item_id is not null;

-- ---------------------------------------------------------------- importación
create function import_catalog(p_key uuid, p_supplier_id uuid, p_rows jsonb)
returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp
as $$
declare
  v_inserted integer;
  v_res jsonb;
  v_created integer := 0;
  v_updated integer := 0;
  v_valid integer := 0;
  v_errors jsonb;
begin
  if auth.uid() is null then raise exception 'Tenés que iniciar sesión'; end if;
  insert into idempotency_keys (key, kind) values (p_key, 'import_catalog') on conflict do nothing;
  get diagnostics v_inserted = row_count;
  if v_inserted = 0 then
    select result into v_res from idempotency_keys where key = p_key;
    if v_res is not null then return v_res; end if;
    raise exception 'Esta operación ya se está procesando';
  end if;
  if jsonb_typeof(p_rows) <> 'array' then raise exception 'Las filas tienen que ser una lista'; end if;
  if jsonb_array_length(p_rows) > 2000 then raise exception 'Máximo 2000 filas por tanda'; end if;
  if not exists (select 1 from suppliers where id = p_supplier_id) then raise exception 'El proveedor no existe'; end if;

  create temp table if not exists _cat_rows (
    n integer, code text, brand text, name text, ean text, cost numeric, err text
  ) on commit drop;
  truncate _cat_rows;

  insert into _cat_rows (n, code, brand, name, ean, cost, err)
  select coalesce(x.row, 0),
         btrim(x.code),
         nullif(btrim(coalesce(x.brand, '')), ''),
         regexp_replace(btrim(coalesce(x.name, '')), '\s+', ' ', 'g'),
         case when btrim(coalesce(x.ean, '')) ~ '^[0-9]{8,14}$' then btrim(x.ean) end,
         case when x.cost > 0 then round(x.cost, 2) end,
         case when btrim(coalesce(x.code, '')) = '' then 'Falta el código'
              when btrim(coalesce(x.name, '')) = '' then 'Falta el nombre'
              when x.cost < 0 then 'El precio no puede ser negativo' end
    from jsonb_to_recordset(p_rows) as x(row integer, code text, brand text, name text, ean text, cost numeric);

  select coalesce(jsonb_agg(jsonb_build_object('row', n, 'message', err) order by n), '[]'::jsonb)
    into v_errors from _cat_rows where err is not null;

  -- si una lista repite proveedor + código + marca, vale la última fila
  with src as (
    select distinct on (lower(code), lower(coalesce(brand, ''))) code, brand, name, ean, cost
      from _cat_rows where err is null
     order by lower(code), lower(coalesce(brand, '')), n desc
  ), up as (
    insert into catalog_items as c (supplier_id, code, brand, name, ean, cost)
    select p_supplier_id, code, brand, name, ean, cost from src
    on conflict (supplier_id, code_key, brand_key) do update
      set name = excluded.name, ean = excluded.ean, cost = excluded.cost, updated_at = now()
      where (c.name, c.ean, c.cost) is distinct from (excluded.name, excluded.ean, excluded.cost)
    returning (xmax = 0) as is_new
  )
  select count(*) filter (where is_new), count(*) filter (where not is_new) into v_created, v_updated from up;

  select count(*) into v_valid from _cat_rows where err is null;
  v_res := jsonb_build_object('created', v_created, 'updated', v_updated,
                              'unchanged', greatest(v_valid - v_created - v_updated, 0), 'errors', v_errors);
  update idempotency_keys set result = v_res where key = p_key;
  return v_res;
end $$;

-- ---------------------------------------------------------------- búsqueda al escanear
create function find_catalog(p_code text)
returns table (
  id uuid, supplier_id uuid, supplier text, code text, brand text, name text, ean text, cost numeric,
  matched text, product_id uuid
)
language sql stable security definer set search_path = public, pg_temp
as $$
  with v as (select btrim(coalesce(p_code, '')) as c)
  select ci.id, ci.supplier_id, s.name, ci.code, ci.brand, ci.name, ci.ean, ci.cost,
         case when ci.ean = v.c then 'ean' else 'code' end,
         (select p.id from products p where p.catalog_item_id = ci.id and p.active limit 1)
    from v
    join catalog_items ci on v.c <> '' and (ci.ean = v.c or ci.code_key = lower(v.c))
    join suppliers s on s.id = ci.supplier_id
   where auth.uid() is not null
   order by (ci.ean = v.c) desc, ci.cost asc nulls last, s.name, ci.code
   limit 20
$$;

-- ---------------------------------------------------------------- pasar al depósito
-- Crea el producto (catálogo oculto hasta el primer movimiento de stock) con la etiqueta del proveedor elegido.
-- Si ya hay un producto con ese código de barras o de esa fila del catálogo, devuelve ese: no duplica.
create function adopt_catalog_item(p_catalog_id uuid)
returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp
as $$
declare
  c catalog_items;
  v_sup text;
  v_p products;
  v_name text;
begin
  if auth.uid() is null then raise exception 'Tenés que iniciar sesión'; end if;
  select * into c from catalog_items where id = p_catalog_id for update;
  if not found then raise exception 'Ese producto ya no está en el catálogo'; end if;
  select name into v_sup from suppliers where id = c.supplier_id;

  select * into v_p from products where catalog_item_id = c.id and active limit 1;
  if not found and c.ean is not null then
    select * into v_p from products where ean = c.ean;
  end if;
  if not found then
    select * into v_p from products
     where supplier_id = c.supplier_id and lower(internal_ref) = c.code_key and brand is not distinct from c.brand limit 1;
  end if;

  if found then
    if v_p.supplier_id is null then
      update products set supplier_id = c.supplier_id, catalog_item_id = c.id,
                          cost = case when v_p.cost = 0 then coalesce(c.cost, 0) else v_p.cost end
       where id = v_p.id;
    end if;
    return jsonb_build_object('id', v_p.id, 'supplier', coalesce((select name from suppliers where id = v_p.supplier_id), v_sup), 'created', false);
  end if;

  v_name := c.name;
  if exists (select 1 from products where name_key = norm_text(v_name) || '|' || norm_text(c.brand)) then
    v_name := v_name || ' · ' || c.code;
  end if;
  insert into products (name, brand, ean, internal_ref, supplier_id, cost, catalog_item_id, stocked)
  values (v_name, c.brand, c.ean, c.code, c.supplier_id, coalesce(c.cost, 0), c.id, false)
  returning * into v_p;
  return jsonb_build_object('id', v_p.id, 'supplier', v_sup, 'created', true);
end $$;

revoke execute on function import_catalog(uuid, uuid, jsonb), find_catalog(text), adopt_catalog_item(uuid) from public, anon;
grant execute on function import_catalog(uuid, uuid, jsonb), find_catalog(text), adopt_catalog_item(uuid) to authenticated;
