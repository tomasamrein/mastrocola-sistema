-- Pedido sugerido: productos contados que están sin stock o en el mínimo, con la cantidad a pedir.
-- Cantidad = max(mínimo × factor − stock, 1). El factor sale de business.settings.reorder_factor (2 por defecto).
create or replace function reorder_plan()
returns table (product_id uuid, code text, name text, brand text, stock integer, min_stock integer,
               supplier_id uuid, supplier text, phone text, suggested integer)
language sql stable security definer set search_path = public, pg_temp
as $$
  with f as (select coalesce(nullif((select settings->>'reorder_factor' from business limit 1), '')::numeric, 2) as factor)
  select p.id, p.code, p.name, p.brand, p.stock, p.min_stock,
         s.id, s.name, s.phone,
         greatest(ceil(p.min_stock * f.factor)::int - p.stock, 1)
    from products p
    cross join f
    left join suppliers s on s.id = p.supplier_id
   where p.active and p.stocked and p.counted_at is not null and p.stock <= p.min_stock
   order by s.name nulls last, p.name
$$;

revoke execute on function reorder_plan() from public, anon;
grant execute on function reorder_plan() to authenticated;
