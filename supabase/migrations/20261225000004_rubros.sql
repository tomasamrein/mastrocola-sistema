-- Rubros propios (Frenos, Embrague, Motor…), independientes de la estantería. Las métricas agrupan por rubro.
-- Un producto tiene a lo sumo un rubro; borrar un rubro deja sus productos "Sin rubro". Cambios auditados.

create table categories (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) between 1 and 60),
  created_at timestamptz not null default now()
);
create unique index categories_name_key on categories (lower(btrim(name)));
alter table categories enable row level security;
create policy auth_read on categories for select to authenticated using (true);
revoke all on categories from anon, authenticated;
grant select on categories to authenticated;

alter table products add column category_id uuid references categories (id) on delete set null;
create index products_category_idx on products (category_id);

-- Lista con la cantidad de productos (en el depósito) de cada rubro.
create function list_categories() returns table (id uuid, name text, products bigint)
language sql stable security invoker set search_path = public, pg_temp
as $$
  select c.id, c.name, (select count(*) from products p where p.category_id = c.id and p.active)
    from categories c order by lower(c.name)
$$;

create function save_category(p_id uuid, p_name text) returns jsonb
language plpgsql security definer set search_path = public, pg_temp
as $$
declare v_name text := btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g')); v_row categories; v_old text;
begin
  if auth.uid() is null then raise exception 'Necesitás iniciar sesión'; end if;
  if v_name = '' then raise exception 'Falta el nombre del rubro'; end if;
  if length(v_name) > 60 then raise exception 'El nombre del rubro es muy largo'; end if;
  if p_id is null then
    insert into categories (name) values (v_name) returning * into v_row;
  else
    select name into v_old from categories where id = p_id;
    update categories set name = v_name where id = p_id returning * into v_row;
    if not found then raise exception 'No encontramos el rubro'; end if;
    if v_old is distinct from v_name then
      insert into audit_log (action, table_name, record_id, before, after)
      values ('category_rename', 'categories', p_id::text, jsonb_build_object('name', v_old), jsonb_build_object('name', v_name));
    end if;
  end if;
  return to_jsonb(v_row);
exception when unique_violation then
  raise exception 'Ya existe un rubro con ese nombre';
end $$;

create function delete_category(p_id uuid) returns jsonb
language plpgsql security definer set search_path = public, pg_temp
as $$
declare v_row categories; v_n integer;
begin
  if auth.uid() is null then raise exception 'Necesitás iniciar sesión'; end if;
  select * into v_row from categories where id = p_id for update;
  if not found then raise exception 'No encontramos el rubro'; end if;
  select count(*) into v_n from products where category_id = p_id;
  delete from categories where id = p_id;   -- los productos quedan sin rubro (on delete set null)
  insert into audit_log (action, table_name, record_id, before)
  values ('category_delete', 'categories', p_id::text, jsonb_build_object('name', v_row.name, 'products', v_n));
  return jsonb_build_object('released', v_n);
end $$;

-- Asigna (o quita, con null) el rubro a uno o varios productos.
create function set_product_category(p_ids uuid[], p_category uuid) returns jsonb
language plpgsql security definer set search_path = public, pg_temp
as $$
declare v_n integer;
begin
  if auth.uid() is null then raise exception 'Necesitás iniciar sesión'; end if;
  if coalesce(array_length(p_ids, 1), 0) = 0 then raise exception 'No hay productos elegidos'; end if;
  if array_length(p_ids, 1) > 1000 then raise exception 'Máximo 1000 productos por vez'; end if;
  if p_category is not null and not exists (select 1 from categories where id = p_category) then
    raise exception 'El rubro no existe';
  end if;
  update products set category_id = p_category where id = any(p_ids) and category_id is distinct from p_category;
  get diagnostics v_n = row_count;
  if v_n > 0 then
    insert into audit_log (action, table_name, record_id, after)
    values ('category_assign', 'categories', coalesce(p_category::text, 'none'),
            jsonb_build_object('products', v_n, 'name', (select name from categories where id = p_category)));
  end if;
  return jsonb_build_object('changed', v_n, 'unchanged', array_length(p_ids, 1) - v_n);
end $$;

revoke execute on function list_categories(), save_category(uuid, text), delete_category(uuid), set_product_category(uuid[], uuid) from public, anon;
grant execute on function list_categories(), save_category(uuid, text), delete_category(uuid), set_product_category(uuid[], uuid) to authenticated;
