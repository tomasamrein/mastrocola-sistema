-- Al escanear un producto que tienen varios proveedores no se prioriza el más barato: lo que importa es a quién se le compró.
-- Primero las coincidencias por código de barras y después se ordena por nombre de proveedor.
create or replace function find_catalog(p_code text)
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
   order by (ci.ean = v.c) desc, s.name, ci.code
   limit 20
$$;
