-- Métricas por rubro propio (antes: por pasillo) e historial con los cambios de rubros.
create or replace function metrics(p_days integer default 7) returns jsonb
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
    select coalesce(c.name, 'Sin rubro') as name, round(sum(i.rev), 2) as rev
      from items i left join products p on p.id = i.product_id left join categories c on c.id = p.category_id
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


create or replace function list_audit(p_action text default 'all', p_limit integer default 50, p_offset integer default 0)
returns table (id bigint, at timestamptz, action text, table_name text, record_id text, subject text, before jsonb, after jsonb, total_count bigint)
language sql stable security invoker set search_path = public, pg_temp
as $$
  select a.id, a.at, a.action, a.table_name, a.record_id,
         case a.table_name
           when 'products' then coalesce((select p.name from products p where p.id::text = a.record_id), a.before->>'name')
           when 'clients' then (select c.name from clients c where c.id::text = a.record_id)
           when 'sales' then (select 'Remito ' || doc_label(s.number) from sales s where s.id::text = a.record_id)
           when 'returns' then 'Devolución ' || (a.after->>'number')
           when 'payments' then 'Recibo ' || (a.after->>'number')
           when 'business' then 'Datos del negocio'
           when 'categories' then coalesce(a.after->>'name', a.before->>'name', 'Rubros')
         end,
         a.before, a.after, count(*) over ()
    from audit_log a
   where p_action = 'all'
      or (p_action = 'prices' and a.action = 'price_change')
      or (p_action = 'stock' and a.action in ('stock_adjust', 'product_delete', 'shelf_move', 'product_update', 'category_rename', 'category_delete', 'category_assign'))
      or (p_action = 'clients' and a.action in ('credit_limit_change', 'opening_balance_change', 'sale_over_limit'))
      or (p_action = 'documents' and a.action in ('return_created', 'payment_voided'))
      or (p_action = 'business' and a.action = 'business_update')
   order by a.at desc, a.id desc
   limit least(greatest(coalesce(p_limit, 50), 1), 500) offset greatest(coalesce(p_offset, 0), 0)
$$;

