-- Ver el catálogo de proveedores completo (Stock → Catálogo): buscar por nombre, marca, código o código de barras,
-- filtrar por proveedor y paginar. Cada fila indica si ya es un producto del sistema.
create function list_catalog(p_q text default null, p_supplier uuid default null, p_offset integer default 0, p_limit integer default 100)
returns table (
  id uuid, supplier_id uuid, supplier text, code text, brand text, name text, ean text, cost numeric, product_id uuid, total bigint
)
language sql stable security definer set search_path = public, pg_temp
as $$
  with t as (select array_remove(string_to_array(lower(btrim(coalesce(p_q, ''))), ' '), '') as w),
  f as (
    select ci.* from t cross join catalog_items ci
     where auth.uid() is not null
       and (p_supplier is null or ci.supplier_id = p_supplier)
       and not exists (
         select 1 from unnest(t.w) x
          where strpos(lower(ci.name), x) = 0 and strpos(ci.code_key, x) = 0
            and strpos(lower(coalesce(ci.brand, '')), x) = 0 and strpos(coalesce(ci.ean, ''), x) = 0)
  )
  select f.id, f.supplier_id, s.name, f.code, f.brand, f.name, f.ean, f.cost,
         (select p.id from products p where p.catalog_item_id = f.id and p.active limit 1),
         count(*) over ()
    from f join suppliers s on s.id = f.supplier_id
   order by f.name, s.name, f.code
   offset greatest(p_offset, 0) limit least(greatest(p_limit, 1), 200)
$$;

revoke execute on function list_catalog(text, uuid, integer, integer) from public, anon;
grant execute on function list_catalog(text, uuid, integer, integer) to authenticated;
