-- Resumen por estantería para el mapa de Depósito: productos, unidades y alertas.
-- Mismo criterio de estado que stock_summary (sin contar / sin stock / bajo mínimo).
-- Una fila extra con code null agrupa los productos sin ubicación.
create or replace function shelf_overview()
returns table (code text, aisle text, name text, products integer, units bigint, out_count integer, low_count integer, uncounted integer)
language sql stable security definer set search_path = public, pg_temp
as $$
  select s.code, s.aisle::text, s.name,
         count(p.id)::int,
         coalesce(sum(p.stock), 0)::bigint,
         (count(p.id) filter (where p.counted_at is not null and p.stock <= 0))::int,
         (count(p.id) filter (where p.counted_at is not null and p.stock > 0 and p.stock <= p.min_stock))::int,
         (count(p.id) filter (where p.counted_at is null))::int
    from shelves s
    left join products p on p.shelf = s.code and p.active and p.stocked
   where s.active
   group by s.code, s.aisle, s.name
  union all
  select null, null, 'Sin ubicación',
         count(*)::int,
         coalesce(sum(stock), 0)::bigint,
         (count(*) filter (where counted_at is not null and stock <= 0))::int,
         (count(*) filter (where counted_at is not null and stock > 0 and stock <= min_stock))::int,
         (count(*) filter (where counted_at is null))::int
    from products where active and stocked and shelf is null
   order by 1 nulls last
$$;

revoke execute on function shelf_overview() from public, anon;
grant execute on function shelf_overview() to authenticated;
