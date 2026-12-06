-- Sistema Mastrocola · migración 1: base, productos y libro de movimientos de stock.
-- Un solo negocio y un solo usuario: la seguridad es "solo usuarios autenticados" (RLS).
-- Las escrituras sensibles (stock, importación) pasan por funciones RPC (ver migración 2).

create extension if not exists pg_trgm with schema extensions;
create extension if not exists unaccent with schema extensions;

create type movement_type as enum ('venta', 'ingreso', 'ajuste', 'devolucion');

-- ---------------------------------------------------------------- utilidades
create function ar_date(ts timestamptz) returns date
language sql stable set search_path = pg_catalog
as $$ select (ts at time zone 'America/Argentina/Buenos_Aires')::date $$;

-- Texto normalizado para buscar: minúsculas, sin tildes, espacios simples.
create function norm_text(t text) returns text
language sql stable set search_path = public, extensions, pg_temp
as $$ select lower(extensions.unaccent(regexp_replace(btrim(coalesce(t, '')), '\s+', ' ', 'g'))) $$;

create function product_code(seq bigint) returns text
language sql immutable set search_path = pg_catalog
as $$ select 'REP-' || lpad(seq::text, 4, '0') $$;

create function forbid_change() returns trigger
language plpgsql set search_path = pg_catalog
as $$
begin
  raise exception 'Este registro no se puede modificar ni borrar (%).', tg_table_name
    using errcode = 'restrict_violation';
end $$;

-- ---------------------------------------------------------------- negocio
create table business (
  id smallint primary key default 1 check (id = 1),
  name text not null default 'Mastrocola Repuestos',
  owner_name text,
  cuit text,
  address text,
  phone text,
  email text,
  tax_condition text,
  pos_number text not null default '0001',
  settings jsonb not null default '{"debt_days":30,"min_margin_pct":25,"reorder_factor":2,"quote_valid_days":7,"doc_footer":""}'::jsonb,
  updated_at timestamptz not null default now()
);
insert into business (id, owner_name) values (1, 'Nico Mastrocola');

-- Numeración correlativa sin huecos: se pide dentro de la transacción del documento.
create table doc_counters (
  doc_type text primary key,
  last_number bigint not null default 0
);
insert into doc_counters (doc_type) values
  ('remito'), ('presupuesto'), ('recibo'), ('resumen'), ('ingreso'), ('devolucion');

create function next_doc_number(p_type text) returns bigint
language sql volatile security definer set search_path = public, pg_temp
as $$
  update doc_counters set last_number = last_number + 1 where doc_type = p_type returning last_number
$$;

-- ---------------------------------------------------------------- depósito
create table aisles (
  letter char(1) primary key check (letter ~ '^[A-Z]$'),
  name text not null
);
create table shelves (
  code text primary key check (code ~ '^[A-Z]-[0-9]{1,3}$'),
  aisle char(1) not null references aisles (letter) on update cascade,
  name text not null,
  active boolean not null default true
);
-- Estructura inicial A-1 a D-4 (configurable). Los nombres son genéricos: se editan en Ajustes.
insert into aisles (letter, name) values ('A', 'Pasillo A'), ('B', 'Pasillo B'), ('C', 'Pasillo C'), ('D', 'Pasillo D');
insert into shelves (code, aisle, name)
select l || '-' || n, l::char(1), 'Estantería ' || l || '-' || n
from unnest(array['A', 'B', 'C', 'D']) as l cross join generate_series(1, 4) as n;

create table suppliers (
  id uuid primary key default gen_random_uuid(),
  name text not null check (btrim(name) <> ''),
  phone text,
  notes text,
  active boolean not null default true,
  created_at timestamptz not null default now()
);
create unique index suppliers_name_key on suppliers (lower(btrim(name)));

-- ---------------------------------------------------------------- productos
create table products (
  id uuid primary key default gen_random_uuid(),
  seq bigint generated always as identity unique,
  code text generated always as (product_code(seq)) stored,       -- REP-0001, también es el código de barras
  ean text,                                                        -- código del fabricante, opcional
  internal_ref text,                                               -- código interno de la planilla, opcional
  name text not null check (btrim(name) <> ''),
  brand text,
  name_key text not null,                                          -- nombre+marca normalizados (clave de importación)
  shelf text references shelves (code) on update cascade,          -- null = sin ubicación todavía
  supplier_id uuid references suppliers (id),
  min_stock integer not null default 0 check (min_stock >= 0),
  cost numeric(14, 2) not null default 0 check (cost >= 0),
  price numeric(14, 2) not null default 0 check (price >= 0),
  stock integer not null default 0 check (stock >= 0),             -- solo lo toca el trigger de movimientos
  counted_at timestamptz,                                          -- null = todavía no se contó en el depósito
  active boolean not null default true,
  search_text text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index products_code_key on products (code);
create unique index products_ean_key on products (ean) where ean is not null;
create unique index products_name_key on products (name_key);
create index products_search_trgm on products using gin (search_text extensions.gin_trgm_ops);
create index products_shelf_idx on products (shelf);
create index products_uncounted_idx on products (seq) where counted_at is null and active;

create function products_before_write() returns trigger
language plpgsql set search_path = public, extensions, pg_temp
as $$
begin
  new.name := regexp_replace(btrim(new.name), '\s+', ' ', 'g');
  new.brand := nullif(btrim(coalesce(new.brand, '')), '');
  new.ean := nullif(btrim(coalesce(new.ean, '')), '');
  new.internal_ref := nullif(btrim(coalesce(new.internal_ref, '')), '');
  new.name_key := norm_text(new.name) || '|' || norm_text(new.brand);
  new.search_text := norm_text(concat_ws(' ', product_code(new.seq), new.name, new.brand, new.shelf, new.ean, new.internal_ref));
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
create trigger products_before_write before insert or update on products
  for each row execute function products_before_write();

-- ---------------------------------------------------------------- libro de stock
create table stock_movements (
  id bigint generated always as identity primary key,
  product_id uuid not null references products (id),
  qty integer not null check (qty <> 0),                           -- con signo
  type movement_type not null,
  reason text,
  ref_type text,                                                   -- adjustment | sale | goods_receipt | return
  ref_id uuid,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create index stock_movements_product_idx on stock_movements (product_id, created_at desc);
create index stock_movements_ref_idx on stock_movements (ref_type, ref_id);
create trigger stock_movements_immutable before update or delete on stock_movements
  for each row execute function forbid_change();

create function stock_movements_after_insert() returns trigger
language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  perform set_config('app.allow_stock_write', 'on', true);
  update products
     set stock = stock + new.qty,
         counted_at = coalesce(counted_at, now())
   where id = new.product_id;
  perform set_config('app.allow_stock_write', 'off', true);
  return new;
end $$;
create trigger stock_movements_apply after insert on stock_movements
  for each row execute function stock_movements_after_insert();

-- ---------------------------------------------------------------- auditoría e idempotencia
create table audit_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  user_id uuid default auth.uid(),
  action text not null,
  table_name text not null,
  record_id text,
  before jsonb,
  after jsonb
);
create index audit_log_at_idx on audit_log (at desc);
create trigger audit_log_immutable before update or delete on audit_log
  for each row execute function forbid_change();

create table idempotency_keys (
  key uuid primary key,
  kind text not null,
  result jsonb,
  created_at timestamptz not null default now()
);

create function products_audit() returns trigger
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_before jsonb := '{}'::jsonb;
  v_after jsonb := '{}'::jsonb;
  v_action text := 'product_update';
begin
  if new.price is distinct from old.price then
    v_before := v_before || jsonb_build_object('price', old.price);
    v_after := v_after || jsonb_build_object('price', new.price);
    v_action := 'price_change';
  end if;
  if new.cost is distinct from old.cost then
    v_before := v_before || jsonb_build_object('cost', old.cost);
    v_after := v_after || jsonb_build_object('cost', new.cost);
    v_action := 'price_change';
  end if;
  if new.shelf is distinct from old.shelf then
    v_before := v_before || jsonb_build_object('shelf', old.shelf);
    v_after := v_after || jsonb_build_object('shelf', new.shelf);
    if v_action = 'product_update' then v_action := 'shelf_move'; end if;
  end if;
  if new.name is distinct from old.name then
    v_before := v_before || jsonb_build_object('name', old.name);
    v_after := v_after || jsonb_build_object('name', new.name);
  end if;
  if new.min_stock is distinct from old.min_stock then
    v_before := v_before || jsonb_build_object('min_stock', old.min_stock);
    v_after := v_after || jsonb_build_object('min_stock', new.min_stock);
  end if;
  if new.active is distinct from old.active then
    v_before := v_before || jsonb_build_object('active', old.active);
    v_after := v_after || jsonb_build_object('active', new.active);
  end if;
  if v_after <> '{}'::jsonb then
    insert into audit_log (action, table_name, record_id, before, after)
    values (v_action, 'products', new.id::text, v_before || jsonb_build_object('code', new.code), v_after);
  end if;
  return new;
end $$;
create trigger products_audit after update on products
  for each row execute function products_audit();

-- ---------------------------------------------------------------- seguridad
-- Nada para el rol anónimo. Los usuarios autenticados leen; las escrituras sensibles van por RPC.
alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges in schema public revoke all on functions from anon, public;

revoke all on all tables in schema public from anon, authenticated;

alter table business enable row level security;
alter table doc_counters enable row level security;
alter table aisles enable row level security;
alter table shelves enable row level security;
alter table suppliers enable row level security;
alter table products enable row level security;
alter table stock_movements enable row level security;
alter table audit_log enable row level security;
alter table idempotency_keys enable row level security;

create policy auth_read on business for select to authenticated using (true);
create policy auth_write on business for update to authenticated using (true) with check (true);
create policy auth_all on aisles for all to authenticated using (true) with check (true);
create policy auth_all on shelves for all to authenticated using (true) with check (true);
create policy auth_all on suppliers for all to authenticated using (true) with check (true);
create policy auth_read on products for select to authenticated using (true);
create policy auth_read on stock_movements for select to authenticated using (true);
create policy auth_read on audit_log for select to authenticated using (true);

grant select on business, aisles, shelves, suppliers, products, stock_movements, audit_log to authenticated;
grant update on business to authenticated;
grant insert, update, delete on aisles, shelves, suppliers to authenticated;

revoke execute on all functions in schema public from public, anon;
grant execute on function norm_text(text), ar_date(timestamptz), product_code(bigint) to authenticated;
