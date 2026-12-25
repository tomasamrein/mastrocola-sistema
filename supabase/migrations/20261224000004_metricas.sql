-- Métricas por período (hoy, 7 o 30 días, en hora de Buenos Aires) comparadas con el período anterior de igual largo.
-- Todo neto de devoluciones. Importes de producto prorrateados con el descuento del remito.
-- Los ingresos de mercadería no guardan costo de compra (no hay módulo de compras): se informan en unidades.

create function metrics_period(p_from date, p_to date) returns jsonb
language sql stable security invoker set search_path = public, pg_temp
as $$
  with s as (select * from sales where ar_date(created_at) between p_from and p_to),
  r as (select * from returns where ar_date(created_at) between p_from and p_to),
  p as (select * from payments pa where ar_date(pa.created_at) between p_from and p_to
          and not exists (select 1 from payment_voids v where v.payment_id = pa.id)),
  t as (
    select coalesce((select sum(total) from s), 0) - coalesce((select sum(total) from r), 0) as ventas,
           coalesce((select sum(cost_total) from s), 0) - coalesce((select sum(cost_total) from r), 0) as costo,
           (select count(*) from s) as n,
           coalesce((select sum(total) from s where payment_type = 'contado'), 0) as contado,
           coalesce((select sum(total) from s where payment_type = 'cuenta'), 0) as cuenta,
           coalesce((select sum(total) from r where refund_type = 'contado'), 0) as reintegros,
           coalesce((select sum(amount) from p), 0) as cobros
  )
  select jsonb_build_object(
    'ventas', ventas, 'costo', costo, 'ganancia', ventas - costo,
    'margen', case when ventas > 0 then round((ventas - costo) / ventas * 100, 1) else 0 end,
    'n', n, 'ticket', case when n > 0 then round(ventas / n, 2) else 0 end,
    'contado', contado, 'cuenta', cuenta, 'cobros', cobros, 'reintegros', reintegros,
    'entra', contado + cobros - reintegros,
    'ingreso_unidades', coalesce((select sum(qty) from stock_movements m where m.type = 'ingreso' and ar_date(m.created_at) between p_from and p_to), 0))
  from t
$$;

create function metrics(p_days integer default 7) returns jsonb
language sql stable security invoker set search_path = public, pg_temp
as $$
  with k as (select greatest(least(coalesce(p_days, 7), 90), 1) as n, ar_date(now()) as today),
  rng as (select today - (n - 1) as d_from, today as d_to, today - (2 * n - 1) as p_from, today - n as p_to, n from k),
  -- Ventas por producto netas de devoluciones (importe con el descuento del remito)
  items as (
    select si.product_id, si.product_name as name, si.aisle, si.qty as units,
           si.qty * si.unit_price * (1 - s.discount_pct / 100) as rev, si.qty * si.unit_cost as cost, s.client_id, s.id as sale_id
      from sale_items si join sales s on s.id = si.sale_id, rng
     where ar_date(s.created_at) between rng.d_from and rng.d_to
    union all
    select ri.product_id, ri.product_name, si.aisle, -ri.qty,
           -(ri.qty * ri.unit_price * (1 - s.discount_pct / 100)), -(ri.qty * ri.unit_cost), s.client_id, null
      from return_items ri join returns rt on rt.id = ri.return_id
      join sale_items si on si.id = ri.sale_item_id join sales s on s.id = rt.sale_id, rng
     where ar_date(rt.created_at) between rng.d_from and rng.d_to
  ),
  prods as (
    select product_id, max(name) as name, sum(units)::int as units, round(sum(rev), 2) as rev, round(sum(rev - cost), 2) as profit
      from items group by product_id having sum(units) > 0
  ),
  cats as (
    select coalesce(a.name, 'Sin ubicación') as name, round(sum(i.rev), 2) as rev
      from items i left join aisles a on a.letter = i.aisle
     group by 1 having sum(i.rev) > 0
  ),
  clis as (
    select i.client_id, c.name, count(distinct i.sale_id)::int as n, round(sum(i.rev), 2) as rev, round(sum(i.rev - i.cost), 2) as profit
      from items i join clients c on c.id = i.client_id
     group by i.client_id, c.name having sum(i.rev) > 0
  ),
  aging as (
    select coalesce(sum(unpaid) filter (where age_days <= 15), 0) as d0_15,
           coalesce(sum(unpaid) filter (where age_days between 16 and 30), 0) as d16_30,
           coalesce(sum(unpaid) filter (where age_days between 31 and 60), 0) as d31_60,
           coalesce(sum(unpaid) filter (where age_days > 60), 0) as d60_plus
      from client_open_debits o join clients c on c.id = o.client_id
     where o.unpaid > 0 and c.active
  ),
  -- Stock parado: en el depósito, con unidades y sin ventas en 30 días
  idle as (
    select p.id, p.name, p.stock, p.shelf, p.cost, p.stock * p.cost as value
      from products p
     where p.active and p.stocked and p.stock > 0
       and not exists (select 1 from sale_items si join sales s on s.id = si.sale_id
                        where si.product_id = p.id and s.created_at >= now() - interval '30 days')
  )
  select jsonb_build_object(
    'days', rng.n, 'from', rng.d_from, 'to', rng.d_to,
    'current', metrics_period(rng.d_from, rng.d_to),
    'previous', metrics_period(rng.p_from, rng.p_to),
    'series', (select coalesce(jsonb_agg(jsonb_build_object('day', x.day, 'ventas', x.ventas, 'ganancia', x.ventas - x.costo) order by x.day), '[]'::jsonb)
                 from dashboard_sales_series(case when rng.n = 1 then 7 else rng.n end) x),
    'products', (select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) from (select * from prods order by units desc, rev desc limit 50) x),
    'categories', (select coalesce(jsonb_agg(to_jsonb(x) order by x.rev desc), '[]'::jsonb) from cats x),
    'clients', (select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) from (select * from clis order by rev desc limit 5) x),
    'aging', (select to_jsonb(aging) from aging),
    'idle', jsonb_build_object(
      'value', coalesce((select sum(value) from idle), 0),
      'count', (select count(*) from idle),
      'top', (select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) from (select id, name, stock, shelf, value from idle order by value desc, stock desc limit 5) x)))
  from rng
$$;

revoke execute on function metrics_period(date, date), metrics(integer) from public, anon;
grant execute on function metrics_period(date, date), metrics(integer) to authenticated;
